# What's the Question?

A quiz-show night for your living room. The board goes on the TV, everyone
answers on their own phone, and one person hosts. No buzzers: every player
answers every clue, and the host rules on close-enough answers. New quizzes are
written by Claude in a built-in Studio.

- **TV** (`/board`): the clue board, questions, reveals, and a podium at the end
- **Phones** (`/play`): join with a name, wager, type answers, see your score
- **Host** (`/host`): pick clues, lock answers, judge, adjust scores, run the night
- **Settings** (`/settings`): the app name, round names, colors, theme music and default rules
- **Studio** (`/studio`, on your own machine): describe a quiz, Claude writes all 61 clues, you review and publish

It runs free on **Cloudflare Workers + D1** and ships with three sample quizzes.

> A Jeopardy-style game, built independently by fans. Not affiliated with or
> endorsed by Jeopardy Productions, Sony Pictures Television or any TV show.

## How a game works

Two rounds of 6 categories × 5 clues (round 2 is worth double), then a final
round.

- **Everyone answers every clue** on their phone. The host judges each answer,
  so "Hogwarts School" can count for "Hogwarts", and several players can win
  the same clue.
- **Hidden wager clues** (three per quiz) and the **final round** are
  wager-only. Everyone bets first, then sees the question. Right adds the bet,
  wrong subtracts it.
- Wrong answers on regular clues cost nothing by default. You can change that
  per quiz.
- The host can play too: until answers are locked, the host screen shows who
  has answered but not what, and never the correct answer.
- Every game is saved with its final scores, and any quiz can be replayed.

The names of the rounds and wager clues are yours to choose in **Settings**.

## Quick start (local)

Prerequisites: Node 22+. A Cloudflare account isn't needed to run locally.

```bash
npm install
cp .env.example .env        # then set HOST_PASSWORD and PLAYER_PASSWORD
npm run db:migrate:local    # create the schema in a local D1 (.wrangler/state)
npm run db:seed:local       # load the three sample quizzes
npm run dev                 # http://localhost:3000
```

Open `/host` to start a game, `/board` on the TV and `/play` on phones. To
join from phones on your Wi-Fi, use `http://<your-computer's-LAN-IP>:3000`.

## Deploy to Cloudflare (free plan)

1. `npx wrangler login`
2. `npm run deploy`. On the first deploy, Wrangler creates a D1 database named
   in `wrangler.jsonc` in your account and binds it. No IDs to copy: `wrangler.jsonc`
   refers to the database by name only.
3. Passwords: `npx wrangler secret put HOST_PASSWORD`, then the same for
   `PLAYER_PASSWORD`.
4. Schema and sample quizzes:

   ```bash
   npm run db:migrate:remote
   npm run db:seed:remote
   ```

For automatic deploys, connect the repo to
[Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) with
build command `npm run build:worker` and deploy command `npm run deploy:worker`.

**Run new migrations before deploying code that needs them.** Every page reads
settings from the database, so code deployed ahead of its migration fails on
every request. When you pull an update that adds a file under `migrations/`,
run `npm run db:migrate:remote` first.

### Free-tier budget

Each open screen polls the server every 1.5s, which is 40 requests a minute.
The free plan allows 100k requests a day. A TV, the host and 8 phones come to
about 24k an hour, so a 2–3 hour game night fits. Close screens you aren't
using; phones keep polling until they're closed.

## Passwords

There's one unlock screen and two shared passwords. The cookie lasts 90 days.

- **`HOST_PASSWORD`** gives full access: TV, host, Settings, and Studio in dev.
- **`PLAYER_PASSWORD`** gives a phone access to `/play` only. Every other page
  sends it back there.

Rotating a password logs out that role's devices. If `HOST_PASSWORD` isn't
set, the app stays locked and says so.

**Recommended:** add a [rate-limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/)
on `/api/unlock` (the free plan includes one) so nobody can guess passwords
quickly.

## Settings

The host's **Settings** page (`/settings`, also on the home screen as *Dressing
Room*) works in production:

- **App name**: shown on the TV idle screen, the phone sign-in, the unlock page
  and the browser tab.
- **Game terms**: names for round 1, round 2, the final round and the hidden
  wager clues.
- **Look**: preset palettes or your own accent, board, background, panel and
  border colors. Changes preview live. Quizzes bring their own accent and board
  colors unless you turn on *Use these colors for every quiz*.
- **Rules for new quizzes**: whether wrong answers cost points, and whether
  wager clues are on.
- **Theme music**: upload a track (MP3/M4A/OGG/WAV/WebM, up to 1.4MB, about 90
  seconds) to loop on the host screen while players answer. Nothing ships with
  the app, so bring a track you have the rights to use.

Screens that are already open pick up changes the next time they load.

## Writing quizzes with AI (`/studio`)

The Studio runs only under `npm run dev`. It shells out to the
[Claude Code](https://claude.com/claude-code) CLI (`claude -p`), so it needs a
machine where that's installed and logged in.

1. **New quiz** → describe it, e.g. *"90s Tamil film music, easy round 1 for
   the parents, hard round 2"*.
2. Claude writes both rounds, the final clue and a theme in a few minutes.
3. Review every clue. Edit by hand, or **Regenerate with Claude** with a note
   ("too easy", "make it about AR Rahman").
4. Adjust the quiz's colors, strings and rules.
5. **Publish**: checks the board shape and pushes the quiz to your remote D1.
   Publishing again later (to fix a typo) keeps past scores. It does overwrite
   the quiz's rules with the Studio's.

Optional env vars: `CLAUDE_BIN` (path to the CLI) and `CLAUDE_MODEL` (e.g.
`claude-opus-5-5`; defaults to the CLI's own default).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Next dev server with local D1 |
| `npm test` | End-to-end game test against a throwaway D1 in `.wrangler/e2e` (your dev data is untouched) |
| `npm run lint` | ESLint |
| `npm run preview` | Full Workers runtime locally (OpenNext build) |
| `npm run deploy` | Build and deploy to Cloudflare Workers |
| `npm run db:migrate:local` / `:remote` | Apply migrations |
| `npm run db:seed:local` / `:remote` | Load the sample quizzes (safe to re-run) |
| `npm run db:reset:local` | Wipe the local D1 and re-seed |
| `npm run cf-typegen` | Regenerate Cloudflare env types after editing `wrangler.jsonc` |

## How it's built

- **Next.js 16** (App Router) on Cloudflare Workers via `@opennextjs/cloudflare`,
  **D1** (SQLite) through raw SQL, **Tailwind 4**, **React Query** polling. No
  ORM and no websockets.
- `src/lib/game.ts` holds every game write as a state machine. Phase changes
  are conditional updates, so a double-click can't apply scores twice.
- Locking answers and scoring a clue are each a single atomic D1 batch. A batch
  only rolls back when a statement *errors* (an UPDATE that matches no rows
  doesn't count), so the scoring batch starts with an insert that is built to
  fail if the clue was already scored or the game moved on.
- Phone answers and wagers check the game phase inside the SQL write, so one
  that arrives as the host locks gets a clear "too late".
- `src/lib/queries.ts` builds each screen's poll payload and hides data on the
  server: the TV never gets an answer before the reveal, and the host never
  gets answers before judging.
- App settings live on the `AppState` row and are read once per page load by
  the root layout. Colors are CSS variables (`--wtq-*`) behind the Tailwind
  tokens.

`CLAUDE.md` is the detailed spec: invariants, scoring rules and views. It's
also the context file for anyone working on the code with Claude Code.

## Contributing

Issues and PRs are welcome. Before opening a PR, run `npx tsc --noEmit`,
`npm run lint` and `npm test` (CI runs all three). Changes to the game flow
should come with new checks in `scripts/e2e-game.ts`.

## License

[MIT](LICENSE)
