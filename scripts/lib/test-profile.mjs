/**
 * A throwaway profile that already has the local gateway provider configured.
 *
 * Every harness script launches the app against a temp appDataDir. Without a
 * provider there is no model to run, and the engine silently falls back to the
 * first entry of Pi's bundled catalog — which is Amazon Bedrock. That is how a
 * "the default model is Bedrock" bug looked like a product bug for a while: the
 * test profile simply had no providers, so the fallback was doing exactly what
 * it was written to do.
 *
 * So a test profile starts with magpie registered, matching what a developer
 * machine looks like. The gateway's URL and key are fixed (it is a local
 * process, not an account), so nothing here depends on the environment.
 */
import { mkdtemp, mkdir, writeFile, readFile, cp, rm } from "node:fs/promises";
import { _electron as electron } from "playwright";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Soft-linked originals are left alone: these are scaffolds, not a backup. */
process.env.TZ ??= "Asia/Shanghai";

export const MAGPIE = {
  id: "magpie",
  name: "Magpie (local gateway)",
  icon: "magpie",
  api: "openai-completions",
  baseUrl: "http://127.0.0.1:3425/v1",
  apiKey: "magpie",
  enabled: true,
  origin: "manual",
  models: [
    {
      id: "qwen-token-plan/deepseek-v4.1-flash-1017",
      name: "DeepSeek V4.1 Flash 1017",
      contextWindow: 1_048_576,
      maxTokens: 384_000,
      supportsImages: true,
    },
  ],
};

export const DEFAULT_MODEL = {
  provider: "magpie",
  id: "qwen-token-plan/deepseek-v4.1-flash-1017",
};

/**
 * Create an empty appDataDir seeded with the magpie provider.
 *
 * `extra` is merged into settings.json, so a caller can pin the active model or
 * pre-set any other preference.
 */
export async function makeProfile({ settings = {}, provider = MAGPIE } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "wp-profile-"));
  await writeFile(
    join(dir, "plugin-state.json"),
    JSON.stringify(
      { disabled: [], data: { "builtin.providers": { version: 1, providers: [provider] } } },
      null,
      2,
    ),
    "utf8",
  );
  await writeFile(
    join(dir, "settings.json"),
    JSON.stringify({ model: DEFAULT_MODEL, ...settings }, null, 2),
    "utf8",
  );
  return dir;
}

/**
 * Copy an existing profile, then make sure it has a provider.
 *
 * Used when a test needs the real project list / session history but still has
 * to run a turn.
 */
export async function copyProfile(from, { provider = MAGPIE } = {}) {
  if (!existsSync(from)) throw new Error(`No profile at ${from}`);
  const dir = await mkdtemp(join(tmpdir(), "wp-profile-"));
  await cp(from, dir, { recursive: true, dereference: true });

  const statePath = join(dir, "plugin-state.json");
  let state = { disabled: [], data: {} };
  if (existsSync(statePath)) {
    state = JSON.parse(await readFile(statePath, "utf8"));
    state.data ??= {};
  }
  const existing = state.data["builtin.providers"]?.providers ?? [];
  if (!existing.some((p) => p.id === provider.id)) {
    state.data["builtin.providers"] = {
      version: 1,
      providers: [provider, ...existing],
    };
    await writeFile(statePath, JSON.stringify(state, null, 2), "utf8");
  }
  return dir;
}

/**
 * Guarantee a profile directory has the magpie provider, and return it.
 *
 * This is the one a check script calls around its `WANDERPILOT_DATA_DIR`:
 *
 *   WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", "x-check"))
 *
 * It is additive and idempotent — an existing profile keeps the providers it
 * already has, and a directory that does not exist yet is simply created.
 * Without this the app boots with zero providers, the engine falls back to the
 * first entry of Pi's bundled catalog (Amazon Bedrock), and every check that
 * needs a model is quietly testing the wrong thing.
 */
export async function seedProviders(dir, { provider = MAGPIE, model = DEFAULT_MODEL } = {}) {
  await mkdir(dir, { recursive: true });

  const statePath = join(dir, "plugin-state.json");
  let state = { disabled: [], data: {} };
  if (existsSync(statePath)) {
    state = JSON.parse(await readFile(statePath, "utf8"));
    state.data ??= {};
  }
  const existing = state.data["builtin.providers"]?.providers ?? [];
  if (!existing.some((p) => p.id === provider.id)) {
    state.data["builtin.providers"] = { version: 1, providers: [provider, ...existing] };
    await writeFile(statePath, JSON.stringify(state, null, 2), "utf8");
  }

  // Only pin the model when nothing is chosen: a check that sets its own model
  // must keep it.
  const settingsPath = join(dir, "settings.json");
  const settings = existsSync(settingsPath) ? JSON.parse(await readFile(settingsPath, "utf8")) : {};
  if (!settings.model) {
    settings.model = model;
    await writeFile(settingsPath, JSON.stringify(settings, null, 2), "utf8");
  }
  return dir;
}

/**
 * Asserts a profile actually has a usable provider before an app is launched
 * against it.
 *
 * `seedProviders` is easy to call and equally easy to skip — one check cleared its
 * directory to simulate a fresh install, launched, and spent a long time debugging
 * "the model is unknown" as if it were a product bug. It was the profile.
 *
 * A check that genuinely wants an empty profile must say so, which makes the
 * intent visible in the source and impossible to reach by forgetting:
 *
 *   await assertConfigured(dir)              // throws: no provider
 *   await assertConfigured(dir, { empty: true })   // fine, deliberate
 */
export async function assertConfigured(dir, { empty = false } = {}) {
  const statePath = join(dir, "plugin-state.json");
  const state = existsSync(statePath) ? JSON.parse(await readFile(statePath, "utf8")) : {};
  const providers = state?.data?.["builtin.providers"]?.providers ?? [];
  const usable = providers.filter((p) => p?.enabled !== false && (p?.models?.length ?? 0) > 0);

  if (empty) {
    if (usable.length > 0) {
      throw new Error(
        `assertConfigured(${dir}, { empty: true }) but it has ${usable.length} provider(s): ` +
          `${usable.map((p) => p.id).join(", ")}. Delete the directory first.`,
      );
    }
    return dir;
  }

  if (usable.length === 0) {
    throw new Error(
      `Profile ${dir} has no usable provider, so the app would boot with no model ` +
        `and fall back to Pi's catalog. Use seedProviders(dir) first, or pass ` +
        `{ empty: true } if an empty profile is what this check is about.`,
    );
  }
  return dir;
}

/**
 * Launches the app against a prepared profile.
 *
 * The point is that a check cannot get this wrong by omission. It names the data
 * directory; this seeds it, asserts it, and only then starts Electron:
 *
 *   const app = await launchApp({ dataDir: join(root, ".workbench", "x-check") });
 *
 * Passing `empty: true` is the one way to get a profile with no provider, which is
 * what a first-run check wants — and it has to be written out loud.
 */
export async function launchApp({
  root,
  dataDir,
  empty = false,
  provider = MAGPIE,
  model = DEFAULT_MODEL,
  settings = {},
  env = {},
}) {
  if (empty) {
    await rm(dataDir, { recursive: true, force: true });
    await mkdir(dataDir, { recursive: true });
    if (Object.keys(settings).length > 0) {
      await writeFile(join(dataDir, "settings.json"), JSON.stringify(settings, null, 2), "utf8");
    }
  } else {
    await seedProviders(dataDir, { provider, model });
    if (Object.keys(settings).length > 0) {
      const settingsPath = join(dataDir, "settings.json");
      const current = existsSync(settingsPath)
        ? JSON.parse(await readFile(settingsPath, "utf8"))
        : {};
      await writeFile(settingsPath, JSON.stringify({ ...current, ...settings }, null, 2), "utf8");
    }
  }
  await assertConfigured(dataDir, { empty });

  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: dataDir,
      WANDERPILOT_CWD: root,
      WANDERPILOT_NATIVE: "off",
      // Nobody can answer a quit dialog here, and an unanswered one holds the
      // harness open until its timeout.
      WANDERPILOT_CONFIRM_QUIT: "off",
      ...env,
    },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  return { app, page };
}

/** A workspace folder with one tracked file, for tests that need a cwd. */
export async function makeWorkspace(name = "workspace") {
  const dir = await mkdtemp(join(tmpdir(), `${name}-`));
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "README.md"), "# test workspace\n", "utf8");
  return dir;
}