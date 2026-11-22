import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyNetworkEnvironment,
  inspectRuntime,
  mergePathList,
  parseLoginShellPath,
  resolveBundledToolsDir,
} from "./runtime";

describe("mergePathList", () => {
  it("keeps order, drops blanks and dedupes", () => {
    expect(
      mergePathList([
        "/bundled",
        "/opt/homebrew/bin:/usr/bin",
        "/usr/bin:/bin:/bundled",
        undefined,
        "",
      ]),
    ).toBe("/bundled:/opt/homebrew/bin:/usr/bin:/bin");
  });

  it("handles empty input", () => {
    expect(mergePathList([])).toBe("");
  });
});

describe("parseLoginShellPath", () => {
  it("reads the sentinel line and ignores shell noise", () => {
    expect(
      parseLoginShellPath("welcome to zsh\n__PIW_PATH__/opt/homebrew/bin:/usr/bin\n"),
    ).toBe("/opt/homebrew/bin:/usr/bin");
  });

  it("returns undefined without a usable sentinel", () => {
    expect(parseLoginShellPath("no sentinel here")).toBeUndefined();
    expect(parseLoginShellPath("__PIW_PATH__garbage")).toBeUndefined();
  });
});

describe("resolveBundledToolsDir", () => {
  it("uses resourcesPath layout when packaged", () => {
    expect(resolveBundledToolsDir("/Applications/App.app/Contents/Resources", true)).toBe(
      join("/Applications/App.app/Contents/Resources", "runtime", "bin"),
    );
  });

  it("uses the repo layout in development", () => {
    expect(resolveBundledToolsDir("/repo", false)).toBe(
      join("/repo", "resources", "runtime", "bin"),
    );
  });
});

describe("inspectRuntime", () => {
  it("classifies bundled, system and missing commands", async () => {
    const bundledDir = "/bundled/bin";
    const paths: Record<string, string | undefined> = {
      rg: join(bundledDir, "rg"),
      fd: join(bundledDir, "fd"),
      git: "/usr/bin/git",
      node: "/opt/homebrew/bin/node",
      npx: "/opt/homebrew/bin/npx",
      duckdb: undefined,
      bash: undefined,
    };
    const report = await inspectRuntime({
      bundledDir,
      probe: {
        which: async (command) => paths[command],
        version: async (command) => `${command} 1.0.0`,
      },
    });
    expect(report.bundledDir).toBe(bundledDir);
    expect(report.tools.map((tool) => `${tool.id}:${tool.source}`)).toEqual([
      "rg:bundled",
      "fd:bundled",
      "git:system",
      "node:system",
      "npx:system",
      "duckdb:missing",
      "bash:missing",
    ]);
    const bash = report.tools.find((tool) => tool.id === "bash");
    expect(bash).toMatchObject({ found: false, source: "missing" });
    expect(bash?.version).toBeUndefined();
    expect(report.tools.find((tool) => tool.id === "rg")).toMatchObject({
      found: true,
      path: join(bundledDir, "rg"),
      version: "rg 1.0.0",
    });
  });
});

describe("applyNetworkEnvironment", () => {
  const PROXY_KEYS = [
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "ALL_PROXY",
    "https_proxy",
    "http_proxy",
    "all_proxy",
  ] as const;

  const clear = () => {
    for (const key of ["UV_DEFAULT_INDEX", "npm_config_registry", ...PROXY_KEYS]) {
      delete process.env[key];
    }
  };

  it("writes the registries under the names the tools read", () => {
    clear();
    applyNetworkEnvironment({
      pythonIndex: "https://pypi.tuna.tsinghua.edu.cn/simple",
      npmRegistry: "https://registry.npmmirror.com",
    });
    // uv reads UV_DEFAULT_INDEX; `UV_INDEX_URL` is its deprecated alias.
    expect(process.env.UV_DEFAULT_INDEX).toBe("https://pypi.tuna.tsinghua.edu.cn/simple");
    // npm's documented env form of `registry=`.
    expect(process.env.npm_config_registry).toBe("https://registry.npmmirror.com");
    clear();
  });

  it("leaves untouched variables alone when nothing is configured", () => {
    clear();
    process.env.HTTPS_PROXY = "http://from-launchd:8080";
    applyNetworkEnvironment({});
    expect(process.env.UV_DEFAULT_INDEX).toBeUndefined();
    expect(process.env.HTTPS_PROXY).toBe("http://from-launchd:8080");
    clear();
  });

  it("sets both cases for a custom proxy", () => {
    clear();
    applyNetworkEnvironment({ proxyMode: "custom", proxy: "http://127.0.0.1:7897" });
    for (const key of PROXY_KEYS) {
      expect(process.env[key]).toBe("http://127.0.0.1:7897");
    }
    clear();
  });

  it("clears an inherited proxy in direct mode", () => {
    clear();
    for (const key of PROXY_KEYS) process.env[key] = "http://from-launchd:8080";
    applyNetworkEnvironment({ proxyMode: "none" });
    for (const key of PROXY_KEYS) {
      expect(process.env[key]).toBeUndefined();
    }
    clear();
  });

  it("keeps whatever the launch environment had in system mode", () => {
    clear();
    process.env.HTTPS_PROXY = "http://from-launchd:8080";
    applyNetworkEnvironment({ proxyMode: "system" });
    expect(process.env.HTTPS_PROXY).toBe("http://from-launchd:8080");
    clear();
  });

  it("ignores a custom mode with an empty URL", () => {
    clear();
    applyNetworkEnvironment({ proxyMode: "custom", proxy: "   " });
    for (const key of PROXY_KEYS) {
      expect(process.env[key]).toBeUndefined();
    }
    clear();
  });
});
