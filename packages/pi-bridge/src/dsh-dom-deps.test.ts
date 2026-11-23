import { describe, expect, it } from "vitest";
import { describeForeignDom, findDomDependencies, findHostCalls } from "./dsh-dom-deps";

/**
 * These fixtures are shapes taken from real bundles, because the whole point of
 * this module is to tell a working plugin from a broken-looking one, and the two
 * failures that matter are opposite: missing a real dsh dependency leaves a user
 * with a plugin that silently does nothing, and inventing one condemns a plugin
 * that works.
 */
describe("dsh DOM dependency scan", () => {
  it("finds a query against dsh's own markup", () => {
    const source = `
      function apply() {
        const input = document.querySelector('[data-composer-input]')
        const pane = document.querySelector('[data-sidebar-right-panel]')
      }
    `;
    const foreign = findDomDependencies(source).filter((dep) => dep.origin === "foreign");
    expect(foreign.map((dep) => dep.selector)).toEqual([
      "[data-composer-input]",
      "[data-sidebar-right-panel]",
    ]);
  });

  it("keeps the quoted part of an attribute selector", () => {
    // The first version stopped at the opening quote and reported `[class*=`,
    // which matched nothing and told the report nothing.
    const source = `document.querySelectorAll('[class*="sidebarCol"]')`;
    expect(findDomDependencies(source)[0]?.selector).toBe('[class*="sidebarCol"]');
  });

  it("ignores generic markup, because our buttons answer to it too", () => {
    // dsh-tiny-aquarium queries this for a focus trap and works fine here.
    // Counting it as a dsh dependency marked a working plugin as broken.
    const source = `root.querySelectorAll('button:not(:disabled), select:not(:disabled), summary')`;
    expect(findDomDependencies(source).filter((dep) => dep.origin === "foreign")).toEqual([]);
  });

  it("treats a class the bundle defines itself as its own", () => {
    const source = `
      const grain = document.createElement('div')
      grain.className = 'holo-grain'
      document.querySelector('.holo-grain')
    `;
    expect(findDomDependencies(source)[0]).toEqual({ selector: ".holo-grain", origin: "self" });
  });

  it("does not accept one shared word as proof of ownership", () => {
    // `class="dsh-panel"` on its own node does not make [data-dsh-panel] ours.
    const source = `
      node.className = 'dsh-panel'
      document.querySelector('[data-dsh-panel-inner]')
    `;
    expect(findDomDependencies(source)[0]?.origin).toBe("foreign");
  });

  it("summarises which nodes it could not find, with a count", () => {
    const source = `
      document.querySelector('[data-composer-input]')
      document.querySelector('[data-sidebar-right-panel]')
      document.querySelector('[data-sidebar-right-guide]')
      document.querySelector('[data-sidebar-right-guide-entry]')
    `;
    const summary = describeForeignDom(findDomDependencies(source));
    expect(summary).toContain("[data-composer-input]");
    expect(summary).toContain("4 处");
  });

  it("says nothing when every selector is the plugin's own", () => {
    const source = `
      node.className = 'aquarium-root'
      document.querySelector('.aquarium-root')
    `;
    expect(describeForeignDom(findDomDependencies(source))).toBeUndefined();
  });
});

describe("host route scan", () => {
  it("finds the routes a bundle calls on its own host half", () => {
    // dsh-restart-dock renders and then fails on file:///dsh-restart-dock/status
    // — it is asking its own lib/index.js for state, and nothing is serving it.
    const source = `
      const status = await fetch(BASE + '/status', { headers: MARK })
      await fetch(\`\${BASE}/restart\`, { method: 'POST' })
    `;
    expect(findHostCalls(source).sort()).toEqual(["/restart", "/status"]);
  });

  it("says nothing for a bundle that only renders", () => {
    const source = `const x = await fetch('https://api.example.com/data')`;
    expect(findHostCalls(source)).toEqual([]);
  });
});
