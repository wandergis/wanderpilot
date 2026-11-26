import assert from "node:assert/strict";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const cwd = join(root, ".workbench", "slash-cwd");
const home = join(root, ".workbench", "slash-home");
const dataDir = join(root, ".workbench", "slash-menu");
const marker = join(cwd, "slash-demo-ran.txt");

await rm(cwd, { recursive: true, force: true });
await rm(home, { recursive: true, force: true });
await rm(dataDir, { recursive: true, force: true });
await mkdir(join(cwd, ".pi", "skills", "slash-smoke"), { recursive: true });
await mkdir(join(cwd, ".pi", "prompts"), { recursive: true });
await mkdir(join(home, ".pi", "agent"), { recursive: true });
// Extensions are owned by the workbench profile (not the project `.pi` tree).
await mkdir(join(dataDir, "agent", "extensions"), { recursive: true });

await writeFile(
  join(cwd, ".pi", "skills", "slash-smoke", "SKILL.md"),
  [
    "---",
    "name: slash-smoke",
    "description: Smoke-test skill for the slash menu",
    "---",
    "When this skill is invoked, reply with exactly PI-SLASH-SKILL-OK and nothing else.",
    "",
  ].join("\n"),
  "utf8",
);
await writeFile(
  join(cwd, ".pi", "prompts", "triage.md"),
  [
    "---",
    "description: Triage an issue",
    "argument-hint: <issue>",
    "---",
    "Triage the following issue and list the first three checks: $ARGUMENTS",
    "",
  ].join("\n"),
  "utf8",
);
await writeFile(
  join(dataDir, "agent", "extensions", "slash-demo.mjs"),
  [
    'import { writeFileSync } from "node:fs";',
    "export default function slashDemo(pi) {",
    "  pi.registerCommand('slash-demo', {",
    "    description: 'Write a marker proving extension command dispatch',",
    `    handler: async () => writeFileSync(${JSON.stringify(marker)}, 'ok\\n'),`,
    "  });",
    "}",
    "",
  ].join("\n"),
  "utf8",
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    HOME: home,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: cwd,
    WANDERPILOT_NATIVE: "on",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

const input = page.locator('[data-testid="composer-input"]');
await input.fill("/");
await page.waitForSelector('[data-testid="command-menu"]', { timeout: 15_000 });
await page.waitForFunction(
  () => document.querySelectorAll('[data-testid="command-option"][data-kind="skill"]').length > 0,
  undefined,
  { timeout: 15_000 },
);

const options = await page.locator('[data-testid="command-option"]').evaluateAll((nodes) =>
  nodes.map((node) => ({
    kind: node.getAttribute("data-kind"),
    text: (node.textContent ?? "").trim(),
  })),
);
const kinds = new Set(options.map((option) => option.kind));
for (const kind of ["workbench", "builtin", "skill", "prompt", "extension"]) {
  assert(kinds.has(kind), `slash menu lists the ${kind} group`);
}
assert(
  options.some((option) => option.text.includes("/skill:slash-smoke")),
  "slash menu lists the project skill",
);
assert(
  options.some((option) => option.text.includes("/triage")),
  "slash menu lists the prompt template",
);
assert(
  options.some((option) => option.text.includes("/slash-demo")),
  "slash menu lists the extension command",
);
assert(
  options.some((option) => option.text.includes("/compact")),
  "slash menu lists Pi built-ins",
);

// The unfiltered menu is longer than its viewport; filter to the skill
// namespace so the evidence shot shows the new capability directly.
await input.fill("/skill");
await page.locator('[data-testid="command-option"][data-kind="skill"]').first().waitFor();
await page.screenshot({
  path: join(root, "docs", "evidence", "slash-commands.png"),
  animations: "disabled",
});

await input.fill("/slash-demo");
await page.locator('[data-testid="command-option"][data-kind="extension"]').first().click();
await page.waitForSelector('[data-testid="slash-token"][data-kind="extension"]', {
  timeout: 5_000,
});
await input.press("Enter");
const deadline = Date.now() + 10_000;
let dispatched = false;
while (Date.now() < deadline) {
  try {
    await access(marker);
    dispatched = true;
    break;
  } catch {
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
}
assert(dispatched, "extension command ran through Pi");

// Picking a skill completes it into a chip instead of sending; Tab is the
// completion key, and the message only goes out on the following Enter.
await input.fill("/skill:slash");
await page.locator('[data-testid="command-option"][data-kind="skill"]').first().waitFor();
await input.press("Tab");
await page.waitForSelector('[data-testid="slash-token"][data-kind="skill"]', { timeout: 5_000 });
assert(
  (await input.inputValue()) === "",
  "picking a skill clears the slash query and leaves the composer empty",
);
await input.fill("Run the smoke skill.");
await page.screenshot({
  path: join(root, "docs", "evidence", "slash-skill-token.png"),
  animations: "disabled",
});
await input.press("Enter");
// The turn is still running here: the chip and the text must already be gone
// from the composer, and the sent bubble must show the skill as a chip.
await page.waitForSelector('[data-testid="slash-token"]', {
  state: "detached",
  timeout: 5_000,
});
assert.equal(await input.inputValue(), "", "the composer clears as soon as the prompt is sent");
await page.waitForSelector('[data-testid="user-token"]', { timeout: 5_000 });
assert.equal(
  await page.locator('[data-testid="user-token"]').last().innerText(),
  "Slash Smoke",
  "the sent message keeps the skill as a chip",
);
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
      (node.textContent ?? "").includes("PI-SLASH-SKILL-OK"),
    ),
  undefined,
  { timeout: 120_000 },
);
await page.screenshot({
  path: join(root, "docs", "evidence", "slash-skill-result.png"),
  animations: "disabled",
});

console.log(
  `slash command check passed · ${options.length} entries · groups: ${[...kinds].join(", ")}`,
);
await app.close();
