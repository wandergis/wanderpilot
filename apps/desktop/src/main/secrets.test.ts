import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tempDir } from "./test-temp";
import { createSecretStore, type SecretCipher } from "./secrets";

const root = resolve(import.meta.dirname, "..", "..", "..", "..");
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

function fakeCipher(available = true): SecretCipher {
  return {
    available: () => available,
    encrypt: (value) => Buffer.from(`enc:${value}`, "utf8").toString("base64"),
    decrypt: (value) =>
      Buffer.from(value, "base64").toString("utf8").replace(/^enc:/, ""),
  };
}

async function fixture(available = true) {
  const temp = await tempDir(root, "secret-store-");
  const file = join(temp, "secrets.json");
  const store = createSecretStore({ file, cipher: fakeCipher(available) });
  cleanups.push(async () => {
    await rm(temp, { recursive: true, force: true });
  });
  return { store, file };
}

describe("plugin secret store", () => {
  it("encrypts values and isolates plugin namespaces", async () => {
    const { store, file } = await fixture();
    await store.write("lazy.demo", "token", "s3cret");
    expect(await store.read("lazy.demo", "token")).toBe("s3cret");
    expect(await store.read("other.demo", "token")).toBeUndefined();
    expect(await store.keys("lazy.demo")).toEqual(["token"]);

    const raw = JSON.parse(await readFile(file, "utf8"));
    expect(raw.entries["lazy.demo"].token.enc).toBe(true);
    expect(raw.entries["lazy.demo"].token.value).not.toContain("s3cret");
  });

  it("falls back to plaintext when the platform cipher is unavailable", async () => {
    const { store, file } = await fixture(false);
    await store.write("lazy.demo", "token", "local");
    expect(await store.read("lazy.demo", "token")).toBe("local");
    const raw = JSON.parse(await readFile(file, "utf8"));
    expect(raw.entries["lazy.demo"].token).toEqual({ enc: false, value: "local" });
  });

  it("returns undefined when an encrypted value cannot be decrypted", async () => {
    const { store, file } = await fixture();
    await store.write("lazy.demo", "token", "s3cret");
    const broken = createSecretStore({
      file,
      cipher: {
        available: () => true,
        encrypt: () => "",
        decrypt: () => {
          throw new Error("keychain locked");
        },
      },
    });
    expect(await broken.read("lazy.demo", "token")).toBeUndefined();
  });

  it("removes keys and empty namespaces", async () => {
    const { store, file } = await fixture();
    await store.write("lazy.demo", "a", "1");
    await store.write("lazy.demo", "b", "2");
    await store.remove("lazy.demo", "a");
    expect(await store.keys("lazy.demo")).toEqual(["b"]);
    await store.remove("lazy.demo", "b");
    expect(await store.keys("lazy.demo")).toEqual([]);
    const raw = JSON.parse(await readFile(file, "utf8"));
    expect(raw.entries["lazy.demo"]).toBeUndefined();
  });
});
