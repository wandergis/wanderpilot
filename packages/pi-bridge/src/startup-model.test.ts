import { describe, expect, it } from "vitest";
import { pickStartupModel } from "./models";

const bedrock = [
  { provider: "amazon-bedrock", id: "amazon.nova-pro-v1:0" },
  { provider: "amazon-bedrock", id: "anthropic.claude-fable-5" },
];
const withMagpie = [
  { provider: "magpie", id: "qwen-token-plan/deepseek-v4.1-flash-1017" },
  ...bedrock,
];
const magpie = { provider: "magpie", id: "qwen-token-plan/deepseek-v4.1-flash-1017" };

describe("pickStartupModel", () => {
  it("follows the saved preference when the provider registered", () => {
    expect(pickStartupModel(withMagpie, [magpie])).toEqual(magpie);
  });

  it("does not substitute a catalog entry when the saved provider is missing", () => {
    // The bug: Pi's catalog starts with Bedrock, so a gateway that had not
    // registered yet got replaced by an Amazon model and the user's choice was
    // overwritten. A missing preference must mean "leave it alone".
    expect(pickStartupModel(bedrock, [magpie])).toBeUndefined();
  });

  it("chooses the first real model only when nothing was ever chosen", () => {
    expect(pickStartupModel(bedrock, [])).toEqual(bedrock[0]);
    expect(pickStartupModel(bedrock, [undefined])).toEqual(bedrock[0]);
  });

  it("ignores the unknown/unknown placeholder as a preference", () => {
    expect(pickStartupModel(bedrock, [{ provider: "unknown", id: "unknown" }])).toEqual(bedrock[0]);
  });

  it("falls through to the next preference when the first is unavailable", () => {
    const second = { provider: "magpie", id: "codingplan/glm-5" };
    expect(pickStartupModel(withMagpie, [magpie, second])).toEqual(magpie);
    expect(pickStartupModel([second], [magpie, second])).toEqual(second);
  });

  it("returns undefined when nothing is available at all", () => {
    expect(pickStartupModel([], [])).toBeUndefined();
    expect(pickStartupModel([], [magpie])).toBeUndefined();
  });
});
