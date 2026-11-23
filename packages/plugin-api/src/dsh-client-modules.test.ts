import { describe, expect, it } from "vitest";
import { ClientModuleSystem } from "./dsh-client-modules";

/**
 * Drives the system with a fake transport.
 *
 * The transport is the only thing that touches the DOM, and it is injected, so
 * these tests exercise the module semantics — which is where the bugs were —
 * without a browser.
 */
function harness(bundles: Record<string, string[]>) {
  const systems: ClientModuleSystem[] = [];
  const loaded: string[] = [];
  const system = new ClientModuleSystem({
    modules: { react: { createElement: () => null }, "./prim": { prim: true } },
    chunkBase: "plugin://p/client",
    loadBundle: async (url) => {
      loaded.push(url);
      const registration = bundles[url];
      if (!registration) throw new Error(`no bundle at ${url}`);
      // A real script calls the loader as a side effect of executing.
      for (const source of registration) {
        // eslint-disable-next-line no-new-func -- the payload is a test fixture
        new Function("__loader", source)(system.loader());
      }
    },
  });
  systems.push(system);
  return { system, loaded };
}

const entry = (id: string, body: string) =>
  `__loader.load({ id: ${JSON.stringify(id)}, factory: (require) => { ${body} } });`;

const chunk = (id: string, file: string, body: string) =>
  `__loader.load({ id: ${JSON.stringify(id)}, chunk: ${JSON.stringify(file)}, factory: (require) => { ${body} } });`;

describe("client module system", () => {
  it("only registers when a bundle runs, and materializes on demand", async () => {
    // dsh's split: running the script records a factory; the plugin's own code
    // does not execute until something asks for the exports. Collapsing the two
    // was what made chunk registration ordering break.
    const ran: string[] = [];
    (globalThis as { __ran?: string[] }).__ran = ran;
    try {
      const { system } = harness({
        "plugin://p/client.js": [
          // The factory body must not run until get() — so the side effect lives
          // behind a function, not in an interpolated expression.
          entry("p", `return { apply: () => __ran.push("applied") };`),
        ],
      });
      await system.loadEntry("p", "plugin://p/client.js");
      expect(ran).toEqual([]);
      const exports = system.get("p") as { apply: () => void };
      exports.apply();
      expect(ran).toEqual(["applied"]);
    } finally {
      delete (globalThis as { __ran?: string[] }).__ran;
    }
  });

  it("memoizes a factory so side effects run once", async () => {
    let builds = 0;
    const { system } = harness({
      "plugin://p/client.js": [entry("p", `builds?.(); return { value: 1 };`)],
    });
    (globalThis as { builds?: () => void }).builds = () => {
      builds += 1;
    };
    try {
      await system.loadEntry("p", "plugin://p/client.js");
      system.get("p");
      system.get("p");
      expect(builds).toBe(1);
    } finally {
      delete (globalThis as { builds?: () => void }).builds;
    }
  });

  it("resolves a bundle module through the injected table", async () => {
    const { system } = harness({
      "plugin://p/client.js": [
        entry("p", `const react = require("react"); return { ok: typeof react.createElement === "function" };`),
      ],
    });
    await system.loadEntry("p", "plugin://p/client.js");
    expect(system.get("p")).toEqual({ ok: true });
  });

  it("loads a sibling chunk and returns its exports", async () => {
    // The observed call: require.async("./client.scene.js") → createScene.
    const { system, loaded } = harness({
      "plugin://p/client.js": [
        entry(
          "p",
          `return {
             load: async () => (await require.async("./client.scene.js")).createScene,
           };`,
        ),
      ],
      "plugin://p/client/client.scene.js": [
        chunk("p", "client.scene.js", `return { createScene: "scene", LIMITS: 1 };`),
      ],
    });
    await system.loadEntry("p", "plugin://p/client.js");
    const api = system.get("p") as { load: () => Promise<unknown> };
    await expect(api.load()).resolves.toBe("scene");
    expect(loaded).toContain("plugin://p/client/client.scene.js");
  });

  it("rejects a relative request that is not a dsh chunk name", async () => {
    const { system } = harness({
      "plugin://p/client.js": [
        entry("p", `return { go: (name) => require.async(name) };`),
      ],
    });
    await system.loadEntry("p", "plugin://p/client.js");
    const api = system.get("p") as { go: (name: string) => Promise<unknown> };
    await expect(api.go("./../etc/passwd")).rejects.toThrow(/invalid relative chunk/);
  });

  it("reports a bundle that ran without registering", async () => {
    // A parse error or a throw registers nothing; replays stop in the same
    // place, so the failure is reported instead of retried.
    const { system } = harness({ "plugin://p/client.js": [] });
    await expect(system.loadEntry("p", "plugin://p/client.js")).rejects.toThrow(
      /loaded without registering/,
    );
  });

  it("does not re-run a factory that requires itself", async () => {
    const { system } = harness({
      "plugin://p/client.js": [entry("p", `return require("p");`)],
    });
    await system.loadEntry("p", "plugin://p/client.js");
    expect(() => system.get("p")).toThrow(/require cycle|missed the module table/);
  });

  it("surfaces an unresolved require instead of returning undefined", async () => {
    const { system } = harness({
      "plugin://p/client.js": [entry("p", `return require("@deepseek-ai/nope");`)],
    });
    await system.loadEntry("p", "plugin://p/client.js");
    expect(() => system.get("p")).toThrow(/missed the module table/);
  });

  it("shares one transport per URL", async () => {
    // Two importers of the same chunk must not download it twice.
    const loads: string[] = [];
    const system = new ClientModuleSystem({
      chunkBase: "plugin://p/client",
      loadBundle: async (url) => {
        loads.push(url);
        await new Promise((r) => setTimeout(r, 10));
        system.loader().load({
          id: "p",
          chunk: "client.scene.js",
          factory: () => ({ scene: true }),
        });
      },
    });
    const require = (
      system as unknown as { makeRequire: (owner: string) => { async: (s: string) => Promise<unknown> } }
    ).makeRequire("p");
    await Promise.all([require.async("./client.scene.js"), require.async("./client.scene.js")]);
    expect(loads.filter((u) => u.includes("client.scene.js"))).toHaveLength(1);
  });

  it("reports every bundle it runs, so a silent chunk cannot hide", () => {
    // A chunk that loads and never registers leaves a blank scene and no error
    // anywhere. The aquarium's tank stay empty for exactly this reason.
    const seen: Array<{ url: string; error?: string }> = [];
    const system = new ClientModuleSystem({
      onLoad: (url, error) => seen.push({ url, error }),
      loadBundle: async (url) => {
        if (url.includes("missing")) throw new Error("404");
      },
    });
    expect(seen).toEqual([]);
    return system
      .loadEntry("p", "entry.js")
      .then(() => {
        throw new Error("should have failed");
      })
      .catch(() => {
        expect(seen.map((entry) => entry.url)).toEqual(["entry.js"]);
      });
  });
});
