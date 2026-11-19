import { describe, expect, it } from "vitest";
// @ts-expect-error plugin main ships as plain ESM, outside the workspace tsconfig
import { resolveGatewayCredentials, shouldRegisterBundledGateway } from "./main.mjs";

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
