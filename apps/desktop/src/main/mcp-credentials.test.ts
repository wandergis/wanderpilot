import { readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tempDir } from "./test-temp";
import { ensureMcpFileCredentialStore } from "./mcp-credentials";
import { createSecretStore } from "./secrets";

const root = resolve(import.meta.dirname, "..", "..", "..", "..");
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function fixture() {
  const temp = await tempDir(root, "mcp-credentials-");
  cleanups.push(async () => {
    await rm(temp, { recursive: true, force: true });
  });
  const secrets = createSecretStore({
    file: join(temp, "secrets.json"),
    cipher: {
      available: () => false,
      encrypt: () => {
        throw new Error("no cipher");
      },
      decrypt: () => {
        throw new Error("no cipher");
      },
    },
  });
  return { temp, secrets, config: join(temp, "mcp-adapter.json") };
}

const KEY_ENV = "PI_MCP_ADAPTER_OAUTH_FILE_KEY";

describe("MCP credential store", () => {
  it("seeds the encrypted-file backend and a stable key", async () => {
    const { temp, secrets, config } = await fixture();
    const env: NodeJS.ProcessEnv = {};

    await ensureMcpFileCredentialStore({ profileDir: temp, secrets, env });
    const written = JSON.parse(await readFile(config, "utf8"));
    expect(written.settings.oauthCredentialStore).toBe("encrypted-file");
    expect(Buffer.from(env[KEY_ENV] ?? "", "base64")).toHaveLength(32);

    const first = env[KEY_ENV];
    const secondEnv: NodeJS.ProcessEnv = {};
    await ensureMcpFileCredentialStore({ profileDir: temp, secrets, env: secondEnv });
    expect(secondEnv[KEY_ENV]).toBe(first);
  });

  it("keeps the rest of an existing adapter config", async () => {
    const { temp, secrets, config } = await fixture();
    await writeFile(
      config,
      JSON.stringify({ settings: { semanticSearch: { enabled: true } } }),
      "utf8",
    );

    await ensureMcpFileCredentialStore({ profileDir: temp, secrets, env: {} });
    const written = JSON.parse(await readFile(config, "utf8"));
    expect(written.settings).toEqual({
      semanticSearch: { enabled: true },
      oauthCredentialStore: "encrypted-file",
    });
  });

  it("leaves an unreadable config alone but still provides a key", async () => {
    const { temp, secrets, config } = await fixture();
    await writeFile(config, "{ not json", "utf8");
    const env: NodeJS.ProcessEnv = {};

    await ensureMcpFileCredentialStore({ profileDir: temp, secrets, env });
    expect(await readFile(config, "utf8")).toBe("{ not json");
    expect(env[KEY_ENV]).toBeTruthy();
  });

  it("never shadows a key supplied by the environment", async () => {
    const { temp, secrets } = await fixture();
    const env: NodeJS.ProcessEnv = { [KEY_ENV]: "user-supplied" };

    await ensureMcpFileCredentialStore({ profileDir: temp, secrets, env });
    expect(env[KEY_ENV]).toBe("user-supplied");
    expect(await secrets.keys("builtin.mcp")).toEqual([]);
  });
});
