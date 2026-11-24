/**
 * These run the real host halves of community packages against our services.
 *
 * The unit tests above prove the pieces work in isolation. This file answers the
 * only question that matters: does an unmodified third-party `apply(ctx)` — one
 * written against dsh, never against us — actually serve its client half?
 *
 * It is skipped when the package cache is cold, because a test that downloads
 * from npm is a test that fails offline for reasons unrelated to the code.
 */

import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createDshHostContext } from "./dsh-host-context";
import { createDshCredentialsService, createDshSettingsService } from "./dsh-host-services";
import { startDshWebServer } from "./dsh-host-server";

const CACHE = `${process.env.HOME}/.config/alma/scratch/wanderpilot-dsh-packages`;

/** Path to a cached package's host entry, or undefined when it is not there. */
function hostEntry(dirFragment: string): string | undefined {
  const path = `${CACHE}/${dirFragment}/package/lib/index.js`;
  return existsSync(path) ? path : undefined;
}

const autoUpdate = hostEntry("-sueleven-dsh-auto-update");

describe.skipIf(!autoUpdate)("a real host half against our services", () => {
  it("registers its route and serves status over our server", async () => {
    // dsh-auto-update declares inject:['webServer'] and, in apply(), does
    // webServer.register({ kind:'prefix', path:'/dsh-auto-update', handler }).
    // Before this server existed its client half fetched /dsh-auto-update/status
    // and got ERR_FILE_NOT_FOUND, because nothing was listening.
    const webServer = await startDshWebServer();
    const data: Record<string, Record<string, unknown>> = {};
    const { ctx } = createDshHostContext({
      webServer,
      settings: createDshSettingsService({
        read: () => data,
        write: (namespace, values) => {
          data[namespace] = values;
        },
      }),
      credentials: createDshCredentialsService({ env: {} }),
    });

    const module = (await import(pathToFileURL(autoUpdate!).href)) as {
      name?: string;
      inject?: string[];
      apply?: (ctx: unknown) => void;
    };
    expect(module.name).toBe("@sueleven/dsh-auto-update");
    expect(module.inject).toEqual(["webServer"]);
    expect(typeof module.apply).toBe("function");

    module.apply!(ctx);
    expect(webServer.routes()).toContain("/dsh-auto-update");

    const response = await fetch(`${webServer.baseUrl()}/dsh-auto-update/status`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { phase?: string };
    // The shape the plugin's own client half reads, not a placeholder we wrote.
    expect(typeof body.phase).toBe("string");

    await webServer.close();
  }, 20_000);

  it("keeps at least one host half working after the context is disposed", async () => {
    // Disposing must remove the route, otherwise a reloaded plugin ends up with
    // two handlers on the same path answering alternate requests.
    const webServer = await startDshWebServer();
    const { ctx, dispose } = createDshHostContext({ webServer });
    const module = (await import(pathToFileURL(autoUpdate!).href)) as {
      apply?: (ctx: unknown) => void;
    };
    module.apply!(ctx);
    expect(webServer.routes().length).toBeGreaterThan(0);
    dispose();
    expect(webServer.routes()).toEqual([]);
    await webServer.close();
  }, 20_000);
});