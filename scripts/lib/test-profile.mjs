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
import { mkdtemp, mkdir, writeFile, readFile, cp } from "node:fs/promises";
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

/** A workspace folder with one tracked file, for tests that need a cwd. */
export async function makeWorkspace(name = "workspace") {
  const dir = await mkdtemp(join(tmpdir(), `${name}-`));
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "README.md"), "# test workspace\n", "utf8");
  return dir;
}