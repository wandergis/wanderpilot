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

  /*
   * 上游改掉一个模型 id 之后，人是想留在原来那个 provider 的。
   *
   * 原来的行为是返回 undefined，会话于是保留 Pi 自己挑的那个 —— 而那是
   * **另一个 provider** 的第一个模型。选择器上突然出现一个从没选过的模型，
   * 提示词已经往那儿发了。花钱的地方变了，数据去了不该去的地方，用户
   * 什么都没做。
   */
  it("stays inside the preferred provider when that model id disappeared", () => {
    const renamed = [
      { provider: "magpie", id: "qwen-token-plan/deepseek-v4.2-flash" },
      ...bedrock,
    ];
    expect(pickStartupModel(renamed, [magpie])).toEqual(renamed[0]);
  });

  it("does not cross providers to find a replacement", () => {
    // 只剩 bedrock 里还有模型 —— 但偏好是 magpie，不能跳过去。
    expect(pickStartupModel(bedrock, [magpie])).toBeUndefined();
  });

  it("keeps the preferred provider when several preferences exist", () => {
    const second = { provider: "amazon-bedrock", id: "anthropic.claude-fable-5" };
    const onlySecond = [second];
    // magpie 整个没了，但第二个偏好（bedrock）能解析 —— 用它，不是 undefined。
    expect(pickStartupModel(onlySecond, [magpie, second])).toEqual(second);
  });
});
