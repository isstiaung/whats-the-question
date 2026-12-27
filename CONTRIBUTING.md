# Contributing

Thanks for helping out. Bug reports, fixes and ideas are all welcome.

## Before you start

- **Small fixes** (a bug, a typo, a layout glitch): open a pull request
  directly.
- **Anything bigger** (a new feature, a new screen, a change to how a game
  plays): open an issue first so we can agree on the approach before you
  spend time on it. `CLAUDE.md` lists what the game deliberately doesn't do
  (no buzzers, no websockets, no player accounts), so check there too.

## Making a change

1. Follow the [Quick start](README.md#quick-start-local) to run it locally.
2. Keep pull requests focused: one fix or feature each.
3. Before you open the PR, run all three checks. CI runs them too:

   ```bash
   npx tsc --noEmit
   npm run lint
   npm test
   ```

   CI also plays one short game in a real browser. If you changed a screen, run
   it yourself with `npm run test:browser` (see the README's command table).

4. If you change the game flow or scoring (`src/lib/game.ts`,
   `src/lib/queries.ts`), add checks for it in `scripts/e2e-game.ts`.
5. In the PR, say what you changed, why, and how you tested it: which screens
   (TV, host, phone) and which browsers or devices.

## Ground rules

`CLAUDE.md` is the detailed spec. The rules that trip people up most:

- **Raw SQL, no ORM.** SQL lives in `src/lib` (`game.ts` for writes and the
  state machine, `queries.ts` for poll payloads).
- **Polling only**, one endpoint per screen. Don't add endpoints or shorten
  the interval; the free-tier request budget depends on it.
- **Never leak answers early.** Redaction happens server-side in
  `queries.ts`. The TV never gets an answer before the reveal, and phones
  never see a verdict before it's final.
- **Fail loudly.** Throw a `GameError` when an invariant breaks. No
  placeholder UI and no TODO comments.
- **No trademarked names anywhere.** The TV show this format comes from, and
  its names for the rounds and wager clues, never appear in the repo: UI text,
  code, comments, sample quizzes or generated titles. `npm test` checks every
  file (the README notice and the two Cloudflare names in `wrangler.jsonc` are
  the exceptions). Use the configurable terms (`roundLabel`, `terms.wagerClue`,
  `terms.finalRound`).
- **No copyrighted media** in the repo, theme music included.
- **Comments explain why**, not what.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
