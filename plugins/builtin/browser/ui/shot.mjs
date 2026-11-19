import { EN, ZH_CN } from "./locales.mjs";

const STYLE = `
.browser-shot { border:1px solid var(--color-border); border-radius:8px; background:var(--color-panel); overflow:hidden; margin:9px 0; }
.browser-shot-head { display:flex; align-items:center; gap:7px; width:100%; padding:7px 10px; border:0; border-bottom:1px solid var(--color-border); background:transparent; color:var(--color-text-dim); text-align:left; font:10.5px var(--font-mono); cursor:pointer; }
.browser-shot-head:hover { background:var(--color-selection); color:var(--color-text-muted); }
.browser-shot-chevron { flex:none; display:grid; place-items:center; color:var(--color-text-dim); transition:transform .12s ease; }
.browser-shot.collapsed .browser-shot-chevron { transform:rotate(-90deg); }
.browser-shot.collapsed .browser-shot-head { border-bottom:0; }
.browser-shot.collapsed img, .browser-shot.collapsed .browser-shot-note { display:none; }
.browser-shot-head .browser-shot-title { color:var(--color-text-muted); flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.browser-shot img { display:block; width:100%; max-height:320px; object-fit:contain; background:var(--color-code-bg); }
.browser-shot-note { padding:12px; color:var(--color-text-dim); font-size:11px; }
`;

export function mount(root, { item, api }) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const shot = item?.details?.workbenchShot;
  root.replaceChildren();
  if (!shot?.path) return;

  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const card = document.createElement("section");
  card.className = "browser-shot";
  card.dataset.testid = "browser-shot";

  const chevron =
    '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m4.5 6 3.5 3.5L11.5 6"/></svg>';
  const head = document.createElement("div");
  head.className = "browser-shot-head";
  head.innerHTML = `<span class="browser-shot-chevron">${chevron}</span><span class="browser-shot-title"></span><span></span>`;
  head.querySelector(".browser-shot-title").textContent = shot.path.split("/").pop();
  head.querySelector("span:last-child").textContent =
    typeof shot.bytes === "number" ? `${Math.round(shot.bytes / 1024)} KB` : "";
  const toggle = () => {
    const collapsed = card.classList.toggle("collapsed");
    head.setAttribute("aria-expanded", String(!collapsed));
  };
  head.setAttribute("role", "button");
  head.setAttribute("tabindex", "0");
  head.setAttribute("aria-expanded", "true");
  head.addEventListener("click", toggle);
  head.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle();
  });

  const note = document.createElement("div");
  note.className = "browser-shot-note";
  note.textContent = t("browser.shotLoading");

  card.append(head, note);
  root.append(card);

  void api.services.files
    .read(shot.path)
    .then((file) => {
      if (!file?.dataUrl) {
        note.textContent = t("browser.shotUnreadable");
        return;
      }
      const image = document.createElement("img");
      image.src = file.dataUrl;
      image.alt = t("browser.shotAlt");
      note.replaceWith(image);
    })
    .catch((error) => {
      note.textContent = error instanceof Error ? error.message : String(error);
    });

  return () => root.replaceChildren();
}
