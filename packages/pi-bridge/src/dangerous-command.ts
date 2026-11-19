export interface DangerousCommandMatch {
  rule: string;
  title: string;
  reason: string;
}

const SAFE_COMMAND_PREFIXES = new Set([
  "echo",
  "printf",
  "grep",
  "rg",
  "git",
  "npm",
  "pnpm",
  "yarn",
  "bun",
]);

const RULES: Array<{
  rule: string;
  title: string;
  reason: string;
  matches: (tokens: string[]) => boolean;
}> = [
  {
    rule: "recursive-delete",
    title: "Recursive delete",
    reason: "This command can delete a directory tree in one step.",
    matches: (tokens) => {
      const index = commandIndex(tokens, "rm");
      if (index < 0) return false;
      if (index > 0 && SAFE_COMMAND_PREFIXES.has(tokens[index - 1]!.toLowerCase())) {
        return false;
      }
      return flagsAfter(tokens, index).some(
        (token) => /^-[a-z]*r/i.test(token) || token.toLowerCase() === "--recursive",
      );
    },
  },
  {
    rule: "broad-permissions",
    title: "Broad permission change",
    reason: "This command can make files or directories writable by everyone.",
    matches: (tokens) => {
      const index = commandIndex(tokens, "chmod");
      if (index < 0) return false;
      const args = tokens.slice(index + 1);
      return (
        args.some((token) => /^-[a-z]*r/i.test(token) || token.toLowerCase() === "--recursive") ||
        args.some((token) => /^0?777$/.test(token))
      );
    },
  },
  {
    rule: "recursive-ownership",
    title: "Recursive ownership change",
    reason: "This command can change ownership of a whole directory tree.",
    matches: (tokens) => {
      const index = commandIndex(tokens, "chown");
      if (index < 0) return false;
      return tokens
        .slice(index + 1)
        .some((token) => /^-[a-z]*r/i.test(token) || token.toLowerCase() === "--recursive");
    },
  },
  {
    rule: "privilege-escalation",
    title: "Privilege escalation",
    reason: "This command asks for elevated system privileges.",
    matches: (tokens) => tokens.some((token) => /^(sudo|doas)$/i.test(token)),
  },
  {
    rule: "filesystem-format",
    title: "Filesystem format",
    reason: "This command can destroy a filesystem.",
    matches: (tokens) => tokens.some((token) => /^mkfs(\.|$)/i.test(token)),
  },
  {
    rule: "raw-disk-write",
    title: "Raw disk write",
    reason: "This command can overwrite a block device.",
    matches: (tokens) => tokens.some((token) => /^of=\/dev\//i.test(token)),
  },
  {
    rule: "disk-erase",
    title: "Disk erase",
    reason: "This command can erase a disk or volume.",
    matches: (tokens) =>
      tokens[0]?.toLowerCase() === "diskutil" &&
      tokens.slice(1).some((token) => token.toLowerCase().startsWith("erase")),
  },
  {
    rule: "find-delete",
    title: "Bulk file delete",
    reason: "This command can delete every match under a directory.",
    matches: (tokens) => {
      const index = commandIndex(tokens, "find");
      return index >= 0 && tokens.slice(index + 1).some((token) => token === "-delete");
    },
  },
];

export function classifyDangerousCommand(command: string): DangerousCommandMatch | undefined {
  const tokens = tokenize(command);
  if (tokens.length === 0) return undefined;
  for (const rule of RULES) {
    if (rule.matches(tokens)) {
      return { rule: rule.rule, title: rule.title, reason: rule.reason };
    }
  }
  return undefined;
}

function commandIndex(tokens: string[], name: string): number {
  return tokens.findIndex((token) => token.toLowerCase() === name);
}

function flagsAfter(tokens: string[], index: number): string[] {
  return tokens.slice(index + 1).filter((token) => token.startsWith("-"));
}

function tokenize(command: string): string[] {
  return command
    .split(/[\s;&|()`]+/)
    .map((token) => token.replace(/^['"]+|['"]+$/g, ""))
    .filter(Boolean);
}
