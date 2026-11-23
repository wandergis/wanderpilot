/**
 * Detects client plugins that paint dsh's own DOM instead of using `ctx.slots`.
 *
 * Why this exists
 * ---------------
 * `dsh-theme-holo` installs cleanly, reaches `status: active` with an empty
 * error, and changes nothing on screen. It is not broken; it queries dsh's
 * internal structure and we do not have it:
 *
 *   [data-composer-input]          dsh's input box
 *   [data-sidebar-right-panel]     dsh's right pane
 *   [data-sidebar-right-guide]     dsh's guide strip
 *   button[aria-label*="…"]        dsh's accessibility labels
 *
 * A plugin that goes through `ctx.slots.register` is portable, because slots are
 * an abstraction we implement. A plugin that goes through
 * `document.querySelector` against dsh's markup is a skin for a specific face,
 * and no amount of service wiring makes it visible here.
 *
 * Telling the two apart is the whole point of this module, and it has to be
 * measured rather than guessed: an earlier round classified by manifest fields
 * and called this package hostable.
 */

/** A DOM selector found in a bundle. */
export interface DshDomDependency {
  selector: string;
  /** `self` when the bundle also creates that class/attribute; `foreign` otherwise. */
  origin: "self" | "foreign";
}

/**
 * Selector shapes worth looking at.
 *
 * Deliberately narrow. `.foo` matches every class in every bundle, including
 * ones that only ever touch their own nodes, so the caller filters by origin.
 * What is *not* included matters too: `id`, `tag` and `*` selectors say nothing
 * about whose DOM it is.
 */
const SELECTOR_CALL = /querySelector(?:All)?\(\s*(['"`])([\s\S]{2,120}?)\1/g;

/**
 * Selectors that match standard markup and therefore say nothing about dsh.
 *
 * `dsh-tiny-aquarium` queries `button:not(:disabled)` for a focus trap, and that
 * selector matches our buttons as well — counting it as a dsh dependency marked a
 * working plugin as broken. Only a selector that names a dsh-specific class or
 * data attribute is evidence of anything.
 */
const GENERIC_SELECTOR = /^(?:\*|[a-z][a-z0-9]*(?:\[[^\]]*\])?(?::[\w-]+(?:\([^)]*\))?)*(?:[\s>+~,]+[a-z*][\w-]*(?::[\w-]+)?)*)$/i;

/** True when a selector mentions no class and no data attribute. */
function isGeneric(selector: string): boolean {
  if (!/\.[\w-]|\[\s*[\w-]+/.test(selector)) return true;
  return GENERIC_SELECTOR.test(selector.trim()) && !/\.[\w-]|\[\s*data-/.test(selector);
}

/** A bundle creating a class or attribute it later queries is not depending on dsh. */
function isSelfCreated(source: string, selector: string): boolean {
  // The parts that identify a node: class names, attribute names.
  const tokens = selector
    .split(/[\s>+~,]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => {
      const found: string[] = [];
      // .class
      for (const match of part.matchAll(/\.([A-Za-z_][\w-]*)/g)) found.push(match[1]!);
      // [attr], [attr="v"], [attr*=]
      for (const match of part.matchAll(/\[\s*([\w-]+)/g)) found.push(match[1]!);
      // data-foo and similar attribute-ish tokens
      for (const match of part.matchAll(/^([a-z][\w-]*)\[/g)) found.push(match[1]!);
      return found;
    });

  if (tokens.length === 0) return false;

  // Every identifying token has to appear somewhere as something the bundle
  // writes — a class assignment, a setAttribute, a literal in a template. One
  // shared word is not enough: `class="dsh-panel"` on its own node does not make
  // `[data-dsh-panel]` its own.
  return tokens.every((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const writers = [
      // class="x y" / className = "x"
      new RegExp(`(?:class|className)\\s*=\\s*['"\`][^'"\`]*\\b${escaped}\\b`),
      // classList.add("x")
      new RegExp(`classList\\.add\\([^)]*['"\`]${escaped}['"\`]`),
      // setAttribute("x", …) / dataset.x =
      new RegExp(`setAttribute\\(\\s*['"\`]${escaped}['"\`]`),
      new RegExp(`dataset\\.${escaped}\\s*=`),
      // createElement + later assignment; the literal has to exist at all
      new RegExp(`['"\`]${escaped}['"\`]\\s*:`),
    ];
    return writers.some((writer) => writer.test(source));
  });
}

/**
 * Lists the selectors a bundle queries, marking each as its own node or dsh's.
 *
 * Only `foreign` entries matter for the compatibility verdict; the `self` ones
 * are returned so the report can show its work.
 */
export function findDomDependencies(source: string): DshDomDependency[] {
  const seen = new Map<string, DshDomDependency>();
  for (const match of source.matchAll(SELECTOR_CALL)) {
    const selector = match[2]!.trim();
    if (seen.has(selector) || isGeneric(selector)) continue;
    seen.set(selector, {
      selector,
      origin: isSelfCreated(source, selector) ? "self" : "foreign",
    });
  }
  return [...seen.values()];
}

/** One line for the compatibility report, or undefined when nothing is foreign. */
export function describeForeignDom(deps: DshDomDependency[]): string | undefined {
  const foreign = deps.filter((dep) => dep.origin === "foreign");
  if (foreign.length === 0) return undefined;
  const sample = foreign
    .slice(0, 3)
    .map((dep) => dep.selector)
    .join("、");
  const more = foreign.length > 3 ? ` 等 ${foreign.length} 处` : "";
  return `按 dsh 的界面结构写死的（${sample}${more}），这里认不出这些节点`;
}

/**
 * Detects a client bundle that talks to its own host half over HTTP.
 *
 * dsh-restart-dock renders fine and then fails with
 * `file:///dsh-restart-dock/status` — it is calling a route its own `lib/index.js`
 * serves on the dsh host, which does not exist here. That is a different gap
 * from a DOM selector: the UI is correct, there is just nobody answering.
 */
export function findHostCalls(source: string): string[] {
  const routes = new Set<string>();
  // fetch(BASE + '/status') and fetch(`${BASE}/restart`) both count.
  // The specifier can sit after a template hole: fetch(`${BASE}/restart`), so the
  // quoted run has to be allowed to start with `${...}` before the path.
  for (const match of source.matchAll(
    /fetch\(\s*[^,;\n]{0,140}?['"`](?!https?:\/\/)[^'"`]{0,40}?(\/[a-z][\w/-]{1,40})['"`]/gi,
  )) {
    routes.add(match[1]!);
  }
  return [...routes];
}
