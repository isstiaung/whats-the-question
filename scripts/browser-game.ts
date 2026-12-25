// One short game on the real screens: a TV, a host and two phones in Chromium,
// against `next dev` on its own port and a throwaway D1 (.wrangler/browser).
// Run: npm run test:browser   (rebuilds that D1 from migrations + seeds, then runs this)
// Rules and payloads are covered by e2e-game.ts; this checks the screens themselves:
// sign-in, joining, dropped connections, judging, fixing a verdict, wagers, the podium.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import type { BoardPayload, HostPayload } from "../src/lib/types";

const PORT = Number(process.env.BROWSER_TEST_PORT ?? 3417);
const ORIGIN = `http://localhost:${PORT}`;
const SHOTS = ".wrangler/browser/failure";
const STEP_MS = 45_000; // only ever reached on a failure: a first visit compiles the page, and the machine may be busy

/** `next dev` with its own database and sign-in; nothing from .env decides who may host. */
function startServer(): { server: ChildProcess; output: () => string } {
  let log = "";
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], {
    env: {
      ...process.env,
      LOCAL_D1_PATH: ".wrangler/browser/v3",
      ADMIN_EMAIL: "host@example.com",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      PLAYER_PASSWORD: "",
      CLAUDE_BIN: "/usr/bin/false", // the Studio is opened, but nothing may ever be generated
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true, // its own process group, so stopping it stops Next's workers too
  });
  server.stdout!.on("data", (d) => (log += d));
  server.stderr!.on("data", (d) => (log += d));
  return { server, output: () => log };
}

function stopServer(server: ChildProcess) {
  if (server.exitCode !== null || !server.pid) return;
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {
    // Already gone.
  }
}

async function waitFor<T>(what: string, read: () => T | null | undefined | false | Promise<T | null | undefined | false>, ms = STEP_MS): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const sees = (page: Page, text: string | RegExp) => page.getByText(text).first().waitFor({ timeout: STEP_MS });
const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).first().click();

function expect(what: string, ok: boolean) {
  if (!ok) throw new Error(`Expected: ${what}`);
}

const pages: Record<string, Page> = {};
let step = "start the server";
const done: string[] = [];
function begin(name: string) {
  if (step !== "start the server") console.log(`  ✓ ${step}`);
  done.push(step);
  step = name;
}

async function play(browser: Browser, output: () => string) {
  const open = async (name: string, viewport: { width: number; height: number }): Promise<{ page: Page; context: BrowserContext }> => {
    const context = await browser.newContext({ viewport, baseURL: ORIGIN });
    context.setDefaultTimeout(STEP_MS);
    const page = await context.newPage();
    page.on("pageerror", (err) => crashes.push(`${name}: ${err.message}`));
    pages[name] = page;
    return { page, context };
  };
  const crashes: string[] = [];
  const phone = { width: 390, height: 844 };

  begin("the host signs in");
  const { page: host, context: hostContext } = await open("host", { width: 1280, height: 900 });
  await host.goto("/auth/google?from=/settings");
  const link = await waitFor("the dev sign-in link", () => output().match(/http:\/\/\S*\/auth\/google\?\S*dev=\w+/)?.[0]);
  await host.goto(link);
  await press(host, "Get a pairing code");
  const pairCode = (await host.getByText(/^[A-Z0-9]{3} [A-Z0-9]{3}$/).first().innerText()).replace(" ", "");
  const poll = async (): Promise<HostPayload> => (await hostContext.request.get("/api/poll/host")).json();

  begin("the TV pairs with a one-time code");
  const { page: tv, context: tvContext } = await open("tv", { width: 1280, height: 720 });
  await tv.goto("/unlock");
  expect("search engines are told not to list the site", (await tv.locator('meta[name="robots"]').getAttribute("content"))?.includes("noindex") === true);
  await tv.getByLabel("Code from the TV").fill(pairCode);
  await press(tv, "Let me in");
  await sees(tv, "Waiting for the host to start a game");

  begin("the host starts a game and two phones join");
  await host.goto("/host");
  await press(host, "Start game");
  const joinCode = await waitFor("a join code", async () => (await poll()).joinCode);
  const join = async (key: string, name: string) => {
    const opened = await open(key, phone);
    await opened.page.goto(`/join?code=${joinCode}`);
    await opened.page.getByLabel("Your name").fill(name);
    await press(opened.page, "Join the game");
    return opened;
  };
  const { page: maya } = await join("maya", "Maya");
  const { page: theo, context: theoContext } = await join("theo", "Theo");
  await sees(tv, "Maya");
  await sees(tv, "Theo");

  begin("a picture is added to a clue in the Studio");
  const quizId = (await poll()).run!.quizId;
  await host.goto(`/studio/${quizId}`);
  await press(host, /^\$200\b/);
  await host.getByLabel("Add a picture").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: await tv.screenshot() });
  await host.getByAltText("This clue's picture").waitFor();
  await host.goto("/host");

  begin("wager clues are unmarked until the host asks");
  await press(host, "Show where"); // the board has rendered once this exists
  const marks = host.getByText("DD", { exact: true }).filter({ visible: true }); // the phone layout has its own, hidden
  await marks.first().waitFor();
  await press(host, "Hide where");
  expect("no wager clue marked on the host's grid", (await marks.count()) === 0);

  /** Clicks the first unplayed clue of the wanted kind on the host's grid. */
  const pick = async (wager: boolean) => {
    const { categories } = await poll();
    for (const [column, category] of categories.entries()) {
      const clue = category.clues.find((c) => c.isDailyDouble === wager && !c.isPlayed);
      if (!clue) continue;
      await host.getByRole("button", { name: `$${clue.value!.toLocaleString()}` }).nth(column).click();
      await waitFor("the clue to open", async () => (await poll()).run?.activeClueId === clue.id);
      return clue.value!;
    }
    throw new Error("No such clue on the board");
  };
  const scoreOf = async (name: string) => (await poll()).players.find((p) => p.name === name)?.score;
  const expectScores = async (mayaScore: number, theoScore: number) => {
    const got = [await scoreOf("Maya"), await scoreOf("Theo")];
    expect(`scores Maya ${mayaScore}, Theo ${theoScore} (got ${got})`, got[0] === mayaScore && got[1] === theoScore);
  };
  const answer = async (page: Page, text: string) => {
    await page.getByLabel("Your answer").fill(text);
    await press(page, "Lock it in");
    await sees(page, "Locked in");
  };

  begin("a phone that loses its connection says so and keeps the answer");
  await host.getByLabel("Answer countdown").selectOption("60");
  await waitFor("the countdown rule", async () => (await poll()).quiz?.rules.answerSeconds === 60);
  const value = await pick(false);
  for (const page of [tv, host, theo]) {
    await page.getByRole("timer").waitFor();
    const picture = page.getByAltText("Picture for this clue");
    await picture.waitFor();
    await waitFor("the picture to load", () => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth > 0));
  }
  // The picture gives way: nothing on the TV may slide under the score bar.
  const barTop = (await tv.getByTitle("Show the join QR full screen").boundingBox())!.y;
  const lastLine = (await tv.getByText(/answers? in$/).boundingBox())!;
  expect("the TV's question, picture and countdown all fit above the score bar", lastLine.y + lastLine.height <= barTop);
  await theo.getByLabel("Your answer").fill("Theo's answer");
  await theoContext.setOffline(true);
  await press(theo, "Lock it in");
  await sees(theo, "Couldn't send");
  await sees(theo, "Reconnecting");
  expect("the typed answer is still there", (await theo.getByLabel("Your answer").inputValue()) === "Theo's answer");
  await theoContext.setOffline(false);
  await theo.getByText("Reconnecting").waitFor({ state: "hidden" });
  await press(theo, "Lock it in");
  await sees(theo, "Locked in");
  await answer(maya, "Maya's answer");

  begin("the TV shows it is reconnecting, then recovers");
  await tvContext.setOffline(true);
  await sees(tv, "Reconnecting");
  await tvContext.setOffline(false);
  await tv.getByText("Reconnecting").waitFor({ state: "hidden" });

  begin("the host judges and the TV reveals the answer");
  const secret = async () => (await poll()).activeClueFull?.answer ?? null;
  expect("the host can't see the answer while phones are answering", (await secret()) === null);
  await press(host, "Lock answers & judge");
  const rightAnswer = await waitFor("the answer to reach the host", secret);
  const tvPayload = (await (await tvContext.request.get("/api/poll/board")).json()) as BoardPayload;
  expect("the TV has no answer while judging", tvPayload.revealAnswer === null);
  await press(host, /✗ Incorrect/); // Theo answered first
  await host.getByRole("button", { name: /✗ Incorrect/, pressed: true }).waitFor();
  await host.getByRole("button", { name: /✓ Correct/ }).nth(1).click();
  await press(host, "Apply Scores");
  await tv.getByRole("heading", { name: rightAnswer, exact: true }).waitFor();
  await expectScores(value, -value);

  begin("the host fixes a wrong verdict and the clue is re-scored");
  await press(host, "Fix the verdict for Theo");
  await press(host, "✓ Correct");
  await sees(host, "Right, but Theo was faster");
  await sees(tv, "Theo was faster");
  await sees(maya, "But Theo was faster");
  await expectScores(0, value);
  await press(host, "Back to Board");

  begin("a wager clue takes wagers and hides its question (hosted from a phone)");
  await host.setViewportSize(phone);
  const fits = async (what: string) =>
    expect(`${what} fits a phone's width`, await host.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await host.getByRole("button", { name: "One winner per clue" }).waitFor();
  await fits("the host board");
  await pick(true);
  const wager = async (page: Page, amount: number) => {
    await page.getByLabel("Your wager").fill(String(amount));
    await press(page, "Place wager");
    await sees(page, "Wager placed");
  };
  await wager(maya, 300);
  await wager(theo, 100);
  await sees(tv, "Place your wagers on your phones");
  expect("the host doesn't see the question yet", (await poll()).activeClueFull?.question === null);
  await press(host, "Reveal Question");
  await answer(maya, "Maya's wager answer");
  await press(host, "Lock answers & judge");
  // Theo wagered but never answered: still judged, and the wager is lost.
  await host.getByText("No answer (wagered").waitFor();
  await fits("the judges' table");
  await host.getByRole("button", { name: /✓ Correct/ }).first().click();
  await host.getByRole("button", { name: /✓ Correct/, pressed: true }).waitFor();
  await host.getByRole("button", { name: /✗ Incorrect/ }).nth(1).click();
  await press(host, "Apply Scores");
  await press(host, "Back to Board");
  await expectScores(300, value - 100);
  await host.setViewportSize({ width: 1280, height: 900 });

  begin("rejoining in capitals moves the player to the new phone");
  const { page: maya2 } = await join("maya-2", "MAYA");
  await sees(maya, "playing on another phone");
  expect("still two players", (await poll()).players.length === 2);

  begin("the final round and the podium");
  for (const next of ["DOUBLE_JEOPARDY", "FINAL_JEOPARDY"]) {
    await press(host, /^End round early/);
    await press(host, "Sure? End round now");
    await waitFor(`round ${next}`, async () => (await poll()).run?.activeRound === next);
  }
  await press(host, /^Begin /);
  await wager(maya2, 300);
  await wager(theo, 0);
  await press(host, "Reveal Question");
  await answer(maya2, "Maya's final answer");
  await answer(theo, "Theo's final answer");
  await press(host, "Lock answers & judge");
  await press(host, /✓ Correct/);
  await host.getByRole("button", { name: /✓ Correct/, pressed: true }).waitFor();
  await host.getByRole("button", { name: /✗ Incorrect/ }).nth(1).click();
  await press(host, "Apply Scores");
  await press(host, "End Game 🎉"); // not the header's "End game"
  await sees(tv, "Game Over!");
  await expectScores(600, value - 100);
  await sees(tv, "Biggest wager won");

  begin("the recap, for a phone and for the host");
  await maya2.getByRole("link", { name: "See every clue and answer" }).click();
  await sees(maya2, rightAnswer);
  await sees(maya2, "Maya's final answer");
  await tv.goto("/recap");
  await tv.waitForURL("**/board"); // the TV's role stops at the board
  await host.goto("/leaderboard");
  await host.getByRole("cell", { name: "Maya", exact: true }).waitFor();
  await host.goto("/recap");
  await sees(host, "Theo's answer");

  begin("no screen crashed along the way");
  expect(`no page errors (got ${crashes.join("; ")})`, crashes.length === 0);
  begin("done");
}

async function main() {
  const { server, output } = startServer();
  process.on("exit", () => stopServer(server));
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(1));
  let browser: Browser | null = null;
  try {
    await waitFor("the dev server", async () => {
      if (server.exitCode !== null) throw new Error("The dev server stopped (is another `next dev` running in this folder?)");
      return fetch(`${ORIGIN}/unlock`).then((r) => r.ok, () => false);
    }, 90_000);
    browser = await chromium.launch();
    await play(browser, output);
    console.log(`\n${done.length - 1} browser steps passed`);
  } catch (err) {
    console.error(`  ✗ ${step}\n`, err);
    mkdirSync(SHOTS, { recursive: true });
    for (const [name, page] of Object.entries(pages)) await page.screenshot({ path: `${SHOTS}/${name}.png` }).catch(() => {});
    console.error(`\nScreenshots: ${SHOTS}\nServer output (end):\n${output().replace(/dev=\w+/g, "dev=…").slice(-2000)}`);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    stopServer(server);
  }
}

main();
