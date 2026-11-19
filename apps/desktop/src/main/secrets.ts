import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export interface SecretCipher {
  available: () => boolean;
  encrypt: (value: string) => string;
  decrypt: (value: string) => string;
}

interface SecretRecord {
  /** True when the value was encrypted by the platform cipher. */
  enc: boolean;
  value: string;
}

interface SecretFile {
  version: 1;
  entries: Record<string, Record<string, SecretRecord>>;
}

export interface SecretStore {
  read: (pluginId: string, key: string) => Promise<string | undefined>;
  write: (pluginId: string, key: string, value: string) => Promise<void>;
  remove: (pluginId: string, key: string) => Promise<void>;
  keys: (pluginId: string) => Promise<string[]>;
}

/**
 * Plugin-scoped secret storage. Values stay in the main process; the renderer
 * only sees key names and existence. Encryption is a leak guard, not a sandbox:
 * a malicious main-process plugin can still ask for any secret it owns.
 */
export function createSecretStore(options: {
  file: string;
  cipher: SecretCipher;
}): SecretStore {
  const { file, cipher } = options;
  let cache: SecretFile | undefined;
  let queue: Promise<void> = Promise.resolve();

  const load = async (): Promise<SecretFile> => {
    if (cache) return cache;
    if (!existsSync(file)) {
      cache = { version: 1, entries: {} };
      return cache;
    }
    try {
      const parsed = JSON.parse(await readFile(file, "utf8")) as Partial<SecretFile>;
      cache = {
        version: 1,
        entries:
          parsed.entries && typeof parsed.entries === "object" ? parsed.entries : {},
      };
    } catch {
      cache = { version: 1, entries: {} };
    }
    return cache;
  };

  const persist = async (): Promise<void> => {
    const data = await load();
    queue = queue.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, `${JSON.stringify(data, null, 2)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
    });
    await queue;
  };

  return {
    async read(pluginId, key) {
      const record = (await load()).entries[pluginId]?.[key];
      if (!record) return undefined;
      if (!record.enc) return record.value;
      try {
        return cipher.decrypt(record.value);
      } catch {
        return undefined;
      }
    },
    async write(pluginId, key, value) {
      const data = await load();
      data.entries[pluginId] ??= {};
      data.entries[pluginId][key] = cipher.available()
        ? { enc: true, value: cipher.encrypt(value) }
        : { enc: false, value };
      await persist();
    },
    async remove(pluginId, key) {
      const data = await load();
      const bucket = data.entries[pluginId];
      if (!bucket || !(key in bucket)) return;
      delete bucket[key];
      if (Object.keys(bucket).length === 0) delete data.entries[pluginId];
      await persist();
    },
    async keys(pluginId) {
      return Object.keys((await load()).entries[pluginId] ?? {}).sort();
    },
  };
}
