import { describe, expect, it } from "vitest";
// @ts-expect-error plugin main ships as plain ESM, outside the workspace tsconfig
import {
  activate,
  resolveGatewayCredentials,
  shouldRegisterBundledGateway,
  toCost,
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

describe("gateway pricing", () => {
  /**
   * The gateway prices per token; the engine's `cost` fields are per million
   * tokens and it divides by 1e6 again. Passing the raw value through recorded
   * a $0.003 turn as $3e-9 — a factor of a million.
   */
  it("converts the gateway's per-token prices to per-million", () => {
    // Real payload from qwen-token-plan/deepseek-v4.1-flash-1017:
    // $0.15 / $0.60 / $0.003 per million tokens.
    expect(
      toCost({ prompt: "0.00000015", completion: "0.0000006", input_cache_read: "0.000000003" }),
    ).toEqual({ input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 });
  });

  it("prices a real turn to a plausible amount", () => {
    // 20.5k fresh + 2k cached input, 4 output → about three tenths of a cent.
    const cost = toCost({ prompt: "0.00000015", completion: "0.0000006", input_cache_read: "0.000000003" })!;
    const total =
      (20524 * cost.input + 2048 * cost.cacheRead + 4 * cost.output) / 1_000_000;
    expect(total).toBeGreaterThan(0.001);
    expect(total).toBeLessThan(0.01);
  });

  it("keeps a missing cache price at zero rather than dropping the field", () => {
    // The engine multiplies all four; a hole would yield NaN.
    // Compared loosely: multiplying a decimal by 1e6 leaves float noise
    // (0.0000004 * 1e6 is 0.39999999999999997), which is not a real difference.
    const cost = toCost({ prompt: "0.0000004", completion: "0.0000016" })!;
    expect(cost.input).toBeCloseTo(0.4, 10);
    expect(cost.output).toBeCloseTo(1.6, 10);
    expect(cost.cacheRead).toBe(0);
    expect(cost.cacheWrite).toBe(0);
  });

  it("returns undefined when the payload has no usable price", () => {
    // Omitting `cost` lets the engine fall back to a known model's table
    // instead of recording the turn as free.
    expect(toCost(undefined)).toBeUndefined();
    expect(toCost({})).toBeUndefined();
    expect(toCost({ prompt: "free" })).toBeUndefined();
    expect(toCost({ prompt: -1, completion: -1 })).toBeUndefined();
  });

  it("accepts numbers as well as strings", () => {
    const cost = toCost({ prompt: 0.0000005, completion: 0.0000015 })!;
    expect(cost.input).toBeCloseTo(0.5, 10);
    expect(cost.output).toBeCloseTo(1.5, 10);
  });
});
