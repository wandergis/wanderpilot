/**
 * Small glob matcher for plugin file watching.
 * Supports `**` (any depth), `*` (one path segment) and `?`.
 */
export function matchGlob(pattern: string, path: string): boolean {
  const normalizedPath = path.replaceAll("\\", "/").replace(/^\.\//, "");
  const normalizedPattern = pattern.replaceAll("\\", "/").replace(/^\.\//, "");
  if (!normalizedPattern) return false;
  if (!normalizedPattern.includes("*") && !normalizedPattern.includes("?")) {
    return (
      normalizedPath === normalizedPattern ||
      normalizedPath.endsWith(`/${normalizedPattern}`) ||
      normalizedPath.startsWith(`${normalizedPattern.replace(/\/+$/, "")}/`)
    );
  }
  let source = "";
  for (let index = 0; index < normalizedPattern.length; index += 1) {
    const char = normalizedPattern[index]!;
    if (char === "*") {
      if (normalizedPattern[index + 1] === "*") {
        index += 1;
        if (normalizedPattern[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  const regex = new RegExp(`^${source}$`);
  return regex.test(normalizedPath);
}
