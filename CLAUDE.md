# Project: What's the Question? (multi-quiz, Cloudflare)

A single-host, multi-client TV-quiz-show-style game (a board of categories and clue values) with an AI quiz builder. Open source (MIT).
Rounds are `ROUND_ONE`, `ROUND_TWO`, `FINAL_ROUND`; a hidden wager clue is `isWagerClue` (quiz rule `wagerClues`). What players see for them comes from the host-configurable `terms` — see "Naming" below.
Hosted on Cloudflare Workers (free plan) with D1; quizzes are generated locally via the `claude` CLI.
This document is authoritative. Do not invent features not listed here.

## Non-Goals (Important)
❌ No player accounts — hosts sign in with Google (allowlist), players/TV use per-game join codes (QR on the TV), an optional `PLAYER_PASSWORD`, and one-time TV pairing codes. No other identity providers, no email/password accounts
❌ No buzzer system
❌ No websockets (polling only)
❌ No heavy animation — playful micro-motion only (marquee bulbs, spotlight, pop-in from the "Broadcast Night" utilities in globals.css), always gated by prefers-reduced-motion; the TV board grid stays static
❌ No ORM at runtime (raw D1 SQL through the thin helpers in `src/lib`)

## Tech Stack
- **Framework:** Next.js 16 (App Router) deployed via `@opennextjs/cloudflare`
- **Database:** Cloudflare D1 (SQLite). Schema in `migrations/*.sql`, applied with `wrangler d1 migrations apply`
- **Data access:** raw D1 binding (`env.DB`) via `getDb()` in `src/lib/db.ts`. No Prisma — D1 ignores ORM transactions and the free plan's 3MB/10ms limits favor a thin layer. Multi-statement writes use `db.batch()` (atomic on D1)
- **Styling:** Tailwind 4. Colors are CSS variables: the root layout sets every `--wtq-*` var on `<html>` from the app settings (`--wtq-stage/--wtq-panel/--wtq-line` back the `bg-stage`/`bg-panel`/`border-line` tokens; never hard-code those hexes). Game views override `--wtq-accent/--wtq-board/--wtq-board2/--wtq-final` with the running quiz's theme via `useThemeVars` unless `overrideQuizColors` is on
- **Sync:** React Query polling. Each view polls exactly ONE endpoint (`/api/poll/board|host|play`) every `POLL_MS` (1500ms) = 40 req/min per open screen. Budget: TV + host + 8 phones ≈ 24k/hour against the free tier's 100k/day — don't add endpoints or shorten the interval
- **Connection loss:** polls go through `fetchPoll` (8s timeout) and every view shows `ConnectionBadge` from `connectionOf(query)`; client calls to server actions go through `sendAction` (`src/lib/client-net.ts`), so a dropped connection is an inline error, never a crashed page
- **State:** the db is the source of truth; no client stores beyond localStorage player identity

## Domain model (see migrations/0001_init.sql)
- **Quiz** (TEXT id = slug): title, status DRAFT|GENERATING|PUBLISHED|ARCHIVED, `theme` JSON (QuizTheme), `rules` JSON (QuizRules), genPrompt
- **Category / Clue** (deterministic TEXT ids `quiz/r1/c0`, `quiz/r1/c0/q0`): content only, no play state
- **GameRun** (INT id): one playthrough of a quiz — activeRound/phase/activeClueId live HERE, plus status ACTIVE|COMPLETED and endedAt. Scores are saved per run forever
- **AppState** (singleton): `activeRunId` — the run every screen follows; `settings` JSON (AppSettings, migration 0002); `joinOverlay` (migration 0003)
- **AuthState** (singleton, migration 0003): session `signingKey`, phone `joinCode`, TV `pairCode` + `pairExpiresAt`. Kept apart from AppState so no game/settings query can select the key
- **LoginAttempt**: failed unlock/join attempts per IP (rate limiting)
- **Host** (migration 0004): Google accounts allowed to host (lowercase `email` PK, `addedAt`, `addedBy`). Super admins come from `ADMIN_EMAIL`, never this table
- **Media**: host-uploaded files keyed by name (only `themeMusic`), base64 TEXT — D1 returns BLOBs as number arrays, too slow to rebuild in the Workers CPU budget. Raw cap 1.4MB (D1 row limit 2MB after base64)
- **ClueImage** (migration 0009): one optional picture per clue, base64 TEXT like Media, max 400KB. Added in the Studio clue drawer (the browser shrinks it to JPEG first); cascades away with its clue. The picture is part of the question: payloads carry `imageUrl` exactly when they carry the question, and `/api/clue-image` re-checks it (`canSeeClueImage`: the clue on screen past WAGERING, or a finished game the viewer may recap). Fetched once per clue, never polled
- **Player**: per-run (unique name within a run; same name rejoins, ignoring ASCII case — `joinRun` keeps the first spelling). `deviceNonce` (migration 0006): the phone currently holding the player — every join/rejoin sets a fresh one
- **PlayedClue**: per-run played set (clues replay across runs)
- **Submission**: per run+clue+player, status ANSWERED|SKIPPED|NO_ANSWER, `verdict` CORRECT|INCORRECT|NO_SCORE (null until judged; migration 0005 — the old `isCorrect` column stays only for pre-0005 code, nothing reads it), scoreDelta (the applied points — audit trail)
- **Wager**: per run+clue+player — used for wager clues AND the final round
- **GenerationJob**: AI generation bookkeeping (FULL quiz or single CLUE)

## Auth (signed sessions, three roles)
- Roles: `host` (everything), `player` (`/play` + `/api/poll/play` + `/recap`), `screen` = the TV (`/board` + `/api/poll/board`). Limited roles are redirected to their home page; other APIs 403. No cookie = API 401, pages redirect to `/unlock?from=…`
- Hosts sign in with Google ONLY (no host password): `GET /auth/google?from=` → Google (OIDC code flow, PKCE, nonce, state in a signed `wtq_oauth` cookie scoped to `/auth/google`, 10 min) → `GET /auth/google/callback` exchanges the code with the client secret and checks iss/aud/exp/nonce/email_verified (`src/lib/google.ts`, no library; the ID token comes straight from Google's token endpoint so its signature isn't re-verified). The account gets in only if `isHost`: a super admin (`ADMIN_EMAIL` secret, comma-separated) or a row in the `Host` table
- Host list (`Host` table, migration 0004): managed by super admins in Settings → Hosts (`requireAdmin`). Super admins are never stored in the table and can't be added/removed there. Every host request re-checks the list (`resolveSession`), so removing a host revokes their cookie — the list is cached per isolate for 5s and re-read once on a miss
- Dev only: with no Google secrets and `NODE_ENV === "development"`, `/auth/google` prints a one-time sign-in link (per-process secret) to the dev server's terminal and sends the browser to `/unlock?notice=dev-sign-in`; opening the link signs in as the first `ADMIN_EMAIL`. Never trust the Host header (or x-forwarded-for) to mean "local": clients set both, and next dev only fills x-forwarded-for when absent — a LAN guest could claim to be localhost
- The unlock CODE field (`/api/unlock`) accepts: `PLAYER_PASSWORD` (optional) → player; the current join code → player; a live TV pairing code → screen (single-use, 10 min). Player lands on `/play`, screen on `/board`; host returns to `?from=` (sanitized by `sameOriginPath` in `src/lib/redirect.ts`, which also rejects a resolved path starting with `//` or `/\` — dot segments turn `/.//evil.com` into `//evil.com`)
- QR join: `GET /join?code=…` (public route) accepts ONLY the join code (never passwords or pairing codes in URLs), sets a player cookie, redirects to `/play`; an existing host/player session is kept. The join code rotates on every `startRun` and via the host "New" button; already-joined phones stay in. It reaches the TV/host in the board/host poll payloads (only while the run is ACTIVE) — never the play payload. `/join` is deliberately outside the failed-attempt limit: every phone at a party shares one IP, so stale-QR scans would lock out the household, while guessing a 31^6 code that changes every game is hopeless and only yields the player role
- `AppState.joinOverlay`: host "Show on TV" puts the join QR full screen on the TV during BOARD; `selectClue`/`startFinalRound` clear it so it can never cover a question
- Cookie `wtq_auth`: `<role>.<issuedAtSec>.<sig>` for player/screen, `host.<issuedAtSec>.<base64url email>.<sig>` for hosts; sig = HMAC-SHA256 over `<role>.<issuedAt>.<email or "">` with a random key in `AuthState.signingKey` (D1, generated on first use; `src/lib/auth.ts` sign/verify, `src/lib/auth-store.ts` D1 side). "Sign out all devices" (Settings, `signOutEverything`) rotates the key, the join code and voids any pairing code in one write (so a kicked phone can't reuse an old `/join?code=` link), and re-issues the clicking host's cookie; `PLAYER_PASSWORD` must be changed with `wrangler secret put`. Cookies are issued with a freshly read key (never the 5s cache). Middleware caches the key per isolate for 5s and re-reads it once when verification fails. Never put a password-derived value in the cookie
- Player identity: cookie `wtq_player` = `pl.<runId>.<playerId>.<deviceNonce>.<sig>` (HMAC over everything before the sig, same key), set by the `joinRun` action; the nonce never appears in a response body. The role cookie says only "a player"; this says WHICH one. `/api/poll/play` takes the player from it (never from the query string) and play actions refuse a `runId`/`playerId` that isn't the cookie's — a phone can only read and act as itself
- One device per player: rejoining by name (the phone-swap feature) moves the player to the new phone — its fresh `deviceNonce` makes `resolvePlayer` report the previous phone as `replaced`. That phone's poll returns `playingElsewhere: true` with nothing of the player, it shows the name screen with a "playing on another phone" notice, and its play actions are refused. A takeover is therefore visible, and the real player can take the name back by rejoining
- Rate limit: `LoginAttempt` per client IP (`cf-connecting-ip`), 10 failures per 10-minute window → 429 on `/api/unlock`. Checked BEFORE evaluating the secret; a success clears the counter (so one guest's typos can't lock the household out)
- Server actions re-check roles (`src/lib/server-auth.ts`): `requireHost` (returns the email) in host/studio/settings actions, `requireAdmin` for the host list, `requirePlayer` (player or host — never screen) in play actions. Middleware path-gating alone can't distinguish which action a POST invokes
- Secrets: `ADMIN_EMAIL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optional `PLAYER_PASSWORD` — `wrangler secret put` (prod), `.env` (dev). Missing admin/Google config = the unlock page says so instead of offering sign-in. Google OAuth client redirect URI: `<origin>/auth/google/callback`
- Cookie: HttpOnly, SameSite=Lax, 90 days, `Secure` only on https (phones use plain `http://<LAN-IP>` in local dev)
- Middleware reads D1 (`AuthState`, `Host`) on every request (cached), so migrations must be applied before deploying — without them every request fails
- Middleware matcher exempts `/unlock`, `/api/unlock`, `/join`, `/auth/google…` — each anchored to a whole path segment, so `/joinx` is NOT exempt — and the exact public files

## Global Game Invariants (DO NOT BREAK)
- Exactly one AppState row; all clients follow `activeRunId`
- Only ONE live game at a time: `startRun`/`resumeRun` atomically claim `activeRunId` (single D1 batch: insert → conditional claim → rollback-delete) and throw if a different ACTIVE run is on screen; a COMPLETED run on screen does not block
- Exactly one active clue at a time per run; a clue plays once per run
- Phase transitions are CONDITIONAL updates (`WHERE phase = expected`) along `PHASE_EDGES` — a lost race throws; scores can never apply twice
- Score application happens once, in `finalizeClue`, in one atomic `db.batch` that also holds the PlayedClue marker and the JUDGING → RESULT flip. A D1 batch rolls back only when a statement ERRORS (a zero-row UPDATE doesn't), so a batch that must be all-or-nothing leads with a guard statement that raises a constraint violation when the precondition fails (finalize: PlayedClue insert whose clueId is NULL unless still JUDGING, and whose PK rejects a second finalize — the guard is also NULL while any non-skipped answer has no verdict). Deltas are computed in SQL inside that batch from the verdicts as they stand at commit time, never from an earlier read a concurrent judge call could have made stale. Never split a phase flip from the writes that depend on it into separate calls
- `lockSubmissions` flips QUESTION → JUDGING and inserts the NO_ANSWER rows for wagerers in one batch
- Player writes (answer, skip, wager) re-check the phase INSIDE the INSERT (`WHERE EXISTS … phase = ?`) — the JS-side phase check runs round trips earlier and the host may lock/reveal in between. Zero rows written = "too late", never a silent write into a later phase
- Round transition is host-only; runs advance ROUND_ONE → ROUND_TWO → FINAL_ROUND → GAME_OVER
- Final-round clues have no value — only wagers
- Everyone answers every clue. One winner per clue by default (`rules.firstCorrectWins`): only the earliest-submitted answer marked Correct scores; with the rule off, scoring is additive (several winners). The final round always pays everyone who is right

## Scoring rules
- Host verdicts: CORRECT = +stake, INCORRECT = −stake, NO_SCORE (the host's "Skip") = 0. Player-SKIPPED rows are not judgeable and score 0. Every non-skipped row needs a verdict before finalize (server-enforced, not just the disabled button); verdicts are validated at runtime (server actions accept arbitrary arguments); `judgeRemaining` gives all still-unjudged rows INCORRECT or NO_SCORE in one go
- Fixing a verdict (`fixVerdict`, RESULT only): the host can correct a verdict while the clue's result is showing. One batch takes the clue's old deltas out of the scores, changes the verdict, re-scores with the same SQL as finalizeClue (`scoreAnswers`) and adds the new deltas; every statement is conditional on the run still showing that clue. Manual adjustments survive. Once back on the board (or the game has ended), the clue is final
- One winner per clue (`rules.firstCorrectWins`, default TRUE; a per-quiz toggle on /host's board view, in the Studio and as a Settings default): a Correct answer scores 0 when another Correct answer on the clue was submitted earlier (`submittedAt`, ties broken by the lower Submission id). Incorrect still costs the stake. Applies to regular and wager clues, never the final round. finalizeClue evaluates it in SQL inside its batch, from the verdicts as they stand at commit time; the poll payloads carry `beatenBy` (the faster player's name) from the same order via `src/lib/scoring.ts` (pure, client-safe): host submissions from JUDGING, the board/host `results` and the play payload in RESULT only. The toggle goes through `setQuizRule`, refused like the wager clue rule while any active run of the quiz has a clue in flight
- Regular clue: stake = the clue's value. There is no "penalize incorrect" rule any more (retired with migration 0005; `resolveRules`/`resolveSettings` drop it from stored JSON)
- Wager clue & final round: stake is the player's wager (missing wager = 0)
- Suggested verdicts: `lockSubmissions` marks answers that match the correct one word for word (`matchesAnswer` in `src/lib/scoring.ts`: case, accents, punctuation and "what is" ignored) CORRECT right after the flip to JUDGING. Only a starting point: the host can change them, every other answer still needs a verdict, and nothing scores until finalize
- Answer countdown (`rules.answerSeconds`, one of `ANSWER_SECONDS`, default 0 = off; same places and same mid-clue guard as the other rules): runs from `GameRun.questionOpenedAt` (migration 0007). Polls carry `timeLeftMs`, never an end time (device clocks are wrong); `Countdown` ticks between polls. It only informs: answers stay open until the host locks
- `rules.wagerClues` (default TRUE): when false, wager clues play as REGULAR clues (no wagering, face value, skippable) — poll payloads report `isWagerClue: false` so no view renders wager-clue chrome. Host-toggleable from /host (board view) and /studio; the toggle is refused while ANY active run of the quiz — on screen or paused in the lobby — has a clue in flight (checked inside the UPDATE), so a clue's nature never changes between selectClue and finalizeClue. The studio's Theme & Rules save goes through the same guard. The final round is unaffected
- Wager bounds (server-enforced): wager clue max = max(score, round's top clue value); final round max = max(0, score); min 0
- At `lockSubmissions`, players who wagered but never answered get a NO_ANSWER submission the host must judge (their wager is at stake)
- `scoreDelta` on each submission records exactly what was applied

## State machines (`src/lib/machines.ts`)
Every machine is declared once, as data, in a pure client-safe module. To add a state or an edge, change the table first: TypeScript and the e2e test then point at everything that must follow. D1 conditional UPDATEs (`WHERE <state> IN (<allowed from>)`) stay the enforcement; the tables say which writes are legal.
- **Game phase**: `PHASE_EDGES` (action → from → to). game.ts refuses with `requirePhase` (readable "Can't X right now: the game is Y") and moves with `transition()`, which is typed by action so an illegal edge fails `tsc`. The two batch flips (lockSubmissions, finalizeClue) keep readable SQL literals, marked with their edge. The e2e "phase machine" section walks every action × every phase
- **Round**: `ROUND_ORDER` / `nextRound` (forward only; endGame jumps to GAME_OVER). Run status: ACTIVE → COMPLETED, endGame only
- **Player write windows**: `PLAYER_WRITE_PHASE` (wager in WAGERING, answer/skip in QUESTION), re-checked inside each INSERT
- **Answer**: `answerState()`, derived from the Submission row: SKIPPED, or UNJUDGED ⇄ JUDGED → FINALIZED (scoreDelta set; only `fixVerdict` during RESULT can replace it)
- **Quiz**: `QUIZ_EDGES` (createQuiz inserts GENERATING; delete is not a status). Every status write goes through `moveQuiz` / `quizTransition` (`src/lib/quiz-lifecycle.ts`), so no archive mid-generation and no double generation. Studio buttons use `canQuiz`; the host lobby uses `isPlayable`
- **Phone screen**: `playScreen()`. /play renders exactly its result, and the e2e asserts each phone's screen at every step, with no browser needed
- **Deliberately not tabled**, each guarded at its single write site:
  - GenerationJob RUNNING → DONE | ERROR (result-batch guard, orphan reaper)
  - TV pairing code issued → consumed | expired (one conditional UPDATE)
  - join code (rotates)
  - `AppState.activeRunId` claim (`LIVE_GAME_ON_SCREEN`)
  - `joinOverlay`

  The TV and host views switch on phase, one component per phase

## Game flow (per run)
- Normal: BOARD →selectClue→ QUESTION →lockSubmissions→ JUDGING →finalizeClue→ RESULT →returnToBoard→ BOARD
- Wager clue: BOARD → WAGERING →revealQuestion→ QUESTION → … (everyone wagers individually — everyone-answers rules)
- Final round: BOARD →startFinalRound→ WAGERING → QUESTION → JUDGING → RESULT →endGame→ GAME_OVER (the final round goes through RESULT so the answer is revealed on the TV)
- `advanceRound` requires the round to be finished unless `force=true` ("end round early")
- `endGame` marks the run COMPLETED but keeps screens on the final standings; `exitToLobby` detaches

## Views
- **/unlock** — the one unlock field for passwords and codes (sets the role cookie; host returns to `?from=`, player → `/play`, TV → `/board`). `/join?code=` is the QR target. It is the only page a stranger can load, so the root layout marks the whole site `noindex` (don't block crawlers in robots.txt instead: they must load the page to see it)
- **/** — landing links (host only; the Writers' Room card renders only in development)
- **/settings** — host-only, works in production: app name, game terms, UI theme (presets + 7 colors, live preview, override-quiz-colors), default rules for new quizzes, theme music (upload/replace/remove via `/api/settings/music`, enabled, volume), Devices (one-time TV pairing code, sign out all devices — immediate actions, not part of the Save draft). Settings are read once per page load by the root layout (`getSettings`) and shared via `SettingsProvider` — NOT polled, so open screens update on their next load
- **/board** — TV (host or screen role). The board payload marks a cell as a wager clue only once it's played (the active clue says so when picked). Join QR: full-board lobby card while no players have joined, a small QR + code in the score bar after (click to enlarge locally), full screen when the host toggles "Show on TV". BOARD=grid, WAGERING=category only (never the question), QUESTION=question, JUDGING=question+badge, RESULT=answer + per-player deltas, GAME_OVER=podium + highlights (most right, biggest wager won, best comeback; computed once by `endGame` into `GameRun.highlights`, migration 0008, so the poll never adds up a game). Never shows inputs or answers early
- **/play** — phone. ENTER NAME → WAIT → (WAGER) → ANSWER → RESULT → WAIT. One submission per clue; wagers editable until reveal; skip only on regular clues; wake-lock held; stale identity auto-logs-out; "new game starting" prompt when the host starts a different run
- **/host** — works on a phone too (below `md`: one scrolling column, one row of values per category, the phase's main button pinned to the bottom via `ACTION_BAR`, wake lock held); wager clues are unmarked on the grid until the host clicks "Show where … clues are" (they may be playing); control panel + lobby (start/resume/end runs, past-run scores) + judging (per answer Correct / Incorrect / Skip with the points each applies, click again = CLEAR; "Right, but X was faster · $0" under a Correct answer an earlier one beat; "mark the rest" bulk action; gate on all judged) + "Fix" on each answer of the result, which changes its verdict and re-scores the clue + scoreboard with custom ± adjustments. The host may be playing too: the answer — and other players' answer text (QUESTION shows only who answered/skipped) — appears only from JUDGING (after lockSubmissions), and WAGERING hides the question like everywhere else
- **/recap** — a finished game clue by clue (played clues only, their answers, everyone's answer and points). Hosts open any finished run (`?run=`, default the one on screen or the latest); a player gets only the run in their `wtq_player` cookie. Refused while a game is live. Server-rendered from `src/lib/recap.ts`, never polled
- **/leaderboard** — host-only: wins, games, total and best by name (ignoring case) over finished games with at least one clue played; a win needs an opponent, ties share it
- **/studio** — quiz builder, DEV-ONLY (middleware 404s `/api/studio` and redirects `/studio` → `/` outside development): prompt → `claude -p` generates 6×5 + 6×5 + final (+theme) → review each clue, edit or regenerate individual clues with notes → publish (validates board shape, pushes to remote D1)

## AI generation (dev machine only)
- Runs `claude -p --output-format json` via `src/lib/generation.ts`; guarded by `NODE_ENV === "development"` — the deployed Worker cannot spawn processes
- Full-quiz jobs are fire-and-forget promises tracked in GenerationJob; single-clue regeneration is synchronous
- A dev-server restart kills in-flight jobs. `reapOrphanedGenerations` (run by the studio pages and the job poll) fails any RUNNING job this process isn't running (30s grace for jobs still starting) and returns its quiz to DRAFT so Retry works. Deleting a quiz kills its `claude` process first. A job writes its result only while its row is still RUNNING (guard statement in the result batch), so a reaped or superseded job can never overwrite a newer one. Known limit: two dev servers on one `.wrangler/state` each see the other's jobs as orphans — run one
- Publishing from the dev machine exports the quiz as SQL and pushes it to remote D1 with `npx wrangler d1 execute <database> --remote` (the name is read from `wrangler.jsonc`). The export UPSERTs the Quiz row and replaces its categories (clues and pictures cascade; pictures are re-sent in 80KB pieces, D1 caps a statement at 100KB) — never `DELETE FROM Quiz`: GameRun references played quizzes without a cascade, so a delete fails the push. The local status flips to PUBLISHED only after the push succeeds. Publishing overwrites the remote `rules` with the studio's (including a wager-clue toggle the host changed in prod)

## Development Commands
- `npm run dev` — local dev (miniflare D1 in `.wrangler/state`; bindings via `initOpenNextCloudflareForDev`)
- `npm run db:migrate:local` / `db:seed:local` / `db:reset:local` — local schema+seed
- `npm run db:migrate:remote` / `db:seed:remote` — remote D1
- `npm test` — end-to-end state-machine test (`scripts/e2e-game.ts`) against a throwaway D1 in `.wrangler/e2e` (rebuilt from migrations + seeds each run; never touches `.wrangler/state`). Run it after any change to `src/lib/game.ts` or `src/lib/queries.ts`, and add checks for new invariants there
- `npm run test:browser` — one short game on the real screens (`scripts/browser-game.ts`, Playwright): TV, host and two phones against its own `next dev` (port 3417) and a throwaway D1 in `.wrangler/browser` (`LOCAL_D1_PATH`). Run it after changing a screen; rules belong in `npm test`. Next allows one `next dev` per folder, so stop yours first. Screenshots of a failed run land in `.wrangler/browser/failure`
- `npm run preview` — OpenNext build + local Workers runtime
- Deploys: the maintainer runs `npm run deploy` (`scripts/deploy.sh`) from `main` — it refuses any other branch, or a `main` that doesn't match `origin/main` (no deploy branch: what's live is always merged, pushed work). It builds HEAD in a clean git worktree, checks the bundle carries no `.env` values, then deploys with the short commit id as the Cloudflare version tag (never commit text: OpenNext runs wrangler through a shell). Never build a deploy next to a local `.env`: the OpenNext build copies every `.env*` value into the Worker bundle (`next-env.mjs`), and the Worker falls back to them for any key it has no secret for. `npm run deploy -- --build-only` builds and checks without deploying. Agents do not deploy
- `wrangler.jsonc` deliberately has NO `database_id`: wrangler resolves the database by the name set there, and the npm scripts use its binding, `DB`, so no other file names it (deploys inherit the existing binding or create the db on a fresh account; `d1` commands look it up via the API). Never add the id back — it would tie forks to one account. Local D1 is keyed by name too (a file under `.wrangler/state`), so renaming the database starts a new, empty local one
- Migrations are NOT applied by deploys. Every page reads `AppState.settings`, so run `npm run db:migrate:remote` BEFORE deploying code that needs a new migration
- `seeds/0001_quizzes.sql` holds the three sample quizzes; it upserts quizzes (never `DELETE FROM Quiz`) so it's safe to re-run against a db with recorded games
- `npm run cf-typegen` — regenerate `cloudflare-env.d.ts` after wrangler.jsonc changes

## Claude Code Instructions (Important)
- Prefer server actions for mutations; poll routes for reads
- SQL lives in `src/lib` (game.ts = writes/state machine, queries.ts = poll payloads, recap.ts = finished games, studio.ts = builder reads, quiz-lifecycle.ts = quiz status writes) — keep it there. State tables live in machines.ts (pure; never import D1 there)
- Fail loudly if invariants break (GameError); no placeholder UI; no TODO comments
- The board must never receive answers outside RESULT, or question text during WAGERING; the host payload must never receive the answer — or players' answer text — before JUDGING; the play payload carries a submission's verdict only in RESULT (the host can still change it during JUDGING). Redaction happens server-side in queries.ts
- Settings: `src/lib/settings.ts` is pure and client-safe (types, defaults, presets, `resolveSettings`, `roundLabel`); `src/lib/settings-store.ts` holds D1 persistence + strict validation. Client components must never import the store (it pulls in the D1 layer)
- Middleware matcher: exempt public files by exact name (`icon\.svg$`), never by extension pattern — a `.*\.svg` exemption also skips auth for page paths like `/studio/x.svg`

## Naming (trademarks)
- The TV show this format comes from, and its own names for the rounds and the hidden wager clue, are trademarks. They appear NOWHERE in this repo: not in UI text, code, identifiers, comments, docs, sample seeds, AI prompts or file names. `npm test` fails if any tracked file contains them. Two exceptions: the README's two-line non-affiliation notice, and the Worker and database names in `wrangler.jsonc`, which must match the maintainer's existing Cloudflare resources
- What players see comes from the host-configurable `terms` from `useSettings()` / `getSettings()` (`roundLabel(terms, round)`, `terms.wagerClue`, `terms.finalRound`). Defaults: Round One / Round Two / Final Round / Double Down
- No copyrighted media in the repo (the show's music included): theme music is host-uploaded via Settings
