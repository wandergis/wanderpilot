import { STYLE, totals } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

export function mount(root, api) {
  root.replaceChildren();
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "cc-chip";
  chip.dataset.pwUi = "changes-chip";
  chip.title = t("changes.chipTitle");
  root.append(chip);

  const render = (changes) => {
    chip.replaceChildren();
    if (!Array.isArray(changes) || changes.length === 0) {
      chip.hidden = true;
      return;
    }
    chip.hidden = false;
    const { additions, deletions } = totals(changes);
    const files = document.createElement("span");
    files.textContent = t(
      changes.length === 1 ? "changes.fileCount.one" : "changes.fileCount.other",
      { count: changes.length },
    );
    const add = document.createElement("span");
    add.className = "add";
    add.textContent = `+${additions}`;
    const del = document.createElement("span");
    del.className = "del";
    del.textContent = `-${deletions}`;
    chip.append(files, add, del);
  };

  chip.addEventListener("click", () => api.ui.showOverlay("changes.review"));
  const off = api.events.on("changes", (payload) => render(payload));
  void api.services.changes
    .list()
    .then(render)
    .catch(() => render([]));

  const offLocale = api.i18n.onChange(() => {
    chip.title = t("changes.chipTitle");
    void api.services.changes
      .list()
      .then(render)
      .catch(() => {});
  });

  return () => {
    off();
    offLocale();
  };
}
