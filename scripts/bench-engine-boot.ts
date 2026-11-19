import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { discoverNativePiResources } from "../packages/pi-bridge/src/native";
import { acquireModelRuntime, releaseModelRuntime } from "../packages/pi-bridge/src/runtime-pool";

/**
 * Prints where a cold engine boot spends its time, so future perf work targets
 * the real phase instead of guessing.
 */
const root = resolve(import.meta.dirname, "..");
const profile = join(root, ".workbench", "bench-agent");
const cwd = join(root, ".workbench", "bench-cwd");
const sessions = join(root, ".workbench", "bench-sessions");
mkdirSync(profile, { recursive: true });
mkdirSync(cwd, { recursive: true });

const time = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
  const start = performance.now();
  const value = await fn();
  console.log(`${label.padEnd(28)} ${(performance.now() - start).toFixed(0)}ms`);
  return value;
};

const native = await time("discoverNative(cold)", () =>
  discoverNativePiResources({ cwd, profileDir: profile, includeNative: true }),
);
await time("discoverNative(warm)", () =>
  discoverNativePiResources({ cwd, profileDir: profile, includeNative: true }),
);
console.log(
  `native resources             ${native.skillPaths.length} skills, ${native.extensionPaths.length} extensions`,
);

const lease = await time("ModelRuntime(shared)", () => acquireModelRuntime(profile));
await time("ModelRuntime(reused)", () => acquireModelRuntime(profile));
const settings = SettingsManager.inMemory(native.settings, { projectTrusted: true });
for (let attempt = 1; attempt <= 2; attempt += 1) {
  await time(`loader.reload(${attempt})`, async () => {
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: profile,
      settingsManager: settings,
      additionalExtensionPaths: native.extensionPaths,
      additionalSkillPaths: native.skillPaths,
      additionalPromptTemplatePaths: native.promptPaths,
      additionalThemePaths: native.themePaths,
    });
    await loader.reload();
    return loader;
  });
}

const loader = new DefaultResourceLoader({
  cwd,
  agentDir: profile,
  settingsManager: settings,
  additionalExtensionPaths: native.extensionPaths,
  additionalSkillPaths: native.skillPaths,
});
await loader.reload();
await time("createAgentSession(bind)", async () => {
  const { session } = await createAgentSession({
    cwd,
    agentDir: profile,
    modelRuntime: lease.runtime,
    resourceLoader: loader,
    sessionManager: SessionManager.create(cwd, sessions),
    settingsManager: settings,
  });
  await session.bindExtensions({ mode: "json" });
  session.dispose();
});
const second = await acquireModelRuntime(profile);
releaseModelRuntime(second);
releaseModelRuntime(lease);
