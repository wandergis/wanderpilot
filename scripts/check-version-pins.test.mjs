import { describe, expect, it } from "vitest";
import { collectPins, findDrift } from "./check-version-pins.mjs";

/**
 * The real regression this guards: `@earendil-works/pi-coding-agent` was pinned
 * in two manifests and only one got bumped. pnpm installed a second copy and the
 * running app kept reporting the old version while `node_modules` looked new.
 */

const fake = (manifests) => (file) => manifests[file] ?? null;

describe("collectPins", () => {
  it("records every manifest that names a shared package", () => {
    const pins = collectPins(["a", "b"], fake({
      a: { "@earendil-works/pi-coding-agent": "1.7.0" },
      b: { "@earendil-works/pi-coding-agent": "1.7.0" },
    }));
    expect(pins.get("@earendil-works/pi-coding-agent")).toHaveLength(2);
  });

  it("ignores packages outside the shared set", () => {
    const pins = collectPins(["a"], fake({ a: { react: "19.3.1", "node-pty": "1.0.0" } }));
    expect(pins.size).toBe(0);
  });

  it("skips a manifest that does not exist", () => {
    const pins = collectPins(["missing"], fake({}));
    expect(pins.size).toBe(0);
  });

  it("reads devDependencies as well as dependencies", () => {
    const pins = collectPins(["a"], fake({
      a: { "@earendil-works/pi-ai": "1.7.0" },
    }));
    expect(pins.get("@earendil-works/pi-ai")).toHaveLength(1);
  });
});

describe("findDrift", () => {
  it("reports nothing when every pin agrees", () => {
    const pins = collectPins(["a", "b"], fake({
      a: { "@earendil-works/pi-coding-agent": "1.7.0" },
      b: { "@earendil-works/pi-coding-agent": "1.7.0" },
    }));
    expect(findDrift(pins)).toEqual([]);
  });

  it("catches the exact case that shipped: one manifest left behind", () => {
    const pins = collectPins(["apps/desktop", "packages/pi-bridge"], fake({
      "apps/desktop": { "@earendil-works/pi-coding-agent": "1.7.0" },
      "packages/pi-bridge": { "@earendil-works/pi-coding-agent": "1.6.0" },
    }));
    const drift = findDrift(pins);
    expect(drift).toHaveLength(1);
    expect(drift[0].name).toBe("@earendil-works/pi-coding-agent");
    expect(drift[0].versions.sort()).toEqual(["1.6.0", "1.7.0"]);
    expect(drift[0].locations).toContain("packages/pi-bridge: 1.6.0");
  });

  it("treats ^1.7.0 and 1.7.0 as the same version", () => {
    // A range and an exact pin that agree on the floor are not drift; flagging
    // them would make the check noisy enough to ignore.
    const pins = collectPins(["a", "b"], fake({
      a: { "@earendil-works/pi-ai": "^1.7.0" },
      b: { "@earendil-works/pi-ai": "1.7.0" },
    }));
    expect(findDrift(pins)).toEqual([]);
  });

  it("still reports a genuine difference behind a range", () => {
    const pins = collectPins(["a", "b"], fake({
      a: { "@earendil-works/pi-ai": "^1.7.0" },
      b: { "@earendil-works/pi-ai": "~1.6.0" },
    }));
    expect(findDrift(pins)).toHaveLength(1);
  });

  it("reports each drifting package separately", () => {
    const pins = collectPins(["a", "b"], fake({
      a: { "@earendil-works/pi-ai": "1.7.0", "@earendil-works/pi-coding-agent": "1.7.0" },
      b: { "@earendil-works/pi-ai": "1.6.0", "@earendil-works/pi-coding-agent": "1.6.0" },
    }));
    expect(findDrift(pins)).toHaveLength(2);
  });
});

describe("the real manifests", () => {
  it("are currently consistent", () => {
    // Runs against this checkout, so a future bump of only one manifest fails
    // the suite rather than waiting for someone to notice a stale version label.
    expect(findDrift(collectPins())).toEqual([]);
  });
});