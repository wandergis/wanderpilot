import { describe, expect, it } from "vitest";
import { splitModelId } from "../model-id";

/**
 * A gateway serves several upstream plans behind one provider id, and encodes the
 * plan in the model id. The picker used to print that whole id as the name and
 * repeat the provider on the right of every row, so the one distinguishing fact —
 * which plan a model belongs to — was unreadable.
 */
describe("splitModelId", () => {
  it("separates a gateway plan from the model", () => {
    expect(splitModelId("qwen-token-plan/glm-5.3")).toEqual({
      model: "glm-5.3",
      source: "qwen-token-plan",
    });
  });

  it("leaves an id without a source alone", () => {
    expect(splitModelId("gpt-4o")).toEqual({ model: "gpt-4o" });
  });

  it("treats only the first segment as the source", () => {
    // `a/b/c` is a model under a nested route, not two levels of billing.
    expect(splitModelId("vendor/route/model")).toEqual({
      model: "route/model",
      source: "vendor",
    });
  });

  it("does not split on a leading slash", () => {
    // An id that starts with the separator has no source; reporting an empty one
    // would render a blank label where the plan belongs.
    expect(splitModelId("/glm-5")).toEqual({ model: "/glm-5" });
  });

  it("does not produce an empty model name", () => {
    expect(splitModelId("plan/")).toEqual({ model: "plan/" });
  });

  it("keeps ids that contain other separators intact", () => {
    expect(splitModelId("deepseek-v4.1-flash-1017")).toEqual({ model: "deepseek-v4.1-flash-1017" });
  });
});
describe("the picker's split", () => {
  // The bug this pins: the row passed the display name, which has no slash, so
  // `source` was always undefined and every row printed the provider again.
  const pickerRow = (model: { id: string; name: string }) => {
    const { source } = splitModelId(model.id);
    return { label: model.name, source };
  };

  it("takes the source from the id and the label from the name", () => {
    const row = pickerRow({
      id: "qwen-token-plan/deepseek-v4.1-flash-1017",
      name: "DeepSeek V4.1 Flash 1017",
    });
    expect(row.source).toBe("qwen-token-plan");
    expect(row.label).toBe("DeepSeek V4.1 Flash 1017");
  });

  it("has no source for a plain provider", () => {
    expect(pickerRow({ id: "gpt-4o", name: "GPT-4o" }).source).toBeUndefined();
  });
});
