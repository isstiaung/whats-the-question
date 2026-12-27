# What's the Question?

A quiz-show night for your living room. The board goes on the TV, everyone
answers on their own phone, and one person hosts. No buzzers: every player
answers every clue, and the host rules on close-enough answers. New quizzes are
written by Claude in a built-in Studio.

https://github.com/user-attachments/assets/78b44ff1-0fb1-4f78-8423-f69c1f6c0355

*One clue from start to finish, in 43 seconds (no sound): the TV, two phones and
the host's laptop.*

- **TV** (`/board`): the clue board, questions, reveals, and a podium at the end
- **Phones** (`/play`): scan the QR code on the TV, pick a name, wager, type answers, see your score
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
  so "Hogwarts School" can count for "Hogwarts".
- **One winner per clue:** the first answer the host marks Correct takes the
  points; a later right answer scores $0 ("Right, but Maya was faster"). Turn
  **One winner per clue** off (host controls, Studio or Settings) to let every
  right answer score. The final round always pays everyone who's right.
- **Hidden wager clues** (three per quiz) and the **final round** are
  wager-only. Everyone bets first, then sees the question. Right adds the bet,
  wrong subtracts it.
- The host judges every answer: **Correct** adds the clue's value,
  **Incorrect** subtracts it, **Skip** scores 0. After picking the winner(s),
  one click marks everyone left as Incorrect or Skip.
- An answer that matches word for word starts out marked Correct, so you only
  judge the rest.
- Want some pressure? Turn on the **answer countdown** (20 seconds to 2 minutes).
  You still decide when to lock the answers.
- Called one wrong? **Fix** on the result screen changes the verdict and
  re-scores that clue, before you go back to the board.
- **Host from your phone** or a laptop: the control room fits both.
- The host can play too: until answers are locked, the host screen shows who
  has answered but not what, and never the correct answer. The hidden wager
  clues stay hidden from the host too, unless they ask to see them.
- A screen that loses its connection says **Reconnecting…** and catches up by
  itself. An answer that didn't send stays on the phone, ready to try again.
- **Picture clues:** add a picture to any clue in the Studio. It appears with the
  question on the TV and phones.
- Every game is saved with its final scores, and any quiz can be replayed.
- Afterwards: highlights on the podium, a **recap** of every clue and answer (on
  phones too), and an all-time **leaderboard** by name.

The names of the rounds and wager clues are yours to choose in **Settings**.

## Quick start (local)

Prerequisites: Node 22+. A Cloudflare account isn't needed to run locally.

```bash
npm install
cp .env.example .env        # then set ADMIN_EMAIL (your Google account)
npm run db:migrate:local    # create the schema in a local D1 (.wrangler/state)
npm run db:seed:local       # load the three sample quizzes
npm run dev                 # http://localhost:3000
```

Locally you don't need Google set up: the unlock page offers **Sign in as admin
(dev mode)** on `http://localhost`. Open `/host` to start a game and `/board` on the TV, then scan the QR code on
the TV with your phone. For phones on your Wi-Fi, open the TV page at
`http://<your-computer's-LAN-IP>:3000/board` so the QR code points somewhere
phones can reach.

## Deploy to Cloudflare (free plan)

1. `npx wrangler login`, then give your copy its own names: change `name` (the
   Worker) and `database_name` in `wrangler.jsonc` and commit that. The names
   there belong to the maintainer's own deployment.
2. On `main`, up to date with GitHub, run `npm run deploy`. It deploys only
   from `main` and builds the committed code in a clean checkout, because the
   build copies `.env` values into the Worker: your local `.env` never
   reaches production. Each Cloudflare version is tagged with its commit. On the first deploy, Wrangler
   creates a D1 database in your account, with the name set in `wrangler.jsonc`, and binds it. No
   IDs to copy: `wrangler.jsonc` refers to the database by name only.
3. Host sign-in: set up Google sign-in (below), then
   `npx wrangler secret put ADMIN_EMAIL`, `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`. Optionally `PLAYER_PASSWORD` too; phones normally
   join by QR code.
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

## Signing in

Hosts sign in with Google; there's no host password. Phones and the TV use
codes. Sessions are signed cookies that last 90 days.

| Device | How it gets in | What it can reach |
| --- | --- | --- |
| **Host** | **Sign in with Google**, if the account is a super admin or on the host list | Everything: TV, host controls, Settings, Studio (in dev) |
| **Phones** | Scan the QR code on the TV (or type its 6-character code), or `PLAYER_PASSWORD` | `/play` only |
| **TV** | A one-time pairing code from **Settings → Devices** | `/board` only |

- **Super admins** are the Google accounts in the `ADMIN_EMAIL` secret
  (comma-separated for more than one). Only they see **Settings → Hosts**, where
  they add and remove the accounts that can host. Removing someone signs them
  out within seconds. Anyone else who signs in with Google is turned away.
- **Joining a game:** while a game is live, the TV shows a QR code and the host
  screen shows the same code. A new code is made for every game, and the host
  can make another at any time. Phones that already joined stay in. **Show on
  TV** puts the QR full screen for latecomers and hides it when the next clue is
  picked.
- **Pairing the TV:** **Settings → Devices → Get a pairing code**, then type it
  on the TV's unlock screen. It works once, within 10 minutes. A paired TV
  can't reach the host controls, so the remote can't end your game.
- **Sign out all devices** (Settings → Devices) signs out every phone, TV and
  host browser except the one you click it from.
- **Guessing is rate limited:** 10 wrong codes from one network locks that
  network out for 10 minutes.
- `PLAYER_PASSWORD` is optional. Without it, phones join only with the code.

### Setting up Google sign-in

1. In the [Google Cloud console](https://console.cloud.google.com/), create a
   project (or pick one).
2. **APIs & Services → OAuth consent screen**: choose *External*, fill in the
   app name and your email, and add the scopes `openid` and `email`. Then
   **Publish app**. With only these basic scopes, Google doesn't need to review
   it. (Left in *Testing*, only the test users you list can sign in.)
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**,
   type *Web application*. Under **Authorized redirect URIs** add
   `https://<your-site>/auth/google/callback` (and
   `http://localhost:3000/auth/google/callback` to use Google locally too).
4. Copy the client ID and secret into the Worker:

   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put ADMIN_EMAIL     # your Google account
   ```

If `ADMIN_EMAIL` or the Google secrets are missing, the unlock page says so
instead of showing the sign-in button. The cookie-signing key is generated
automatically and kept in D1.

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
- **Rules for new quizzes**: whether wager clues are on, one winner per clue, and
  the answer countdown.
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
| `npm run test:browser` | One short game on the real screens (TV, host, two phones) in Chromium, against its own throwaway D1. First time: `npx playwright install chromium`. Stop `npm run dev` first |
| `npm run lint` | ESLint |
| `npm run preview` | Full Workers runtime locally (OpenNext build) |
| `npm run deploy` | From an up-to-date `main`: build it in a clean checkout and deploy it to Cloudflare Workers (`-- --build-only` builds any branch without deploying) |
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

Issues and PRs are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Before
opening a PR, run `npx tsc --noEmit`, `npm run lint` and `npm test` (CI runs
all three, plus `npm run test:browser`). Changes to the game flow should come with new checks in
`scripts/e2e-game.ts`.

## License

[MIT](LICENSE)
