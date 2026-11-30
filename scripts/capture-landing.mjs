/**
 * Regenerates every screenshot the landing page shows (`landing/index.html`).
 *
 * Run with `node scripts/capture-landing.mjs`. All shots come from a real build
 * driving a real profile in `.workbench/`, so the page cannot drift into showing
 * features that only exist in a mockup.
 *
 * Three things this exists to prevent:
 *
 * - The old `docs/evidence/` captures predate the rename and still show the
 *   "Pi Workbench" window title and a `pi-bot-buddy` workspace. Re-using them
 *   advertises a product that no longer exists.
 * - Two figures pointed at files that were never captured at all
 *   (`widget-conversation.png`, `76-hunk-revert.png`), so they rendered blank.
 * - The page quoted counts (20 plugins, 14 slots, 3 themes, 44 test files) that
 *   the repository had long outgrown.
 *
 * Output goes to `docs/screenshots/`, which is tracked. `docs/evidence/` is
 * gitignored and only meaningful for the commit that produced it.
 *
 * The diff, widget and conversation shots need a real model turn: they are not
 * fabricated. Set `OPENAI_BASE_URL` at a gateway that serves the model below, or
 * run the local magpie gateway the app ships against.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "docs", "screenshots");
/*
 * `/tmp`, not `os.tmpdir()`.
 *
 * `os.tmpdir()` honours `TMPDIR`, and on a machine where that points somewhere
 * under the home directory the capture bakes the real user name into the
 * address bar, the titlebar and every path in the transcript. `/tmp` is the same
 * convention on every macOS box and carries nobody's name.
 */
const scratch = join("/tmp", "wanderpilot-landing-shots");

/** A model the local gateway actually serves. */
const MODEL = { provider: "magpie", id: "qwen-token-plan/deepseek-v4.1-flash-1017" };

/**
 * The workspace is `<tmp>/wanderpilot-landing-shots/workspace/wanderpilot`, so
 * the sidebar, the status bar and the titlebar all read `wanderpilot` from a
 * real path. It lives outside the repository on purpose: a bash card in the
 * conversation shot prints its own cwd, and an in-repo path would advertise
 * `.workbench/` scaffolding to anyone reading the landing page. The previous
 * captures showed `pi-bot-buddy`, which stopped existing when the repo was
 * renamed, and the harness path leaked into every one of them.
 */
const workspace = join(scratch, "workspace");
const project = join(workspace, "wanderpilot");

const MIDDLEWARE = `import type { Request, Response, NextFunction } from "./types";
import { verifyToken } from "./tokens";
import { logger } from "../logger";

const PUBLIC_PATHS = new Set(["/health", "/login"]);

export async function authenticate(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  const path = new URL(request.url, "http://localhost").pathname;
  if (PUBLIC_PATHS.has(path)) return next();

  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) {
    logger.warn("missing token", { path });
    return response.status(401).json({ error: "unauthorized" });
  }

  const claims = await verifyToken(token);
  if (!claims) {
    logger.warn("rejected token", { path });
    return response.status(401).json({ error: "expired" });
  }

  request.user = { id: claims.sub, scopes: claims.scope ?? [] };
  return next();
}
`;

/** The page the browser shot lands on — a local doc, not a request to the web. */
const API_DOC = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Auth API</title>
<style>
  :root { color-scheme: light }
  body { margin:0; padding:34px 40px; font:14px/1.65 -apple-system, "Segoe UI", sans-serif;
         color:#1a1a1a; background:#fbfbfa; max-width:660px }
  h1 { font-size:22px; letter-spacing:-.01em; margin:0 0 4px }
  p.lede { color:#666; margin:0 0 26px }
  h2 { font-size:12px; text-transform:uppercase; letter-spacing:.08em; color:#888;
       margin:26px 0 8px; font-weight:650 }
  code { font-family:ui-monospace, monospace; font-size:12.5px; background:#eef0ee;
         border-radius:4px; padding:1px 5px }
  table { border-collapse:collapse; width:100%; font-size:13px }
  td { padding:6px 0; border-bottom:1px solid #e8e8e6 }
  td:first-child { font-family:ui-monospace, monospace; font-size:12px; width:120px;
                   color:#0a58ca }
  .note { margin-top:24px; padding:10px 12px; background:#fff6e5; border-radius:6px;
          font-size:12.5px; color:#7a5b12 }
</style>
<h1>Auth API</h1>
<p class="lede">Token issuing and verification for the public gateway.</p>

<h2>Endpoints</h2>
<table>
  <tr><td>POST /login</td><td>Exchange credentials for a signed token.</td></tr>
  <tr><td>POST /metrics</td><td>Push counters. Public — no token required.</td></tr>
  <tr><td>GET /health</td><td>Liveness probe.</td></tr>
  <tr><td>GET /session</td><td>Claims for the current token.</td></tr>
</table>

<h2>Rules</h2>
<p>A token shorter than 16 characters is rejected. This is a shape check, not a
secret: the signature is what makes a token valid, and a short one is a symptom of
a truncated header rather than an attack.</p>
<div class="note">Tokens are <code>Bearer</code> prefixed. Missing prefix is a 401, not a 403.</div>
</html>`;

const FIXTURES = {
  "docs/api.html": API_DOC,
  "src/auth/middleware.ts": MIDDLEWARE,
  "src/auth/tokens.ts": `import { createHmac, timingSafeEqual } from "node:crypto";

export interface Claims {
  sub: string;
  scope?: string[];
  exp: number;
}

const secret = () => process.env.AUTH_SECRET ?? "";

export async function verifyToken(token: string): Promise<Claims | null> {
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const given = Buffer.from(signature);
  const want = Buffer.from(expected);
  if (given.length !== want.length) return null;
  if (!timingSafeEqual(given, want)) return null;

  const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as Claims;
  if (claims.exp * 1000 < Date.now()) return null;
  return claims;
}
`,
  "src/auth/middleware.test.ts": `import { describe, expect, it } from "vitest";
import { authenticate } from "./middleware";

describe("authenticate", () => {
  it("lets public paths through", async () => {
    const next = vi.fn();
    await authenticate(request("/health"), fakeResponse(), next);
    expect(next).toHaveBeenCalledOnce();
  });

  it("rejects a missing token", async () => {
    const response = fakeResponse();
    await authenticate(request("/private"), response, vi.fn());
    expect(response.status).toHaveBeenCalledWith(401);
  });
});
`,
  "src/usage/aggregate.ts": `import type { Session, Bucket } from "./types";

/**
 * Turns raw session records into one bucket per day, so the usage page paints a
 * heatmap without re-reading every file on each range change.
 */
export function bucketByDay(sessions: Session[], days: number): Bucket[] {
  const buckets = new Map<string, Bucket>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const key = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    buckets.set(key, { day: key, input: 0, output: 0, cost: 0, turns: 0 });
  }

  for (const session of sessions) {
    const bucket = buckets.get(session.startedAt.slice(0, 10));
    if (!bucket) continue;
    bucket.input += session.usage.input;
    bucket.output += session.usage.output;
    bucket.cost += session.usage.cost.total;
    bucket.turns += 1;
  }

  return [...buckets.values()];
}
`,
};

/**
 * A session id shaped like the ones Pi actually writes.
 *
 * The sidebar prints `shortId(id)` under each title so a session can be found by
 * the id in its file name. `seed-7` was a real id as far as the app was
 * concerned, so the sidebar dutifully printed `seed-7 · 2 msg · 1h` down the
 * whole list — a capture artefact that reads as a product bug to anyone looking
 * at the README.
 */
const sessionId = (d) => {
  const stamp = (Date.now() - d * 86_400_000).toString(16).padStart(12, "0");
  const tail = (d * 0x9e3779b1 + 0x1234567).toString(16).padStart(12, "0").slice(-12);
  return `${stamp.slice(0, 8)}-${stamp.slice(8, 12)}-${tail.slice(0, 4)}-${tail.slice(4, 8)}-${tail.slice(8, 12)}${d.toString(16).padStart(4, "0")}`;
};

/**
 * A plausible history for the sidebar and the usage page.
 *
 * Frames carry the fields Pi writes, so the usage scanner parses them through
 * its real path. Nothing here is invented at render time.
 */
function seedSessions(language = "en") {
  /*
   * Titles are the user's own words, so they follow the interface language.
   *
   * A Chinese capture showing a sidebar of English session titles reads as an
   * untranslated app rather than as a bilingual one — the interface language
   * says nothing about the language a person types in, but a screenshot cannot
   * make that distinction on its own.
   */
  const prompts =
    language === "zh-CN"
      ? [
          "把鉴权中间件改用新的 token 结构",
          "文件很长时 diff 面板为什么会跳动",
          "给命令面板加一个快捷键",
          "外部重命名之后文件树不刷新",
          "用量页在历史很多时很慢",
          "给 MCP 改名这条路径补测试",
          "让浏览器面板记住宽度",
          "会话恢复的测试时好时坏",
        ]
      : [
          "Refactor the auth middleware to use the new token shape",
          "Why does the diff panel scroll jump on long files?",
          "Add a keyboard shortcut for the command palette",
          "The file tree does not refresh after an external rename",
          "Speed up the usage page on a large history",
          "Write tests for the MCP rename path",
          "Make the browser panel remember its width",
          "Investigate the flaky session restore test",
        ];
  const models = [
    "qwen-token-plan/deepseek-v4.1-flash-1017",
    "codingplan/glm-5",
    "codingplan/qwen3.7-plus",
  ];
  /**
   * A session id shaped like the ones Pi actually writes.
   *
   * The sidebar prints `shortId(id)` under each title so a session can be found
   * by the id in its file name. `seed-7` was a real id as far as the app was
   * concerned, so the sidebar dutifully printed `seed-7 · 2 msg · 1h` down the
   * whole list — a capture artefact that reads as a product bug to anyone
   * looking at the README.
   */
  const files = [];
  for (let d = 13; d >= 0; d -= 1) {
    const at = new Date(Date.now() - d * 86_400_000 - 3_600_000);
    const lines = [
      JSON.stringify({ type: "session", version: 3, id: sessionId(d), timestamp: at.toISOString(), cwd: project }),
      JSON.stringify({
        type: "message",
        id: `u-${sessionId(d)}`,
        timestamp: at.toISOString(),
        message: { role: "user", content: [{ type: "text", text: prompts[d % prompts.length] }] },
      }),
    ];
    const turns = 1 + ((d * 3) % 4);
    for (let i = 0; i < turns; i += 1) {
      const input = 4200 + ((d * 977 + i * 313) % 26000);
      const cacheRead = Math.floor(input * 0.72);
      const output = 180 + ((d * 53 + i * 89) % 760);
      lines.push(
        JSON.stringify({
          type: "message",
          id: `m-${sessionId(d)}-${i}`,
          timestamp: new Date(at.getTime() + i * 900_000).toISOString(),
          message: {
            role: "assistant",
            provider: "magpie",
            model: models[(d + i) % models.length],
            durationMs: 1800 + ((d * 31 + i * 47) % 2600),
            thinkingLevel: ["low", "medium", "high"][i % 3],
            usage: {
              input,
              output,
              cacheRead,
              cacheWrite: 0,
              reasoning: 0,
              totalTokens: input + output + cacheRead,
              cost: {
                input: input * 3e-8,
                output: output * 6e-7,
                cacheRead: cacheRead * 3e-9,
                cacheWrite: 0,
                total: input * 3e-8 + output * 6e-7 + cacheRead * 3e-9,
                totalFromProvider: false,
              },
            },
          },
        }),
      );
    }
    files.push({
      name: `${at.toISOString().replace(/[:.]/g, "-")}_${sessionId(d)}.jsonl`,
      body: `${lines.join("\n")}\n`,
    });
  }
  return files;
}

async function resetWorkspace() {
  await rm(workspace, { recursive: true, force: true });
  for (const [path, body] of Object.entries(FIXTURES)) {
    const target = join(project, path);
    await mkdir(join(target, ".."), { recursive: true });
    await writeFile(target, body, "utf8");
  }
}

/**
 * The gateway's own model list, in the shape a saved provider stores.
 *
 * Read live because a capture is a claim about what the app shows today; a list
 * copied in here would be a claim about the day it was copied.
 */
async function gatewayModels() {
  try {
    const response = await fetch("http://127.0.0.1:3425/v1/models");
    if (!response.ok) return [];
    const body = await response.json();
    return (body.data ?? []).map((model) => ({
      id: model.id,
      name: model.display_name ?? model.id,
      contextWindow: model.context_length ?? model.context_window ?? 1_000_000,
    }));
  } catch {
    return [];
  }
}

async function prepareProfile(name, { language = "en" } = {}) {
  const dataDir = join(scratch, name);
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(join(dataDir, "sessions"), { recursive: true });
  for (const file of seedSessions(language)) {
    await writeFile(join(dataDir, "sessions", file.name), file.body, "utf8");
  }
  await writeFile(
    join(dataDir, "settings.json"),
    `${JSON.stringify(
      {
        language,
        /*
         * Reply language is its own setting, and it defaults to following the
         * system. Left unset on a Chinese machine, an English capture came back
         * with a Chinese session title and a Chinese closing summary — the
         * interface was English, the model was not, and the figure read as a
         * half-translated app.
         */
        replyLanguage: language,
        model: MODEL,
        projectAliases: { [project]: "wanderpilot" },
        recentWorkspaces: [project],
        lastWorkspace: project,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  /*
   * The gateway provider itself.
   *
   * `settings.json` names `magpie/…` as the model, but a provider is owned by
   * the `builtin.providers` plugin — a fresh profile has none, so the saved
   * model resolved to "Unknown model" and the Overview panel showed "Model:
   * Not selected" over a profile that had one. Writing the provider the same
   * shape the plugin stores it makes the shots represent an installed app.
   *
   * The model list is read from the gateway rather than written here. A
   * hardcoded list would be one machine's snapshot presented as a fact about
   * everyone's — the exact mistake that made the provider preset hardcode five
   * models. `null` when the gateway is not up: the shots that need a live turn
   * fail loudly on their own, and the ones that do not still capture.
   */
  await writeFile(
    join(dataDir, "plugin-state.json"),
    `${JSON.stringify(
      {
        data: {
          "builtin.providers": {
            version: 1,
            providers: [
              {
                id: MODEL.provider,
                name: "Magpie",
                api: "openai-completions",
                baseUrl: "http://127.0.0.1:3425/v1",
                apiKey: "magpie",
                icon: "magpie",
                models: await gatewayModels(),
              },
            ],
          },
        },
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  return dataDir;
}

async function launch(dataDir) {
  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: project,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: dataDir,
      WANDERPILOT_CWD: project,
      WANDERPILOT_NATIVE: "off",
    },
  });
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  // Boot registers providers, loads plugins and paints the restored transcript;
  // shooting earlier catches a half-drawn window.
  await page.waitForTimeout(9000);
  /*
   * Pin the model again once providers are actually registered.
   *
   * `settings.json` carries `model: MODEL`, but boot restores it before the
   * gateway's provider exists, and an unavailable model is dropped rather than
   * guessed at. The shot then showed "Model: Not selected" over a profile that
   * had a model saved — a capture-order artefact that reads as a broken app.
   */
  await page
    .evaluate(
      ([provider, id]) => window.workbenchBridge.invoke("agent:setModel", provider, id),
      [MODEL.provider, MODEL.id],
    )
    .catch((error) => console.log("[setModel]", error.message));
  await page.waitForTimeout(1200);
  return { app, page };
}

const command = (page, name, ...args) =>
  page.evaluate(
    ([id, rest]) => window.workbenchBridge.invoke("commands:invoke", id, ...rest),
    [name, args],
  );

const prompt = (page, text) =>
  page.evaluate((body) => window.workbenchBridge.invoke("agent:prompt", { text: body }), text);

/** Waits until the agent is idle again, so a shot never catches a live turn. */
async function settle(page, limitMs = 180_000) {
  const started = Date.now();
  while (Date.now() - started < limitMs) {
    const status = await page.evaluate(async () => (await window.workbenchBridge.invoke("snapshot")).status);
    if (status === "idle") {
      await page.waitForTimeout(1200);
      return true;
    }
    await page.waitForTimeout(1000);
  }
  return false;
}

/**
 * The diff, change-review and widget shots all need a real turn: they render
 * what the engine recorded, not what a script asserted. One profile is reused so
 * the diff from the edit is still on disk when the review opens.
 */
async function shootRealTurn(dataDir, wants = () => true) {
  const { app, page } = await launch(dataDir);
  try {
    await prompt(
      page,
      "Edit src/auth/middleware.ts: add \"/metrics\" to PUBLIC_PATHS, and reject tokens shorter than 16 characters by changing `if (!token) {` to `if (!token || token.length < 16) {`. Change nothing else. Use the edit tool.",
    );
    await settle(page);

    const heads = page.locator('[data-testid="tool-run-head"]');
    for (let i = 0; i < (await heads.count()); i += 1) {
      const head = heads.nth(i);
      if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
    }
    await page.waitForTimeout(1500);

    const card = page.locator('[data-testid="diff-card"]').last();
    if ((await card.count()) > 0 && !(await card.locator(".dc-body").isVisible())) {
      await card.locator(".dc-head").click();
      await page.waitForTimeout(2000);
    }

    // The conversation shot: a settled turn with cards, usage footer and artifact.
    //
    // `window.scrollTo` scrolls the document, and the transcript is not in it —
    // it lives in its own `.conversation-scroll` container. Scrolling the window
    // left the transcript where streaming had put it (at the bottom), so the
    // user's first message was cut off the top of every capture.
    await page.evaluate(() => {
      document.querySelector(".conversation-scroll")?.scrollTo(0, 0);
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(800);
    if (wants("04-conversation")) {
      await page.screenshot({ path: join(out, "04-conversation.png") });
      console.log("shot: 04-conversation");
    }

    // The review overlay reads the same diff list, so it is non-empty here.
    await command(page, "changes.review");
    await page.waitForTimeout(3000);
    if (wants("06-change-review")) {
      await page.screenshot({ path: join(out, "06-change-review.png") });
      console.log("shot: 06-change-review");
    }

    // Hunk-level revert: the review overlay lists each hunk with its own button.
    // This is a close-up of the diff plus that list, because the wide shot is
    // the previous figure and showing the same frame twice teaches nothing.
    // Selecting a line range to pin a comment needs a drag inside
    // @pierre/diffs' shadow root, which is too brittle to automate reliably.
    if (wants("07-hunk-revert")) {
      // The plugin's own root, not the backdrop: clipping the backdrop's corner
      // catches the page behind it and cuts the header off.
      const panel = page.locator('[data-pw-ui="changes-review"]').first();
      await panel.screenshot({ path: join(out, "07-hunk-revert.png") });
      console.log("shot: 07-hunk-revert");
    }

    await page.keyboard.press("Escape");
    await page.waitForTimeout(1200);

    await prompt(
      page,
      "Call show_widget exactly once. Title: 'Session cost'. The widget_code must be a fragment: a <style> first, then a single root div showing three rows — DeepSeek Flash, GLM-5, Qwen3.7 Plus — each with a token bar and a cost. No external libraries.",
    );
    await settle(page);
    const widget = page.locator('[data-testid="widget-card"]').last();
    if ((await widget.count()) > 0) {
      await widget.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2000);
    }
    if (wants("05-widget")) {
      await page.screenshot({ path: join(out, "05-widget.png") });
      console.log("shot: 05-widget");
    }
  } finally {
    await app.close();
  }
}

async function shootSimple(spec) {
  const dataDir = await prepareProfile(spec.file, { language: spec.language ?? "en" });
  const { app, page } = await launch(dataDir);
  try {
    if (spec.file === "03-file-tree") {
      await command(page, "files.open", "src/auth/middleware.ts");
      await page.waitForTimeout(2000);
      // Opening a file lands on the Artifacts tab; the tree is the other one.
      await page.locator('[data-pw-ui="files"] .f-tab[data-tab="files"]').click();
      await page.waitForTimeout(1500);
      // A collapsed tree shows one row and nothing else. @pierre/trees is
      // virtualised inside a shadow root and starts closed, so clicking folders
      // through the shadow boundary is not reliable. Its own search box is: a
      // query expands every ancestor of a match, which is what the shot needs.
      const search = page.locator('[data-pw-ui="files"] .f-tree input, [data-pw-ui="files"] input[placeholder]').first();
      await search.fill("auth");
      await page.waitForTimeout(1500);
    } else if (spec.file === "08-terminal") {
      await command(page, "terminal.new");
      await page.waitForTimeout(3000);
    } else if (spec.file === "09-browser") {
      await command(page, "browser.open");
      await page.waitForTimeout(3500);
      /*
       * Load the local doc the workspace already contains.
       *
       * An empty "New tab" is a true picture of the panel and a poor one of the
       * feature: the panel exists so the agent can read a page it is working on,
       * and that only shows when a page is open. `file://` keeps the capture
       * offline — a screenshot should not depend on a site staying up.
       */
      const address = page.locator('[data-pw-ui="browser"] .b-url input').first();
      await address.fill(`file://${join(project, "docs", "api.html")}`);
      await address.press("Enter");
      await page.waitForTimeout(3000);
    } else if (spec.file === "10-plugins") {
      await command(page, "customize.plugins");
      await page.waitForTimeout(3000);
    } else if (spec.file === "11-usage") {
      await command(page, "usage.open");
      await page.waitForTimeout(3500);
    } else if (spec.file === "12-providers") {
      await command(page, "providers.open");
      await page.waitForTimeout(2500);
      // The preset picker is the feature worth showing, not a 47-model list.
      const add = page.locator("[data-provider-add]").first();
      if (await add.count()) {
        await add.click();
        await page.waitForTimeout(1800);
      }
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(out, `${spec.file}.png`) });
    console.log("shot:", spec.file);
  } finally {
    await app.close();
  }
}

await mkdir(out, { recursive: true });
await resetWorkspace();

/**
 * `--only=07-hunk-revert,05-widget` regenerates just those files. A full run
 * boots the app eight times and drives two real turns, which is minutes; after
 * changing one caption there is no reason to pay that again.
 */
const only = process.argv
  .find((arg) => arg.startsWith("--only="))
  ?.slice("--only=".length)
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const wants = (file) => !only || only.includes(file);

for (const spec of [
  { file: "01-welcome-en", language: "en" },
  { file: "02-welcome-zh", language: "zh-CN" },
  { file: "03-file-tree" },
  { file: "08-terminal" },
  { file: "09-browser" },
  { file: "10-plugins" },
  { file: "11-usage" },
  { file: "12-providers" },
]) {
  if (wants(spec.file)) await shootSimple(spec);
}

const turnShots = ["04-conversation", "05-widget", "06-change-review", "07-hunk-revert"];
if (turnShots.some(wants)) {
  await resetWorkspace();
  await shootRealTurn(await prepareProfile("real-turn", { language: "en" }), wants);
}

await rm(workspace, { recursive: true, force: true });
console.log(`landing screenshots written to ${out}`);