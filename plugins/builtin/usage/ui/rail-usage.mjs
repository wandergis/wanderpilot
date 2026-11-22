/**
 * Usage entry on the rail footer.
 *
 * The usage page is a readout, not a workspace: it is checked briefly and left.
 * It sits in the footer with the other "look something up" surfaces instead of
 * competing with Conversations and Search for the top of the rail.
 */
import CATALOG from "./locales.mjs";

const ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18"/><rect x="5" y="11" width="3.4" height="6" rx="1"/><rect x="10.3" y="7" width="3.4" height="10" rx="1"/><rect x="15.6" y="4" width="3.4" height="13" rx="1"/></svg>';

const STYLE = `
[data-pw-ui="rail-usage"] { display:flex; justify-content:center; width:100%; }
[data-pw-ui="rail-usage"] .ru-btn { display:grid; place-items:center; width:36px; height:36px; padding:0; border:1px solid transparent; border-radius:10px; background:transparent; color:var(--color-text-dim); cursor:pointer; transition:color .14s ease, background .14s ease, border-color .14s ease; }
[data-pw-ui="rail-usage"] .ru-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
`;

export function mount(root, api) {
  root.dataset.pwUi = "rail-usage";
  const t = api.i18n.scope(CATALOG);
  root.innerHTML = `<style>${STYLE}</style><button class="ru-btn" type="button" title="${t("usage.footer.title")}" aria-label="${t("usage.footer.open")}">${ICON}</button>`;
  root.querySelector("button").addEventListener("click", () => {
    if (document.body.dataset.overlay === "usage") {
      api.ui.closeOverlay();
      return;
    }
    void api.services.commands.invoke("usage.open").catch(() => {});
  });
  return api.i18n.onChange(() => {
    const button = root.querySelector("button");
    if (!button) return;
    button.title = t("usage.footer.title");
    button.setAttribute("aria-label", t("usage.footer.open"));
  });
}