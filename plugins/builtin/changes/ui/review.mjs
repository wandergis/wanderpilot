import { ICONS, STYLE, button, totals } from "./shared.mjs";
import { mountDiff } from "./diff-view.mjs";
import { EN, ZH_CN } from "./locales.mjs";
import { baseNameOf, groupByDirectory, groupStat } from "./group-files.mjs";

const STATUS_LABEL = { created: "A", modified: "M", deleted: "D" };

export function mount(root, api) {
  root.replaceChildren();
  root.dataset.pwUi = "changes-review";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const statusText = (status) =>
    ({
      created: t("changes.status.added"),
      modified: t("changes.status.modified"),
      deleted: t("changes.status.deleted"),
    })[status] ?? t("changes.status.changed");
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const head = document.createElement("div");
  head.className = "cr-head";
  const title = document.createElement("span");
  title.className = "cr-title";
  title.textContent = t("changes.title");
  const sub = document.createElement("span");
  sub.className = "cr-sub";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "cr-close";
  close.dataset.action = "close";
  close.title = t("changes.close");
  close.setAttribute("aria-label", t("changes.close"));
  close.innerHTML = ICONS.close;
  close.addEventListener("click", () => api.ui.closeOverlay());
  const keys = document.createElement("span");
  keys.className = "cr-keys";
  keys.textContent = t("changes.keys");

  head.append(title, sub, keys, close);

  const body = document.createElement("div");
  body.className = "cr-main";
  const list = document.createElement("nav");
  list.className = "cr-list";
  list.setAttribute("aria-label", t("changes.changedFiles"));
  const detail = document.createElement("section");
  detail.className = "cr-detail";
  body.append(list, detail);
  root.append(head, body);

  let changes = [];
  /**
   * `flat` lists every file in one column; `grouped` adds a heading per
   * directory. Both stay available: grouping is the better default once a
   * change spans several areas, flat is better when it touches a handful of
   * files in one — and which case you are in is not something the app can
   * reliably guess.
   */
  let viewMode = "grouped";
  let selectedPath;
  /** Two-state switch: a tree-ish list, or one flat column. */
  const viewToggle = document.createElement("button");
  viewToggle.type = "button";
  viewToggle.className = "cr-view-toggle";
  viewToggle.dataset.action = "toggle-view";
  viewToggle.dataset.testid = "review-view-toggle";
  const syncToggle = () => {
    viewToggle.dataset.mode = viewMode;
    const next = viewMode === "grouped" ? t("changes.viewFlat") : t("changes.viewGrouped");
    viewToggle.title = next;
    viewToggle.setAttribute("aria-label", next);
    viewToggle.innerHTML = viewMode === "grouped" ? ICONS.grouped : ICONS.flat;
  };
  viewToggle.addEventListener("click", () => {
    viewMode = viewMode === "grouped" ? "flat" : "grouped";
    storeData = { ...storeData, viewMode };
    void api.store.set(storeData).catch(() => {});
    syncToggle();
    // `render` is defined below; this only runs after a click, by which point
    // the module has finished evaluating.
    render();
  });
  syncToggle();
  head.insertBefore(viewToggle, keys);


  let disposeDiff;
  const commentsByPath = new Map();
  let selection;
  let sessionKey = "scratch";
  let storeData = {};

  /** Saved threads are scoped to the active Pi session, then to a file path. */
  const persistComments = () => {
    const comments = { ...(storeData.comments ?? {}) };
    const forSession = Object.fromEntries(
      [...commentsByPath].filter(([, threads]) => threads.length > 0),
    );
    if (Object.keys(forSession).length > 0) comments[sessionKey] = forSession;
    else delete comments[sessionKey];
    storeData = { ...storeData, comments };
    void api.store.set(storeData).catch(() => {});
  };

  const loadComments = async () => {
    const [data, sessions] = await Promise.all([
      api.store.get().catch(() => undefined),
      api.services.sessions.list().catch(() => []),
    ]);
    if (data && typeof data === "object") storeData = data;
    if (storeData.viewMode === "flat" || storeData.viewMode === "grouped") {
      viewMode = storeData.viewMode;
    }
    sessionKey = sessions.find((session) => session.active)?.id ?? "scratch";
    const saved = storeData.comments?.[sessionKey];
    commentsByPath.clear();
    if (saved && typeof saved === "object") {
      for (const [path, threads] of Object.entries(saved)) {
        if (!Array.isArray(threads)) continue;
        const valid = threads.filter(
          (thread) =>
            thread &&
            typeof thread.text === "string" &&
            Number.isFinite(thread.start) &&
            Number.isFinite(thread.end),
        );
        if (valid.length > 0) commentsByPath.set(path, valid);
      }
    }
  };

  const commentsFor = (path) => commentsByPath.get(path) ?? [];
  const annotationsFor = (path) =>
    commentsFor(path).map((comment) => ({
      side: comment.side,
      lineNumber: comment.end,
      metadata: { id: comment.id, text: comment.text },
    }));
  const lineSource = (diff, side) => (side === "deletions" ? diff.before : diff.after) ?? "";

  const selectionSnippet = (change, range) => {
    const lines = lineSource(change.diff, range.side).split("\n");
    return lines
      .slice(Math.max(0, range.start - 1), Math.max(range.start, range.end))
      .slice(0, 60)
      .join("\n")
      .slice(0, 6000);
  };

  const selectionLabel = (range) =>
    range.start === range.end ? `line ${range.start}` : `lines ${range.start}–${range.end}`;

  const reviewPrompt = (change, threads) => {
    const body = threads
      .map(
        (comment) =>
          `### ${change.relativePath} · ${selectionLabel(comment)}\n${comment.text}\n\n` +
          `~~~\n${comment.snippet}\n~~~`,
      )
      .join("\n\n");
    return `I left review comments on the current changes. Address each comment and keep unrelated code unchanged.\n\n${body}`;
  };

  const select = (path) => {
    if (path === selectedPath) return;
    selectedPath = path;
    selection = undefined;
    render();
  };

  const step = (delta) => {
    if (changes.length === 0) return;
    const index = changes.findIndex((change) => change.path === selectedPath);
    const next = (Math.max(index, 0) + delta + changes.length) % changes.length;
    select(changes[next].path);
  };

  const openSelected = () => {
    const current = changes.find((change) => change.path === selectedPath);
    if (!current) return;
    void api.ui
      .openFile(current.relativePath)
      .catch((error) => api.ui.toast(String(error), "error"));
  };

  const render = () => {
    disposeDiff?.();
    disposeDiff = undefined;
    list.replaceChildren();
    detail.replaceChildren();
    body.replaceChildren();
    body.append(list, detail);
    const { additions, deletions } = totals(changes);
    sub.textContent = `${changes.length} file${changes.length === 1 ? "" : "s"} · +${additions} -${deletions}`;

    if (changes.length === 0) {
      const empty = document.createElement("div");
      empty.className = "cr-empty";
      empty.textContent =
        "No file changes in this session yet. Edits made by the agent show up here with a diff you can revert.";
      detail.append(empty);
      return;
    }

    if (!changes.some((change) => change.path === selectedPath)) {
      selectedPath = changes[0].path;
    }

    /**
     * One file row.
     *
     * `name` is passed separately because the grouped view shows the file name
     * only — the directory is in the heading — while the flat view shows the
     * whole relative path.
     */
    const fileRow = (change, name) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `cr-file${change.path === selectedPath ? " selected" : ""}`;
      row.dataset.path = change.relativePath;
      row.dataset.testid = "review-file";
      const badge = document.createElement("span");
      badge.className = `cr-badge ${change.status}`;
      badge.textContent = STATUS_LABEL[change.status] ?? "M";
      const path = document.createElement("span");
      path.className = "cr-path";
      path.textContent = name;
      const stat = document.createElement("span");
      stat.className = "cr-stat";
      const add = document.createElement("span");
      add.className = "add";
      add.textContent = `+${change.additions}`;
      const del = document.createElement("span");
      del.className = "del";
      del.textContent = `-${change.deletions}`;
      stat.append(add, del);
      row.append(badge, path, stat);
      row.addEventListener("click", () => {
        select(change.path);
      });
      if (change.path === selectedPath) {
        requestAnimationFrame(() => row.scrollIntoView({ block: "nearest" }));
      }
      return row;
    };

    if (viewMode === "grouped") {
      // Heading per directory. The heading carries the count and the summed
      // diff so a collapsed-looking area still says how much it changed.
      for (const group of groupByDirectory(changes)) {
        const heading = document.createElement("div");
        heading.className = "cr-group";
        heading.dataset.testid = "review-group";
        const label = document.createElement("span");
        label.className = "cr-group-name";
        label.textContent = group.label === "" ? t("changes.rootFiles") : group.label;
        label.title = group.label === "" ? t("changes.rootFiles") : group.label;
        const stat = groupStat(group);
        const meta = document.createElement("span");
        meta.className = "cr-group-stat";
        meta.textContent = `${stat.count} · +${stat.additions} -${stat.deletions}`;
        heading.append(label, meta);
        list.append(heading);
        for (const change of group.items) list.append(fileRow(change, baseNameOf(change.relativePath)));
      }
    } else {
      for (const change of changes) list.append(fileRow(change, change.relativePath));
    }

    const current = changes.find((change) => change.path === selectedPath) ?? changes[0];
    const detailHead = document.createElement("div");
    detailHead.className = "cr-detail-head";
    const detailName = document.createElement("span");
    detailName.className = "cr-detail-name";
    detailName.textContent = current.relativePath;
    const detailStatus = document.createElement("span");
    detailStatus.className = "cr-detail-status";
    detailStatus.textContent = statusText(current.status);
    const actions = document.createElement("div");
    actions.className = "cr-detail-actions";
    const open = button(t("changes.open"), { icon: ICONS.file });
    open.dataset.action = "open";
    open.addEventListener("click", () => {
      void api.ui
        .openFile(current.relativePath)
        .catch((error) => api.ui.toast(String(error), "error"));
    });
    const revert = button(t("changes.revert"));
    revert.dataset.action = "revert";
    revert.addEventListener("click", async () => {
      revert.disabled = true;
      try {
        await api.services.files.revert(current.relativePath);
        changes = changes.filter((entry) => entry.path !== current.path);
        render();
      } catch (error) {
        revert.disabled = false;
        api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      }
    });
    actions.append(open, revert);
    detailHead.append(detailName, detailStatus, actions);

    const host = document.createElement("div");
    host.className = "cr-diff";
    const comments = document.createElement("div");
    comments.className = "cr-comments";
    comments.dataset.testid = "review-comments";
    detail.append(detailHead, host, comments);

    const paintComments = () => {
      comments.replaceChildren();
      const threads = commentsFor(current.path);
      const localSelection = selection?.path === current.path ? selection : undefined;
      const headRow = document.createElement("div");
      headRow.className = "cr-comments-head";
      const title = document.createElement("span");
      title.className = "cr-comments-title";
      title.textContent = threads.length
        ? t("changes.comments", { count: threads.length })
        : t("changes.reviewComments");
      const hint = document.createElement("span");
      hint.className = "cr-comments-hint";
      hint.textContent = localSelection
        ? t("changes.selected", { label: selectionLabel(localSelection) })
        : t("changes.selectHint");
      headRow.append(title, hint);
      if (threads.length > 0) {
        const send = button(t("changes.sendToPi"), { icon: ICONS.send });
        send.dataset.action = "send-comments";
        send.title = t("changes.sendTitle");
        send.addEventListener("click", () => {
          window.dispatchEvent(
            new CustomEvent("workbench:composer-draft", {
              detail: { text: reviewPrompt(current, threads), append: true },
            }),
          );
          api.ui.closeOverlay();
          api.ui.toast(
            t(
              threads.length === 1 ? "changes.addedComments.one" : "changes.addedComments.other",
              { count: threads.length },
            ),
            "success",
          );
        });
        headRow.append(send);
      }
      comments.append(headRow);

      for (const thread of threads) {
        const row = document.createElement("div");
        row.className = "cr-comment";
        const body = document.createElement("div");
        body.className = "cr-comment-body";
        const text = document.createElement("div");
        text.className = "cr-comment-text";
        text.textContent = thread.text;
        const meta = document.createElement("div");
        meta.className = "cr-comment-meta";
        meta.textContent = selectionLabel(thread);
        body.append(text, meta);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "cr-comment-remove";
        remove.textContent = "×";
        remove.title = t("changes.removeComment");
        remove.setAttribute("aria-label", t("changes.removeComment"));
        remove.addEventListener("click", () => {
          commentsByPath.set(
            current.path,
            threads.filter((entry) => entry.id !== thread.id),
          );
          persistComments();
          disposeDiff?.update?.(annotationsFor(current.path));
          paintComments();
        });
        row.append(body, remove);
        comments.append(row);
      }

      if (localSelection) {
        const form = document.createElement("form");
        form.className = "cr-comment-form";
        const input = document.createElement("textarea");
        input.placeholder = t("changes.commentPlaceholder", {
          label: selectionLabel(localSelection),
        });
        input.dataset.testid = "review-comment-input";
        const actions = document.createElement("div");
        actions.className = "cr-comment-actions";
        const cancel = button(t("changes.cancel"));
        cancel.dataset.action = "cancel-comment";
        const add = button(t("changes.addComment"), { icon: ICONS.comment });
        add.dataset.action = "add-comment";
        add.classList.add("primary");
        add.type = "submit";
        cancel.addEventListener("click", () => {
          selection = undefined;
          disposeDiff?.select?.(null);
          paintComments();
        });
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          const text = input.value.trim();
          if (!text) {
            input.focus();
            return;
          }
          const threadsNow = commentsFor(current.path);
          commentsByPath.set(current.path, [
            ...threadsNow,
            {
              id: crypto.randomUUID(),
              side: localSelection.side,
              start: localSelection.start,
              end: localSelection.end,
              text,
              snippet: selectionSnippet(current, localSelection),
            },
          ]);
          persistComments();
          selection = undefined;
          disposeDiff?.select?.(null);
          disposeDiff?.update?.(annotationsFor(current.path));
          paintComments();
        });
        actions.append(cancel, add);
        form.append(input, actions);
        comments.append(form);
        requestAnimationFrame(() => input.focus());
      }
    };

    disposeDiff = mountDiff(host, current.diff, {
      annotations: annotationsFor(current.path),
      onSelect: (range) => {
        selection = range
          ? {
              path: current.path,
              side: range.endSide ?? range.side ?? "additions",
              start: Math.min(range.start, range.end),
              end: Math.max(range.start, range.end),
            }
          : undefined;
        paintComments();
      },
    });
    paintComments();

    const hunks = Array.isArray(current.diff.hunks) ? current.diff.hunks : [];
    if (hunks.length > 0) {
      const block = document.createElement("div");
      block.className = "cr-hunks";
      block.dataset.testid = "review-hunks";
      const label = document.createElement("div");
      label.className = "cr-hunks-label";
      label.textContent = t(
        hunks.length === 1 ? "changes.hunks.one" : "changes.hunks.other",
        { count: hunks.length },
      );
      block.append(label);
      hunks.forEach((hunk, index) => {
        const row = document.createElement("div");
        row.className = "cr-hunk";
        const name = document.createElement("span");
        name.className = "cr-hunk-name";
        name.textContent = t("changes.hunk", { index: index + 1 });
        const range = document.createElement("span");
        range.className = "cr-hunk-range";
        range.textContent = t("changes.line", { line: hunk.newStart });
        const revertHunk = button(t("changes.revertHunk"));
        revertHunk.dataset.action = "revert-hunk";
        revertHunk.dataset.hunk = String(index);
        revertHunk.addEventListener("click", async () => {
          revertHunk.disabled = true;
          try {
            await api.services.files.revertHunk(current.relativePath, index);
            changes = await api.services.changes.list();
            render();
          } catch (error) {
            revertHunk.disabled = false;
            api.ui.toast(error instanceof Error ? error.message : String(error), "error");
          }
        });
        row.append(name, range, revertHunk);
        block.append(row);
      });
      detail.append(block);
    }
  };

  render();
  void loadComments()
    .then(() => render())
    .catch(() => {});
  const off = api.events.on("changes", (payload) => {
    if (!Array.isArray(payload)) return;
    changes = payload;
    render();
  });
  void api.services.changes
    .list()
    .then((list) => {
      changes = list;
      render();
    })
    .catch(() => render());

  const onKey = (event) => {
    const tag = event.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || event.target?.isContentEditable) return;
    if (event.key === "ArrowDown" || event.key === "j") {
      event.preventDefault();
      step(1);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "k") {
      event.preventDefault();
      step(-1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      openSelected();
    }
  };
  window.addEventListener("keydown", onKey);

  const offLocale = api.i18n.onChange(() => {
    title.textContent = t("changes.title");
    close.title = t("changes.close");
    close.setAttribute("aria-label", t("changes.close"));
    keys.textContent = t("changes.keys");
    list.setAttribute("aria-label", t("changes.changedFiles"));
    render();
  });

  return () => {
    window.removeEventListener("keydown", onKey);
    off();
    offLocale();
    disposeDiff?.();
    disposeDiff = undefined;
  };
}
