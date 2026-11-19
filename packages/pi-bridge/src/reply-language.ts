import type { Locale } from "@pi-workbench/plugin-api";

const INSTRUCTIONS: Record<Locale, string> = {
  en: "Answer the user in English. Keep code, commands, file paths and identifiers as written.",
  "zh-CN": "用简体中文回答用户。代码、命令、文件路径和标识符保持原样。",
};

/**
 * One-line system prompt addendum for the preferred reply language. It is
 * rebuilt on every run from the current setting, so switching languages needs
 * no session restart.
 */
export function replyLanguageInstruction(locale: Locale | undefined): string {
  if (!locale) return "";
  return `<workbench-reply-language>\n${INSTRUCTIONS[locale]}\n</workbench-reply-language>`;
}

/** Appends the note to the system prompt for one run. */
export function withReplyLanguage(prompt: string, locale: Locale | undefined): string {
  const instruction = replyLanguageInstruction(locale);
  return instruction ? `${prompt}\n\n${instruction}` : prompt;
}
