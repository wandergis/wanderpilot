import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DSH_THEME_BRIDGE, dshThemeBridgeCss, installHostFetch } from "./dsh-theme-bridge";

describe("dsh theme bridge", () => {
  it("maps our tokens to dsh names, not the other way round", () => {
    // The direction is the whole design. Pointing dsw -> color would mean the
    // plugin's palette stops mattering the moment it switches themes at runtime;
    // pointing color -> dsw keeps the plugin in charge.
    const css = dshThemeBridgeCss();
    expect(css).toContain("--color-canvas: var(--dsw-alias-bg-base");
    expect(css).not.toContain("--dsw-alias-bg-base:");
  });

  it("writes on body, because that is where dsh writes its palette", () => {
    // On :root the var() lookups resolve against <html>, which cannot see a
    // property defined on <body>. Every value falls through to currentColor and
    // the whole interface turns black — measured, not theorised.
    expect(dshThemeBridgeCss().startsWith("body {")).toBe(true);
  });

  it("falls back through the chain so one supplied name still colours the rest", () => {
    // A theme that only sets bg-base should still give canvas, panel and sidebar
    // a colour. var(--a, var(--b, currentColor)) is what makes that work.
    const css = dshThemeBridgeCss();
    const canvas = css.split("\n").find((line) => line.includes("--color-canvas"));
    expect(canvas).toContain("--dsw-alias-bg-base");
    expect(canvas).toContain("--dsw-alias-bg-layer-1");
    expect(canvas).toContain("currentColor");
  });

  it("covers exactly our tokens, so nothing is left pointing at nothing", () => {
    // Every mapping must produce a declaration; a token in the table with no
    // output would silently keep its hard-coded value under a plugin theme.
    const css = dshThemeBridgeCss();
    for (const token of Object.keys(DSH_THEME_BRIDGE)) {
      const name = `--color-${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      expect(css).toContain(`${name}:`);
    }
  });

  it("marks every declaration important, so it beats the theme block", () => {
    // Our own :root block writes the same names. Without !important the winner
    // depends on which stylesheet the browser parsed first.
    const declarations = dshThemeBridgeCss()
      .split("\n")
      .filter((line) => line.includes("--color-"));
    expect(declarations.length).toBeGreaterThan(0);
    for (const line of declarations) expect(line).toContain("!important");
  });
});
describe("host fetch", () => {
  const original = globalThis.fetch;
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    globalThis.fetch = ((input: RequestInfo | URL) => {
      calls.push(typeof input === "string" ? input : String(input));
      return Promise.resolve(new Response("ok"));
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = original;
  });

  it("sends a bare path to the host server", async () => {
    // The failure this fixes: dsh bundles resolve `new URL(path, baseURI)`
    // against a file:// page, so /dsh-auto-update/status never reached a server.
    const restore = installHostFetch("http://127.0.0.1:5000");
    await fetch("/dsh-auto-update/status");
    restore();
    expect(calls).toEqual(["http://127.0.0.1:5000/dsh-auto-update/status"]);
  });

  it("sends a file: URL to the host server, keeping the query", async () => {
    const restore = installHostFetch("http://127.0.0.1:5000");
    await fetch(new URL("file:///dsh-sound/track?id=3"));
    restore();
    expect(calls).toEqual(["http://127.0.0.1:5000/dsh-sound/track?id=3"]);
  });

  it("drops the document name from a resolved file: path", async () => {
    // The real shape in the app: baseURI is .../out/renderer/index.html, so
    // `new URL("/dsh-auto-update/status", baseURI)` produces
    // file:///.../index.html/dsh-auto-update/status. Sending that unchanged hit
    // the server as /index.html/dsh-auto-update/status and got a 404.
    const restore = installHostFetch("http://127.0.0.1:5000");
    await fetch("file:///app/out/renderer/index.html/dsh-auto-update/status");
    restore();
    expect(calls).toEqual(["http://127.0.0.1:5000/dsh-auto-update/status"]);
  });

  it("leaves a real http request alone", async () => {
    // A plugin talking to its own remote API must not be redirected to us.
    const restore = installHostFetch("http://127.0.0.1:5000");
    await fetch("https://api.example.com/balance");
    restore();
    expect(calls).toEqual(["https://api.example.com/balance"]);
  });

  it("leaves a wander-plugin: request alone", async () => {
    const restore = installHostFetch("http://127.0.0.1:5000");
    await fetch("wander-plugin://dsh.sound/audio/x.mp3");
    restore();
    expect(calls).toEqual(["wander-plugin://dsh.sound/audio/x.mp3"]);
  });

  it("restores the original fetch when undone", async () => {
    const restore = installHostFetch("http://127.0.0.1:5000");
    restore();
    await fetch("/after-restore");
    expect(calls).toEqual(["/after-restore"]);
  });

  it("does nothing when there is no host server", async () => {
    // No server, no rewrite: the request fails as before rather than being sent
    // to an empty base URL.
    const restore = installHostFetch("");
    await fetch("/x");
    restore();
    expect(calls).toEqual(["/x"]);
  });
});
