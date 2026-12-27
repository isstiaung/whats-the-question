// End-to-end state-machine test against an ISOLATED local D1 (.wrangler/e2e),
// so it never touches the dev database under .wrangler/state.
// Run: npm test   (rebuilds .wrangler/e2e from migrations + seeds, then runs this)
// Exercises: run lifecycle, everyone-answers scoring, wager clues,
// no-answer wagerers, one winner per clue, race guards, batch atomicity, final
// round, redaction.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import * as game from "../src/lib/game";
import { pollBoard, pollHost, pollPlay } from "../src/lib/queries";
import { GameError } from "../src/lib/db";
import { exportQuizSql } from "../src/lib/publish";
import { resolveRules } from "../src/lib/theme";
import { PHASE_EDGES, PHASES, phaseRefusal, playScreen, type PhaseAction } from "../src/lib/machines";
import { matchesAnswer } from "../src/lib/scoring";
import { getLeaderboard, getRecap, highlightsFrom, latestFinishedRunId } from "../src/lib/recap";
import { canSeeClueImage, deleteClueImage, getClueImage, putClueImage } from "../src/lib/clue-image";
import { CLUE_IMAGE_MAX_BYTES } from "../src/lib/clue-image-limits";
import { moveQuiz } from "../src/lib/quiz-lifecycle";
import { DEFAULT_SETTINGS, MUSIC_MAX_BYTES, resolveSettings } from "../src/lib/settings";
import { deleteThemeMusic, getSettings, getThemeMusic, putThemeMusic, saveSettings } from "../src/lib/settings-store";
import { base64urlEncodeText, issuePlayerToken, issueToken, verifyPlayerToken, verifyToken } from "../src/lib/auth";
import { sameOriginPath } from "../src/lib/redirect";
import * as auth from "../src/lib/auth-store";
import { beginSignIn, checkIdTokenClaims, finishSignIn, openState } from "../src/lib/google";

// Auth reads these from process.env (wrangler secrets in production).
process.env.ADMIN_EMAIL = "Boss@Example.com, second-admin@example.com";
process.env.PLAYER_PASSWORD = "e2e-player-password";

let passed = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    passed++;
  } else {
    failures.push(`${name}${detail !== undefined ? ` — got: ${JSON.stringify(detail)}` : ""}`);
    console.error(`  ✗ ${name}`, detail ?? "");
  }
}

async function expectGameError(name: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    check(name, false, "no error thrown");
  } catch (err) {
    check(name, err instanceof GameError, err instanceof Error ? err.message : err);
  }
}

async function main() {
  // `wrangler … --persist-to .wrangler/e2e` stores under .wrangler/e2e/v3.
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: "wrangler.jsonc",
    persist: { path: ".wrangler/e2e/v3" },
  });
  const db = proxy.env.DB;

  const score = async (playerId: number) =>
    (await db.prepare("SELECT score FROM Player WHERE id = ?").bind(playerId).first<{ score: number }>())!.score;
  // What a phone with this stored identity shows right now (the page renders exactly this).
  const screenOf = async (playerId: number) =>
    playScreen({ hydrated: true, storedPlayerId: playerId, payload: await pollPlay(db, playerId), loading: false });

  // ---------- lifecycle ----------
  await expectGameError("join before any run", () => game.joinRun(db, "Early"));
  const runId = await game.startRun(db, "harry-potter", "test night");
  check("startRun follows the run", (await game.getFollowedRunId(db)) === runId);
  await expectGameError("cannot start run for unknown quiz", () => game.startRun(db, "nope"));

  const alice = await game.joinRun(db, "Alice");
  const bob = await game.joinRun(db, "Bob");
  const cara = await game.joinRun(db, "Cara");
  check("join assigns distinct players", new Set([alice.playerId, bob.playerId, cara.playerId]).size === 3);
  const rejoin = await game.joinRun(db, "  Alice ");
  check("rejoin by name returns same player", rejoin.playerId === alice.playerId);
  check("rejoin ignores capitalization", (await game.joinRun(db, "aLiCe")).playerId === alice.playerId);
  check("the first spelling is kept", (await pollPlay(db, alice.playerId)).me?.player.name === "Alice");
  check("phone: before hydration → LOADING", playScreen({ hydrated: false, storedPlayerId: alice.playerId, payload: null, loading: true }) === "LOADING");
  check("phone: no identity → JOIN", playScreen({ hydrated: true, storedPlayerId: null, payload: await pollPlay(db, null), loading: false }) === "JOIN");
  check("phone: identity not confirmed yet → LOADING", playScreen({ hydrated: true, storedPlayerId: alice.playerId, payload: null, loading: true }) === "LOADING");
  check("phone: stale identity → JOIN", (await screenOf(999999)) === "JOIN");
  check("phone: BOARD → WAITING", (await screenOf(alice.playerId)) === "WAITING");
  check("TV can't see where unplayed wager clues are", (await pollBoard(db)).categories.flatMap((c) => c.clues).every((c) => !c.isWagerClue));
  check("host still sees them", (await pollHost(db)).categories.flatMap((c) => c.clues).some((c) => c.isWagerClue));

  const stalePoll = await pollPlay(db, 999999);
  check("pollPlay flags unknown player", stalePoll.playerNotFound === true);

  // ---------- regular clue: CORRECT +value, INCORRECT −value, NO_SCORE / player-skip 0 ----------
  const regular = await db
    .prepare(
      `SELECT cl.id, cl.value FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = 'harry-potter' AND c.round = 'ROUND_ONE' AND cl.isWagerClue = 0 ORDER BY cl.id LIMIT 1`
    )
    .first<{ id: string; value: number }>();
  if (!regular) throw new Error("no regular clue found");

  await expectGameError("cannot answer during BOARD", () => game.submitAnswer(db, runId, alice.playerId, regular.id, "early"));
  await game.selectClue(db, runId, regular.id);
  check("phone: QUESTION → ANSWER", (await screenOf(alice.playerId)) === "ANSWER");
  await expectGameError("cannot select while clue active", () => game.selectClue(db, runId, regular.id));

  const boardDuringQuestion = await pollBoard(db);
  check("board sees question during QUESTION", boardDuringQuestion.activeClue?.question !== null);
  check("board has no answer during QUESTION", boardDuringQuestion.revealAnswer === null);

  await game.submitAnswer(db, runId, alice.playerId, regular.id, "right answer");
  await game.submitAnswer(db, runId, bob.playerId, regular.id, "wrong answer");
  await game.skipClue(db, runId, cara.playerId, regular.id);
  await expectGameError("double submission rejected", () => game.submitAnswer(db, runId, alice.playerId, regular.id, "again"));

  const hostQuestion = await pollHost(db);
  check("host has no answer during QUESTION", hostQuestion.activeClueFull?.answer === null);
  check(
    "host sees who answered but not what during QUESTION",
    hostQuestion.submissions.length === 3 && hostQuestion.submissions.every((s) => s.answerText === null),
    hostQuestion.submissions.map((s) => s.answerText)
  );
  await game.lockSubmissions(db, runId);
  check("phone: JUDGING → JUDGING", (await screenOf(alice.playerId)) === "JUDGING");
  await expectGameError("answer after lock rejected", () => game.submitAnswer(db, runId, cara.playerId, regular.id, "too late"));
  const hostJudging = await pollHost(db);
  check("host sees answer from JUDGING", typeof hostJudging.activeClueFull?.answer === "string");
  check("host sees 3 submissions", hostJudging.submissions.length === 3, hostJudging.submissions.length);
  const subAlice = hostJudging.submissions.find((s) => s.playerId === alice.playerId)!;
  const subBob = hostJudging.submissions.find((s) => s.playerId === bob.playerId)!;
  const subCara = hostJudging.submissions.find((s) => s.playerId === cara.playerId)!;
  check("skip has SKIPPED status", subCara.status === "SKIPPED");

  await game.judgeSubmission(db, runId, subAlice.id, "CORRECT");
  check(
    "phones don't see a provisional verdict during JUDGING",
    (await pollPlay(db, alice.playerId)).me?.submission?.verdict === null
  );
  await expectGameError("bogus verdict rejected", () => game.judgeSubmission(db, runId, subBob.id, "BOGUS" as never));
  await expectGameError("null verdict rejected", () => game.judgeSubmission(db, runId, subBob.id, null as never));
  await expectGameError("judgeRemaining rejects CORRECT", () => game.judgeRemaining(db, runId, "CORRECT" as never));
  await game.judgeSubmission(db, runId, subBob.id, "NO_SCORE");
  await game.judgeSubmission(db, runId, subBob.id, "CLEAR"); // undo before finalize is fine
  await expectGameError("a player-skipped row can't be judged", () => game.judgeSubmission(db, runId, subCara.id, "CORRECT"));
  // Host picked the winner; "mark the rest" judges only the unjudged answers (never Alice, never Cara's skip).
  check("judgeRemaining marks only the unjudged answer", (await game.judgeRemaining(db, runId, "INCORRECT")) === 1);
  check("judgeRemaining kept Alice's verdict", (await pollHost(db)).submissions.find((s) => s.id === subAlice.id)?.verdict === "CORRECT");
  check("nothing left for judgeRemaining", (await game.judgeRemaining(db, runId, "NO_SCORE")) === 0);

  // Concurrent finalize: exactly one may win.
  const race = await Promise.allSettled([game.finalizeClue(db, runId), game.finalizeClue(db, runId)]);
  const wins = race.filter((r) => r.status === "fulfilled").length;
  check("double-finalize applies exactly once", wins === 1, race.map((r) => r.status));

  check("alice +value", (await score(alice.playerId)) === regular.value);
  check("phone: RESULT → RESULT", (await screenOf(alice.playerId)) === "RESULT");
  check("bob incorrect −value", (await score(bob.playerId)) === -regular.value, await score(bob.playerId));
  check("cara skipped = 0", (await score(cara.playerId)) === 0);

  const resultBoard = await pollBoard(db);
  check("RESULT reveals answer", typeof resultBoard.revealAnswer === "string" && resultBoard.revealAnswer.length > 0);
  check("RESULT includes per-player deltas", resultBoard.results?.length === 3);
  check(
    "RESULT carries verdicts",
    resultBoard.results?.find((r) => r.playerId === bob.playerId)?.verdict === "INCORRECT" &&
      resultBoard.results?.find((r) => r.playerId === cara.playerId)?.verdict === null
  );
  const alicePlay = await pollPlay(db, alice.playerId);
  check("player sees applied scoreDelta", alicePlay.me?.submission?.scoreDelta === regular.value);

  await game.returnToBoard(db, runId);
  await expectGameError("returnToBoard twice rejected", () => game.returnToBoard(db, runId));
  check("clue marked played once", (await pollHost(db)).categories.flatMap((c) => c.clues).find((c) => c.id === regular.id)?.isPlayed === true);
  await expectGameError("replay of played clue rejected", () => game.selectClue(db, runId, regular.id));

  // ---------- wager clue: wagers are the stake ----------
  const hiddenClue = await db
    .prepare(
      `SELECT cl.id, cl.value FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = 'harry-potter' AND c.round = 'ROUND_ONE' AND cl.isWagerClue = 1 LIMIT 1`
    )
    .first<{ id: string; value: number }>();
  if (!hiddenClue) throw new Error("no wager clue found");

  check("phone: back on the board → WAITING", (await screenOf(alice.playerId)) === "WAITING");
  await game.selectClue(db, runId, hiddenClue.id);
  check("phone: wager clue → WAGER", (await screenOf(alice.playerId)) === "WAGER");
  const boardWagering = await pollBoard(db);
  check("board hides question during WAGERING", boardWagering.activeClue?.question === null);
  check("board shows wager clue flag", boardWagering.activeClue?.isWagerClue === true);
  const hostWagering = await pollHost(db);
  // The host may be playing: no answer before JUDGING, no question during WAGERING.
  check("host has no answer during WAGERING", hostWagering.activeClueFull?.answer === null, hostWagering.activeClueFull?.answer);
  check("host has no question during WAGERING", hostWagering.activeClueFull?.question === null);

  const aliceScore = await score(alice.playerId); // = regular.value
  const alicePlayWager = await pollPlay(db, alice.playerId);
  check("maxWager = max(score, 1000)", alicePlayWager.me?.maxWager === Math.max(aliceScore, 1000), alicePlayWager.me?.maxWager);
  await expectGameError("over-max wager rejected", () => game.submitWager(db, runId, alice.playerId, hiddenClue.id, Math.max(aliceScore, 1000) + 1));
  await expectGameError("negative wager rejected", () => game.submitWager(db, runId, alice.playerId, hiddenClue.id, -5));
  await game.submitWager(db, runId, alice.playerId, hiddenClue.id, 300);
  await game.submitWager(db, runId, alice.playerId, hiddenClue.id, 700); // re-wager allowed pre-reveal
  await game.submitWager(db, runId, bob.playerId, hiddenClue.id, 1000); // bob below $0 can still wager up to round max
  await game.submitWager(db, runId, cara.playerId, hiddenClue.id, 400); // cara will never answer
  await expectGameError("cannot skip a wager clue", () => game.skipClue(db, runId, alice.playerId, hiddenClue.id));

  await game.revealQuestion(db, runId);
  await expectGameError("wagering closed after reveal", () => game.submitWager(db, runId, alice.playerId, hiddenClue.id, 100));
  await game.submitAnswer(db, runId, alice.playerId, hiddenClue.id, "hiddenClue right");
  await game.submitAnswer(db, runId, bob.playerId, hiddenClue.id, "hiddenClue wrong");
  // cara wagered 400 and never answers
  await game.lockSubmissions(db, runId);

  const hiddenJudging = await pollHost(db);
  const caraRow = hiddenJudging.submissions.find((s) => s.playerId === cara.playerId);
  check("no-answer wagerer surfaces as NO_ANSWER", caraRow?.status === "NO_ANSWER" && caraRow.wager === 400, caraRow);
  const aliceBeforeRefused = await score(alice.playerId);
  await expectGameError("finalize refused while answers are unjudged", () => game.finalizeClue(db, runId));
  check(
    "refused finalize changed nothing",
    (await game.getRun(db, runId))!.phase === "JUDGING" && (await score(alice.playerId)) === aliceBeforeRefused
  );
  await game.judgeSubmission(db, runId, hiddenJudging.submissions.find((s) => s.playerId === alice.playerId)!.id, "CORRECT");
  await game.judgeSubmission(db, runId, hiddenJudging.submissions.find((s) => s.playerId === bob.playerId)!.id, "INCORRECT");
  await game.judgeSubmission(db, runId, caraRow!.id, "INCORRECT");
  await game.finalizeClue(db, runId);

  check("alice +wager 700", (await score(alice.playerId)) === aliceScore + 700, await score(alice.playerId));
  check("bob -wager 1000", (await score(bob.playerId)) === -regular.value - 1000, await score(bob.playerId));
  check("cara loses unanswered wager 400", (await score(cara.playerId)) === -400, await score(cara.playerId));
  await game.returnToBoard(db, runId);

  // ---------- atomicity: lock + finalize are single batches ----------
  const atom = await db
    .prepare(
      `SELECT cl.id, cl.value FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = 'harry-potter' AND c.round = 'ROUND_ONE' AND cl.isWagerClue = 0 ORDER BY cl.id LIMIT 1 OFFSET 1`
    )
    .first<{ id: string; value: number }>();
  if (!atom) throw new Error("no second regular clue found");
  await game.selectClue(db, runId, atom.id);
  await game.submitAnswer(db, runId, alice.playerId, atom.id, "atomic answer");
  await game.submitAnswer(db, runId, bob.playerId, atom.id, "doesn't count");
  const lockRace = await Promise.allSettled([game.lockSubmissions(db, runId), game.lockSubmissions(db, runId)]);
  check("double-lock has exactly one winner", lockRace.filter((r) => r.status === "fulfilled").length === 1, lockRace.map((r) => r.status));
  const atomSub = (await pollHost(db)).submissions.find((s) => s.playerId === alice.playerId)!;
  await game.judgeSubmission(db, runId, atomSub.id, "CORRECT");
  check("judgeRemaining NO_SCORE marks bob", (await game.judgeRemaining(db, runId, "NO_SCORE")) === 1);
  const bobBeforeAtom = await score(bob.playerId);

  // Force the batch's guard insert to fail (PlayedClue marker already present):
  // the whole finalize must roll back — no phase flip, no score, no audit delta.
  await db.prepare("INSERT INTO PlayedClue (runId, clueId, playedAt) VALUES (?, ?, ?)").bind(runId, atom.id, Date.now()).run();
  const aliceBeforeAtom = await score(alice.playerId);
  await expectGameError("finalize aborts when its guard insert conflicts", () => game.finalizeClue(db, runId));
  check("aborted finalize applied no score", (await score(alice.playerId)) === aliceBeforeAtom, await score(alice.playerId));
  check("aborted finalize left phase JUDGING", (await game.getRun(db, runId))!.phase === "JUDGING");
  const atomDelta = await db.prepare("SELECT scoreDelta FROM Submission WHERE id = ?").bind(atomSub.id).first<{ scoreDelta: number | null }>();
  check("aborted finalize wrote no scoreDelta", atomDelta?.scoreDelta === null, atomDelta);
  await db.prepare("DELETE FROM PlayedClue WHERE runId = ? AND clueId = ?").bind(runId, atom.id).run();
  await game.finalizeClue(db, runId);
  check("retried finalize applies the score", (await score(alice.playerId)) === aliceBeforeAtom + atom.value);
  check("NO_SCORE applies 0", (await score(bob.playerId)) === bobBeforeAtom, await score(bob.playerId));
  const bobAtom = await db
    .prepare("SELECT verdict, scoreDelta FROM Submission WHERE runId = ? AND clueId = ? AND playerId = ?")
    .bind(runId, atom.id, bob.playerId)
    .first<{ verdict: string; scoreDelta: number }>();
  check("NO_SCORE audit row = 0", bobAtom?.verdict === "NO_SCORE" && bobAtom.scoreDelta === 0, bobAtom);
  await game.returnToBoard(db, runId);

  // ---------- round advancement guards ----------
  await expectGameError("advance blocked with clues left", () => game.advanceRound(db, runId));
  const advanced = await game.advanceRound(db, runId, true);
  check("forced advance → ROUND_TWO", advanced === "ROUND_TWO");

  // ---------- round-two wager clues: Skip on a wager = 0; rule off = regular clue ----------
  const r2HiddenClues = (
    await db
      .prepare(
        `SELECT cl.id, cl.value FROM Clue cl JOIN Category c ON c.id = cl.categoryId
         WHERE c.quizId = 'harry-potter' AND c.round = 'ROUND_TWO' AND cl.isWagerClue = 1 ORDER BY cl.id`
      )
      .all<{ id: string; value: number }>()
  ).results;
  if (r2HiddenClues.length < 2) throw new Error("need two round-two wager clues");
  const [hiddenSkip, hiddenOff] = r2HiddenClues;

  await game.selectClue(db, runId, hiddenSkip.id);
  check("wager clue (rule on) opens in WAGERING", (await game.getRun(db, runId))!.phase === "WAGERING");
  await expectGameError("wager clue rule can't change mid-clue", () => game.setWagerClues(db, "harry-potter", false));
  await game.submitWager(db, runId, alice.playerId, hiddenSkip.id, 1500);
  await game.revealQuestion(db, runId);
  await game.submitAnswer(db, runId, alice.playerId, hiddenSkip.id, "close but no");
  await game.lockSubmissions(db, runId);
  const hiddenSkipSub = (await pollHost(db)).submissions.find((s) => s.playerId === alice.playerId)!;
  await game.judgeSubmission(db, runId, hiddenSkipSub.id, "NO_SCORE");
  const aliceBeforeHiddenSkip = await score(alice.playerId);
  await game.finalizeClue(db, runId);
  check("wager clue Skip ignores the wager (0)", (await score(alice.playerId)) === aliceBeforeHiddenSkip, await score(alice.playerId));
  await game.returnToBoard(db, runId);

  await game.setWagerClues(db, "harry-potter", false);
  const offBoard = await pollBoard(db);
  check(
    "wager clue rule off: board reports no wager clues",
    offBoard.categories.flatMap((c) => c.clues).every((c) => !c.isWagerClue)
  );
  await game.selectClue(db, runId, hiddenOff.id);
  check("wager clue rule off: clue opens straight in QUESTION", (await game.getRun(db, runId))!.phase === "QUESTION");
  check("wager clue rule off: poll says not a wager clue", (await pollPlay(db, cara.playerId)).activeClue?.isWagerClue === false);
  await expectGameError("wager clue rule off: no wagers", () => game.submitWager(db, runId, cara.playerId, hiddenOff.id, 100));
  await game.submitAnswer(db, runId, cara.playerId, hiddenOff.id, "wrong");
  await game.skipClue(db, runId, bob.playerId, hiddenOff.id); // skippable like any regular clue
  await game.lockSubmissions(db, runId);
  const caraBeforeOff = await score(cara.playerId);
  check("wager clue rule off: judgeRemaining marks cara", (await game.judgeRemaining(db, runId, "INCORRECT")) === 1);
  await game.finalizeClue(db, runId);
  check("wager clue rule off: incorrect = −face value", (await score(cara.playerId)) === caraBeforeOff - hiddenOff.value, await score(cara.playerId));
  await game.returnToBoard(db, runId);
  await game.setWagerClues(db, "harry-potter", true);

  // ---------- a second host tab re-judges while finalize is in flight ----------
  const raceClue = (await db
    .prepare(
      `SELECT cl.id, cl.value FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = 'harry-potter' AND c.round = 'ROUND_TWO' AND cl.isWagerClue = 0 ORDER BY cl.id LIMIT 1`
    )
    .first<{ id: string; value: number }>())!;
  await game.selectClue(db, runId, raceClue.id);
  await game.submitAnswer(db, runId, alice.playerId, raceClue.id, "first");
  await game.submitAnswer(db, runId, cara.playerId, raceClue.id, "second");
  await game.lockSubmissions(db, runId);
  const raceSubs = (await pollHost(db)).submissions;
  const raceAlice = raceSubs.find((s) => s.playerId === alice.playerId)!;
  const raceCara = raceSubs.find((s) => s.playerId === cara.playerId)!;
  await game.judgeSubmission(db, runId, raceAlice.id, "CORRECT");
  await game.judgeSubmission(db, runId, raceCara.id, "NO_SCORE");
  const raceBefore = { alice: await score(alice.playerId), cara: await score(cara.playerId) };
  let injected = false;
  // Lands the other tab's calls right before finalize's write batch — after its reads.
  const racingDb = new Proxy(db, {
    get(target, prop) {
      if (prop === "batch") {
        return async (stmts: D1PreparedStatement[]) => {
          if (!injected) {
            injected = true;
            await game.judgeSubmission(target, runId, raceAlice.id, "INCORRECT");
            await game.judgeSubmission(target, runId, raceCara.id, "INCORRECT");
          }
          return target.batch(stmts);
        };
      }
      const v = Reflect.get(target, prop);
      return typeof v === "function" ? v.bind(target) : v;
    },
  }) as D1Database;
  await game.finalizeClue(racingDb, runId);
  check("race was injected", injected);
  check(
    "scores follow the verdicts at commit time",
    (await score(alice.playerId)) === raceBefore.alice - raceClue.value &&
      (await score(cara.playerId)) === raceBefore.cara - raceClue.value,
    { alice: (await score(alice.playerId)) - raceBefore.alice, cara: (await score(cara.playerId)) - raceBefore.cara }
  );
  const raceRows = (await pollBoard(db)).results ?? [];
  check(
    "verdict and applied delta never disagree",
    raceRows.length === 2 && raceRows.every((r) => r.verdict === "INCORRECT" && r.scoreDelta === -raceClue.value),
    raceRows
  );
  await game.returnToBoard(db, runId);
  await game.advanceRound(db, runId, true);
  check("now FINAL_ROUND", (await game.getRun(db, runId))!.activeRound === "FINAL_ROUND");

  // ---------- final round ----------
  await game.startFinalRound(db, runId);
  const finalPlay = await pollPlay(db, alice.playerId);
  check("final round maxWager = max(0, score)", finalPlay.me?.maxWager === Math.max(0, await score(alice.playerId)), finalPlay.me?.maxWager);
  const bobFinal = await pollPlay(db, bob.playerId);
  check("negative player final round maxWager = 0", bobFinal.me?.maxWager === 0, bobFinal.me?.maxWager);
  const finalClueId = (await game.getRun(db, runId))!.activeClueId!;
  await game.submitWager(db, runId, alice.playerId, finalClueId, 500);
  await game.submitWager(db, runId, bob.playerId, finalClueId, 0);
  await game.revealQuestion(db, runId);
  await game.submitAnswer(db, runId, alice.playerId, finalClueId, "finalClue right");
  await game.submitAnswer(db, runId, bob.playerId, finalClueId, "finalClue wrong");
  await game.lockSubmissions(db, runId);
  const finalHost = await pollHost(db);
  await game.judgeSubmission(db, runId, finalHost.submissions.find((s) => s.playerId === alice.playerId)!.id, "CORRECT");
  await game.judgeSubmission(db, runId, finalHost.submissions.find((s) => s.playerId === bob.playerId)!.id, "INCORRECT");
  const aliceBefore = await score(alice.playerId);
  await game.finalizeClue(db, runId);
  check("final round correct +wager", (await score(alice.playerId)) === aliceBefore + 500);
  check("final round wrong -0 (wagered 0)", (await score(bob.playerId)) === -regular.value - 1000, await score(bob.playerId));
  const finalResult = await pollBoard(db);
  check("final round goes through RESULT with answer revealed", finalResult.run?.phase === "RESULT" && !!finalResult.revealAnswer);
  await game.returnToBoard(db, runId);
  await expectGameError("played final round cannot restart", () => game.startFinalRound(db, runId));

  const audit = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM Submission WHERE runId = ?1 AND scoreDelta IS NOT NULL AND NOT (
            (status = 'SKIPPED' AND scoreDelta = 0) OR (verdict = 'NO_SCORE' AND scoreDelta = 0)
            OR (verdict = 'CORRECT' AND scoreDelta >= 0) OR (verdict = 'INCORRECT' AND scoreDelta <= 0))) AS mismatched,
         (SELECT COUNT(*) FROM Submission WHERE runId = ?1 AND status != 'SKIPPED' AND verdict IS NULL) AS unjudged,
         (SELECT SUM(score) FROM Player WHERE runId = ?1) AS scores,
         (SELECT SUM(scoreDelta) FROM Submission WHERE runId = ?1) AS deltas`
    )
    .bind(runId)
    .first<{ mismatched: number; unjudged: number; scores: number; deltas: number }>();
  check("audit: every applied delta matches its verdict", audit?.mismatched === 0, audit);
  check("audit: no finalized clue left an answer unjudged", audit?.unjudged === 0, audit);
  check("audit: scores equal the sum of the audit trail", audit?.scores === audit?.deltas, audit);

  await game.endGame(db, runId);
  const done = await game.getRun(db, runId);
  check("endGame → COMPLETED + GAME_OVER + endedAt", done!.status === "COMPLETED" && done!.activeRound === "GAME_OVER" && !!done!.endedAt);
  check("phone: game over → GAME_OVER", (await screenOf(alice.playerId)) === "GAME_OVER");
  check("screens still follow the finished run", (await game.getFollowedRunId(db)) === runId);
  const overBoard = await pollBoard(db);
  check("board shows completed run", overBoard.run?.status === "COMPLETED");
  await expectGameError("actions on completed run rejected", () => game.selectClue(db, runId, hiddenClue.id));
  await expectGameError("cannot join a completed run", () => game.joinRun(db, "Late"));

  // ---------- scores are saved per run / replays ----------
  const run2 = await game.startRun(db, "harry-potter", "replay");
  check("phone: a new game started → NEW_RUN", (await screenOf(alice.playerId)) === "NEW_RUN");
  check("same quiz replays in a fresh run", run2 !== runId);
  const alice2 = await game.joinRun(db, "Alice");
  check("fresh run = fresh player + score 0", alice2.playerId !== alice.playerId && (await score(alice2.playerId)) === 0);
  await game.selectClue(db, run2, regular.id); // played in run 1, fresh here
  check("played-set is per run", (await game.getRun(db, run2))!.activeClueId === regular.id);
  const hostLobbyCheck = await pollHost(db);
  check("old run scores preserved", (await score(alice.playerId)) === aliceBefore + 500);
  check("host poll has no lobby mid-game", hostLobbyCheck.lobby === null);

  // ---------- one live game at a time ----------
  const runCount = async () => (await db.prepare("SELECT COUNT(*) AS n FROM GameRun").first<{ n: number }>())!.n;
  const runsBefore = await runCount();
  await expectGameError("second host cannot start while a game is live", () => game.startRun(db, "kollywood"));
  check("blocked start leaves no orphan run", (await runCount()) === runsBefore, await runCount());
  check("blocked start did not steal the screens", (await game.getFollowedRunId(db)) === run2);

  // finished games stay in the lobby history with their scores
  await game.endGame(db, run2);
  const lobbyHost = await pollHost(db);
  check("lobby appears when game over", lobbyHost.lobby !== null);
  const pastLabels = lobbyHost.lobby!.pastRuns.map((r) => r.run.label);
  check("past runs listed", pastLabels.includes("test night") && pastLabels.includes("replay"), pastLabels);
  const firstNight = lobbyHost.lobby!.pastRuns.find((r) => r.run.label === "test night")!;
  check("past run scores intact", firstNight.players.find((p) => p.name === "Alice")?.score === aliceBefore + 500);

  // A finished game on screen does NOT block the next one.
  const run3 = await game.startRun(db, "bollywood", "guard test A");
  check("start allowed once the previous game ended", (await game.getFollowedRunId(db)) === run3);
  await game.exitToLobby(db);
  const run4 = await game.startRun(db, "kollywood", "guard test B"); // run3 ACTIVE but off-screen — allowed
  check("start allowed when live run is off screen", (await game.getFollowedRunId(db)) === run4);
  await expectGameError("resume of another run blocked while a game is live", () => game.resumeRun(db, run3));
  await game.resumeRun(db, run4); // resuming the on-screen run itself is a no-op, not an error
  check("self-resume keeps the screens", (await game.getFollowedRunId(db)) === run4);
  await game.endGame(db, run4);
  await game.resumeRun(db, run3); // finished game on screen → resume allowed
  check("resume allowed once the live game ended", (await game.getFollowedRunId(db)) === run3);
  await game.endGame(db, run3);

  // Two hosts racing "Start game" on an empty lobby: exactly one wins, no orphans.
  await game.exitToLobby(db);
  const preRace = await runCount();
  const raceStart = await Promise.allSettled([game.startRun(db, "harry-potter"), game.startRun(db, "bollywood")]);
  const raceWins = raceStart.filter((r) => r.status === "fulfilled");
  check("concurrent double-start has exactly one winner", raceWins.length === 1, raceStart.map((r) => r.status));
  check("double-start creates exactly one run", (await runCount()) === preRace + 1, (await runCount()) - preRace);
  const raceWinner = (raceWins[0] as PromiseFulfilledResult<number>).value;
  check("winner owns the screens", (await game.getFollowedRunId(db)) === raceWinner);
  await game.endGame(db, raceWinner);

  // ---------- the phase machine: every action refused from every phase it doesn't start in ----------
  const walkRun = await game.startRun(db, "bollywood", "phase walk");
  const walkClue = (await db
    .prepare(
      `SELECT cl.id FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = 'bollywood' AND c.round = 'ROUND_ONE' AND cl.isWagerClue = 0 ORDER BY cl.id LIMIT 1`
    )
    .first<{ id: string }>())!;
  const callAction: Record<PhaseAction, () => Promise<unknown>> = {
    selectClue: () => game.selectClue(db, walkRun, walkClue.id),
    startFinalRound: () => game.startFinalRound(db, walkRun),
    revealQuestion: () => game.revealQuestion(db, walkRun),
    lockSubmissions: () => game.lockSubmissions(db, walkRun),
    finalizeClue: () => game.finalizeClue(db, walkRun),
    returnToBoard: () => game.returnToBoard(db, walkRun),
    advanceRound: () => game.advanceRound(db, walkRun, true),
  };
  for (const action of Object.keys(PHASE_EDGES) as PhaseAction[]) {
    const problems: unknown[] = [];
    for (const phase of PHASES.filter((p) => p !== PHASE_EDGES[action].from)) {
      // Put the run in `phase` directly (the round matters only for the final round's own check).
      const round = action === "startFinalRound" ? "FINAL_ROUND" : "ROUND_ONE";
      await db
        .prepare("UPDATE GameRun SET phase = ?, activeRound = ?, activeClueId = ? WHERE id = ?")
        .bind(phase, round, phase === "BOARD" ? null : walkClue.id, walkRun)
        .run();
      try {
        await callAction[action]();
        problems.push({ phase, error: "accepted" });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!(err instanceof GameError) || msg !== phaseRefusal(action, phase)) problems.push({ phase, msg });
      }
      const after = await game.getRun(db, walkRun);
      if (after?.phase !== phase || after.activeRound !== round) problems.push({ phase, changedTo: after?.phase });
    }
    check(`phase machine: ${action} refused (with its reason) outside ${PHASE_EDGES[action].from}`, problems.length === 0, problems);
  }
  await db.prepare("UPDATE GameRun SET phase = 'BOARD', activeRound = 'ROUND_ONE', activeClueId = NULL WHERE id = ?").bind(walkRun).run();
  await game.endGame(db, walkRun);

  // ---------- the quiz machine ----------
  await db
    .prepare(
      `INSERT INTO Quiz (id, title, status, theme, rules, genPrompt, createdAt, updatedAt)
       VALUES ('lifecycle-test', 'Lifecycle', 'GENERATING', '{}', '{}', 'p', 0, 0)`
    )
    .run();
  const quizStatus = async () =>
    (await db.prepare("SELECT status FROM Quiz WHERE id = 'lifecycle-test'").first<{ status: string }>())?.status;
  await expectGameError("quiz: can't archive while generating", () => moveQuiz(db, "lifecycle-test", "archive"));
  await expectGameError("quiz: can't publish while generating", () => moveQuiz(db, "lifecycle-test", "publish"));
  await expectGameError("quiz: can't start a second generation", () => moveQuiz(db, "lifecycle-test", "regenerate"));
  await moveQuiz(db, "lifecycle-test", "generationEnded");
  check("quiz: generation ends in DRAFT", (await quizStatus()) === "DRAFT");
  await expectGameError("quiz: generationEnded only from GENERATING", () => moveQuiz(db, "lifecycle-test", "generationEnded"));
  await moveQuiz(db, "lifecycle-test", "publish");
  await moveQuiz(db, "lifecycle-test", "archive");
  check("quiz: DRAFT → PUBLISHED → ARCHIVED", (await quizStatus()) === "ARCHIVED");
  await expectGameError("quiz: can't archive twice", () => moveQuiz(db, "lifecycle-test", "archive"));
  const regen = await Promise.allSettled([moveQuiz(db, "lifecycle-test", "regenerate"), moveQuiz(db, "lifecycle-test", "regenerate")]);
  check("quiz: a double-clicked regenerate starts once", regen.filter((r) => r.status === "fulfilled").length === 1, regen.map((r) => r.status));
  await db.prepare("DELETE FROM Quiz WHERE id = 'lifecycle-test'").run();

  // ---------- a paused game mid-clue blocks the wager-clue rule ----------
  await game.exitToLobby(db);
  const pausedRun = await game.startRun(db, "kollywood", "paused mid-clue");
  const pat = await game.joinRun(db, "Pat");
  const kHidden = (await db
    .prepare(
      `SELECT cl.id FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = 'kollywood' AND c.round = 'ROUND_ONE' AND cl.isWagerClue = 1 LIMIT 1`
    )
    .first<{ id: string }>())!;
  await game.selectClue(db, pausedRun, kHidden.id);
  await game.submitWager(db, pausedRun, pat.playerId, kHidden.id, 5);
  await game.revealQuestion(db, pausedRun);
  await game.submitAnswer(db, pausedRun, pat.playerId, kHidden.id, "nope");
  await game.lockSubmissions(db, pausedRun);
  await game.judgeSubmission(db, pausedRun, (await pollHost(db)).submissions[0].id, "INCORRECT");
  await game.exitToLobby(db);
  const otherRun = await game.startRun(db, "kollywood", "other night");
  await expectGameError("rule toggle refused while a paused game has a clue in flight", () =>
    game.setWagerClues(db, "kollywood", false)
  );
  await game.endGame(db, otherRun);
  await game.resumeRun(db, pausedRun);
  await game.finalizeClue(db, pausedRun);
  check(
    "paused wager clue still scores its wager",
    (await db.prepare("SELECT score FROM Player WHERE id = ?").bind(pat.playerId).first<{ score: number }>())?.score === -5
  );
  await game.endGame(db, pausedRun);

  // ---------- re-publishing a quiz that has recorded games ----------
  // The studio pushes exportQuizSql to remote D1; GameRun rows reference the
  // quiz, so the export must update it in place rather than delete it.
  const clueCount = async () =>
    (await db
      .prepare("SELECT COUNT(*) AS n FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE c.quizId = 'harry-potter'")
      .first<{ n: number }>())!.n;
  const cluesBefore = await clueCount();
  const hpRuns = async () => (await db.prepare("SELECT COUNT(*) AS n FROM GameRun WHERE quizId = 'harry-potter'").first<{ n: number }>())!.n;
  const runsBeforePublish = await hpRuns();
  check("harry-potter has recorded games", runsBeforePublish > 0);
  let republishError: unknown = null;
  try {
    await db.exec(await exportQuizSql(db, "harry-potter"));
  } catch (err) {
    republishError = err instanceof Error ? err.message : err;
  }
  check("re-publishing a played quiz succeeds", republishError === null, republishError);
  check("re-publish keeps every clue", (await clueCount()) === cluesBefore, await clueCount());
  check("re-publish keeps game history", (await hpRuns()) === runsBeforePublish);

  await game.exitToLobby(db);
  check("exitToLobby detaches", (await game.getFollowedRunId(db)) === null);
  check("board idles with no run", (await pollBoard(db)).run === null);

  // ---------- auth: signed sessions ----------
  const key = await auth.getSigningKey(db);
  check("signing key is generated once and stable", key.length === 64 && (await auth.getSigningKey(db)) === key);
  for (const role of ["player", "screen"] as const) {
    check(`${role} token verifies as ${role}`, (await verifyToken(key, await issueToken(key, role)))?.role === role);
  }
  const hostToken = await issueToken(key, "host", "Boss@Example.com");
  const hostSession = await verifyToken(key, hostToken);
  check("host token carries the (lowercased) email", hostSession?.role === "host" && hostSession.email === "boss@example.com", hostSession);
  const [, issued, , hostSig] = hostToken.split(".");
  check("swapping the email in a host token is rejected", (await verifyToken(key, `host.${issued}.${base64urlEncodeText("mallory@example.com")}.${hostSig}`)) === null);
  const playerSig = (await issueToken(key, "player")).split(".")[2];
  check("role swap rejected", (await verifyToken(key, `screen.${issued}.${playerSig}`)) === null);
  check("tampered signature rejected", (await verifyToken(key, `${hostToken.slice(0, -2)}xx`)) === null);
  check("garbage rejected", (await verifyToken(key, "host")) === null && (await verifyToken(key, undefined)) === null);
  check("host token without email rejected", (await verifyToken(key, `host.${issued}.${hostSig}`)) === null);
  const ninetyOneDays = Date.now() - 91 * 24 * 3600 * 1000;
  check("expired token rejected", (await verifyToken(key, await issueToken(key, "player", null, ninetyOneDays))) === null);

  // ---------- auth: host list ----------
  check("super admin (ADMIN_EMAIL) is a host", (await auth.resolveRole(db, hostToken)) === "host");
  check("second ADMIN_EMAIL entry is a host too", await auth.isHost(db, "second-admin@example.com"));
  const guestToken = await issueToken(key, "host", "guest@example.com");
  check("validly signed but unlisted email is not a host", (await auth.resolveRole(db, guestToken)) === null);
  await auth.addHost(db, " Guest@Example.com ", "boss@example.com");
  check("added host can sign in", (await auth.resolveRole(db, guestToken)) === "host");
  check("host list stores lowercase email + who added it", JSON.stringify((await auth.listHosts(db)).map((h) => [h.email, h.addedBy])) === JSON.stringify([["guest@example.com", "boss@example.com"]]));
  await auth.addHost(db, "guest@example.com", "boss@example.com");
  check("adding twice is harmless", (await auth.listHosts(db)).length === 1);
  await expectGameError("bad email rejected", () => auth.addHost(db, "not-an-email", "boss@example.com"));
  await expectGameError("can't add a super admin to the list", () => auth.addHost(db, "boss@example.com", "boss@example.com"));
  await expectGameError("can't remove a super admin", () => auth.removeHost(db, "BOSS@example.com"));
  await auth.removeHost(db, "guest@example.com");
  check("removing a host revokes their existing cookie", (await auth.resolveRole(db, guestToken)) === null);
  check("…but not the super admin's", (await auth.resolveRole(db, hostToken)) === "host");

  const playerToken = await issueToken(key, "player");
  const newKey = await auth.rotateSigningKey(db);
  check("sign-out-all invalidates every token", newKey !== key && (await verifyToken(newKey, playerToken)) === null);
  check("old cookie fails through resolveRole too", (await auth.resolveRole(db, playerToken)) === null && (await auth.resolveRole(db, hostToken)) === null);

  // ---------- auth: which player a browser is ----------
  const nonceA = "0123456789abcdef0123456789abcdef";
  const meToken = await issuePlayerToken(newKey, 12, 34, nonceA);
  check("player cookie names its run, player and device", JSON.stringify(await verifyPlayerToken(newKey, meToken)) === `{"runId":12,"playerId":34,"nonce":"${nonceA}"}`);
  const meSig = meToken.split(".")[4];
  check("swapping the playerId in a player cookie is rejected", (await verifyPlayerToken(newKey, `pl.12.35.${nonceA}.${meSig}`)) === null);
  check("swapping the device nonce is rejected", (await verifyPlayerToken(newKey, `pl.12.34.${"f".repeat(32)}.${meSig}`)) === null);
  check("non-canonical numbers rejected", (await verifyPlayerToken(newKey, `pl.1.2e1.${nonceA}.${meSig}`)) === null);
  check("a role cookie is never a player cookie", (await verifyPlayerToken(newKey, await issueToken(newKey, "player"))) === null);
  check("a player cookie is never a role cookie", (await verifyToken(newKey, meToken)) === null);
  check("resolvePlayer: an unknown player is not 'replaced' (the poll reports it gone)", (await auth.resolvePlayer(db, meToken))?.replaced === false);
  check("resolvePlayer rejects an old key's cookie", (await auth.resolvePlayer(db, await issuePlayerToken(key, 12, 34, nonceA))) === null);

  // ---------- one device per player ----------
  const deviceRun = await game.startRun(db, "harry-potter", "device test");
  const firstPhone = await game.joinRun(db, "Dana");
  const firstCookie = await issuePlayerToken(newKey, firstPhone.runId, firstPhone.playerId, firstPhone.deviceNonce);
  check("a fresh join is this device's player", (await auth.resolvePlayer(db, firstCookie))?.replaced === false);
  const secondPhone = await game.joinRun(db, "  Dana ");
  const secondCookie = await issuePlayerToken(newKey, secondPhone.runId, secondPhone.playerId, secondPhone.deviceNonce);
  check("rejoining by name keeps the same player", secondPhone.playerId === firstPhone.playerId && secondPhone.deviceNonce !== firstPhone.deviceNonce);
  check("…and moves it to the new phone", (await auth.resolvePlayer(db, secondCookie))?.replaced === false);
  check("…signing the old phone out", (await auth.resolvePlayer(db, firstCookie))?.replaced === true);
  const elsewhere = await pollPlay(db, null, { playingElsewhere: true });
  check("the old phone's poll carries nothing of the player", elsewhere.me === null && elsewhere.playingElsewhere === true);
  check("…and shows the name screen", playScreen({ hydrated: true, storedPlayerId: firstPhone.playerId, payload: elsewhere, loading: false }) === "JOIN");
  check("an ordinary poll is not 'elsewhere'", (await pollPlay(db, secondPhone.playerId)).playingElsewhere === false);
  await game.endGame(db, deviceRun);
  await game.exitToLobby(db);

  // ---------- one winner per clue (rules.firstCorrectWins, on by default) ----------
  const winRun = await game.startRun(db, "harry-potter", "one winner");
  const ann = await game.joinRun(db, "Ann");
  const ben = await game.joinRun(db, "Ben");
  const cy = await game.joinRun(db, "Cy");
  const r1Clue = async (hiddenClue: boolean, skip = 0) =>
    (await db
      .prepare(
        `SELECT cl.id, cl.value FROM Clue cl JOIN Category c ON c.id = cl.categoryId
         WHERE c.quizId = 'harry-potter' AND c.round = 'ROUND_ONE' AND cl.isWagerClue = ?1 ORDER BY cl.id LIMIT 1 OFFSET ?2`
      )
      .bind(hiddenClue ? 1 : 0, skip)
      .first<{ id: string; value: number }>())!;
  const subOf = async (playerId: number) => (await pollHost(db)).submissions.find((s) => s.playerId === playerId)!;
  check("harry-potter plays one winner per clue by default", resolveRules((await db.prepare("SELECT rules FROM Quiz WHERE id = 'harry-potter'").first<{ rules: string }>())!.rules).firstCorrectWins);

  const w1 = await r1Clue(false, 0);
  await game.selectClue(db, winRun, w1.id);
  await game.submitAnswer(db, winRun, ann.playerId, w1.id, "first, wrong");
  await game.submitAnswer(db, winRun, ben.playerId, w1.id, "second, right");
  await game.submitAnswer(db, winRun, cy.playerId, w1.id, "third, right too");
  // Submission times can share a millisecond; spread them so the order is the one asserted.
  for (const [pid, at] of [[ann.playerId, 1_000], [ben.playerId, 2_000], [cy.playerId, 3_000]]) {
    await db.prepare("UPDATE Submission SET submittedAt = ? WHERE runId = ? AND clueId = ? AND playerId = ?").bind(at, winRun, w1.id, pid).run();
  }
  await expectGameError("one-winner toggle refused mid-clue", () => game.setFirstCorrectWins(db, "harry-potter", false));
  await game.lockSubmissions(db, winRun);
  await game.judgeSubmission(db, winRun, (await subOf(ben.playerId)).id, "CORRECT");
  await game.judgeSubmission(db, winRun, (await subOf(cy.playerId)).id, "CORRECT");
  check("host sees the slower right answer beaten", (await subOf(cy.playerId)).beatenBy === "Ben", await subOf(cy.playerId));
  check("…and the faster one not", (await subOf(ben.playerId)).beatenBy === null);
  // The host changes a mark: Ann (earliest) now Correct takes the clue, then back to Incorrect.
  await game.judgeSubmission(db, winRun, (await subOf(ann.playerId)).id, "CORRECT");
  check("a re-mark moves the win to the earliest right answer", (await subOf(ben.playerId)).beatenBy === "Ann" && (await subOf(cy.playerId)).beatenBy === "Ann");
  await game.judgeSubmission(db, winRun, (await subOf(ann.playerId)).id, "INCORRECT");
  check("phones learn nothing of it during JUDGING", (await pollPlay(db, cy.playerId)).me?.submission?.beatenBy === null);
  await game.finalizeClue(db, winRun);
  check("earliest right answer wins the value", (await score(ben.playerId)) === w1.value, await score(ben.playerId));
  check("a later right answer scores 0", (await score(cy.playerId)) === 0, await score(cy.playerId));
  check("a wrong answer still loses the value", (await score(ann.playerId)) === -w1.value, await score(ann.playerId));
  const w1Board = await pollBoard(db);
  const cyRow = w1Board.results?.find((r) => r.playerId === cy.playerId);
  check("TV reveal: Cy right, $0, Ben was faster", cyRow?.verdict === "CORRECT" && cyRow.scoreDelta === 0 && cyRow.beatenBy === "Ben", cyRow);
  const cyPhone = (await pollPlay(db, cy.playerId)).me?.submission;
  check("Cy's phone: right, but Ben was faster, $0", cyPhone?.verdict === "CORRECT" && cyPhone.beatenBy === "Ben" && cyPhone.scoreDelta === 0, cyPhone);
  check("Ben's phone: a plain win", (await pollPlay(db, ben.playerId)).me?.submission?.beatenBy === null);
  check("the host's reveal agrees", (await pollHost(db)).results?.find((r) => r.playerId === cy.playerId)?.beatenBy === "Ben");
  await game.returnToBoard(db, winRun);

  // A tie on the clock: the earlier row (lower id) wins, as the host's table orders them.
  const w2 = await r1Clue(false, 1);
  await game.selectClue(db, winRun, w2.id);
  await game.submitAnswer(db, winRun, cy.playerId, w2.id, "tie, first row");
  await game.submitAnswer(db, winRun, ben.playerId, w2.id, "tie, second row");
  await db.prepare("UPDATE Submission SET submittedAt = 5000 WHERE runId = ? AND clueId = ?").bind(winRun, w2.id).run();
  await game.lockSubmissions(db, winRun);
  await game.judgeSubmission(db, winRun, (await subOf(ben.playerId)).id, "CORRECT");
  await game.judgeSubmission(db, winRun, (await subOf(cy.playerId)).id, "CORRECT");
  await game.judgeRemaining(db, winRun, "NO_SCORE");
  await game.finalizeClue(db, winRun);
  check("tie: the earlier row wins", (await score(cy.playerId)) === w2.value && (await score(ben.playerId)) === w1.value, [await score(cy.playerId), await score(ben.playerId)]);
  await game.returnToBoard(db, winRun);

  // A wager clue: the earliest right answer wins its wager, a later right one scores 0.
  const wHidden = await r1Clue(true);
  await game.selectClue(db, winRun, wHidden.id);
  await game.submitWager(db, winRun, ann.playerId, wHidden.id, 300);
  await game.submitWager(db, winRun, ben.playerId, wHidden.id, 500);
  await game.revealQuestion(db, winRun);
  await game.submitAnswer(db, winRun, ben.playerId, wHidden.id, "hiddenClue first");
  await game.submitAnswer(db, winRun, ann.playerId, wHidden.id, "hiddenClue second");
  await db.prepare("UPDATE Submission SET submittedAt = CASE playerId WHEN ? THEN 7000 ELSE 8000 END WHERE runId = ? AND clueId = ?").bind(ben.playerId, winRun, wHidden.id).run();
  await game.lockSubmissions(db, winRun);
  const [annBefore, benBefore] = [await score(ann.playerId), await score(ben.playerId)];
  await game.judgeSubmission(db, winRun, (await subOf(ann.playerId)).id, "CORRECT");
  await game.judgeSubmission(db, winRun, (await subOf(ben.playerId)).id, "CORRECT");
  await game.judgeRemaining(db, winRun, "NO_SCORE");
  await game.finalizeClue(db, winRun);
  check("wager clue: the first right answer wins its wager", (await score(ben.playerId)) === benBefore + 500);
  check("wager clue: a later right answer scores 0", (await score(ann.playerId)) === annBefore);
  await game.returnToBoard(db, winRun);

  // Rule off: every right answer scores, nobody is "beaten".
  await game.setFirstCorrectWins(db, "harry-potter", false);
  const w3 = await r1Clue(false, 2);
  await game.selectClue(db, winRun, w3.id);
  await game.submitAnswer(db, winRun, ann.playerId, w3.id, "right");
  await game.submitAnswer(db, winRun, ben.playerId, w3.id, "right too");
  await game.lockSubmissions(db, winRun);
  const [annB, benB] = [await score(ann.playerId), await score(ben.playerId)];
  await game.judgeSubmission(db, winRun, (await subOf(ann.playerId)).id, "CORRECT");
  await game.judgeSubmission(db, winRun, (await subOf(ben.playerId)).id, "CORRECT");
  check("rule off: nobody beaten", (await pollHost(db)).submissions.every((s) => s.beatenBy === null));
  await game.judgeRemaining(db, winRun, "NO_SCORE");
  await game.finalizeClue(db, winRun);
  check("rule off: every right answer scores", (await score(ann.playerId)) === annB + w3.value && (await score(ben.playerId)) === benB + w3.value);
  await game.returnToBoard(db, winRun);
  await game.setFirstCorrectWins(db, "harry-potter", true);

  // The final round is exempt: everyone right wins their wager.
  await game.advanceRound(db, winRun, true);
  await game.advanceRound(db, winRun, true);
  await game.startFinalRound(db, winRun);
  const finalId = (await game.getRun(db, winRun))!.activeClueId!;
  await game.submitWager(db, winRun, cy.playerId, finalId, 100);
  await game.submitWager(db, winRun, ben.playerId, finalId, 100);
  await game.revealQuestion(db, winRun);
  await game.submitAnswer(db, winRun, cy.playerId, finalId, "right");
  await game.submitAnswer(db, winRun, ben.playerId, finalId, "right");
  await game.lockSubmissions(db, winRun);
  const [cyF, benF] = [await score(cy.playerId), await score(ben.playerId)];
  await game.judgeSubmission(db, winRun, (await subOf(cy.playerId)).id, "CORRECT");
  await game.judgeSubmission(db, winRun, (await subOf(ben.playerId)).id, "CORRECT");
  await game.judgeRemaining(db, winRun, "NO_SCORE");
  check("final round: nobody beaten", (await pollHost(db)).submissions.every((s) => s.beatenBy === null));
  await game.finalizeClue(db, winRun);
  check("final round: everyone right wins their wager", (await score(cy.playerId)) === cyF + 100 && (await score(ben.playerId)) === benF + 100);
  const winAudit = await db
    .prepare("SELECT (SELECT SUM(score) FROM Player WHERE runId = ?1) AS scores, (SELECT SUM(scoreDelta) FROM Submission WHERE runId = ?1) AS deltas")
    .bind(winRun)
    .first<{ scores: number; deltas: number }>();
  check("one winner: scores equal the audit trail", winAudit?.scores === winAudit?.deltas, winAudit);
  await game.endGame(db, winRun);

  // ---------- fixing a verdict on the result screen ----------
  const fixRun = await game.startRun(db, "harry-potter", "fix a verdict");
  const [fay, gus, hal] = [await game.joinRun(db, "Fay"), await game.joinRun(db, "Gus"), await game.joinRun(db, "Hal")];
  const fixScores = async () => [await score(fay.playerId), await score(gus.playerId), await score(hal.playerId)];
  const same = (a: number[], b: number[]) => a.every((n, i) => n === b[i]);
  const f1 = await r1Clue(false, 0);
  await game.selectClue(db, fixRun, f1.id);
  await game.submitAnswer(db, fixRun, fay.playerId, f1.id, "first");
  await game.submitAnswer(db, fixRun, gus.playerId, f1.id, "second");
  await game.skipClue(db, fixRun, hal.playerId, f1.id);
  await db.prepare("UPDATE Submission SET submittedAt = CASE playerId WHEN ? THEN 1000 ELSE 2000 END WHERE runId = ?").bind(fay.playerId, fixRun).run();
  await game.lockSubmissions(db, fixRun);
  const [fayS, gusS, halS] = [await subOf(fay.playerId), await subOf(gus.playerId), await subOf(hal.playerId)];
  await game.judgeSubmission(db, fixRun, fayS.id, "INCORRECT");
  await game.judgeSubmission(db, fixRun, gusS.id, "CORRECT");
  await expectGameError("fix refused while still judging", () => game.fixVerdict(db, fixRun, fayS.id, "CORRECT"));
  check("…and applied nothing", same(await fixScores(), [0, 0, 0]), await fixScores());
  await game.finalizeClue(db, fixRun);
  const V = f1.value;
  check("before the fix: Fay −, Gus +", same(await fixScores(), [-V, V, 0]), await fixScores());
  await game.adjustScore(db, fixRun, gus.playerId, 50);
  await game.fixVerdict(db, fixRun, fayS.id, "CORRECT");
  check("fix: the earliest right answer takes the clue, the later one drops to $0, adjustments kept", same(await fixScores(), [V, 50, 0]), await fixScores());
  check("fix: the reveal follows", (await subOf(gus.playerId)).beatenBy === "Fay" && (await subOf(gus.playerId)).scoreDelta === 0);
  check("fix: Fay's phone shows Correct", (await pollPlay(db, fay.playerId)).me?.submission?.verdict === "CORRECT");
  await game.fixVerdict(db, fixRun, fayS.id, "CORRECT");
  check("fixing to the same verdict changes nothing", same(await fixScores(), [V, 50, 0]), await fixScores());
  await Promise.all([game.fixVerdict(db, fixRun, fayS.id, "NO_SCORE"), game.fixVerdict(db, fixRun, gusS.id, "INCORRECT")]);
  check("two hosts fixing at once both land, scored once", same(await fixScores(), [0, 50 - V, 0]), await fixScores());
  await expectGameError("a player's skip can't be fixed", () => game.fixVerdict(db, fixRun, halS.id, "CORRECT"));
  await expectGameError("CLEAR isn't a fix", () => game.fixVerdict(db, fixRun, fayS.id, "CLEAR" as never));
  check("refused fixes changed nothing", same(await fixScores(), [0, 50 - V, 0]), await fixScores());
  await game.returnToBoard(db, fixRun);
  await expectGameError("fix refused once back on the board", () => game.fixVerdict(db, fixRun, fayS.id, "CORRECT"));

  // A wager clue re-scores by wager; an answer from an earlier clue is out of reach.
  const f2 = await r1Clue(true);
  await game.selectClue(db, fixRun, f2.id);
  await game.submitWager(db, fixRun, fay.playerId, f2.id, 300);
  await game.revealQuestion(db, fixRun);
  await game.submitAnswer(db, fixRun, fay.playerId, f2.id, "wagered");
  await game.lockSubmissions(db, fixRun);
  await game.judgeRemaining(db, fixRun, "INCORRECT");
  await game.finalizeClue(db, fixRun);
  const fayLost = await score(fay.playerId);
  await game.fixVerdict(db, fixRun, (await subOf(fay.playerId)).id, "CORRECT");
  check("fix on a wager clue: −wager becomes +wager", fayLost === -300 && (await score(fay.playerId)) === 300, fayLost);
  await expectGameError("an earlier clue's answer can't be fixed", () => game.fixVerdict(db, fixRun, gusS.id, "CORRECT"));
  check("…and nothing moved", same(await fixScores(), [300, 50 - V, 0]), await fixScores());
  await game.returnToBoard(db, fixRun);

  // The final round pays everyone who is right, after a fix too.
  await game.adjustScore(db, fixRun, gus.playerId, 2000);
  await game.advanceRound(db, fixRun, true);
  await game.advanceRound(db, fixRun, true);
  await game.startFinalRound(db, fixRun);
  const f3 = (await game.getRun(db, fixRun))!.activeClueId!;
  await game.submitWager(db, fixRun, fay.playerId, f3, 100);
  await game.submitWager(db, fixRun, gus.playerId, f3, 200);
  await game.revealQuestion(db, fixRun);
  await game.submitAnswer(db, fixRun, fay.playerId, f3, "right");
  await game.submitAnswer(db, fixRun, gus.playerId, f3, "right too");
  await game.lockSubmissions(db, fixRun);
  await game.judgeSubmission(db, fixRun, (await subOf(fay.playerId)).id, "CORRECT");
  await game.judgeRemaining(db, fixRun, "INCORRECT");
  const beforeFinal = await fixScores();
  await game.finalizeClue(db, fixRun);
  await game.fixVerdict(db, fixRun, (await subOf(gus.playerId)).id, "CORRECT");
  check("final round fix: both win their wagers", same(await fixScores(), [beforeFinal[0] + 100, beforeFinal[1] + 200, 0]), await fixScores());
  const fixAudit = await db
    .prepare("SELECT (SELECT SUM(score) FROM Player WHERE runId = ?1) AS scores, (SELECT SUM(scoreDelta) FROM Submission WHERE runId = ?1) AS deltas")
    .bind(fixRun)
    .first<{ scores: number; deltas: number }>();
  check("fixes: scores equal the audit trail plus manual adjustments", fixAudit?.scores === (fixAudit?.deltas ?? 0) + 2050, fixAudit);
  await game.endGame(db, fixRun);

  // ---------- suggested verdicts + answer countdown ----------
  for (const [given, correct, want] of [
    ["what is hogwarts?", "Hogwarts", true],
    ["THE  beatles", "Beatles", true],
    ["Beyonce", "Beyoncé", true],
    ["sd burman", "S.D. Burman (Sachin Dev Burman)", false],
    ["S D Burman", "S.D. Burman (Sachin Dev Burman)", true],
    ["1000", "1,000", true],
    ["5", "-5", false],
    ["C", "C++", false],
    ["Hogwart", "Hogwarts", false],
    ["Hogwarts School", "Hogwarts", false],
    ["???", "Hogwarts", false],
    ["का", "की", false],
    ["राज", "राज", true],
  ] as const) {
    check(`"${given}" ${want ? "matches" : "doesn't match"} "${correct}"`, matchesAnswer(given, correct) === want);
  }

  const timeRun = await game.startRun(db, "harry-potter", "countdown");
  const [ida, jon, kit] = [await game.joinRun(db, "Ida"), await game.joinRun(db, "Jon"), await game.joinRun(db, "Kit")];
  await expectGameError("an odd countdown is refused", () => game.setAnswerSeconds(db, "harry-potter", 31));
  await expectGameError("a rule can't take another rule's type", () => game.setQuizRule(db, "harry-potter", "wagerClues", 30 as never));
  const s1 = await r1Clue(false, 0);
  await game.selectClue(db, timeRun, s1.id);
  check("no countdown by default", (await pollBoard(db)).timeLeftMs === null && (await pollPlay(db, ida.playerId)).timeLeftMs === null);
  await expectGameError("countdown can't change mid-clue", () => game.setAnswerSeconds(db, "harry-potter", 30));
  const s1Answer = (await game.getClue(db, s1.id))!.answer;
  await game.submitAnswer(db, timeRun, ida.playerId, s1.id, `What is ${s1Answer.toUpperCase()}?`);
  await game.submitAnswer(db, timeRun, jon.playerId, s1.id, "no idea");
  await game.skipClue(db, timeRun, kit.playerId, s1.id);
  await game.lockSubmissions(db, timeRun);
  check("locking marks the matching answer Correct and leaves the rest to the host", (await subOf(ida.playerId)).verdict === "CORRECT" && (await subOf(jon.playerId)).verdict === null && (await subOf(kit.playerId)).verdict === null);
  check("a suggestion applies no points", (await score(ida.playerId)) === 0 && (await subOf(ida.playerId)).scoreDelta === null);
  check("phones don't see the suggestion", (await pollPlay(db, ida.playerId)).me?.submission?.verdict === null);
  await expectGameError("suggestions don't replace judging", () => game.finalizeClue(db, timeRun));
  await game.judgeSubmission(db, timeRun, (await subOf(ida.playerId)).id, "INCORRECT");
  await game.judgeRemaining(db, timeRun, "NO_SCORE");
  await game.finalizeClue(db, timeRun);
  check("the host's call beats the suggestion", (await score(ida.playerId)) === -s1.value);
  await game.returnToBoard(db, timeRun);

  await game.setAnswerSeconds(db, "harry-potter", 30);
  const s2 = await r1Clue(true);
  await game.selectClue(db, timeRun, s2.id);
  check("no countdown while wagering", (await pollBoard(db)).timeLeftMs === null);
  await game.revealQuestion(db, timeRun);
  const ticking = [(await pollBoard(db)).timeLeftMs, (await pollHost(db)).timeLeftMs, (await pollPlay(db, ida.playerId)).timeLeftMs];
  check("TV, host and phones count down from the reveal", ticking.every((ms) => ms !== null && ms > 25_000 && ms <= 30_000), ticking);
  await db.prepare("UPDATE GameRun SET questionOpenedAt = questionOpenedAt - 60000 WHERE id = ?").bind(timeRun).run();
  check("the countdown stops at zero", (await pollBoard(db)).timeLeftMs === 0);
  await game.submitAnswer(db, timeRun, jon.playerId, s2.id, "late but open");
  check("answers stay open until the host locks", (await subOf(jon.playerId)).status === "ANSWERED");
  await game.lockSubmissions(db, timeRun);
  check("no countdown while judging", (await pollBoard(db)).timeLeftMs === null);
  await game.endGame(db, timeRun);
  await game.setAnswerSeconds(db, "harry-potter", 0);

  // ---------- highlights, recap, leaderboard ----------
  const hl = highlightsFrom([
    { playerName: "A", verdict: "INCORRECT", scoreDelta: -400, wager: null },
    { playerName: "B", verdict: "CORRECT", scoreDelta: 400, wager: null },
    { playerName: "A", verdict: "CORRECT", scoreDelta: 900, wager: 900 },
    { playerName: "B", verdict: "INCORRECT", scoreDelta: -1000, wager: 1000 },
    { playerName: "C", verdict: "INCORRECT", scoreDelta: -200, wager: null },
  ]);
  check(
    "highlights: tie on right answers, only a won wager counts, comeback from the lowest point",
    JSON.stringify(hl) ===
      JSON.stringify([
        { kind: "MOST_RIGHT", value: 1, names: ["A", "B"] },
        { kind: "BIGGEST_WAGER", value: 900, names: ["A"] },
        { kind: "COMEBACK", value: 900, names: ["A"] },
      ]),
    hl
  );
  check("highlights: none when nobody scored", highlightsFrom([{ playerName: "A", verdict: "INCORRECT", scoreDelta: -5, wager: 5 }]).length === 0);

  const standings = async (name: string) => (await getLeaderboard(db)).find((r) => r.name === name);
  const recapRun = await game.startRun(db, "harry-potter", "recap");
  const [lea, moe] = [await game.joinRun(db, "Lea"), await game.joinRun(db, "Moe")];
  const c1 = await r1Clue(false, 0);
  await game.selectClue(db, recapRun, c1.id);
  await game.submitAnswer(db, recapRun, lea.playerId, c1.id, (await game.getClue(db, c1.id))!.answer);
  await game.submitAnswer(db, recapRun, moe.playerId, c1.id, "nope");
  await game.lockSubmissions(db, recapRun);
  await game.judgeRemaining(db, recapRun, "INCORRECT");
  await game.finalizeClue(db, recapRun);
  await game.returnToBoard(db, recapRun);
  check("no recap or highlights while the game is live", (await getRecap(db, recapRun)) === null && (await pollBoard(db)).highlights === null);
  check("a live game isn't on the leaderboard", (await standings("Lea")) === undefined);
  await game.endGame(db, recapRun);
  const podium = (await pollBoard(db)).highlights;
  check("the podium gets the highlights", podium?.length === 1 && podium[0].kind === "MOST_RIGHT" && podium[0].names[0] === "Lea", podium);
  const recap = await getRecap(db, recapRun);
  check("recap: only the played clue, with its answer and who got it", recap?.clues.length === 1 && !!recap.clues[0].answer && recap.clues[0].answers.length === 2 && recap.clues[0].answers[0].verdict === "CORRECT", recap?.clues);
  check("a host's plain recap is the game on screen", (await latestFinishedRunId(db)) === recapRun);
  const again = await game.startRun(db, "harry-potter", "recap 2");
  await game.joinRun(db, "LEA");
  await game.endGame(db, again);
  check("leaderboard: a game with no clues played doesn't count", (await standings("Lea"))?.games === 1 && (await standings("LEA")) === undefined);
  check("leaderboard: win, total and best", (await standings("Lea"))?.wins === 1 && (await standings("Lea"))?.total === c1.value && (await standings("Moe"))?.wins === 0, await getLeaderboard(db));
  check("a recap survives without clues", (await getRecap(db, again))?.clues.length === 0);
  await game.exitToLobby(db);

  // ---------- picture clues ----------
  const jpeg = new Uint8Array(CLUE_IMAGE_MAX_BYTES).map((_, i) => (i * 7) % 256);
  jpeg.set([0xff, 0xd8, 0xff]);
  const picRun = await game.startRun(db, "harry-potter", "pictures");
  const pia = await game.joinRun(db, "Pia");
  const picClue = await r1Clue(true); // a wager clue: the picture must wait for the reveal
  await expectGameError("only real pictures are stored", () => putClueImage(db, picClue.id, new TextEncoder().encode("<svg onload=alert(1)>")));
  await expectGameError("oversized picture refused", () => putClueImage(db, picClue.id, new Uint8Array([...jpeg, 0])));
  await expectGameError("a picture needs a clue", () => putClueImage(db, "nope", jpeg));
  await putClueImage(db, picClue.id, jpeg);
  const phoneViewer = { isHost: false, runId: picRun };
  const picUrls = async () => [(await pollBoard(db)).activeClue, (await pollHost(db)).activeClueFull, (await pollPlay(db, pia.playerId)).activeClue].map((c) => c?.imageUrl ?? null);
  check("a picture can't be fetched before its clue is picked", !(await canSeeClueImage(db, picClue.id, phoneViewer)));
  await game.selectClue(db, picRun, picClue.id);
  check("no picture while wagering, for anyone", (await picUrls()).every((u) => u === null) && !(await canSeeClueImage(db, picClue.id, phoneViewer)));
  await game.revealQuestion(db, picRun);
  check("TV, host and phones get the picture with the question", (await picUrls()).every((u) => u?.startsWith("/api/clue-image?clue=")) && (await canSeeClueImage(db, picClue.id, phoneViewer)), await picUrls());
  await game.lockSubmissions(db, picRun);
  await game.finalizeClue(db, picRun);
  await game.returnToBoard(db, picRun);
  check("back on the board it's gone again", !(await canSeeClueImage(db, picClue.id, phoneViewer)));
  await game.endGame(db, picRun);
  check("a host can see it in any finished game's recap", await canSeeClueImage(db, picClue.id, { isHost: true, runId: null }));
  check("the recap shows it, to this game's players only", !!(await getRecap(db, picRun))?.clues[0].imageUrl && (await canSeeClueImage(db, picClue.id, phoneViewer)) && !(await canSeeClueImage(db, picClue.id, { isHost: false, runId: null })));
  const picSql = await exportQuizSql(db, "harry-potter");
  check("published statements stay under D1's 100KB limit", picSql.split("\n").every((l) => l.length < 100_000));
  await db.exec(picSql);
  const republished = await getClueImage(db, picClue.id);
  check("a published picture arrives byte for byte", republished?.mime === "image/jpeg" && republished.bytes.length === jpeg.length && republished.bytes.every((b, i) => b === jpeg[i]));
  await deleteClueImage(db, picClue.id);
  check("a removed picture is gone", (await getClueImage(db, picClue.id)) === null);

  // ---------- naming: the TV show's trademarks appear nowhere in the repo ----------
  // Spelled in pieces so this file passes its own check. Exactly four lines may carry a
  // name: the README's two-line non-affiliation notice, and the Worker and database
  // names in wrangler.jsonc, which have to match Cloudflare resources that already exist.
  const banned = new RegExp(["jeo" + "pardy", "daily" + "[\\s_.-]*" + "double"].join("|"), "i");
  const allowedLine = (file: string, line: string) =>
    (file === "README.md" && /^> .*(Not affiliated with|endorsed by)/.test(line)) ||
    (file === "wrangler.jsonc" && /^\s*"(name|database_name)": "[a-z-]+",\s*$/.test(line));
  let allowedLines = 0;
  const named = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .flatMap((file) => {
      const found = banned.test(file) ? [`${file} (file name)`] : [];
      if (/\.(png|ico|jpe?g|webp)$/.test(file)) return found;
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (banned.test(line)) {
          if (allowedLine(file, line)) allowedLines++;
          else found.push(`${file}:${i + 1}`);
          return;
        }
        // A two-word name can wrap onto the next line, behind a comment marker.
        const next = (lines[i + 1] ?? "").replace(/^\s*(\/\/|[*#>-])?\s*/, "");
        if (!banned.test(next) && banned.test(`${line.trimEnd()} ${next}`)) found.push(`${file}:${i + 1} (wrapped)`);
      });
      return found;
    });
  if (allowedLines > 4) named.push(`${allowedLines} excepted lines, expected at most 4`);
  check("no file names the TV show or its round names", named.length === 0, named.slice(0, 10));

  // ---------- auth: post-sign-in redirects stay on this site ----------
  const offsite = ["//evil.example", "/\\evil.example", "/.//evil.example/x", "/%2e//evil.example", "/x/..//evil.example", "/./\\evil.example", "https://evil.example/", "javascript:alert(1)"];
  check("off-site redirect targets fall back to /", offsite.every((f) => sameOriginPath(f) === "/"), offsite.map((f) => [f, sameOriginPath(f)]));
  check("on-site targets survive", sameOriginPath("/host?x=1#y") === "/host?x=1#y" && sameOriginPath("/studio/a-b") === "/studio/a-b");

  // ---------- auth: Google sign-in ----------
  const clientId = "client-123.apps.googleusercontent.com";
  const start = await beginSignIn(newKey, clientId, "https://quiz.example", "/host");
  const startUrl = new URL(start.url);
  const flow = await openState(newKey, start.cookie);
  check("sign-in cookie round-trips", flow?.from === "/host" && flow.state === startUrl.searchParams.get("state"));
  check(
    "Google URL asks for openid email with PKCE + nonce",
    startUrl.origin === "https://accounts.google.com" &&
      startUrl.searchParams.get("scope") === "openid email" &&
      startUrl.searchParams.get("code_challenge_method") === "S256" &&
      startUrl.searchParams.get("nonce") === flow?.nonce &&
      startUrl.searchParams.get("redirect_uri") === "https://quiz.example/auth/google/callback"
  );
  check("tampered sign-in cookie rejected", (await openState(newKey, `${start.cookie.slice(0, -2)}xx`)) === null);
  check("sign-in cookie from an old key rejected", (await openState(key, start.cookie)) === null);

  const goodClaims = { iss: "https://accounts.google.com", aud: clientId, exp: Date.now() / 1000 + 600, nonce: flow!.nonce, email: "Guest@Example.com", email_verified: true };
  const claimResult = (c: Record<string, unknown>) => {
    const r = checkIdTokenClaims(c, clientId, flow!.nonce);
    return "email" in r ? r.email : r.error;
  };
  check("valid claims → lowercased email", claimResult(goodClaims) === "guest@example.com");
  check("wrong issuer rejected", claimResult({ ...goodClaims, iss: "https://evil.example" }) === "wrong issuer");
  check("wrong audience rejected", claimResult({ ...goodClaims, aud: "someone-else" }) === "wrong audience");
  check("expired ID token rejected", claimResult({ ...goodClaims, exp: Date.now() / 1000 - 1 }) === "expired");
  check("nonce mismatch rejected", claimResult({ ...goodClaims, nonce: "replayed" }) === "nonce mismatch");
  check("unverified email rejected", claimResult({ ...goodClaims, email_verified: false }) === "email not verified");

  let tokenRequest: URLSearchParams | null = null;
  const fakeGoogle = (async (_url: string | URL | Request, init?: RequestInit) => {
    tokenRequest = new URLSearchParams(String(init?.body));
    const idToken = `x.${base64urlEncodeText(JSON.stringify(goodClaims))}.sig`;
    return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
  }) as typeof fetch;
  const finished = await finishSignIn({ clientId, clientSecret: "shh" }, "https://quiz.example", "auth-code", flow!, fakeGoogle);
  check("token exchange returns the verified email", "email" in finished && finished.email === "guest@example.com", finished);
  const sent = tokenRequest as URLSearchParams | null;
  check("token exchange sends the PKCE verifier + secret", sent?.get("code_verifier") === flow!.verifier && sent?.get("client_secret") === "shh" && sent?.get("code") === "auth-code");
  const googleDown = (async () => new Response("nope", { status: 400 })) as typeof fetch;
  const failed = await finishSignIn({ clientId, clientSecret: "shh" }, "https://quiz.example", "auth-code", flow!, googleDown);
  check("failed token exchange is an error, not a sign-in", "error" in failed);

  // ---------- auth: what the unlock field accepts ----------
  check("player password → player", (await auth.authenticate(db, " e2e-player-password ")) === "player");
  check("wrong password → nothing", (await auth.authenticate(db, "e2e-player-passwor")) === null);
  check("an admin email is not a password", (await auth.authenticate(db, "boss@example.com")) === null);
  const joinRun = await game.startRun(db, "harry-potter", "join test");
  const joinCode = (await auth.getJoinCode(db))!;
  check("starting a game sets a 6-char join code", /^[A-HJ-NP-Z2-9]{6}$/.test(joinCode), joinCode);
  check("join code → player (case/spacing-insensitive)", (await auth.authenticate(db, `${joinCode.slice(0, 3).toLowerCase()} ${joinCode.slice(3)}`)) === "player");
  check("board payload carries the join code while live", (await pollBoard(db)).joinCode === joinCode);
  check("players never get the join code", !("joinCode" in (await pollPlay(db, null))));
  const rotated = await auth.rotateJoinCode(db);
  check("rotated join code replaces the old one", rotated !== joinCode && (await auth.authenticate(db, joinCode)) === null);

  await game.setJoinOverlay(db, true);
  check("host can put the join QR full screen", (await pollBoard(db)).joinOverlay === true);
  const anyClue = (await pollBoard(db)).categories[0].clues[0].id;
  await game.selectClue(db, joinRun, anyClue);
  check("picking a clue clears the join overlay", (await pollBoard(db)).joinOverlay === false);
  await game.endGame(db, joinRun);
  check("no join code once the game is over", (await pollBoard(db)).joinCode === null);
  await game.exitToLobby(db);

  const pairing = await auth.createPairCode(db);
  check("pairing code → screen", (await auth.authenticate(db, pairing.code)) === "screen");
  check("pairing code is single-use", (await auth.authenticate(db, pairing.code)) === null);
  const stale = await auth.createPairCode(db, Date.now() - auth.PAIR_CODE_TTL_MS - 1000);
  check("expired pairing code rejected", (await auth.authenticate(db, stale.code)) === null);

  const liveJoin = await auth.rotateJoinCode(db);
  const livePair = await auth.createPairCode(db);
  const keyBeforeSignOut = await auth.getSigningKey(db, Date.now(), true);
  const signedOutKey = await auth.signOutEverything(db);
  check("sign out everything: new key", signedOutKey !== keyBeforeSignOut && (await auth.getSigningKey(db, Date.now(), true)) === signedOutKey);
  check("sign out everything: the old join link stops working", (await auth.authenticate(db, liveJoin)) === null && (await auth.getJoinCode(db)) !== liveJoin);
  check("sign out everything: an unused pairing code stops working", (await auth.authenticate(db, livePair.code)) === null);

  // ---------- auth: rate limiting ----------
  const ip = "203.0.113.7";
  for (let i = 0; i < auth.RATE_MAX_FAILURES - 1; i++) await auth.recordFailure(db, ip);
  check("under the limit: not blocked", (await auth.retryAfterMs(db, ip)) === 0);
  await auth.recordFailure(db, ip);
  const wait = await auth.retryAfterMs(db, ip);
  check("at the limit: blocked for the rest of the window", wait > 0 && wait <= auth.RATE_WINDOW_MS, wait);
  check("other IPs unaffected", (await auth.retryAfterMs(db, "198.51.100.1")) === 0);
  check("block lifts after the window", (await auth.retryAfterMs(db, ip, Date.now() + auth.RATE_WINDOW_MS + 1)) === 0);
  await auth.recordFailure(db, ip, Date.now() + auth.RATE_WINDOW_MS + 1);
  check("a new window starts counting from 1", (await auth.retryAfterMs(db, ip, Date.now() + auth.RATE_WINDOW_MS + 2)) === 0);
  await auth.clearFailures(db, ip);

  // ---------- settings ----------
  const fresh = await getSettings(db);
  check("fresh install resolves default settings", fresh.appName === DEFAULT_SETTINGS.appName && fresh.musicFile === null);
  const custom = {
    ...DEFAULT_SETTINGS,
    appName: "  Smith Family Trivia  ",
    terms: { ...DEFAULT_SETTINGS.terms, wagerClue: "Big Bet" },
    theme: { ...DEFAULT_SETTINGS.theme, accent: "#22D3EE" },
    defaultRules: { wagerClues: false, firstCorrectWins: false, answerSeconds: 45 },
  };
  await saveSettings(db, custom);
  const reread = await getSettings(db);
  check("settings round-trip (trimmed, hex lowercased)", reread.appName === "Smith Family Trivia" && reread.theme.accent === "#22d3ee");
  check("custom terms persist", reread.terms.wagerClue === "Big Bet" && reread.terms.round1 === DEFAULT_SETTINGS.terms.round1);
  await expectGameError("empty app name rejected", () => saveSettings(db, { ...custom, appName: "  " }));
  await expectGameError("bad color rejected", () => saveSettings(db, { ...custom, theme: { ...custom.theme, stage: "red" } }));
  await expectGameError("volume out of range rejected", () => saveSettings(db, { ...custom, music: { enabled: true, volume: 3 } }));
  check("rejected saves leave settings unchanged", (await getSettings(db)).appName === "Smith Family Trivia");
  check("garbage JSON resolves to defaults", resolveSettings("{nope").appName === DEFAULT_SETTINGS.appName);
  check("partial JSON keeps the rest default", resolveSettings('{"terms":{"round1":"Warm-up"}}').terms.finalRound === DEFAULT_SETTINGS.terms.finalRound);
  check(
    "stored quiz rules drop the retired penalizeIncorrect",
    JSON.stringify(resolveRules('{"penalizeIncorrect":true,"wagerClues":false}')) === '{"wagerClues":false,"firstCorrectWins":true,"answerSeconds":0}'
  );
  check("one-winner rule defaults on for quizzes stored without it", resolveRules('{"wagerClues":true}').firstCorrectWins === true);
  check("custom default rules persist", (await getSettings(db)).defaultRules.firstCorrectWins === false && reread.defaultRules.answerSeconds === 45);
  check("legacy settings JSON drops penalizeIncorrect", !("penalizeIncorrect" in resolveSettings('{"defaultRules":{"penalizeIncorrect":true}}').defaultRules));

  const bytes = new Uint8Array(250_000).map((_, i) => i % 251);
  await putThemeMusic(db, { name: "theme.mp3", mime: "audio/mpeg", bytes });
  const track = await getThemeMusic(db);
  check("music round-trips byte-for-byte", !!track && track.size === bytes.length && track.bytes.every((b, i) => b === bytes[i]));
  check("settings report the uploaded track", (await getSettings(db)).musicFile?.name === "theme.mp3");
  const bigBytes = new Uint8Array(MUSIC_MAX_BYTES);
  await putThemeMusic(db, { name: "max.mp3", mime: "audio/mpeg", bytes: bigBytes });
  check("max-size track fits in a D1 row", (await getThemeMusic(db))?.size === MUSIC_MAX_BYTES);
  await expectGameError("oversized track rejected", () => putThemeMusic(db, { name: "big.mp3", mime: "audio/mpeg", bytes: new Uint8Array(MUSIC_MAX_BYTES + 1) }));
  await expectGameError("non-audio rejected", () => putThemeMusic(db, { name: "x.txt", mime: "text/plain", bytes }));
  await deleteThemeMusic(db);
  check("music removed", (await getThemeMusic(db)) === null && (await getSettings(db)).musicFile === null);

  await proxy.dispose();

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) {
    console.error("FAILURES:\n" + failures.map((f) => `  - ${f}`).join("\n"));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
