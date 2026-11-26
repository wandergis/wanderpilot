import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Provider import is explicit: nothing is scanned at boot, and the panel only
 * copies the entries the user checks. This check seeds Pi and opencode configs
 * in a throwaway home directory so the developer's real files stay untouched.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "provider-import-data");
const home = join(root, ".workbench", "provider-import-home");
const evidence = join(root, "docs", "evidence");
const ocEnvKey = "sk-oc-env";
await rm(dataDir, { recursive: true, force: true });
await rm(home, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });
await mkdir(dataDir, { recursive: true });
await mkdir(join(dataDir, "agent"), { recursive: true });
await mkdir(join(home, ".pi", "agent"), { recursive: true });
await mkdir(join(home, ".config", "opencode"), { recursive: true });
await mkdir(join(home, ".local", "share", "opencode"), { recursive: true });

const nativeModelsPath = join(dataDir, "agent", "models.json");
await writeFile(
  nativeModelsPath,
  JSON.stringify({
    providers: {
      "native-lab": {
        name: "Native Lab",
        api: "openai-completions",
        baseUrl: "https://native.example.com/v1",
        apiKey: "sk-native",
        models: [{ id: "native-1", name: "Native 1", contextWindow: 64000, maxTokens: 8192 }],
      },
    },
  }),
);

await writeFile(
  join(home, ".pi", "agent", "models.json"),
  `{
  // comments and trailing commas are normal in Pi configs
  "providers": {
    "workbench": { "baseUrl": "http://127.0.0.1:3425/v1", "models": ["skip-me"] },
    "pi-lab": {
      "name": "Pi Lab",
      "api": "openai-completions",
      "baseUrl": "https://pi-lab.example.com/v1",
      "models": [{ "id": "pi-lab-large", "reasoning": true, "contextWindow": 200000 }],
    },
  },
}`,
);
await writeFile(
  join(home, ".pi", "agent", "auth.json"),
  '{"pi-lab":{"type":"api","key":"sk-pi"}}',
);
await writeFile(
  join(home, ".config", "opencode", "opencode.json"),
  `{
  // The current schema uses plural \`providers\` with settings/env/package.
  "providers": {
    "oc-lab": {
      "name": "OC Lab",
      "env": ["OC_LAB_KEY"],
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "{env:OC_LAB_URL}" },
      "models": {
        "oc-vision": {
          "modelID": "oc-vision-preview",
          "name": "OC Vision",
          "capabilities": { "input": ["text", "image"] },
          "limit": { "context": 128000, "output": 8192 },
        },
      },
    },
  },
  // The older singular schema is still valid and must keep working.
  "provider": {
    "oc-legacy": {
      "name": "OC Legacy",
      "npm": "@ai-sdk/openai-compatible",
      "options": { "baseURL": "https://oc-legacy.example.com/v1" },
      "models": { "legacy-1": { "name": "Legacy 1", "attachment": false } },
    },
  },
  "disabled_providers": ["oc-off"],
}`,
);
await writeFile(
  join(home, ".config", "opencode", "opencode.jsonc"),
  `{ "providers": { "oc-off": { "settings": { "baseURL": "https://off.example.com/v1" }, "models": { "off-1": {} } } } }`,
);
await writeFile(
  join(home, ".local", "share", "opencode", "auth.json"),
  '{"oc-lab":{"type":"api","key":"sk-oc"}}',
);

const errors = [];
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    WANDERPILOT_IMPORT_HOME: home,
    WANDERPILOT_IMPORT_SYSTEM_DIR: "off",
    OC_LAB_URL: "https://oc-lab.example.com/v1",
    OC_LAB_KEY: ocEnvKey,
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => {
    errors.push(error.stack ?? String(error));
    console.log(`[pageerror] ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await invoke("commands:invoke", "providers.open");
  await page.waitForSelector('[data-pw-ui="settings"] [data-role="model-groups"]', {
    timeout: 15_000,
  });

  const before = await invoke("agent:models");
  assert(
    !before.some((model) => model.provider === "pi-lab" || model.provider === "oc-lab"),
    "imports are not registered before the user asks for them",
  );

  // A native Pi provider starts read-only; adopting copies it into our store.
  await page.waitForSelector('[data-pw-ui="settings"] [data-group="native-lab"] [data-adopt-provider]', {
    timeout: 15_000,
    state: "attached",
  });
  await page.click('[data-pw-ui="settings"] [data-group="native-lab"] > summary');
  await page.click('[data-pw-ui="settings"] [data-group="native-lab"] [data-adopt-provider]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-pe-form] [data-limit-row="native-1"]', {
    timeout: 15_000,
    state: "attached",
  });
  await page.click('[data-pw-ui="settings"] .pe-permodel > summary');
  await page.fill(
    '[data-pw-ui="settings"] [data-limit-row="native-1"] [data-limit="context"]',
    "96k",
  );
  await page.fill(
    '[data-pw-ui="settings"] [data-limit-row="native-1"] [data-limit="output"]',
    "16k",
  );
  await page.screenshot({ path: join(evidence, "278-provider-adopt.png"), fullPage: true });
  await page.click('[data-pw-ui="settings"] [data-pe-save]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-group="native-lab"]', {
    timeout: 20_000,
  });
  await page.waitForTimeout(800);
  const adopted = (await invoke("commands:invoke", "providers.list")).data.find(
    (provider) => provider.id === "native-lab",
  );
  assert.equal(adopted?.origin, "pi", "adoption records the Pi provenance");
  assert.equal(adopted?.models?.[0]?.contextWindow, 96_000, "per-model context is editable");
  assert.equal(adopted?.models?.[0]?.maxTokens, 16_000, "per-model output is editable");
  assert(
    (await invoke("agent:models")).some(
      (model) =>
        model.provider === "native-lab" &&
        model.id === "native-1" &&
        model.contextWindow === 96_000,
    ),
    "the edited limits reach the live model catalog",
  );

  // Re-sync is explicit: it keeps the copy model but pulls source changes.
  await writeFile(
    nativeModelsPath,
    JSON.stringify({
      providers: {
        "native-lab": {
          name: "Native Lab",
          api: "openai-completions",
          baseUrl: "https://native.example.com/v1",
          apiKey: "sk-native",
          models: [
            { id: "native-1", name: "Native 1", contextWindow: 64000, maxTokens: 8192 },
            { id: "native-2", name: "Native 2", contextWindow: 32000, maxTokens: 4096 },
          ],
        },
      },
    }),
  );
  await page.click('[data-pw-ui="settings"] [data-group="native-lab"] [data-resync-provider]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-group="native-lab"] .set-warn-note');
  await page.screenshot({ path: join(evidence, "279-provider-resync-confirm.png"), fullPage: true });
  await page.click('[data-pw-ui="settings"] [data-group="native-lab"] [data-resync-provider]');
  await page.waitForTimeout(1200);
  const resynced = (await invoke("commands:invoke", "providers.list")).data.find(
    (provider) => provider.id === "native-lab",
  );
  assert(
    resynced?.models?.some((model) => model.id === "native-2"),
    "sync from source pulls newly added models",
  );

  await page.click('[data-pw-ui="settings"] [data-provider-import]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-import-row="pi-lab"]', {
    timeout: 15_000,
  });
  await page.waitForSelector('[data-pw-ui="settings"] [data-import-row="oc-lab"]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-import-row="oc-legacy"]');
  assert.equal(
    await page.locator('[data-pw-ui="settings"] [data-import-row="native-lab"] input').isDisabled(),
    true,
    "an adopted provider is shown as already present in the importer",
  );
  assert.equal(
    await page.locator('[data-pw-ui="settings"] [data-import-group="pi"]').count(),
    1,
    "Pi candidates are grouped under their own source",
  );
  assert.equal(
    await page.locator('[data-pw-ui="settings"] [data-import-group="opencode"]').count(),
    1,
    "opencode candidates are grouped under their own source",
  );
  assert(
    !(await page.locator('[data-import-row="oc-off"]').count()),
    "disabled_providers entries are not offered",
  );
  await page.screenshot({ path: join(evidence, "277-provider-import.png"), fullPage: true });

  assert.equal(
    await page.locator('[data-pw-ui="settings"] [data-import-row="pi-lab"] input').isChecked(),
    true,
    "importable candidates are selected by default",
  );

  // Users can drop a whole source before importing; only Pi should land first.
  await page.click('[data-pw-ui="settings"] [data-import-source="opencode"]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-import-group="opencode"]', {
    state: "detached",
  });
  assert(
    !(await page.locator('[data-import-row="oc-lab"]').count()),
    "disabling a source hides its candidates",
  );
  await page.click('[data-pw-ui="settings"] [data-import-selected]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-group="pi-lab"]', {
    timeout: 20_000,
  });
  await page.waitForTimeout(1200);

  const afterPi = await invoke("agent:models");
  assert(
    afterPi.some((model) => model.provider === "pi-lab" && model.id === "pi-lab-large"),
    "the Pi candidate contributes its models",
  );
  assert(
    !afterPi.some((model) => model.provider === "oc-lab"),
    "a disabled source is not imported",
  );
  const listed = await invoke("commands:invoke", "providers.list");
  assert.equal(
    listed.data.find((provider) => provider.id === "pi-lab")?.apiKey,
    "sk-pi",
    "the Pi api key is copied from auth.json",
  );

  // Re-open the importer and bring in the opencode group on its own.
  await page.click('[data-pw-ui="settings"] [data-provider-import]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-import-row="oc-lab"]', {
    timeout: 15_000,
  });
  await page.click('[data-pw-ui="settings"] [data-import-selected]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-group="oc-lab"]', {
    timeout: 20_000,
  });
  await page.waitForTimeout(1200);
  const after = await invoke("agent:models");
  const finalList = await invoke("commands:invoke", "providers.list");
  assert(
    after.some((model) => model.provider === "oc-lab" && model.id === "oc-vision-preview"),
    "the opencode candidate maps modelID, resolves env vars and contributes its models",
  );
  const legacy = finalList.data.find((provider) => provider.id === "oc-legacy");
  assert(legacy, "the legacy singular schema is still imported");
  assert.equal(legacy.models[0]?.id, "legacy-1", "the legacy model id is preserved");
  assert.equal(
    finalList.data.find((provider) => provider.id === "oc-lab")?.apiKey,
    ocEnvKey,
    "the opencode api key prefers the env list",
  );
  assert.deepEqual(errors, [], `renderer errors: ${errors.join(" | ")}`);
  console.log("provider import e2e passed");
} finally {
  await app.close();
}
