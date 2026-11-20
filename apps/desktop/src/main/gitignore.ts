/**
 * Minimal `gitignore` matcher for the file tree.
 *
 * The explorer hides what git already hides, so a checkout does not drown in
 * `dist/`, `*.log` or `.env.local`. This is deliberately not a full
 * implementation of gitignore(5): it covers the forms that actually show up in
 * real repositories — comments, `!` negation, trailing `/` for directories,
 * leading `/` for root anchoring and `*` / `?` / `**` globs — and leaves the
 * long tail (`[a-z]` classes, escapes) to the real tool.
 *
 * Nested `.gitignore` files are supported: each pattern remembers the directory
 * that declared it, and a pattern only applies below that directory.
 */

interface Rule {
  /** Directory the pattern came from, relative to the workspace root ("" = root). */
  base: string;
  /** Matched against the path relative to `base`. */
  regex: RegExp;
  negate: boolean;
  /** A pattern ending in `/` matches directories only. */
  directoryOnly: boolean;
  /** A bare name (`dist`, `*.log`) matches the basename at any depth. */
  bare: boolean;
}

/** `*` and `?` stay inside one path segment; `**` crosses them. */
function globToRegExp(pattern: string): RegExp {
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "*") {
      const isDouble = pattern[index + 1] === "*";
      if (isDouble) {
        index += 1;
        // `a/**/b` also matches `a/b`, so swallow the following slash.
        if (pattern[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
      continue;
    }
    if (char === "?") {
      source += "[^/]";
      continue;
    }
    source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

const lastSegment = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Parses one `.gitignore` body into rules anchored at `base`. */
export function parseGitignore(body: string, base = ""): Rule[] {
  const rules: Rule[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const negate = line.startsWith("!");
    let pattern = negate ? line.slice(1) : line;
    if (!pattern) continue;
    // `a trailing space` is significant in git only when escaped; trimming is
    // the behaviour that matches user intent for a hand-written ignore file.
    const directoryOnly = pattern.endsWith("/");
    if (directoryOnly) pattern = pattern.slice(0, -1);
    // A pattern containing a slash is anchored to the declaring directory;
    // a bare name matches at any depth below it.
    const anchored = pattern.startsWith("/") || pattern.includes("/");
    if (pattern.startsWith("/")) pattern = pattern.slice(1);
    rules.push({
      base,
      regex: globToRegExp(pattern),
      negate,
      directoryOnly,
      // A bare name matches the basename at any depth; anything with a slash is
      // matched against the whole relative path.
      bare: !anchored,
    });
  }
  return rules;
}

/**
 * Whether `relativePath` (POSIX, no trailing slash) is ignored.
 *
 * Rules are evaluated oldest-first and the last match wins, which is what makes
 * `!keep.txt` able to rescue a file from an earlier `*.txt`.
 */
export function isIgnored(rules: Rule[], relativePath: string, isDirectory: boolean): boolean {
  let ignored = false;
  for (const rule of rules) {
    if (rule.directoryOnly && !isDirectory) continue;
    let candidate = relativePath;
    if (rule.base) {
      if (!relativePath.startsWith(`${rule.base}/`)) continue;
      candidate = relativePath.slice(rule.base.length + 1);
    }
    const hit = rule.regex.test(rule.bare ? lastSegment(candidate) : candidate);
    if (hit) ignored = !rule.negate;
  }
  return ignored;
}

export type { Rule as GitignoreRule };