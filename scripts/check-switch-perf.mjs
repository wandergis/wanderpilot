import assert from "node:assert/strict";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Measures what a session switch actually costs. The fixture copies the real
 * session store so the listing cache is exercised against the same 79 MB of
 * JSONL that made switching feel slow.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "switch-perf");
const source = join(
  process.env.HOME,
  "Library",
  "Application Support",
  "Pi Workbench",
  "workbench",
  "sessions",
);
const projectA = join(root, "..", "devx", "pi-test");
const projectB = root;

await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await cp(source, join(dataDir, "sessions"), { recursive: true });
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify(
    {
      lastWorkspace: projectA,
      recentWorkspaces: [projectA, projectB],
      language: "en",
      model: { provider: "workbench", id: "qoder/dfmodel" },
    },
    null,
    2,
  )}\n`,
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_CWD: projectA,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, values]) => window.workbenchBridge.invoke(name, ...values), [
      method,
      args,
    ]);

  const timeSwitch = async (label, path, id) => {
    const result = await page.evaluate(
      async ([projectPath, sessionId]) => {
        const start = performance.now();
        await window.workbenchBridge.invoke("workspace:open-session", projectPath, sessionId);
        const ipc = performance.now() - start;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return { ipc, painted: performance.now() - start };
      },
      [path, id],
    );
    console.log(
      `${label.padEnd(22)} main ${result.ipc.toFixed(0)}ms · painted ${result.painted.toFixed(0)}ms`,
    );
    return result;
  };

  const a = await invoke("workspace:sessions", projectA);
  const b = await invoke("workspace:sessions", projectB);
  assert(a.length > 0 && b.length > 0, "both projects have sessions");
  const [a1, a2] = a;
  const [b1] = b;

  await timeSwitch("same-project cold", projectA, a1.id);
  await timeSwitch("same-project warm", projectA, a2?.id ?? a1.id);
  await timeSwitch("same-project back", projectA, a1.id);
  await timeSwitch("cross-project cold", projectB, b1.id);
  await timeSwitch("cross-project back", projectA, a1.id);
  await timeSwitch("cross-project again", projectB, b1.id);
  console.log("SWITCH PERF PASS");
} finally {
  await app.close();
}
