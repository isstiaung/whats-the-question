// AI quiz generation via the local `claude` CLI (headless: `claude -p`).
//
// This ONLY works in local `next dev` on the machine where Claude Code is
// installed — Workers cannot spawn processes. Every entry point is guarded, and
// node:child_process is imported dynamically so it never enters the Worker
// bundle's execution path.
import { GameError } from "./db";
import type { UiTheme } from "./settings";
import { getSettings } from "./settings-store";
import { quizTransition } from "./quiz-lifecycle";
import { ROUND_VALUES, type QuizTheme } from "./types";

export function generationAvailable(): boolean {
  return process.env.NODE_ENV === "development";
}

function assertGenerationAvailable(): void {
  if (!generationAvailable()) {
    throw new GameError("AI generation only runs on the dev machine (`npm run dev`), not on the deployed site.");
  }
}

// Running full-quiz CLI processes by quizId, so deleting a quiz can kill its job,
// and the ids of jobs this server process is running, so a RUNNING row nobody
// runs (the dev server restarted mid-job) can be detected. Kept on globalThis so
// dev-server module reloads share one registry.
const g = globalThis as { __wtqGenChildren?: Map<string, { kill: () => boolean }>; __wtqGenJobs?: Set<number> };
const runningChildren = (g.__wtqGenChildren ??= new Map());
const runningJobs = (g.__wtqGenJobs ??= new Set());

/** A RUNNING job younger than this is never reaped: it may still be starting up. */
const ORPHAN_GRACE_MS = 30_000;

/**
 * Fails full-generation jobs that say RUNNING but that no promise in this
 * process is running — their CLI died with a dev-server restart — and puts their
 * quizzes back to DRAFT so the studio offers Retry. Also releases a quiz left
 * GENERATING with no running job at all. Dev only; returns how many it reaped.
 */
export async function reapOrphanedGenerations(db: D1Database, quizId?: string): Promise<number> {
  if (!generationAvailable()) return 0;
  const cutoff = Date.now() - ORPHAN_GRACE_MS;
  const jobs = await db
    .prepare(
      `SELECT j.id, j.quizId FROM GenerationJob j JOIN Quiz q ON q.id = j.quizId
       WHERE j.scope = 'FULL' AND j.status = 'RUNNING' AND q.status = 'GENERATING' AND j.createdAt < ?1
         AND (?2 IS NULL OR j.quizId = ?2)`
    )
    .bind(cutoff, quizId ?? null)
    .all<{ id: number; quizId: string }>();
  const orphans = jobs.results.filter((j) => !runningJobs.has(j.id));
  const now = Date.now();
  const message = "Interrupted: the dev server stopped while Claude was writing this quiz. Retry to start again.";
  const statements = orphans.flatMap((j) => [
    db
      .prepare("UPDATE GenerationJob SET status = 'ERROR', error = ?, finishedAt = ? WHERE id = ? AND status = 'RUNNING'")
      .bind(message, now, j.id),
    db.prepare("UPDATE Quiz SET status = 'DRAFT', updatedAt = ? WHERE id = ? AND status = 'GENERATING'").bind(now, j.quizId),
  ]);
  statements.push(
    db
      .prepare(
        `UPDATE Quiz SET status = 'DRAFT', updatedAt = ?1
         WHERE status = 'GENERATING' AND updatedAt < ?2 AND (?3 IS NULL OR id = ?3)
           AND NOT EXISTS (SELECT 1 FROM GenerationJob j WHERE j.quizId = Quiz.id AND j.status = 'RUNNING')`
      )
      .bind(now, cutoff, quizId ?? null)
  );
  const results = await db.batch(statements);
  return orphans.length + (results[results.length - 1].meta.changes ?? 0);
}

/** Kills the quiz's in-flight full-generation CLI process, if any. */
export function cancelGeneration(quizId: string): boolean {
  const child = runningChildren.get(quizId);
  if (!child) return false;
  runningChildren.delete(quizId);
  return child.kill();
}

async function runClaude(prompt: string, timeoutMs: number, trackAs?: string): Promise<string> {
  assertGenerationAvailable();
  const { execFile } = await import("node:child_process");
  const bin = process.env.CLAUDE_BIN ?? "claude";
  const args = ["-p", "--output-format", "json"];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = execFile(bin, args, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, out, stderr) => {
      if (trackAs && runningChildren.get(trackAs) === child) runningChildren.delete(trackAs);
      if (err) reject(new Error(`claude CLI failed: ${err.message}\n${stderr?.slice(0, 2000) ?? ""}`));
      else resolve(out);
    });
    if (trackAs) runningChildren.set(trackAs, child);
    child.stdin?.write(prompt);
    child.stdin?.end();
  });

  // CLI ≤2.0 printed a single result object; newer versions print an array of
  // messages (init, rate_limit_event, …, result) — accept both.
  type Envelope = { type?: string; subtype?: string; result?: string; is_error?: boolean };
  const parsed = JSON.parse(stdout) as Envelope | Envelope[];
  const envelope = Array.isArray(parsed) ? parsed.find((m) => m.type === "result") : parsed;
  if (!envelope || envelope.is_error || typeof envelope.result !== "string") {
    throw new Error(`claude CLI returned an error envelope: ${JSON.stringify(envelope ?? null)?.slice(0, 2000)}`);
  }
  return envelope.result;
}

/** Extracts the first JSON object from a model response (tolerates fences/prose). */
export function extractJson<T>(text: string): T {
  const attempts: string[] = [text.trim()];
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) attempts.push(fence[1].trim());
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first !== -1 && last > first) attempts.push(text.slice(first, last + 1));
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // try next
    }
  }
  throw new Error(`Could not parse JSON from model output (starts: ${text.slice(0, 200)})`);
}

// ------------------------------------------------------------- full quiz

export type GeneratedQuiz = {
  title: string;
  tagline: string;
  loginHeading: string;
  loginSubheading?: string;
  accentColor: string;
  boardColor: string;
  gameOverMessages: { min: number; message: string }[];
  round1: { categories: { name: string; description: string; clues: { question: string; answer: string }[] }[] };
  round2: { categories: { name: string; description: string; clues: { question: string; answer: string }[] }[] };
  final: { category: string; description?: string; question: string; answer: string };
};

export function validateGeneratedQuiz(g: GeneratedQuiz): void {
  const fail = (msg: string) => {
    throw new Error(`Generated quiz invalid: ${msg}`);
  };
  if (!g || typeof g.title !== "string" || !g.title.trim()) fail("missing title");
  for (const [key, round] of [
    ["round1", g.round1],
    ["round2", g.round2],
  ] as const) {
    if (!round || !Array.isArray(round.categories) || round.categories.length !== 6) fail(`${key} must have exactly 6 categories`);
    round.categories.forEach((cat, i) => {
      if (!cat.name?.trim()) fail(`${key} category ${i} missing name`);
      if (!Array.isArray(cat.clues) || cat.clues.length !== 5) fail(`${key} "${cat.name}" must have exactly 5 clues`);
      cat.clues.forEach((clue, j) => {
        if (!clue.question?.trim() || !clue.answer?.trim()) fail(`${key} "${cat.name}" clue ${j} missing question/answer`);
      });
    });
  }
  if (!g.final?.category?.trim() || !g.final?.question?.trim() || !g.final?.answer?.trim()) fail("final round incomplete");
}

export function fullQuizPrompt(userPrompt: string): string {
  return `You are generating a complete TV-quiz-show-style quiz for a family game night: a board of categories, each with clues of rising value.

THEME / INSTRUCTIONS FROM THE QUIZ CREATOR:
${userPrompt}

Produce EXACTLY this JSON structure (no markdown fences, no commentary — raw JSON only):
{
  "title": "<short quiz title, e.g. 'Kollywood Classics'>",
  "tagline": "<one-line description>",
  "loginHeading": "<1-2 word big heading on the phone login screen>",
  "loginSubheading": "<short playful line shown under the heading>",
  "accentColor": "<hex color for accents/headings that fits the theme, must be readable on near-black>",
  "boardColor": "<hex color for round-1 board tiles, a deep saturated color>",
  "gameOverMessages": [
    {"min": 10000, "message": "<over-the-top praise, themed>"},
    {"min": 5000, "message": "<strong praise, themed>"},
    {"min": 1000, "message": "<well done, themed>"},
    {"min": 0, "message": "<thanks for playing, themed>"},
    {"min": -1000000, "message": "<gentle better-luck-next-time, themed>"}
  ],
  "round1": {"categories": [ {"name": "...", "description": "<one-line hint about the category>", "clues": [ {"question": "...", "answer": "..."} ] } ]},
  "round2": {"categories": [ ... ]},
  "final": {"category": "...", "description": "...", "question": "...", "answer": "..."}
}

Hard requirements:
- round1: EXACTLY 6 categories, EACH with EXACTLY 5 clues, ordered easiest (index 0) to hardest (index 4). Difficulty maps to $200-$1000.
- round2: EXACTLY 6 DIFFERENT categories, EACH with EXACTLY 5 clues, noticeably harder overall. Difficulty maps to $400-$2000.
- final: ONE very hard but fair question.
- Clue style: the "question" field is the CLUE read aloud (a statement/description); the "answer" field is the short expected response. Answers must be unambiguous and short.
- Everyone in the family answers every clue by typing, so avoid clues whose answer is given away by the category name.
- Category names should be punny/fun where the theme allows.
- No duplicate answers anywhere in the quiz.
- Never use the name of a TV quiz show, or a show's own names for its rounds or special clues, in titles, headings, taglines or messages — players see those strings.`;
}

export function singleCluePrompt(args: {
  quizPrompt: string;
  quizTitle: string;
  categoryName: string;
  categoryDescription: string | null;
  value: number | null;
  isFinal: boolean;
  currentQuestion: string;
  currentAnswer: string;
  siblingAnswers: string[];
  note: string;
}): string {
  return `You are revising ONE clue in a TV-quiz-show-style quiz titled "${args.quizTitle}".
Quiz theme/instructions: ${args.quizPrompt}

Category: "${args.categoryName}"${args.categoryDescription ? ` — ${args.categoryDescription}` : ""}
${args.isFinal ? "This is the FINAL ROUND clue (very hard but fair)." : `Difficulty slot: $${args.value} (${args.value && args.value <= 400 ? "easy" : args.value && args.value <= 1200 ? "medium" : "hard"}).`}

Current clue: ${args.currentQuestion}
Current answer: ${args.currentAnswer}

REVISION REQUEST FROM THE QUIZ CREATOR: ${args.note || "Write a better, fresher clue for this slot."}

Answers already used elsewhere in this quiz (do NOT reuse any): ${args.siblingAnswers.join("; ")}

Reply with EXACTLY this raw JSON (no fences, no commentary):
{"question": "<the clue text>", "answer": "<the short expected response>"}`;
}

// ------------------------------------------------------------- application

/** Randomly picks wager clue positions: 1 in round 1, 2 in round 2 (distinct categories, never the top row). */
function pickWagerClues(): { r1: [number, number]; r2: [number, number][] } {
  const row = () => 1 + Math.floor(Math.random() * 4); // rows 1-4 (never $200 row)
  const r1: [number, number] = [Math.floor(Math.random() * 6), row()];
  const catA = Math.floor(Math.random() * 6);
  let catB = Math.floor(Math.random() * 6);
  while (catB === catA) catB = Math.floor(Math.random() * 6);
  return { r1, r2: [[catA, row()], [catB, row()]] };
}

export function quizContentStatements(
  db: D1Database,
  quizId: string,
  g: GeneratedQuiz
): D1PreparedStatement[] {
  const picks = pickWagerClues();
  const statements: D1PreparedStatement[] = [
    db.prepare("DELETE FROM Category WHERE quizId = ?").bind(quizId),
  ];
  const rounds = [
    { key: "r1", roundName: "ROUND_ONE", values: ROUND_VALUES.ROUND_ONE, cats: g.round1.categories, wagerSpots: [picks.r1] },
    { key: "r2", roundName: "ROUND_TWO", values: ROUND_VALUES.ROUND_TWO, cats: g.round2.categories, wagerSpots: picks.r2 },
  ] as const;
  for (const round of rounds) {
    round.cats.forEach((cat, catOrd) => {
      const catId = `${quizId}/${round.key}/c${catOrd}`;
      statements.push(
        db
          .prepare("INSERT INTO Category (id, quizId, name, description, round, ord) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(catId, quizId, cat.name.trim(), cat.description?.trim() || null, round.roundName, catOrd)
      );
      cat.clues.forEach((clue, clueOrd) => {
        const isWager = round.wagerSpots.some(([c, r]) => c === catOrd && r === clueOrd);
        statements.push(
          db
            .prepare("INSERT INTO Clue (id, categoryId, question, answer, value, isWagerClue, ord) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(`${catId}/q${clueOrd}`, catId, clue.question.trim(), clue.answer.trim(), round.values[clueOrd], isWager ? 1 : 0, clueOrd)
        );
      });
    });
  }
  const finalCatId = `${quizId}/final/c0`;
  statements.push(
    db
      .prepare("INSERT INTO Category (id, quizId, name, description, round, ord) VALUES (?, ?, ?, ?, 'FINAL_ROUND', 0)")
      .bind(finalCatId, quizId, g.final.category.trim(), g.final.description?.trim() || null),
    db
      .prepare("INSERT INTO Clue (id, categoryId, question, answer, value, isWagerClue, ord) VALUES (?, ?, ?, ?, NULL, 0, 0)")
      .bind(`${finalCatId}/q0`, finalCatId, g.final.question.trim(), g.final.answer.trim())
  );
  return statements;
}

/** `colors` = the app theme from Settings, used wherever the model gave no color. */
export function themeFromGenerated(g: GeneratedQuiz, colors: UiTheme): QuizTheme {
  return {
    title: g.title.trim(),
    tagline: g.tagline?.trim() || g.title.trim(),
    loginHeading: g.loginHeading?.trim() || g.title.trim(),
    loginSubheading: g.loginSubheading?.trim() || g.tagline?.trim() || "",
    accent: /^#[0-9a-fA-F]{6}$/.test(g.accentColor ?? "") ? g.accentColor : colors.accent,
    board1: /^#[0-9a-fA-F]{6}$/.test(g.boardColor ?? "") ? g.boardColor : colors.board1,
    board2: colors.board2,
    boardFinal: colors.boardFinal,
    gameOverMessages:
      Array.isArray(g.gameOverMessages) && g.gameOverMessages.length
        ? g.gameOverMessages
        : [
            { min: 10000, message: "Outstanding!" },
            { min: 5000, message: "Excellent game!" },
            { min: 1000, message: "Well played!" },
            { min: 0, message: "Thanks for playing!" },
            { min: -1000000, message: "Better luck next time!" },
          ],
  };
}

/**
 * Runs the full-quiz generation job to completion. Called without await from
 * the createQuiz action (dev server keeps the promise alive); progress is
 * polled via the GenerationJob row.
 */
export async function runFullGeneration(db: D1Database, jobId: number, quizId: string, userPrompt: string): Promise<void> {
  // Registered before the first await, so it's in place by the time the caller's
  // `void runFullGeneration(...)` returns.
  runningJobs.add(jobId);
  try {
    const raw = await runClaude(fullQuizPrompt(userPrompt), 15 * 60 * 1000, quizId);
    const generated = extractJson<GeneratedQuiz>(raw);
    validateGeneratedQuiz(generated);
    const { theme: colors } = await getSettings(db);
    const theme = themeFromGenerated(generated, colors);
    await db.batch([
      // Guard: only a job that is still RUNNING may write. One that was reaped
      // or superseded turns into the invalid status 'STALE', the CHECK
      // constraint fails, and the whole batch (content included) rolls back —
      // so a late result can never overwrite a newer job's quiz or the host's edits.
      db
        .prepare(
          `UPDATE GenerationJob SET status = CASE status WHEN 'RUNNING' THEN 'DONE' ELSE 'STALE' END,
             rawOutput = ?, finishedAt = ? WHERE id = ?`
        )
        .bind(raw, Date.now(), jobId),
      ...quizContentStatements(db, quizId, generated),
      db
        // Rules were set from the Settings defaults when the quiz was created; leave them.
        .prepare("UPDATE Quiz SET title = ?, description = ?, theme = ? WHERE id = ?")
        .bind(theme.title, theme.tagline, JSON.stringify(theme), quizId),
      quizTransition(db, quizId, "generationEnded"),
    ]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.batch([
      db
        .prepare("UPDATE GenerationJob SET status = 'ERROR', error = ?, finishedAt = ? WHERE id = ? AND status = 'RUNNING'")
        .bind(message.slice(0, 4000), Date.now(), jobId),
      // Release the quiz only if no other job (e.g. a Retry) is running for it.
      db
        .prepare(
          `UPDATE Quiz SET status = 'DRAFT', updatedAt = ?1 WHERE id = ?2 AND status = 'GENERATING'
             AND NOT EXISTS (SELECT 1 FROM GenerationJob j WHERE j.quizId = ?2 AND j.status = 'RUNNING')`
        )
        .bind(Date.now(), quizId),
    ]);
  } finally {
    runningJobs.delete(jobId);
  }
}

/** Regenerates one clue synchronously (~15-60s). Returns the new text. */
export async function regenerateClue(db: D1Database, clueId: string, note: string): Promise<{ question: string; answer: string }> {
  assertGenerationAvailable();
  const clue = await db
    .prepare(
      `SELECT cl.id, cl.question, cl.answer, cl.value, c.name AS categoryName, c.description AS categoryDescription,
              c.round AS round, c.quizId AS quizId
       FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE cl.id = ?`
    )
    .bind(clueId)
    .first<{
      id: string;
      question: string;
      answer: string;
      value: number | null;
      categoryName: string;
      categoryDescription: string | null;
      round: string;
      quizId: string;
    }>();
  if (!clue) throw new GameError("Clue not found");
  const quiz = await db
    .prepare("SELECT title, genPrompt FROM Quiz WHERE id = ?")
    .bind(clue.quizId)
    .first<{ title: string; genPrompt: string | null }>();
  if (!quiz) throw new GameError("Quiz not found");
  const siblings = await db
    .prepare(
      `SELECT cl.answer FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = ? AND cl.id != ?`
    )
    .bind(clue.quizId, clueId)
    .all<{ answer: string }>();

  const jobRes = await db
    .prepare("INSERT INTO GenerationJob (quizId, scope, clueId, prompt, createdAt) VALUES (?, 'CLUE', ?, ?, ?) RETURNING id")
    .bind(clue.quizId, clueId, note.slice(0, 2000), Date.now())
    .first<{ id: number }>();

  try {
    const raw = await runClaude(
      singleCluePrompt({
        quizPrompt: quiz.genPrompt ?? quiz.title,
        quizTitle: quiz.title,
        categoryName: clue.categoryName,
        categoryDescription: clue.categoryDescription,
        value: clue.value,
        isFinal: clue.round === "FINAL_ROUND",
        currentQuestion: clue.question,
        currentAnswer: clue.answer,
        siblingAnswers: siblings.results.map((s) => s.answer),
        note,
      }),
      5 * 60 * 1000
    );
    const parsed = extractJson<{ question: string; answer: string }>(raw);
    if (!parsed.question?.trim() || !parsed.answer?.trim()) throw new Error("Model returned empty question/answer");
    await db.batch([
      db.prepare("UPDATE Clue SET question = ?, answer = ? WHERE id = ?").bind(parsed.question.trim(), parsed.answer.trim(), clueId),
      db.prepare("UPDATE Quiz SET updatedAt = ? WHERE id = ?").bind(Date.now(), clue.quizId),
      db.prepare("UPDATE GenerationJob SET status = 'DONE', rawOutput = ?, finishedAt = ? WHERE id = ?").bind(raw, Date.now(), jobRes?.id ?? 0),
    ]);
    return { question: parsed.question.trim(), answer: parsed.answer.trim() };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .prepare("UPDATE GenerationJob SET status = 'ERROR', error = ?, finishedAt = ? WHERE id = ?")
      .bind(message.slice(0, 4000), Date.now(), jobRes?.id ?? 0)
      .run();
    throw new GameError(`Regeneration failed: ${message.slice(0, 300)}`);
  }
}
