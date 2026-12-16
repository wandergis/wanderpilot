import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  HARNESS_PACKAGES,
  enabledHarnessSources,
  harnessSnapshot,
  readHarnessDisabled,
  resolvePackageRoot,
  unpackedHarnessPath,
  writeHarnessDisabled,
} from "./harness";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "harness-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("harness packages", () => {
  it("keeps every bundled package resolvable from the workspace", () => {
    for (const entry of HARNESS_PACKAGES) {
      expect(resolvePackageRoot(entry.name), entry.name).toBeTruthy();
    }
  });

  it("loads packaged harness packages from app.asar.unpacked", () => {
    const packed = "/Applications/WanderPilot.app/Contents/Resources/app.asar/node_modules/@ff-labs/pi-fff";
    const unpacked =
      "/Applications/WanderPilot.app/Contents/Resources/app.asar.unpacked/node_modules/@ff-labs/pi-fff";
    expect(unpackedHarnessPath(packed, (path) => path === unpacked)).toBe(unpacked);
    // Nothing unpacked to fall back to: keep the original path.
    expect(unpackedHarnessPath(packed, () => false)).toBe(packed);
    // Already unpacked, or not a packaged app at all.
    expect(unpackedHarnessPath(unpacked, () => true)).toBe(unpacked);
    expect(unpackedHarnessPath("/repo/node_modules/@ff-labs/pi-fff", () => true)).toBe(
      "/repo/node_modules/@ff-labs/pi-fff",
    );
  });

  it("unpacks every native hop fff loads from the mirrored tree", async () => {
    const manifest = JSON.parse(
      await readFile(join(import.meta.dirname, "../../../package.json"), "utf8"),
    );
    const unpacked: string[] = manifest.build.asarUnpack;
    // fff-node is loaded from app.asar.unpacked, so every bare specifier it
    // imports has to exist in the mirror too; Node never resolves into asar.
    for (const pattern of [
      "node_modules/@ff-labs/**",
      "node_modules/ffi-rs/**",
      "**/*.node",
      "**/*.dylib",
    ]) {
      expect(unpacked, pattern).toContain(pattern);
    }
  });

  /*
   * photon is a wasm-bindgen module, so it has to be a real file too: both the
   * main-process image intake and `pi-image-guard` (bundled) decode with it,
   * and dropping it from the unpack list breaks both at once.
   */
  it("unpacks the image codec the guard and the composer share", async () => {
    const manifest = JSON.parse(
      await readFile(join(import.meta.dirname, "../../../package.json"), "utf8"),
    );
    expect(manifest.build.asarUnpack).toContain("node_modules/@silvia-odwyer/**");
  });

  /*
   * Resolving the package root is not the same as the package being loadable:
   * `DefaultResourceLoader` follows `pi.extensions` from there, and a repack
   * that drops those files (or a manifest that never had them) would look fine
   * to every check above and then load nothing. TypeScript entries are normal
   * here — five of the bundled packages point at a `.ts` file — and they are
   * read from app.asar through jiti, which is why none of them need unpacking.
   */
  it("every bundled package declares an extension entry that exists", async () => {
    for (const entry of HARNESS_PACKAGES) {
      const root = resolvePackageRoot(entry.name);
      expect(root, entry.name).toBeTruthy();
      const manifest = JSON.parse(await readFile(join(root!, "package.json"), "utf8")) as {
        pi?: { extensions?: string[] };
      };
      const extensions = manifest.pi?.extensions ?? [];
      expect(extensions.length, `${entry.name} declares no pi.extensions`).toBeGreaterThan(0);
      for (const relative of extensions) {
        expect(existsSync(join(root!, relative)), `${entry.name} → ${relative}`).toBe(true);
      }
    }
  });

  it("reports every package as enabled and available by default", async () => {
    const snapshot = await harnessSnapshot(dir);
    expect(snapshot).toHaveLength(HARNESS_PACKAGES.length);
    expect(snapshot.every((entry) => entry.enabled && entry.available)).toBe(true);
    expect(snapshot.every((entry) => entry.path.startsWith("/"))).toBe(true);
  });

  it("persists disabled packages and drops them from loader sources", async () => {
    await writeHarnessDisabled(dir, ["todo", "fff", "todo", "unknown"]);
    expect(await readHarnessDisabled(dir)).toEqual(["todo", "fff"]);
    const raw = JSON.parse(await readFile(join(dir, "harness.json"), "utf8"));
    expect(raw.disabled).toEqual(["todo", "fff"]);

    const snapshot = await harnessSnapshot(dir);
    expect(snapshot.find((entry) => entry.id === "todo")?.enabled).toBe(false);
    expect(snapshot.find((entry) => entry.id === "mcp")?.enabled).toBe(true);

    const sources = await enabledHarnessSources(dir);
    expect(sources).toHaveLength(HARNESS_PACKAGES.length - 2);
    expect(sources.some((path) => path.endsWith("@juicesharp/rpiv-todo"))).toBe(false);
  });

  it("ignores malformed state files", async () => {
    await writeFile(join(dir, "harness.json"), "{not json", "utf8");
    await expect(readHarnessDisabled(dir)).resolves.toEqual([]);
  });

  it("lists user-installed extensions from the profile store", async () => {
    const extension = join(dir, "user-ext");
    await mkdir(extension, { recursive: true });
    await writeFile(
      join(extension, "package.json"),
      JSON.stringify({
        name: "@example/pi-extra",
        version: "1.2.3",
        description: "Extra tools",
      }),
      "utf8",
    );
    await writeFile(
      join(dir, "packages.json"),
      JSON.stringify({
        installed: [
          {
            id: "user-example-pi-extra",
            source: "npm:@example/pi-extra",
            path: extension,
            kind: "npm",
          },
        ],
      }),
      "utf8",
    );

    const snapshot = await harnessSnapshot(dir);
    const entry = snapshot.find((item) => item.id === "user-example-pi-extra");
    expect(entry).toMatchObject({
      name: "@example/pi-extra",
      version: "1.2.3",
      description: "Extra tools",
      kind: "npm",
      removable: true,
      available: true,
      enabled: true,
    });
    expect(await enabledHarnessSources(dir)).toContain(extension);

    await writeHarnessDisabled(dir, ["user-example-pi-extra"]);
    expect(await enabledHarnessSources(dir)).not.toContain(extension);
  });
});
