import { describe, expect, it } from "vitest";
// @ts-expect-error plugin main ships as plain ESM, outside the workspace tsconfig
import {
  activate,
  resolveGatewayCredentials,
  shouldRegisterBundledGateway,
} from "./main.mjs";

describe("gateway credentials", () => {
  it("lets the shell environment win over a saved key", () => {
    expect(
      resolveGatewayCredentials({
        environment: "env-key",
        saved: "saved-key",
        baseUrl: "https://gateway.example.com/v1",
      }),
    ).toEqual({ apiKey: "env-key", source: "env", configured: true });
  });

  it("prefers the saved key once the environment is gone", () => {
    expect(
      resolveGatewayCredentials({
        environment: " ",
        saved: " saved-key ",
        baseUrl: "https://gateway.example.com/v1",
      }),
    ).toEqual({ apiKey: "saved-key", source: "stored", configured: true });
  });

  it("falls back to the local default only for loopback endpoints", () => {
    expect(
      resolveGatewayCredentials({ environment: "", saved: "", baseUrl: "http://127.0.0.1:3425/v1" }),
    ).toEqual({ apiKey: "magpie", source: "local", configured: true });
    expect(
      resolveGatewayCredentials({ environment: "", saved: "", baseUrl: "http://localhost:8080" })
        .source,
    ).toBe("local");
  });

  it("reports missing credentials for a remote endpoint", () => {
    expect(
      resolveGatewayCredentials({
        environment: "",
        saved: "",
        baseUrl: "https://gateway.example.com/v1",
      }),
    ).toEqual({ apiKey: "", source: "missing", configured: false });
  });
});

describe("bundled gateway registration", () => {
  it("registers from source and from an explicit gateway URL", () => {
    expect(shouldRegisterBundledGateway({ packaged: false, explicitUrl: false })).toBe(true);
    expect(shouldRegisterBundledGateway({ packaged: true, explicitUrl: true })).toBe(true);
  });

  it("keeps a packaged install without an explicit gateway provider-free", () => {
    expect(shouldRegisterBundledGateway({ packaged: true, explicitUrl: false })).toBe(false);
  });
});

describe("provider activation", () => {
  /**
   * The engine snapshots plugin providers once, right after activation
   * returns. A provider registered later is dropped for the lifetime of the
   * session, which is what made the gateway vanish from the model list until
   * someone re-saved its credentials. Activation therefore has to finish the
   * registration itself.
   */
  it("has registered the provider by the time activate() resolves", async () => {
    const registered: Array<{ id: string; models: unknown[] }> = [];
    const ctx = {
      secrets: { get: async () => "magpie" },
      agent: { registerProvider: (provider: any) => registered.push(provider), refreshProviders: () => {} },
      commands: { handle: () => {} },
      notify: () => {},
    };
    // The gateway answers late; activation still must not resolve first.
    // `OPENAI_BASE_URL` also keeps `shouldRegisterBundledGateway` true inside
    // the test runner, where `process.defaultApp` is undefined (packaged).
    const realFetch = globalThis.fetch;
    const realBaseUrl = process.env.OPENAI_BASE_URL;
    process.env.OPENAI_BASE_URL = "http://127.0.0.1:3425/v1";
    globalThis.fetch = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return {
        ok: true,
        json: async () => ({
          data: [{ id: "qwen-token-plan/deepseek-v4.1-flash-1017", context_window: 1048576 }],
        }),
      };
    }) as typeof fetch;

    try {
      await activate(ctx as never);
    } finally {
      globalThis.fetch = realFetch;
      if (realBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
      else process.env.OPENAI_BASE_URL = realBaseUrl;
    }

    expect(registered).toHaveLength(1);
    expect(registered[0].id).toBe("magpie");
    expect(registered[0].models).toHaveLength(1);
  });
});
