import { useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  FileDiff,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Music,
  Sparkles,
  Undo2,
  Video,
  X,
} from "lucide-react";
import { useT } from "../i18n";
import { invoke } from "../bridge";
import { ImageLightbox, type LightboxItem } from "./ImageLightbox";
import { imageFileActions } from "./image-actions";
import type { TurnArtifact, TurnResult } from "../turn-result";
import type { TurnFileSummary } from "@pi-workbench/plugin-api";

const MAX_ROWS = 4;

interface LoadedImage {
  dataUrl: string;
  width?: number;
  height?: number;
}

const imageCache = new Map<string, Promise<LoadedImage | undefined>>();

/** Full-size frames are fetched on demand; thumbnails are capped at 360px. */
function loadImage(path: string, max: number): Promise<LoadedImage | undefined> {
  const key = `${path}@${max}`;
  const cached = imageCache.get(key);
  if (cached) return cached;
  const request = invoke<LoadedImage | undefined>("files:image", path, max).catch(
    () => undefined,
  );
  imageCache.set(key, request);
  while (imageCache.size > 24) {
    const oldest = imageCache.keys().next().value;
    if (!oldest) break;
    imageCache.delete(oldest);
  }
  return request;
}

function fileUrl(path: string): string {
  const encoded = path
    .split("/")
    .map((part, index) => (index === 0 ? "" : encodeURIComponent(part)))
    .join("/");
  return `file://${encoded}`;
}

/** File rows lead with the name; the folder is context, never the headline. */
function splitPath(path: string): { name: string; dir: string } {
  const parts = path.split("/").filter(Boolean);
  const name = parts.pop() ?? path;
  const dir =
    parts.length <= 1 ? parts.join("/") : parts.length <= 2 ? parts.join("/") : `…/${parts.at(-1)}`;
  return { name, dir };
}

function ArtifactThumb({ artifact }: { artifact: TurnArtifact }) {
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    if (artifact.kind !== "image") return undefined;
    let active = true;
    void invoke<string | undefined>("files:thumbnail", artifact.path)
      .then((value) => {
        if (active && value) setSrc(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [artifact.kind, artifact.path]);

  if (src) return <img className="turn-result-thumb" src={src} alt="" />;
  const icon =
    artifact.kind === "web" ? (
      <Globe size={14} />
    ) : artifact.kind === "video" ? (
      <Video size={14} />
    ) : artifact.kind === "audio" ? (
      <Music size={14} />
    ) : (
      <ImageIcon size={14} />
    );
  return <span className="turn-result-thumb">{icon}</span>;
}

function Stats({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="turn-result-stats">
      <span className="add">+{additions}</span>
      <span className="del">−{deletions}</span>
    </span>
  );
}

function ChangedFileRow({ file, onOpen }: { file: TurnFileSummary; onOpen: () => void }) {
  const { name, dir } = splitPath(file.relativePath);
  return (
    <button
      type="button"
      className="turn-result-row"
      title={file.relativePath}
      onClick={onOpen}
    >
      <FileText className="turn-result-icon" size={13} />
      <span className="turn-result-path">{name}</span>
      {dir ? <span className="turn-result-dir">{dir}</span> : null}
      <Stats additions={file.additions} deletions={file.deletions} />
    </button>
  );
}

function ImageTile({
  artifact,
  onPreview,
}: {
  artifact: TurnArtifact;
  onPreview: () => void;
}) {
  const t = useT();
  const [src, setSrc] = useState<string>();
  const [tall, setTall] = useState(false);
  useEffect(() => {
    let active = true;
    void loadImage(artifact.path, 1400).then((image) => {
      if (active && image) setSrc(image.dataUrl);
    });
    return () => {
      active = false;
    };
  }, [artifact.path]);

  return (
    <figure
      className={`turn-result-tile${tall ? " is-tall" : ""}`}
      data-testid="turn-result-image"
    >
      <button
        type="button"
        className="turn-result-tile-preview"
        aria-label={t("chat.turnResult.preview")}
        onClick={onPreview}
      >
        {src ? (
          <img
            src={src}
            alt={artifact.name}
            onLoad={(event) => {
              const image = event.currentTarget;
              // Portrait posters and long screenshots cannot be shown whole
              // without turning into a sliver, so crop the top and let the
              // viewer carry the detail.
              setTall(image.naturalHeight / image.naturalWidth > 1.2);
            }}
          />
        ) : (
          <span className="turn-result-thumb" />
        )}
        <span className="turn-result-tile-zoom">
          <Maximize2 size={13} />
        </span>
      </button>
      <figcaption className="turn-result-tile-foot">
        <span className="turn-result-name" title={artifact.relativePath}>
          {artifact.name}
        </span>
        {artifact.additions !== undefined && artifact.deletions !== undefined ? (
          <Stats additions={artifact.additions} deletions={artifact.deletions} />
        ) : null}
      </figcaption>
    </figure>
  );
}

/**
 * End-of-turn outcome card: a navigation layer, not a second content viewer.
 * Code stays in the tool cards, pages open in the browser, images open in the
 * preview; this card only answers "what changed and where do I look".
 */
export function TurnResultCard({ result, running }: { result: TurnResult; running: boolean }) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  // The outcome is only final once the turn stops; a mid-turn card would jump.
  if (running) return null;

  const changed = result.changed.length;
  const additions = result.changed.reduce((sum, file) => sum + file.additions, 0);
  const deletions = result.changed.reduce((sum, file) => sum + file.deletions, 0);
  const rows = expanded ? result.rows : result.rows.slice(0, MAX_ROWS);
  const hidden = result.rows.length - rows.length;
  const artifactCount = result.artifacts.length;
  const changedPaths = new Set(
    result.changed.map((file) => file.relativePath.replace(/^\.\//, "")),
  );
  const extraArtifacts = result.artifacts.filter(
    (artifact) => !changedPaths.has(artifact.relativePath.replace(/^\.\//, "")),
  ).length;
  const total = changed + extraArtifacts;
  const artifactOnly = changed === 0 && artifactCount > 0;
  const images = result.artifacts.filter((artifact) => artifact.kind === "image");
  const pages = result.artifacts.filter((artifact) => artifact.kind !== "image");
  if (changed === 0 && artifactCount === 0) return null;

  const openLabel = (artifact: TurnArtifact) =>
    t(
      artifact.kind === "web"
        ? "chat.turnResult.openInBrowser"
        : "chat.turnResult.openInPreview",
    );

  const review = () => {
    void invoke("commands:invoke", "changes.review").catch(() => {});
  };

  const openArtifact = (artifact: TurnArtifact) => {
    if (artifact.kind === "web") {
      window.dispatchEvent(
        new CustomEvent("workbench:browser-open", { detail: { url: fileUrl(artifact.path) } }),
      );
      window.dispatchEvent(
        new CustomEvent("workbench:panel-focus", { detail: { panel: "browser.panel" } }),
      );
      return;
    }
    void invoke("files:open", artifact.path).catch((error: unknown) => {
      void invoke("ui:toast", error instanceof Error ? error.message : String(error), "error");
    });
  };

  const lightboxItems = (list: TurnArtifact[]): LightboxItem[] =>
    list.map((artifact) => ({
      key: artifact.path,
      name: artifact.name,
      caption: artifact.relativePath,
      load: async () => (await loadImage(artifact.path, 2200))?.dataUrl,
      // The viewer already shows the image full size, so a second "open in
      // preview" action is noise; keep the file-level actions only.
      actions: imageFileActions(t, artifact.path),
    }));

  const restore = async () => {
    setBusy(true);
    try {
      const files = await invoke<unknown[]>("agent:restoreTurn", result.userId);
      await invoke(
        "ui:toast",
        t(`chat.restoreToast.${files.length === 1 ? "one" : "other"}`, { count: files.length }),
        "success",
      );
      setConfirming(false);
    } catch (error) {
      await invoke("ui:toast", error instanceof Error ? error.message : String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="turn-result" data-testid="turn-result">
      <header className="turn-result-head">
        {artifactOnly ? (
          <Sparkles className="turn-result-head-icon" size={13} />
        ) : (
          <FileDiff className="turn-result-head-icon" size={13} />
        )}
        <span className="turn-result-title">
          {artifactOnly
            ? t(`chat.turnResult.artifacts.${total === 1 ? "one" : "other"}`, { count: total })
            : t(
                `chat.turnResult.files.${changed === 1 ? "one" : "other"}`,
                { count: changed },
              )}
        </span>
        {!artifactOnly && extraArtifacts > 0 ? (
          <span className="turn-result-extra">
            ·{" "}
            {t(`chat.turnResult.artifacts.${extraArtifacts === 1 ? "one" : "other"}`, {
              count: extraArtifacts,
            })}
          </span>
        ) : null}
        {changed > 0 ? <Stats additions={additions} deletions={deletions} /> : null}
        <span className="turn-result-spacer" />
        {changed > 0 && !running ? (
          confirming ? (
            <span className="turn-result-confirm">
              <button
                type="button"
                className="turn-result-action confirm"
                data-testid="turn-result-undo-confirm"
                disabled={busy}
                onClick={() => void restore()}
              >
                {busy ? <Loader2 className="spin" size={12} /> : <Check size={12} />}
                <span>{t("chat.restoreButton", { count: changed })}</span>
              </button>
              <button
                type="button"
                className="turn-result-iconbtn"
                aria-label={t("chat.cancel")}
                title={t("chat.cancel")}
                onClick={() => setConfirming(false)}
              >
                <X size={12} />
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="turn-result-action"
              data-testid="turn-result-undo"
              onClick={() => setConfirming(true)}
            >
              <Undo2 size={12} />
              <span>{t("chat.turnResult.undo")}</span>
            </button>
          )
        ) : null}
        {changed > 0 ? (
          <button
            type="button"
            className="turn-result-action"
            data-testid="turn-result-review"
            onClick={review}
          >
            {t("chat.turnResult.review")}
          </button>
        ) : null}
      </header>

      {/* Visual deliverables lead: the picture is the result, files are the trail. */}
      {images.length > 0 ? (
        <div className="turn-result-gallery" data-count={images.length}>
          {images.map((artifact, index) => (
            <ImageTile
              key={artifact.path}
              artifact={artifact}
              onPreview={() => setPreviewIndex(index)}
            />
          ))}
        </div>
      ) : null}

      {rows.map((file) => (
        <ChangedFileRow key={file.relativePath} file={file} onOpen={review} />
      ))}
      {hidden > 0 ? (
        <button type="button" className="turn-result-more" onClick={() => setExpanded(true)}>
          {t("chat.turnResult.viewAll", { count: result.rows.length })}
        </button>
      ) : null}

      {pages.map((artifact) => (
        <div className="turn-result-artifact" key={artifact.path} data-testid="turn-result-artifact">
          <ArtifactThumb artifact={artifact} />
          <span className="turn-result-artifact-main">
            <span className="turn-result-name">{artifact.name}</span>
            <span className="turn-result-meta">
              {artifact.kind === "web"
                ? t("chat.turnResult.web")
                : artifact.kind === "video"
                  ? t("chat.turnResult.video")
                  : artifact.kind === "audio"
                    ? t("chat.turnResult.audio")
                    : t("chat.turnResult.image")}
            </span>
          </span>
          {artifact.additions !== undefined && artifact.deletions !== undefined ? (
            <Stats additions={artifact.additions} deletions={artifact.deletions} />
          ) : null}
          <button
            type="button"
            className="turn-result-action"
            data-testid="turn-result-open"
            onClick={() => openArtifact(artifact)}
          >
            {openLabel(artifact)}
          </button>
          <button
            type="button"
            className="turn-result-iconbtn"
            title={t("chat.turnResult.openExternal")}
            aria-label={t("chat.turnResult.openExternal")}
            onClick={() =>
              void invoke("files:open-external", artifact.path).catch((error: unknown) =>
                invoke("ui:toast", error instanceof Error ? error.message : String(error), "error"),
              )
            }
          >
            <ExternalLink size={12} />
          </button>
        </div>
      ))}

      {previewIndex !== null && images[previewIndex] ? (
        <ImageLightbox
          items={lightboxItems(images)}
          index={previewIndex}
          onIndex={setPreviewIndex}
          onClose={() => setPreviewIndex(null)}
        />
      ) : null}
    </section>
  );
}
