import { describe, expect, it } from "vitest";
import { fileTypeIconName } from "./file-icons";

describe("fileTypeIconName", () => {
  it("maps workspace paths onto the tree's built-in sprite symbols", () => {
    expect(fileTypeIconName("src/app.tsx")).toBe("file-tree-builtin-react");
    expect(fileTypeIconName("apps/desktop/main.ts")).toBe("file-tree-builtin-typescript");
    expect(fileTypeIconName("docs/README.md")).toBe("file-tree-builtin-markdown");
    expect(fileTypeIconName("package.json")).toBe("file-tree-builtin-json");
    expect(fileTypeIconName("styles.css")).toBe("file-tree-builtin-css");
  });

  it("falls back to the default file icon for unknown names", () => {
    expect(fileTypeIconName("LICENSE")).toBe("file-tree-builtin-default");
    expect(fileTypeIconName("")).toBe("file-tree-builtin-default");
  });
});
