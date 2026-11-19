import { useLayoutEffect, useRef } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { createDomRenderer } from "@pierre/words/html";
import { invoke } from "../bridge";
import { useT } from "../i18n";
import { useWorkspaceCwd } from "../workspace-cwd";
import { MARKDOWN_OPTIONS } from "./markdown-code";
import { preserveHardBreaks } from "./markdown-text";

const COPY_ICON =
  '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="5.5" y="5.5" width="8" height="8" rx="1.4"/><path d="M10.5 5.5v-2a1.4 1.4 0 0 0-1.4-1.4h-5A1.4 1.4 0 0 0 2.7 3.5v5a1.4 1.4 0 0 0 1.4 1.4h2"/></svg>';
const CHECK_ICON =
  '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m3.5 8.5 3 3 6-7"/></svg>';

interface CopyLabels {
  copy: string;
  copied: string;
}

const FADE_IN = { animation: "fadeIn", duration: 180 } as const;

const localImages = new Map<string, Promise<{ dataUrl: string } | undefined>>();

function loadLocalImage(path: string): Promise<{ dataUrl: string } | undefined> {
  const cached = localImages.get(path);
  if (cached) return cached;
  const request = invoke<{ dataUrl: string } | undefined>("files:image", path, 1800).catch(
    () => undefined,
  );
  localImages.set(path, request);
  while (localImages.size > 24) {
    const oldest = localImages.keys().next().value;
    if (!oldest) break;
    localImages.delete(oldest);
  }
  return request;
}

function localPath(src: string, cwd: string): string | undefined {
  if (
    /^(?:[a-z]+:)?\/\//i.test(src) ||
    /^(?:data|blob|mailto|tel):/i.test(src) ||
    src.startsWith("#")
  ) {
    return undefined;
  }
  let value = src;
  if (value.startsWith("file://")) {
    try {
      value = new URL(value).pathname;
    } catch {
      return undefined;
    }
  }
  try {
    value = decodeURIComponent(value.split(/[?#]/, 1)[0]);
  } catch {
    // Keep the raw escape when the sequence is malformed.
  }
  if (!value) return undefined;
  return value.startsWith("/")
    ? value
    : `${cwd.replace(/\/+$/, "")}/${value.replace(/^\.\//, "")}`;
}

/**
 * The model references workspace files with relative paths. Words leaves those
 * `<img>` sources untouched, so resolve them through the main process once and
 * swap in a data URL; click opens the shared image viewer.
 */
function hydrateLocalImages(root: HTMLElement, cwd: string | undefined): void {
  if (!cwd) return;
  for (const image of root.querySelectorAll<HTMLImageElement>("img")) {
    const src = image.getAttribute("src") ?? "";
    if (!src || src.startsWith("data:")) continue;
    const cached = image.dataset.localData;
    if (image.dataset.localSrc === src) {
      if (cached) image.src = cached;
      continue;
    }
    const path = localPath(src, cwd);
    if (!path) continue;
    image.dataset.localSrc = src;
    image.classList.add("markdown-image");
    void loadLocalImage(path).then((loaded) => {
      if (!loaded) {
        image.hidden = true;
        return;
      }
      image.dataset.localData = loaded.dataUrl;
      image.src = loaded.dataUrl;
      image.title = path;
      if (!image.dataset.localClick) {
        image.dataset.localClick = "1";
        image.addEventListener("click", () => {
          window.dispatchEvent(
            new CustomEvent("workbench:inline-image-open", {
              detail: {
                path,
                name: path.split("/").pop() ?? path,
                src: image.dataset.localData ?? loaded.dataUrl,
              },
            }),
          );
        });
      }
    });
  }
}

/**
 * Words owns the markdown DOM and patches it in place, so the copy control is
 * added to its code header after each update instead of wrapping `<pre>`.
 */
function decorateCodeBlocks(root: HTMLElement, labels: CopyLabels): void {
  for (const header of Array.from(
    root.querySelectorAll<HTMLElement>('[data-markdown="code-header"]'),
  )) {
    const slot = header.lastElementChild as HTMLElement | null;
    if (!slot) continue;
    const existing = slot.querySelector<HTMLButtonElement>(".code-copy");
    if (existing) {
      if (!existing.classList.contains("copied")) {
        existing.setAttribute("aria-label", labels.copy);
        const text = existing.querySelector("span");
        if (text) text.textContent = labels.copy;
      }
      continue;
    }
    const block = header.closest('[data-markdown="code-block"]');
    const code = block?.querySelector("pre code") ?? null;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.setAttribute("aria-label", labels.copy);
    button.innerHTML = `${COPY_ICON}<span>${labels.copy}</span>`;
    button.addEventListener("click", () => {
      void navigator.clipboard.writeText(code?.textContent ?? "").then(() => {
        button.classList.add("copied");
        button.innerHTML = `${CHECK_ICON}<span>${labels.copied}</span>`;
        window.setTimeout(() => {
          button.classList.remove("copied");
          button.innerHTML = `${COPY_ICON}<span>${labels.copy}</span>`;
        }, 1400);
      });
    });
    slot.append(button);
  }
}

function openLink(event: ReactMouseEvent<HTMLDivElement>): void {
  const anchor = (event.target as HTMLElement).closest("a");
  const href = anchor?.getAttribute("href");
  if (!href) return;
  if (!/^https?:\/\//i.test(href)) {
    if (!/^(mailto|tel):/i.test(href)) return;
    event.preventDefault();
    void invoke("ui:openExternal", href);
    return;
  }
  event.preventDefault();
  // Normal click stays inside the workbench; modifier-click hands the page
  // to the user's system browser.
  if (event.metaKey || event.ctrlKey || event.altKey) {
    void invoke("ui:openExternal", href);
    return;
  }
  void invoke("commands:invoke", "browser.open", href).catch(() => invoke("ui:openExternal", href));
}

export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const renderer = useRef<ReturnType<typeof createDomRenderer> | null>(null);
  const t = useT();
  const cwd = useWorkspaceCwd();
  const labels: CopyLabels = { copy: t("chat.copy"), copied: t("chat.copied") };

  useLayoutEffect(() => {
    if (!root.current) return;
    const instance = createDomRenderer(root.current, MARKDOWN_OPTIONS);
    instance.connect();
    renderer.current = instance;
    return () => {
      instance.disconnect();
      renderer.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!root.current || !renderer.current) return;
    renderer.current.update(preserveHardBreaks(text), streaming, streaming, streaming ? FADE_IN : false);
    decorateCodeBlocks(root.current, labels);
    hydrateLocalImages(root.current, cwd);
  }, [text, streaming, labels.copy, labels.copied, cwd]);

  return <div ref={root} className="markdown" onClick={openLink} />;
}
