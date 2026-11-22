/**
 * Skill-only plugin: every contribution is declared in plugin.json, so
 * activation has no runtime work.
 *
 * This exists because the bundled tools are useless if the agent does not know
 * they are there. `duckdb` has shipped in `resources/runtime/bin` since the
 * first release, but nothing ever named it: no tool wrapped it and no prompt
 * mentioned it, so a request to analyse a CSV went to a hand-written Python
 * script that may not even run on the user's machine. A skill is the cheapest
 * fix — only the name and description enter the prompt, and the body is read
 * when a matching task appears.
 */
export function activate() {}
