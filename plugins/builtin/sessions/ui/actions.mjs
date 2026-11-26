import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { ArrowLeftRight, History, SquarePen } from "lucide";
// `jump` opens the session switcher: two opposing arrows, the same idea the
// hand-drawn pair carried.
const ICONS = {
  compose: iconSvg(SquarePen, { size: 15 }),
  history: iconSvg(History, { size: 15 }),
  jump: iconSvg(ArrowLeftRight, { size: 15 }),
};


const STYLE = `
[data-pw-ui="sessions-actions"] { display:flex; align-items:center; gap:2px; }
[data-pw-ui="sessions-actions"] .a-new { flex:1; min-width:0; display:flex; align-items:center; gap:8px; height:32px; padding:0 var(--sidebar-inset, 9px); border:1px solid transparent; border-radius:7px; background:transparent; color:var(--color-text); font:var(--sidebar-weight-heading) var(--sidebar-text-heading) var(--font-ui); cursor:pointer; text-align:left; transition:background .12s ease, border-color .12s ease; }
[data-pw-ui="sessions-actions"] .a-new:hover { background:var(--color-selection); }
[data-pw-ui="sessions-actions"] .a-new-icon { display:grid; place-items:center; flex:none; color:var(--color-text-dim); }
[data-pw-ui="sessions-actions"] .a-new:hover .a-new-icon { color:var(--color-accent); }
[data-pw-ui="sessions-actions"] .a-label { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
/* Same chip as search / quick-open / session-switcher use for a key hint. Bare
   text next to a 12.5px label read as part of the label; a bordered chip says
   "this is a key" at a glance. */
[data-pw-ui="sessions-actions"] .a-key { flex:none; font:10px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:1px 4px; }
[data-pw-ui="sessions-actions"] .a-history { flex:none; display:grid; place-items:center; width:26px; height:26px; padding:0; border:0; border-radius:6px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="sessions-actions"] .a-history:hover { background:var(--color-selection); color:var(--color-text); }
`;

export function mount(root, api) {
  const t = api.i18n.t;
  root.dataset.pwUi = "sessions-actions";
  root.innerHTML = `
    <style>${STYLE}</style>
    <button class="a-new" type="button" data-action="new">
      <span class="a-new-icon">${ICONS.compose}</span>
      <span class="a-label">${t("sessions.new")}</span>
      <span class="a-key" aria-hidden="true">⌘N</span>
    </button>
    <button class="a-history" type="button" data-action="jump" title="${t("sessions.switchTip")}" aria-label="${t("sessions.switchTip")}">${ICONS.jump}</button>
    <button class="a-history" type="button" data-action="history" title="${t("sessions.historyTip")}" aria-label="${t("sessions.history")}">${ICONS.history}</button>
  `;

  const create = root.querySelector('[data-action="new"]');
  const history = root.querySelector('[data-action="history"]');
  const jump = root.querySelector('[data-action="jump"]');
  create.addEventListener("click", () => {
    void api.services.sessions.create();
  });
  history.addEventListener("click", () => {
    void api.services.commands.invoke("session.history");
  });
  jump.addEventListener("click", () => {
    void api.services.commands.invoke("session.switch");
  });

  const offLocale = api.i18n.onChange(() => {
    create.querySelector(".a-label").textContent = t("sessions.new");
    history.title = t("sessions.historyTip");
    history.setAttribute("aria-label", t("sessions.history"));
    jump.title = t("sessions.switchTip");
    jump.setAttribute("aria-label", t("sessions.switchTip"));
  });
  return () => offLocale();
}
