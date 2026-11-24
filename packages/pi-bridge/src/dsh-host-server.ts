/**
 * The `ctx.webServer` service a dsh host plugin registers its routes on.
 *
 * Why this exists
 * ---------------
 * Roughly half the community plugins ship a host half whose whole job is to
 * answer HTTP for its client half — dsh-auto-update runs a check script and
 * serves four routes; dsh-sound serves its audio; dsh-balance-widget proxies a
 * provider's balance endpoint. None of that needs dsh: the routes are plain
 * `IncomingMessage`/`ServerResponse` handlers over `node:http`.
 *
 * Until now those plugins installed, rendered their UI, and every request failed
 * with `file:///…` — because nothing was listening.
 *
 * One server, all plugins
 * -----------------------
 * dsh gives every plugin `register({ kind, path, handler })` against one shared
 * server. This is that server: a single loopback listener, a route table keyed
 * by path, longest-prefix matching, and a disposer per registration so a plugin
 * that unloads takes its routes with it.
 *
 * Loopback only. A plugin route is not an API for the network, and binding
 * 127.0.0.1 means a hostile plugin cannot expose the machine by accident.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** One registered route, in the shape dsh plugins pass to `register`. */
interface RouteEntry {
  kind: "exact" | "prefix";
  path: string;
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
  /** Diagnostics label; not used for routing. */
  owner?: string;
}

export interface DshWebServer {
  /** What a plugin calls. Returns the disposer that removes the route. */
  register: (route: {
    kind?: "exact" | "prefix";
    path: string;
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
  }) => () => void;
  /** Port the server is on, or 0 before it is listening. */
  port: () => number;
  /** Base URL a client half can build absolute links from. */
  baseUrl: () => string;
  /** Stops the listener and drops every route. */
  close: () => Promise<void>;
  /** Every registered path, for diagnostics. */
  routes: () => string[];
}

/**
 * Picks the route that answers one request.
 *
 * Longest match wins, and an exact route beats a prefix of the same length —
 * `/api/status` must not be swallowed by `/api`. A prefix route matches the
 * path itself and anything under it, which is what dsh plugins expect when they
 * register `/dsh-auto-update` and then serve `/dsh-auto-update/status`.
 */
export function matchRoute(
  routes: RouteEntry[],
  pathname: string,
): RouteEntry | undefined {
  let best: RouteEntry | undefined;
  for (const route of routes) {
    const matches =
      route.kind === "exact"
        ? pathname === route.path
        : pathname === route.path || pathname.startsWith(route.path + "/");
    if (!matches) continue;
    if (!best || route.path.length > best.path.length) best = route;
  }
  return best;
}

/**
 * Starts the shared loopback server.
 *
 * `port: 0` asks the OS for a free one, which is what happens in practice — the
 * client half learns the port from `webServer.baseUrl()` rather than assuming
 * a fixed number.
 */
export async function startDshWebServer(
  options: { port?: number; owner?: string } = {},
): Promise<DshWebServer> {
  const routes: RouteEntry[] = [];
  let boundPort = 0;

  const server: Server = createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const route = server_route(routes, pathname);
    if (!route) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("no route for " + pathname);
      return;
    }
    // A handler owns the full response lifecycle and may hold it open (SSE), so
    // failures have to be reported rather than left to hang the request.
    Promise.resolve()
      .then(() => route.handler(req, res))
      .catch((error: unknown) => {
        if (res.headersSent) {
          res.end();
          return;
        }
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end(error instanceof Error ? error.message : String(error));
      });
  });

  /**
   * Loopback with no auth: this server exists so a plugin's own client half can
   * call its own host half inside one process. Nothing outside the machine can
   * reach it, and the plugin already runs as this process.
   */
  await new Promise<void>((resolvePort, rejectPort) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      rejectPort(error);
    };
    const onListening = () => {
      server.off("error", onError);
      boundPort = (server.address() as AddressInfo | null)?.port ?? 0;
      resolvePort();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(options.port ?? 0, "127.0.0.1");
  });

  const close = async () => {
    routes.length = 0;
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  };

  return {
    register: (route) => {
      const entry: RouteEntry = {
        kind: route.kind ?? "exact",
        // dsh route paths have no trailing slash; normalising here means a
        // plugin that writes one still matches.
        path: route.path.replace(/\/+$/, "") || "/",
        handler: route.handler,
        owner: options.owner,
      };
      routes.push(entry);
      return () => {
        const index = routes.indexOf(entry);
        if (index >= 0) routes.splice(index, 1);
      };
    },
    port: () => boundPort,
    baseUrl: () => `http://127.0.0.1:${boundPort}`,
    close,
    routes: () => routes.map((route) => route.path),
  };
}

/** Indirection so the request handler and the matcher cannot drift apart. */
function server_route(routes: RouteEntry[], pathname: string): RouteEntry | undefined {
  return matchRoute(routes, pathname);
}