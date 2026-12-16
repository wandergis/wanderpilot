import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { preserveDamagedState, readStateFile, writeStateFile } from "./plugin-state";

let dir: string;
let statePath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "plugin-state-"));
  statePath = join(dir, "plugin-state.json");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const state = (marker: string) => ({ disabled: [], data: { providers: { marker } } });

describe("writeStateFile", () => {
  it("writes the state where it is read from", async () => {
    await writeStateFile(statePath, state("one"), { rotate: false });
    const read = await readStateFile(statePath);
    expect(read.ok).toBe(true);
    expect(read.state).toEqual(state("one"));
  });

  /*
   * The bug this whole file exists for: `writeFile` truncates before it writes,
   * so a process that dies mid-save leaves a JSON prefix — and the next launch
   * read that as "no settings" and wrote the empty version back. Rename cannot
   * leave a prefix, which is why the temporary file matters.
   */
  it("leaves no temporary file behind", async () => {
    await writeStateFile(statePath, state("one"), { rotate: false });
    const entries = await readdir(dir);
    expect(entries).toEqual(["plugin-state.json"]);
  });

  it("keeps the previous generation when asked to rotate", async () => {
    await writeStateFile(statePath, state("first"), { rotate: false });
    await writeStateFile(statePath, state("second"), { rotate: true });
    const backup = await readStateFile(`${statePath}.bak`);
    expect(backup.ok).toBe(true);
    expect(backup.state).toEqual(state("first"));
  });

  /*
   * Rotating a file that failed to parse would replace the last good copy with
   * a broken one — exactly when the backup is the only thing left worth having.
   */
  it("does not rotate when the current file is untrusted", async () => {
    await writeStateFile(statePath, state("good"), { rotate: false });
    await writeStateFile(statePath, state("latest"), { rotate: true });
    await writeFile(statePath, "{ half a document", "utf8");
    await writeStateFile(statePath, state("recovered"), { rotate: false });
    const backup = await readStateFile(`${statePath}.bak`);
    expect(backup.state).toEqual(state("good"));
  });

  it("creates the directory when it does not exist yet", async () => {
    const nested = join(dir, "deep", "plugin-state.json");
    await writeStateFile(nested, state("nested"), { rotate: false });
    expect((await readStateFile(nested)).ok).toBe(true);
  });
});

describe("readStateFile", () => {
  it("calls a missing file absent, not damaged", async () => {
    const read = await readStateFile(join(dir, "nothing.json"));
    expect(read.ok).toBe(false);
    expect(read.damaged).toBe(false);
  });

  it("calls a truncated file damaged, with a reason", async () => {
    await writeFile(statePath, '{"disabled": [', "utf8");
    const read = await readStateFile(statePath);
    expect(read.ok).toBe(false);
    expect(read.damaged).toBe(true);
    expect(read.reason).toBeTruthy();
  });

  it("rejects valid JSON that is not an object", async () => {
    await writeFile(statePath, "[]", "utf8");
    const read = await readStateFile(statePath);
    expect(read.ok).toBe(false);
    expect(read.damaged).toBe(true);
  });
});

describe("the recovery the host performs on startup", () => {
  /*
   * The sequence in `PluginHost.loadState`, in one place: a truncated file, a
   * good `.bak` from the save before it, and the person's providers coming back
   * instead of vanishing. Reproduces the reported bug end to end — providers
   * configured, app reopened, everything unknown.
   */
  it("recovers the previous generation and keeps the damaged file", async () => {
    await writeStateFile(statePath, state("configured"), { rotate: false });
    // A second save would rotate "configured" into .bak — that is the state the
    // user had before the write that got interrupted.
    await writeStateFile(statePath, state("newer"), { rotate: true });
    await writeFile(statePath, '{"disabled":[],"data":{"prov', "utf8");

    const loaded = await readStateFile(statePath);
    expect(loaded.damaged).toBe(true);
    const kept = await preserveDamagedState(statePath);
    expect(kept).toBeTruthy();

    const backup = await readStateFile(`${statePath}.bak`);
    expect(backup.ok).toBe(true);
    expect(backup.state).toEqual(state("configured"));

    // The damage is still on disk for inspection, not deleted.
    expect(await readFile(kept!, "utf8")).toContain('"data":{"prov');
  });
});

describe("preserveDamagedState", () => {
  /*
   * Setting the file aside is the difference between "your configuration is
   * gone" and "here is the file, it may still be salvageable".
   */
  it("moves the file aside under a timestamped name", async () => {
    await writeFile(statePath, "{ half", "utf8");
    const kept = await preserveDamagedState(statePath);
    expect(kept).toBeTruthy();
    expect(kept).toContain("plugin-state.json.broken-");
    expect(await readFile(kept!, "utf8")).toBe("{ half");
    await expect(readFile(statePath, "utf8")).rejects.toThrow();
  });

  it("does nothing when there is no file", async () => {
    await expect(preserveDamagedState(statePath)).resolves.toBeUndefined();
  });
});
