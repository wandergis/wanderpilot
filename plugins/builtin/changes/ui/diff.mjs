import { ICONS, STYLE, diffOf, isRecord, streamedPreview } from "./shared.mjs";
import { mountDiff } from "./diff-view.mjs";

/**
 * One card per write/edit call. The block exports `update`, so the host keeps
 * the DOM alive while the model streams arguments: the path label, line count
 * and preview grow in place instead of remounting on every token.
 */
const renders = new WeakMap();

export function mount(root, { item, api }) {
  root.replaceChildren();
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const card = document.createElement("section");
  card.className = "dc-card";
  card.dataset.testid = "diff-card";

  const head = document.createElement("button");
  head.type = "button";
  head.className = "dc-head";
  head.innerHTML = `<span class="dc-chevron">${ICONS.chevron}</span><span class="dc-tool tool-name"></span><span class="dc-path"></span><span class="dc-stat"></span><span class="dc-head-actions"></span><span class="dc-state"></span>`;

  const body = document.createElement("div");
  body.className = "dc-body";
  card.append(head, body);
  root.append(card);

  let expanded = item.status === "running";
  let toggled = false;
  let currentPath = "";
  let currentStatus = item.status;
  let bodyMode = "";
  let disposeBody = () => {};
  let latest = item;
  let cwd = "";

  const sync = () => {
    card.classList.toggle("open", expanded);
    body.hidden = !expanded;
  };
  head.addEventListener("click", () => {
    toggled = true;
    expanded = !expanded;
    sync();
  });

  const render = (next) => {
    latest = next;
    const t = (key, params) => api.i18n.t(key, params);
    const diff = diffOf(next);
    const args = isRecord(next.args) ? next.args : {};
    const streamed =
      next.status === "running" ? streamedPreview(next.name, next.argsText ?? "") : undefined;
    const rawPath =
      (diff && diff.relativePath) ||
      String(args.path ?? args.file_path ?? args.filePath ?? streamed?.path ?? "file");
    // Streamed arguments arrive absolute; compact them once the workspace root
    // is known so the label matches the finished relative path.
    const path =
      !diff && cwd && rawPath.startsWith(`${cwd}/`) ? rawPath.slice(cwd.length + 1) : rawPath;
    const lines =
      streamed?.content !== undefined ? streamed.content.split("\n").length : undefined;

    if (currentStatus === "running" && next.status !== "running" && !toggled) expanded = false;
    currentStatus = next.status;
    currentPath = path;
    card.dataset.status = next.status;
    card.classList.toggle("error", next.status === "error");

    head.querySelector(".dc-tool").textContent = next.name;
    head.querySelector(".dc-path").textContent = path;

    const stat = head.querySelector(".dc-stat");
    stat.replaceChildren();
    if (diff) {
      const add = document.createElement("span");
      add.className = "add";
      add.textContent = `+${diff.additions}`;
      const del = document.createElement("span");
      del.className = "del";
      del.textContent = `-${diff.deletions}`;
      stat.append(add, del);
    } else if (next.status === "running" && lines !== undefined) {
      const hint = document.createElement("span");
      hint.className = "dc-lines";
      hint.textContent = t(`chat.lines.${lines === 1 ? "one" : "other"}`, { count: lines });
      stat.append(hint);
    } else if (next.status === "running" && streamed?.edits) {
      const hint = document.createElement("span");
      hint.className = "dc-lines";
      hint.textContent = t(`chat.edits.${streamed.edits === 1 ? "one" : "other"}`, {
        count: streamed.edits,
      });
      stat.append(hint);
    }

    const actions = head.querySelector(".dc-head-actions");
    actions.replaceChildren();
    const open = document.createElement("button");
    open.type = "button";
    open.className = "dc-icon";
    open.dataset.action = "open";
    open.title = t("chat.diff.openFile");
    open.setAttribute("aria-label", t("chat.diff.openFile"));
    open.innerHTML = ICONS.file;
    open.addEventListener("click", (event) => {
      event.stopPropagation();
      void api.ui.openFile(currentPath).catch((error) => api.ui.toast(String(error), "error"));
    });
    actions.append(open);

    if (diff && next.status === "ok") {
      const revert = document.createElement("button");
      revert.type = "button";
      revert.className = "dc-icon";
      revert.dataset.action = "revert";
      revert.title = t("chat.diff.revert");
      revert.setAttribute("aria-label", t("chat.diff.revert"));
      revert.innerHTML = ICONS.revert;
      revert.addEventListener("click", async (event) => {
        event.stopPropagation();
        revert.disabled = true;
        try {
          await api.services.files.revert(diff.relativePath);
          revert.innerHTML = ICONS.check;
          revert.title = t("chat.diff.reverted");
          revert.classList.add("done");
        } catch (error) {
          revert.disabled = false;
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
      actions.append(revert);
    }

    const state = head.querySelector(".dc-state");
    state.className = `dc-state ${next.status}`;
    state.replaceChildren();
    if (next.status === "running") {
      const spinner = document.createElement("span");
      spinner.className = "dc-spinner";
      state.append(spinner);
    } else {
      state.innerHTML = next.status === "error" ? ICONS.alert : ICONS.check;
      state.style.color = next.status === "error" ? "var(--color-danger)" : "";
    }

    const mode = diff
      ? `diff:${diff.relativePath}:${diff.additions}:${diff.deletions}`
      : streamed?.content !== undefined
        ? "stream"
        : "note";
    if (mode !== bodyMode) {
      bodyMode = mode;
      disposeBody();
      body.replaceChildren();
      disposeBody = () => {};
      if (diff) {
        const host = document.createElement("div");
        body.append(host);
        disposeBody = mountDiff(host, diff);
      } else if (streamed?.content !== undefined) {
        const preview = document.createElement("pre");
        preview.className = "dc-stream";
        body.append(preview);
      } else {
        const note = document.createElement("div");
        note.className = "dc-note";
        body.append(note);
      }
    }
    if (!diff) {
      const preview = body.querySelector(".dc-stream");
      if (preview && preview.textContent !== streamed.content) {
        // Follow the newest lines unless the reader scrolled up.
        const following =
          preview.scrollHeight - preview.scrollTop - preview.clientHeight < 24;
        preview.textContent = streamed.content ?? "";
        if (following) preview.scrollTop = preview.scrollHeight;
      }
      const note = body.querySelector(".dc-note");
      if (note) {
        note.textContent =
          next.status === "running"
            ? streamed?.path
              ? t("chat.streamingArguments")
              : t("chat.diff.waiting")
            : t("chat.diff.noDiff");
      }
    }
    sync();
  };

  renders.set(root, render);
  render(item);
  void api.services.workspace
    .state()
    .then((state) => {
      cwd = state.cwd;
      if (renders.get(root) === render) render(latest);
    })
    .catch(() => {});
  return () => {
    disposeBody();
    renders.delete(root);
    root.replaceChildren();
  };
}

export function update(root, { item }) {
  renders.get(root)?.(item);
}
