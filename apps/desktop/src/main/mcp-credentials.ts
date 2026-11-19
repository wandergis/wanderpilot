import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SecretStore } from "./secrets";

/** Adapter namespace for the key that unlocks the OAuth token files. */
const KEY_PLUGIN = "builtin.mcp";
const KEY_NAME = "oauthFileKey";
const KEY_ENV = "PI_MCP_ADAPTER_OAUTH_FILE_KEY";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `pi-mcp-adapter` keeps MCP OAuth tokens in the OS keychain by default. Every
 * ad-hoc rebuild looks like a different app to macOS, so the keychain asks for
 * permission again on each OAuth token read (usually the first tool call of a
 * server). The workbench already stores provider keys in a `0600` profile file,
 * so point the adapter at its externally keyed encrypted-file store and keep
 * that key in the same secret store.
 *
 * The key is generated once per profile; losing it only means re-authenticating
 * the MCP server. An invalid `mcp-adapter.json` is left untouched — it belongs
 * to the user and rewriting it would drop their settings.
 */
export async function ensureMcpFileCredentialStore(options: {
  profileDir: string;
  secrets: SecretStore;
  env?: NodeJS.ProcessEnv;
}): Promise<void> {
  const env = options.env ?? process.env;
  const file = join(options.profileDir, "mcp-adapter.json");

  if (existsSync(file)) {
    let config: unknown;
    try {
      config = JSON.parse(await readFile(file, "utf8"));
    } catch {
      config = undefined;
    }
    if (isRecord(config)) {
      const settings = isRecord(config.settings) ? config.settings : {};
      if (settings.oauthCredentialStore !== "encrypted-file") {
        await mkdir(options.profileDir, { recursive: true });
        await writeFile(
          file,
          `${JSON.stringify(
            { ...config, settings: { ...settings, oauthCredentialStore: "encrypted-file" } },
            null,
            2,
          )}\n`,
          { encoding: "utf8", mode: 0o600 },
        );
        await chmod(file, 0o600).catch(() => undefined);
      }
    }
  } else {
    await mkdir(options.profileDir, { recursive: true });
    await writeFile(
      file,
      `${JSON.stringify({ settings: { oauthCredentialStore: "encrypted-file" } }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
  }

  // A key supplied by the environment is the user's own; never shadow it.
  if (env[KEY_ENV]) return;
  let key = await options.secrets.read(KEY_PLUGIN, KEY_NAME);
  if (!key) {
    key = randomBytes(32).toString("base64");
    await options.secrets.write(KEY_PLUGIN, KEY_NAME, key);
  }
  env[KEY_ENV] = key;
}
