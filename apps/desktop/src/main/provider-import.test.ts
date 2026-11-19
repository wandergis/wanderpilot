import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseJsonc, scanProviderImports } from "./provider-import";

const roots: string[] = [];

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "provider-import-"));
  roots.push(root);
  return {
    root,
    home: join(root, "home"),
    profileDir: join(root, "profile"),
  };
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe("jsonc", () => {
  it("drops comments and trailing commas without touching strings", () => {
    const value = parseJsonc(`{
      // line comment
      "url": "https://example.com/a//b",
      "list": [1, 2,],
      /* block */
    }`);
    expect(value).toEqual({ url: "https://example.com/a//b", list: [1, 2] });
  });
});

describe("provider imports", () => {
  it("reads Pi models and keys, then skips duplicates and unusable providers", async () => {
    const { home, profileDir } = await fixture();
    await mkdir(profileDir, { recursive: true });
    await mkdir(join(home, ".pi", "agent"), { recursive: true });
    const provider = {
      name: "Alpha",
      api: "openai-completions",
      baseUrl: "https://alpha.example.com/v1",
      models: [
        {
          id: "alpha-1",
          name: "Alpha 1",
          reasoning: true,
          input: ["text", "image"],
          contextWindow: 128000,
          maxTokens: 8192,
        },
      ],
    };
    await writeFile(
      join(profileDir, "models.json"),
      JSON.stringify({
        providers: {
          alpha: { ...provider, apiKey: "stored-key" },
          beta: { ...provider, name: "Beta", baseUrl: "https://beta.example.com/v1" },
          workbench: provider,
          empty: { ...provider, models: [] },
        },
      }),
    );
    await writeFile(
      join(profileDir, "auth.json"),
      JSON.stringify({ beta: { type: "api", key: "auth-key" } }),
    );
    await writeFile(
      join(home, ".pi", "agent", "models.json"),
      JSON.stringify({ providers: { alpha: provider } }),
    );

    const scan = await scanProviderImports({
      home,
      profileDir,
      env: { PI_WORKBENCH_IMPORT_SYSTEM_DIR: "off" } as NodeJS.ProcessEnv,
    });
    expect(scan.candidates.map((candidate) => candidate.id)).toEqual(["alpha", "beta"]);
    expect(scan.candidates[0]).toMatchObject({
      source: "pi",
      baseUrl: "https://alpha.example.com/v1",
      apiKey: "stored-key",
      enabled: true,
    });
    expect(scan.candidates[0]?.models[0]).toMatchObject({
      id: "alpha-1",
      contextWindow: 128000,
      maxTokens: 8192,
      reasoning: true,
    });
    expect(scan.candidates[1]?.apiKey).toBe("auth-key");
    expect(scan.errors.join(" ")).toContain("workbench");
    expect(scan.errors.join(" ")).toContain("empty");
  });

  it("maps the current opencode `providers` schema, env/file variables and auth keys", async () => {
    const { home, profileDir } = await fixture();
    await mkdir(join(home, ".config", "opencode"), { recursive: true });
    await mkdir(join(home, ".local", "share", "opencode"), { recursive: true });
    await mkdir(join(home, "secrets"), { recursive: true });
    await writeFile(join(home, "secrets", "acme-key"), "file-key\n");
    await writeFile(
      join(home, ".config", "opencode", "opencode.jsonc"),
      `{
        // Current schema uses plural providers + settings/env/package.
        "providers": {
          "acme": {
            "name": "Acme",
            "env": ["ACME_KEY"],
            "package": "@opencode/ai/providers/openai-compatible",
            "settings": { "baseURL": "{env:ACME_URL}", "apiKey": "{file:~/secrets/acme-key}" },
            "models": {
              "coding-default": {
                "modelID": "acme-large",
                "name": "Acme Large",
                "capabilities": { "input": ["text", "image"] },
                "limit": { "context": 200000, "output": 32000 },
              },
              "legacy": { "disabled": true },
            },
          },
          "claude-proxy": {
            "canonical": "anthropic",
            "settings": { "baseURL": "https://claude-proxy.example.com" },
            "models": { "claude-sonnet": {} },
          },
        },
        "disabled_providers": ["offline"],
        "provider": {
          "relay": {
            "name": "Relay",
            "npm": "@ai-sdk/openai-compatible",
            "options": { "baseURL": "{env:RELAY_URL}" },
            "models": {
              "relay-1": { "name": "Relay 1", "reasoning": true, "limit": { "context": 64000, "output": 4096 } },
            },
          },
          "offline": {
            "npm": "@ai-sdk/anthropic",
            "options": { "baseURL": "https://offline.example.com" },
            "models": { "offline-1": { "attachment": false } },
          },
        },
      }`,
    );
    await writeFile(
      join(home, ".local", "share", "opencode", "auth.json"),
      JSON.stringify({ relay: { type: "api", key: "relay-key" } }),
    );

    const scan = await scanProviderImports({
      home,
      profileDir,
      env: {
        ACME_URL: "https://acme.example.com/v1",
        RELAY_URL: "https://relay.example.com/v1",
        PI_WORKBENCH_IMPORT_SYSTEM_DIR: "off",
      } as NodeJS.ProcessEnv,
    });
    expect(scan.candidates.map((candidate) => candidate.id)).toEqual([
      "acme",
      "claude-proxy",
      "relay",
    ]);
    expect(scan.candidates[0]).toMatchObject({
      source: "opencode",
      id: "acme",
      api: "openai-completions",
      baseUrl: "https://acme.example.com/v1",
      apiKey: "file-key",
      enabled: true,
    });
    expect(scan.candidates[0]?.models[0]).toMatchObject({
      id: "acme-large",
      name: "Acme Large",
      input: ["text", "image"],
      contextWindow: 200000,
      maxTokens: 32000,
    });
    expect(scan.candidates[1]).toMatchObject({
      id: "claude-proxy",
      api: "anthropic-messages",
    });
    expect(scan.candidates[2]).toMatchObject({
      id: "relay",
      apiKey: "relay-key",
    });
    expect(scan.candidates.some((candidate) => candidate.id === "offline")).toBe(false);
    expect(scan.sources.map((source) => [source.id, source.found])).toEqual([
      ["pi", false],
      ["opencode", true],
    ]);
  });

  it("filters sources and merges project overrides over the global config", async () => {
    const { root, home, profileDir } = await fixture();
    const cwd = join(root, "project");
    await mkdir(join(home, ".config", "opencode"), { recursive: true });
    await mkdir(cwd, { recursive: true });
    await writeFile(
      join(home, ".config", "opencode", "opencode.json"),
      JSON.stringify({
        providers: {
          acme: {
            settings: { baseURL: "https://global.example.com/v1" },
            models: {
              global: { name: "Global", limit: { context: 64000, output: 4096 } },
              extra: {},
            },
          },
        },
      }),
    );
    await writeFile(
      join(cwd, "opencode.json"),
      JSON.stringify({
        providers: {
          acme: {
            settings: { baseURL: "https://project.example.com/v1" },
            models: { global: { name: "Project Global" }, project: {} },
          },
        },
      }),
    );

    const scan = await scanProviderImports({
      home,
      profileDir,
      cwd,
      sources: ["opencode"],
      env: { PI_WORKBENCH_IMPORT_SYSTEM_DIR: "off" } as NodeJS.ProcessEnv,
    });
    expect(scan.candidates).toHaveLength(1);
    expect(scan.candidates[0]).toMatchObject({
      id: "acme",
      baseUrl: "https://project.example.com/v1",
    });
    expect(scan.candidates[0]?.models.map((model) => model.id).sort()).toEqual([
      "extra",
      "global",
      "project",
    ]);
    expect(scan.candidates[0]?.models.find((model) => model.id === "global")).toMatchObject({
      name: "Project Global",
      contextWindow: 64000,
      maxTokens: 4096,
    });
    expect(scan.sources).toEqual([
      { id: "pi", files: [], found: false, candidates: 0, scanned: false },
      { id: "opencode", files: expect.any(Array), found: true, candidates: 1, scanned: true },
    ]);
  });

  it("walks ancestor configs and lets .opencode override the direct file", async () => {
    const { root, home, profileDir } = await fixture();
    const repo = join(root, "repo");
    const cwd = join(repo, "packages", "app");
    await mkdir(join(repo, ".opencode"), { recursive: true });
    await mkdir(cwd, { recursive: true });
    await writeFile(
      join(repo, "opencode.json"),
      JSON.stringify({
        providers: {
          acme: {
            settings: { baseURL: "https://repo.example.com/v1" },
            models: { base: {} },
          },
        },
      }),
    );
    await writeFile(
      join(repo, ".opencode", "opencode.jsonc"),
      `{
        // .opencode configs outrank every direct config in the tree.
        "providers": { "acme": { "settings": { "baseURL": "{env:ACME_URL}" } } },
      }`,
    );

    const scan = await scanProviderImports({
      home,
      profileDir,
      cwd,
      sources: ["opencode"],
      env: {
        ACME_URL: "https://dot-opencode.example.com/v1",
        PI_WORKBENCH_IMPORT_SYSTEM_DIR: "off",
      } as NodeJS.ProcessEnv,
    });
    expect(scan.candidates[0]).toMatchObject({
      id: "acme",
      baseUrl: "https://dot-opencode.example.com/v1",
    });
    expect(scan.candidates[0]?.models.map((model) => model.id)).toEqual(["base"]);
  });
});
