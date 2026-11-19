interface ContentBlock {
  type?: string;
  text?: string;
  name?: string;
  arguments?: unknown;
}

const ENVELOPE = /<workbench-context>[\s\S]*?<\/workbench-context>/g;

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      const value = block as ContentBlock;
      return value?.type === "text" && typeof value.text === "string" ? value.text : "";
    })
    .filter(Boolean)
    .join("\n");
}

export function renderSessionMarkdown(raw: string, fallbackTitle = "Pi session"): {
  title: string;
  markdown: string;
} {
  let name = "";
  let firstUser = "";
  const received = new Date().toISOString().slice(0, 10);
  const blocks: string[] = [];

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (entry.type === "session_info" && typeof entry.name === "string") {
      name = entry.name;
      continue;
    }
    if (entry.type !== "message") continue;
    const message = entry.message as { role?: string; content?: unknown } | undefined;
    const role = message?.role;
    if (role !== "user" && role !== "assistant") continue;
    const content = message?.content;
    const text = textOf(content).replaceAll(ENVELOPE, "").trim();
    if (role === "user" && text && !firstUser) firstUser = text;
    const calls = Array.isArray(content)
      ? (content as ContentBlock[]).filter((block) => block?.type === "toolCall")
      : [];
    if (!text && calls.length === 0) continue;
    const parts: string[] = [`## ${role === "user" ? "You" : "Pi"}`];
    if (text) parts.push(text);
    for (const call of calls) {
      parts.push(
        `> Tool call \`${call.name ?? "unknown"}\`\n\n\`\`\`json\n${JSON.stringify(
          call.arguments ?? {},
          null,
          2,
        )}\n\`\`\``,
      );
    }
    blocks.push(parts.join("\n\n"));
  }

  const title = (name || firstUser || fallbackTitle).replaceAll(/\s+/g, " ").trim().slice(0, 80);
  const header = [`# ${title}`, "", `_Exported ${received} from Pi Workbench._`];
  return {
    title,
    markdown: `${[...header, "", ...blocks].join("\n\n")}\n`,
  };
}
