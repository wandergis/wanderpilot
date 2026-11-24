import { afterEach, describe, expect, it } from "vitest";
import { matchRoute, startDshWebServer, type DshWebServer } from "./dsh-host-server";

const noop = () => {};

describe("route matching", () => {
  const routes = [
    { kind: "prefix" as const, path: "/dsh-auto-update", handler: noop },
    { kind: "exact" as const, path: "/dsh-auto-update/status", handler: noop },
    { kind: "prefix" as const, path: "/dsh-sound", handler: noop },
  ];

  it("prefers the longer path over the shorter prefix", () => {
    // A plugin registers a prefix and then a specific route under it. Sending
    // /status to the prefix handler means the specific one never runs.
    expect(matchRoute(routes, "/dsh-auto-update/status")?.kind).toBe("exact");
  });

  it("matches a prefix route at the path itself", () => {
    // dsh plugins register `/dsh-auto-update` and expect the bare path to work
    // too, not only paths below it.
    expect(matchRoute(routes, "/dsh-auto-update")?.path).toBe("/dsh-auto-update");
  });

  it("matches anything under a prefix", () => {
    expect(matchRoute(routes, "/dsh-auto-update/apply")?.path).toBe("/dsh-auto-update");
  });

  it("does not let a prefix swallow a neighbour with a shared stem", () => {
    // `/dsh-sound` must not answer `/dsh-soundtrack`.
    expect(matchRoute(routes, "/dsh-soundtrack")).toBeUndefined();
  });

  it("returns nothing when no route is close", () => {
    expect(matchRoute(routes, "/nope")).toBeUndefined();
  });
});

describe("the shared server", () => {
  let server: DshWebServer | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it("binds loopback and answers a registered route", async () => {
    server = await startDshWebServer();
    expect(server.port()).toBeGreaterThan(0);
    expect(server.baseUrl()).toBe(`http://127.0.0.1:${server.port()}`);

    server.register({
      kind: "exact",
      path: "/ping",
      handler: (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      },
    });

    const response = await fetch(`${server.baseUrl()}/ping`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("answers 404 for an unregistered path", async () => {
    server = await startDshWebServer();
    const response = await fetch(`${server.baseUrl()}/missing`);
    expect(response.status).toBe(404);
  });

  it("turns a throwing handler into a 500 instead of a hung request", async () => {
    // A handler that rejects with no response sent would otherwise leave the
    // caller waiting until the socket times out.
    server = await startDshWebServer();
    server.register({
      kind: "exact",
      path: "/boom",
      handler: () => {
        throw new Error("handler exploded");
      },
    });
    const response = await fetch(`${server.baseUrl()}/boom`);
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("handler exploded");
  });

  it("drops a route when its disposer runs", async () => {
    server = await startDshWebServer();
    const dispose = server.register({
      kind: "exact",
      path: "/temporary",
      handler: (_req, res) => {
        res.end("here");
      },
    });
    expect(server.routes()).toContain("/temporary");
    dispose();
    expect(server.routes()).not.toContain("/temporary");
    expect((await fetch(`${server.baseUrl()}/temporary`)).status).toBe(404);
  });

  it("reads the query string without treating it as part of the path", async () => {
    server = await startDshWebServer();
    server.register({
      kind: "exact",
      path: "/search",
      handler: (req, res) => {
        res.end(String(req.url));
      },
    });
    const body = await (await fetch(`${server.baseUrl()}/search?q=abc`)).text();
    expect(body).toBe("/search?q=abc");
  });
});