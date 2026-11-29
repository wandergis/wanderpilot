import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { selectPanelContent } from "@wanderpilot/plugin-api/selection";
import {
  Box,
  Braces,
  Code,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileText,
  GitBranch,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Music,
  Pencil,
  RotateCw,
  Send,
  Trash2,
  Video as VideoIcon,
  WrapText,
  X,
} from "lucide";
import { FileTree } from "@pierre/trees";
import { File as DiffFile, createSpanFromToken } from "@pierre/diffs";
import { Editor } from "@pierre/diffs/edit";
import { resolveTerminalFont } from "../../shared/fonts.mjs";
import {
  SYNTAX_THEME,
  ensureSyntaxTheme,
  highlightFile,
  languageForFile,
} from "../../shared/syntax.mjs";
import { isMarkdownFile, renderMarkdown } from "./markdown.mjs";
import { EN, ZH_CN } from "./locales.mjs";
import {
  formatSelectionSnippet,
  selectionInCode,
  selectionLines,
  shadowSelection,
} from "./selection.mjs";
import {
  closeTab,
  findActiveTab,
  openTab,
  patchTab,
  removeTab,
  removeTabsUnder,
  remapTabsUnder,
  renameTab,
} from "./file-tabs.mjs";

// lucide glyphs. The previous set was hand-drawn on a 20×20 grid at three stroke
// widths (1.4 / 1.5 / 1.6), which is why the toolbar read as a pile of unrelated
// marks rather than one system.
//
// The type icons (image / document / data / video / audio / file) keep their larger
// 14px: they stand in for a file, not for a control, and they sit next to a name
// rather than in a row of buttons.
const ICONS = {
  close: iconSvg(X, { size: 13 }),
  artifact: iconSvg(Box, { size: 14 }),
  reveal: iconSvg(FolderOpen, { size: 13 }),
  pencil: iconSvg(Pencil, { size: 13 }),
  wrap: iconSvg(WrapText, { size: 13 }),
  trash: iconSvg(Trash2, { size: 13 }),
  refresh: iconSvg(RotateCw, { size: 13 }),
  eye: iconSvg(Eye, { size: 13 }),
  // A git glyph, not a funnel: this switch follows .gitignore, which is a git
  // rule. A funnel reads as "filter the list by a query" — the same shape the
  // search box above already uses — and the direction is backwards: the funnel
  // says "show me a subset", while this says "hide what git excludes".
  gitignore: iconSvg(GitBranch, { size: 13 }),
  copy: iconSvg(Copy, { size: 13 }),
  download: iconSvg(Download, { size: 13 }),
  // The preview toggle: the same glyph the "render" entry uses, because they are
  // the same button in two states.
  render: iconSvg(Eye, { size: 13 }),
  globe: iconSvg(Globe, { size: 13 }),
  source: iconSvg(Code, { size: 13 }),
  image: iconSvg(ImageIcon, { size: 14 }),
  document: iconSvg(FileText, { size: 14 }),
  data: iconSvg(Braces, { size: 14 }),
  video: iconSvg(VideoIcon, { size: 14 }),
  audio: iconSvg(Music, { size: 14 }),
  file: iconSvg(FileIcon, { size: 14 }),
  send: iconSvg(Send, { size: 12 }),
};


const STYLE = `
[data-pw-ui="files"] { display:flex; flex-direction:column; height:100%; min-height:0; }
[data-pw-ui="files"] .f-tabs { display:flex; align-items:center; gap:3px; margin-left:0; padding:0 0 3px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="files"] .f-tab { border:0; background:transparent; color:var(--color-text-dim); font:var(--panel-subtab-weight) var(--panel-subtab-size) var(--font-ui); letter-spacing:var(--panel-subtab-tracking); text-transform:uppercase; padding:var(--panel-subtab-pad); border-radius:4px; cursor:pointer; }
[data-pw-ui="files"] .f-tab.active { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="files"] .f-tab-count { font:10.5px var(--font-mono); opacity:.6; margin-left:3px; }
[data-pw-ui="files"] .f-body { display:flex; flex-direction:column; flex:1; min-height:0; overflow:auto; padding:3px 3px 4px 0; }
[data-pw-ui="files"] .f-filetabs { flex:none; display:flex; align-items:center; gap:3px; min-height:24px; overflow-x:auto; overflow-y:hidden; padding:0 0 3px; }
[data-pw-ui="files"] .f-filetabs::-webkit-scrollbar { height:3px; }
[data-pw-ui="files"] .f-ftab { flex:none; display:flex; align-items:center; gap:3px; height:var(--panel-row-h); max-width:168px; padding:0 2px 0 7px; border:0; border-radius:5px; color:var(--color-text-muted); font:10.5px var(--font-mono); cursor:pointer; }
[data-pw-ui="files"] .f-ftab:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="files"] .f-ftab.active { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="files"] .f-ftab:focus-visible { outline:1px solid var(--color-accent); outline-offset:-1px; }
[data-pw-ui="files"] .f-ftab-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="files"] .f-ftab-close { flex:none; width:14px; height:14px; display:grid; place-items:center; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="files"] .f-ftab-close:hover { background:var(--color-panel); color:var(--color-text); }
[data-pw-ui="files"] .f-toolbar { display:flex; align-items:center; gap:6px; padding:7px 4px 8px; color:var(--color-text-dim); font:11px var(--font-mono); }
[data-pw-ui="files"] .f-tree-toolbar { flex:none; display:flex; align-items:center; gap:2px; padding:0 0 4px; border-bottom:1px solid color-mix(in srgb, var(--color-border) 60%, transparent); }
[data-pw-ui="files"] .f-tree-btn { display:grid; place-items:center; width:var(--panel-control-size); height:var(--panel-control-size); padding:0; border:0; border-radius:5px; background:transparent; color:var(--color-text-dim); cursor:pointer; transition:background .12s ease, color .12s ease; }
[data-pw-ui="files"] .f-tree-btn:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="files"] .f-tree-btn.active { color:var(--color-accent); }
[data-pw-ui="files"] .f-tree-btn.spinning svg { animation:f-tree-spin .7s linear infinite; }
@keyframes f-tree-spin { to { transform:rotate(360deg); } }
[data-pw-ui="files"] .f-path { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; }
[data-pw-ui="files"] .f-tree { flex:1; min-height:0; height:auto; display:block; width:100%; padding-top:2px;
  color-scheme: dark;
  /* The tree declares the computed --trees-* values inside its shadow root, so
     only the documented *-override hooks reach it from the outside. */
  --trees-bg-override: transparent; --trees-fg-override: var(--color-text);
  --trees-fg-muted-override: var(--color-text-muted);
  --trees-accent-override: var(--color-accent);
  --trees-border-color-override: var(--color-border);
  --trees-bg-muted-override: var(--color-selection);
  --trees-search-bg-override: var(--color-code-bg);
  --trees-search-fg-override: var(--color-text);
  --trees-input-bg-override: var(--color-code-bg);
  --trees-file-icon-color: var(--color-text-dim); }
[data-pw-ui="files"] .f-tree > file-tree-container { display:block; width:100%; }
[data-pw-ui="files"] .f-row { display:flex; align-items:center; gap:7px; width:100%; border:0; background:transparent; color:var(--color-text); font:11.5px/1.3 var(--font-ui); text-align:left; padding:5px 7px; border-radius:5px; cursor:pointer; }
[data-pw-ui="files"] .f-row:hover { background:var(--color-selection); }
[data-pw-ui="files"] .f-row svg { flex:none; color:var(--color-text-dim); }
[data-pw-ui="files"] .f-row .f-row-name { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="files"] .f-row .f-row-meta { font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="files"] .f-empty { flex:none; padding:32px 16px; text-align:center; color:var(--color-text-dim); font-size:12px; line-height:1.7; }
[data-pw-ui="files"] .f-artifact-bar { display:flex; align-items:center; gap:6px; padding:1px 2px 8px; }
[data-pw-ui="files"] .f-filters { flex:none; display:flex; gap:2px; }
[data-pw-ui="files"] .f-filter { padding:3px 7px; border:1px solid transparent; border-radius:5px; background:transparent; color:var(--color-text-dim); font:10px var(--font-mono); cursor:pointer; }
[data-pw-ui="files"] .f-filter:hover { color:var(--color-text); }
[data-pw-ui="files"] .f-filter.active { background:var(--color-selection); border-color:var(--color-border); color:var(--color-text); }
[data-pw-ui="files"] .f-filter .f-filter-count { margin-left:3px; opacity:.55; }
[data-pw-ui="files"] .f-feature { margin-bottom:10px; overflow:hidden; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); cursor:pointer; }
[data-pw-ui="files"] .f-feature:hover { border-color:var(--color-border-strong); }
[data-pw-ui="files"] .f-feature:focus-visible { outline:1px solid var(--color-accent); outline-offset:-1px; }
[data-pw-ui="files"] .f-feature-thumb { position:relative; display:grid; place-items:center; height:158px; overflow:hidden; background:var(--color-panel); }
[data-pw-ui="files"] .f-feature-thumb img { width:100%; height:100%; object-fit:contain; }
[data-pw-ui="files"] .f-feature-actions { position:absolute; top:6px; right:6px; display:flex; gap:1px; padding:2px; border:1px solid var(--color-border); border-radius:6px; background:color-mix(in srgb, var(--color-panel) 88%, transparent); backdrop-filter:blur(6px); opacity:0; transition:opacity .12s ease; }
[data-pw-ui="files"] .f-feature:hover .f-feature-actions, [data-pw-ui="files"] .f-feature:focus-within .f-feature-actions { opacity:1; }
[data-pw-ui="files"] .f-feature-info { padding:8px 10px 9px; border-top:1px solid var(--color-border); }
[data-pw-ui="files"] .f-feature-name { display:flex; align-items:center; gap:6px; font:600 12px var(--font-ui); color:var(--color-text); }
[data-pw-ui="files"] .f-feature-name > span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="files"] .f-kind { flex:none; padding:1px 4px; border:1px solid var(--color-border); border-radius:3px; color:var(--color-text-dim); font:9px var(--font-mono); letter-spacing:.06em; }
[data-pw-ui="files"] .f-feature-meta { margin-top:4px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text-dim); font:10.5px var(--font-mono); }
[data-pw-ui="files"] .f-section-label { margin:2px 2px 4px; color:var(--color-text-dim); font:600 9px var(--font-ui); letter-spacing:.09em; text-transform:uppercase; }
[data-pw-ui="files"] .f-output { display:flex; align-items:center; gap:8px; padding:5px; border-radius:7px; cursor:pointer; }
[data-pw-ui="files"] .f-output:hover { background:var(--color-selection); }
[data-pw-ui="files"] .f-output:focus-visible { outline:1px solid var(--color-accent); outline-offset:-1px; }
[data-pw-ui="files"] .f-output.missing { opacity:.55; }
[data-pw-ui="files"] .f-output-thumb { flex:none; display:grid; place-items:center; width:38px; height:38px; overflow:hidden; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); }
[data-pw-ui="files"] .f-output-thumb img { width:100%; height:100%; object-fit:cover; }
[data-pw-ui="files"] .f-output-thumb .f-output-frame { width:100%; height:100%; object-fit:cover; background:#000; pointer-events:none; }
[data-pw-ui="files"] .f-output-kind { display:grid; place-items:center; color:var(--color-text-muted); }
[data-pw-ui="files"] .f-output-kind svg { display:block; }
[data-pw-ui="files"] .f-output-main { flex:1; min-width:0; }
[data-pw-ui="files"] .f-output-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text); font:12px var(--font-ui); }
[data-pw-ui="files"] .f-output-meta { margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text-dim); font:10.5px var(--font-mono); }
[data-pw-ui="files"] .f-diff-add { color:var(--color-success); }
[data-pw-ui="files"] .f-diff-del { color:var(--color-danger); }
[data-pw-ui="files"] .f-output-actions { flex:none; display:flex; gap:1px; opacity:0; }
[data-pw-ui="files"] .f-output:hover .f-output-actions, [data-pw-ui="files"] .f-output:focus-within .f-output-actions { opacity:1; }
[data-pw-ui="files"] .f-artifact-empty { padding:26px 14px; text-align:center; color:var(--color-text-dim); }
[data-pw-ui="files"] .f-artifact-empty svg { margin-bottom:8px; opacity:.7; }
[data-pw-ui="files"] .f-artifact-empty strong { display:block; margin-bottom:4px; color:var(--color-text-muted); font:600 12px var(--font-ui); }
[data-pw-ui="files"] .f-artifact-empty p { max-width:230px; margin:0 auto; font:11px/1.6 var(--font-ui); }
[data-pw-ui="files"] .f-artifact-empty button { margin-top:10px; padding:4px 10px; border:1px solid var(--color-border); border-radius:5px; background:var(--color-panel-raised); color:var(--color-text); font:11px var(--font-ui); cursor:pointer; }
[data-pw-ui="files"] .f-mini { display:grid; place-items:center; flex:none; width:var(--panel-control-size); height:var(--panel-control-size); padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-muted); cursor:pointer; line-height:0; }
[data-pw-ui="files"] .f-mini svg { display:block; }
[data-pw-ui="files"] .f-mini:hover { background:var(--color-panel); color:var(--color-text); }
[data-pw-ui="files"] .f-mini.danger:hover { color:var(--color-danger); }
[data-pw-ui="files"] .f-artifact-path { font:10.5px var(--font-mono); color:var(--color-text-dim); margin-top:4px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="files"] .f-preview { display:flex; flex-direction:column; flex:1; min-height:0; }
[data-pw-ui="files"] .f-output-plugin { padding:0; background:transparent; }
[data-pw-ui="files"] .f-output-renderer { flex:1; min-width:0; }
[data-pw-ui="files"] .f-viewer-host { flex:1; min-height:0; overflow:auto; margin-top:8px; }
[data-pw-ui="files"] .f-preview-head { display:flex; align-items:flex-start; gap:5px; padding:1px 2px 5px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="files"] .f-preview-head .f-actions { display:flex; align-items:center; gap:0; flex:none; }
[data-pw-ui="files"] .f-preview-title { flex:1; min-width:0; }
[data-pw-ui="files"] .f-preview-name { font:600 12.5px var(--font-ui); color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; cursor:text; }
[data-pw-ui="files"] .f-preview:focus { outline:none; }
[data-pw-ui="files"] .f-rename-input { width:100%; padding:3px 6px; border:1px solid var(--color-accent); border-radius:4px; outline:none; background:var(--color-code-bg); color:var(--color-text); font:600 12.5px var(--font-ui); }
[data-pw-ui="files"] .f-preview-path { font:10px var(--font-mono); color:var(--color-text-dim); margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="files"] .f-sel-action { position:fixed; z-index:95; padding:3px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-panel); box-shadow:0 6px 18px var(--color-shadow); }
[data-pw-ui="files"] .f-sel-action[hidden] { display:none; }
[data-pw-ui="files"] .f-sel-action button { display:flex; align-items:center; gap:5px; padding:4px 8px; border:0; border-radius:5px; background:transparent; color:var(--color-text); font:11px var(--font-ui); white-space:nowrap; cursor:pointer; }
[data-pw-ui="files"] .f-sel-action button:hover { background:var(--color-selection); }
[data-pw-ui="files"] .f-code, [data-pw-ui="files"] .f-editor { --diffs-selection:var(--color-selection);
  /* Token colors come from the same custom theme as the diff cards. */
  --diffs-foreground: var(--color-text);
  --diffs-background: var(--color-code-bg);
  --diffs-token-comment:#8a8177; --diffs-token-string:#a8bd8c; --diffs-token-string-expression:#a8bd8c;
  --diffs-token-constant:#d3a271; --diffs-token-keyword:#dd8a5c; --diffs-token-parameter:#c8b18f;
  --diffs-token-function:#e2b183; --diffs-token-punctuation:#a49b8c; --diffs-token-link:#7fa3c0;
  --diffs-token-inserted:#7fa463; --diffs-token-deleted:#c9705f; }
[data-pw-ui="files"] .f-code { flex:1; min-height:0; overflow:auto; margin:4px -3px 0; padding:6px 6px 12px; background:var(--color-code-bg); font:var(--panel-code-size)/var(--panel-code-line) var(--font-terminal, var(--font-mono)); color:var(--color-text); }
html[data-appearance="light"] [data-pw-ui="files"] .f-code, html[data-appearance="light"] [data-pw-ui="files"] .f-editor {
  --diffs-token-comment:#6f7a68; --diffs-token-string:#4f6b3a; --diffs-token-string-expression:#4f6b3a;
  --diffs-token-constant:#94631f; --diffs-token-keyword:#a3502a; --diffs-token-parameter:#7a5b33;
  --diffs-token-function:#8a5a2b; --diffs-token-punctuation:#5f6a5b; --diffs-token-link:#37647f;
  --diffs-token-inserted:#3f6b3a; --diffs-token-deleted:#9c4038; }
[data-pw-ui="files"] .f-line { display:flex; gap:8px; white-space:pre; }
[data-pw-ui="files"] .f-code.wrapped .f-line { white-space:pre-wrap; overflow-wrap:anywhere; }
[data-pw-ui="files"] .f-code.wrapped .f-line > span:last-child { min-width:0; }
[data-pw-ui="files"] .f-line.f-line-target { background:color-mix(in srgb, var(--color-accent) 16%, transparent); box-shadow:inset 2px 0 0 var(--color-accent); }
[data-pw-ui="files"] .f-ln { color:var(--color-text-dim); min-width:24px; text-align:right; user-select:none; opacity:.65; }
/* The preview renders through the same Words pipeline as chat, but it is a third
   the width — 394px against 784 — so it reads at the narrow scale instead of the
   chat one. Redefining the variables here rather than restating font-size rules
   keeps every child rule in the shared stylesheet working unchanged.
   Only the code family differs from chat: file code follows the terminal font. */
[data-pw-ui="files"] .f-md { flex:1; min-height:0; overflow:auto; margin:4px -3px 0; padding:4px 10px 24px; font-family:var(--font-ui); font-size:var(--reader-narrow-size); line-height:var(--reader-narrow-line); color:var(--color-text);
  --reader-size: var(--reader-narrow-size);
  --reader-line: var(--reader-narrow-line);
  --reader-code-size: var(--reader-narrow-code-size);
  --reader-code-line: var(--reader-narrow-code-line);
  --md-code-font: var(--font-terminal, var(--font-mono)); }
[data-pw-ui="files"] .f-md > :first-child { margin-top:8px; }
[data-pw-ui="files"] .f-md.wrapped pre, [data-pw-ui="files"] .f-md.wrapped pre code { white-space:pre-wrap; overflow-wrap:anywhere; }
[data-pw-ui="files"] .f-md table { display:block; overflow-x:auto; }
[data-pw-ui="files"] .f-md img { max-width:100%; margin:6px 0; border-radius:5px; border:1px solid var(--color-border); }
[data-pw-ui="files"] .f-md img[data-src] { min-height:64px; background:var(--color-code-bg); }
[data-pw-ui="files"] .f-md input[type="checkbox"] { margin-right:5px; accent-color:var(--color-accent); }
[data-pw-ui="files"] .f-mini.active { color:var(--color-accent); background:var(--color-selection); }
[data-pw-ui="files"] .f-image-wrap { display:grid; place-items:center; padding:18px; overflow:auto; }
[data-pw-ui="files"] .f-image-wrap img { max-width:100%; border-radius:6px; border:1px solid var(--color-border); background:var(--color-panel); cursor:zoom-in; }
[data-pw-ui="files"] .f-image-wrap.actual { place-items:start; }
[data-pw-ui="files"] .f-image-wrap.actual img { max-width:none; cursor:zoom-out; }
[data-pw-ui="files"] .f-media-wrap { flex:1; min-height:0; display:flex; flex-direction:column; gap:8px; align-items:center; justify-content:center; padding:16px 12px; }
[data-pw-ui="files"] .f-media { width:100%; max-width:100%; max-height:100%; border-radius:6px; border:1px solid var(--color-border); background:#000; }
[data-pw-ui="files"] .f-media-wrap audio.f-media { background:transparent; border:0; height:38px; }
[data-pw-ui="files"] .f-media-meta { font:10.5px var(--font-mono); color:var(--color-text-dim); text-align:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; }
[data-pw-ui="files"] .f-media-wrap.failed .f-media { display:none; }
[data-pw-ui="files"] .f-media-wrap.failed .f-media-meta { color:var(--color-danger); }
[data-pw-ui="files"] .f-binary { padding:30px 16px; text-align:center; color:var(--color-text-muted); font-size:12px; }
[data-pw-ui="files"] .f-binary p { margin:0 0 12px; }
[data-pw-ui="files"] .f-binary-action { padding:5px 11px; border:1px solid var(--color-border-strong); border-radius:6px; background:var(--color-panel-raised); color:var(--color-text); font:600 11px var(--font-ui); cursor:pointer; }
[data-pw-ui="files"] .f-binary-action:hover { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="files"] .f-dirty { display:inline-block; width:6px; height:6px; border-radius:50%; background:var(--color-accent); margin-left:6px; vertical-align:middle; }
[data-pw-ui="files"] .f-editor { flex:1; min-height:0; margin:6px -9px 0; overflow:hidden; background:var(--color-code-bg);
  /* Same reading rhythm as chat: reader size with a touch more leading. */
  --diffs-font-size: 13px;
  --diffs-line-height: 22px;
  /* File code reuses the terminal family; the editor library reads it here. */
  --diffs-font-family: var(--font-terminal, var(--font-mono));
  /* The editor positions carets with line.offsetTop + paddingTop, but reads
     that padding from the wrong ancestor on the file surface. Zeroing the
     block gap keeps the caret on its row; the edit bar already spaces the top. */
  --diffs-gap-block: 0px;
  /* The library paints the active row from its own theme mix; give that mix a
     neutral tint so it follows the theme instead of the diff blue. */
  --diffs-bg-selection-override: color-mix(in srgb, var(--color-text) 14%, var(--color-code-bg)); }
[data-pw-ui="files"] .f-editor diffs-container { display:block; height:100%; }
[data-pw-ui="files"] .f-edit-bar { display:flex; align-items:center; gap:9px; padding:7px 2px 8px; font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="files"] .f-edit-mode { font:600 10.5px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-accent); }
[data-pw-ui="files"] .f-edit-bar .f-edit-hint { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
[data-pw-ui="files"] .f-edit-bar .f-btn { border:1px solid var(--color-border-strong); background:var(--color-panel-raised); color:var(--color-text); font:600 11px var(--font-ui); padding:4px 10px; border-radius:6px; cursor:pointer; }
[data-pw-ui="files"] .f-edit-bar .f-btn.accent { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="files"] .f-edit-bar .f-btn:disabled { opacity:.5; cursor:default; }
[data-pw-ui="files"] .f-prompt { position:absolute; inset:auto 14px 14px; background:var(--color-panel); border:1px solid var(--color-border-strong); border-radius:8px; padding:10px; box-shadow:0 12px 36px var(--color-shadow); }
[data-pw-ui="files"] .f-menu { position:fixed; z-index:80; min-width:176px; padding:4px; border:1px solid var(--color-border-strong); border-radius:8px; background:var(--color-panel); box-shadow:0 16px 44px var(--color-shadow); }
[data-pw-ui="files"] .f-menu-item { display:flex; align-items:center; gap:8px; width:100%; padding:6px 8px; border:0; border-radius:5px; background:transparent; color:var(--color-text); font:12px var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="files"] .f-menu-item svg { flex:none; color:var(--color-text-dim); }
[data-pw-ui="files"] .f-menu-item:hover { background:var(--color-selection); }
[data-pw-ui="files"] .f-menu-item.danger { color:var(--color-danger); }
[data-pw-ui="files"] .f-menu-item.danger svg { color:var(--color-danger); }
[data-pw-ui="files"] .f-menu-sep { height:1px; margin:4px 6px; background:var(--color-border); }
`;

const fmtSize = (size) => {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
};

/**
 * Absolute path -> `wander-media://` URL.
 *
 * The page is `http://localhost` in dev and `file://` when packaged, so neither
 * an absolute path nor a `file://` URL would load; the main process serves the
 * file on its own scheme instead. Encoding each segment keeps spaces and CJK
 * names intact without escaping the separators.
 */
const mediaUrl = (path) =>
  `wander-media://local${String(path)
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/")}`;

/** Plain text rows keep the line number gutter stable while tokens load. */
const plainCodeLines = (content) => {
  const fragment = document.createDocumentFragment();
  content.split("\n").forEach((line, index) => {
    const row = document.createElement("div");
    row.className = "f-line";
    row.dataset.line = String(index + 1);
    const number = document.createElement("span");
    number.className = "f-ln";
    number.textContent = String(index + 1);
    const text = document.createElement("span");
    text.textContent = line;
    row.append(number, text);
    fragment.append(row);
  });
  return fragment;
};

export function mount(root, api) {
  root.dataset.pwUi = "files";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="f-tabs">
      <button class="f-tab active" data-tab="artifacts">${t("files.tab.artifacts")} <span class="f-tab-count" data-count="artifacts" hidden>0</span></button>
      <button class="f-tab" data-tab="files">${t("files.tab.files")}</button>
    </div>
    <div class="f-body" data-role="body"></div>
  `;
  const body = root.querySelector('[data-role="body"]');
  let tab = "artifacts";
  /**
   * Explorer view options. The defaults match the main process: dotfiles are
   * hidden and `.gitignore` is honoured, so a fresh install shows the same tree
   * the walk produces.
   */
  let fileTreeOptions = { showHidden: false, respectGitignore: true };
  /** @type {Array<Record<string, any>>} */
  let artifacts = [];
  let artifactFilter = "outputs";
  let artifactFilterChosen = false;
  const thumbCache = new Map();
  let thumbObserver = null;
  let cwd = "";
  let tree = null;
  let treeHost = null;
  let treePaths = new Set();

  /** Edited existing files are changes; only new/untracked writes are artifacts. */
  const artifactBucket = (entry) => {
    if (entry.change?.status === "modified") return "changed";
    if (entry.change?.status === "created") return "produced";
    if (entry.source === "output") return "produced";
    return entry.source;
  };
  const artifactKindIcon = (entry) =>
    ({
      image: ICONS.image,
      video: ICONS.video,
      audio: ICONS.audio,
      document: ICONS.document,
      web: ICONS.globe,
      data: ICONS.data,
      code: ICONS.source,
    })[entry.kind] ?? ICONS.file;

  /** @type {FileTab[]} */
  let tabs = [];
  /** @type {string | null} */
  let activeId = null;
  let previewVisible = false;
  let wordWrap = false;
  let activeEditor = null;
  /** Image tabs the user switched to 1:1; kept until the tab closes. */
  const actualSizeImages = new Set();
  let renamingId = null;
  let renameDraft = "";
  let storeData = {};
  let sessionKey = "";
  let sessionEpoch = 0;
  let booted = false;
  /** @type {Map<string, { tabs: FileTab[], activeId: string | null, previewVisible: boolean, tab: string }>} */
  const sessionStates = new Map();
  let treeMenu = null;
  let treeSyncTimer = null;
  /** @type {null | (() => void)} */
  let viewerCleanup = null;

  const sendAction = document.createElement("div");
  sendAction.className = "f-sel-action";
  sendAction.hidden = true;
  const sendButton = document.createElement("button");
  sendButton.type = "button";
  sendButton.innerHTML = `${ICONS.send}<span>${t("files.action.sendToChat")}</span>`;
  sendAction.append(sendButton);
  root.append(sendAction);
  /** @type {{ text: string, record: Record<string, any> } | null} */
  let pendingSelection = null;
  let isCopying = false;
  let hideTimer = null;
  const hideSendAction = () => {
    sendAction.hidden = true;
    pendingSelection = null;
  };
  const debouncedHideSendAction = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideSendAction();
    }, 100);
  };
  // Track copy operations (Cmd/Ctrl+C/X/V) to prevent send button flickering
  const onKeyDown = (e) => {
    if (e.metaKey || e.ctrlKey) {
      const key = e.key.toLowerCase();
      if (key === "c" || key === "x" || key === "v" || key === "a") {
        isCopying = true;
        clearTimeout(hideTimer);
        setTimeout(() => { isCopying = false; }, 1000);
      }
    }
  };
  const trackSelection = () => {
    // Skip tracking during copy/paste operations to avoid flickering
    if (isCopying) return;
    // The editor renders into a shadow root; `document.getSelection()` is a
    // collapsed, zero-size retarget there. Read the owning tree's selection.
    const editorHost = root.querySelector(".f-editor diffs-container");
    const shadow = shadowSelection(editorHost);
    const native = document.getSelection();
    const selection = shadow?.selection ?? native;
    const range = shadow?.range ?? (native?.rangeCount ? native.getRangeAt(0) : null);
    if (!selection || !range || (!shadow && (native?.isCollapsed ?? true))) {
      debouncedHideSendAction();
      return;
    }
    const record = tabs.find((item) => item.id === activeId);
    const text = selection.toString();
    if (!record || !text.trim() || !selectionInCode(root, range)) {
      debouncedHideSendAction();
      return;
    }
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      hideSendAction();
      return;
    }
    pendingSelection = { text, record, lines: selectionLines(range) };
    sendAction.hidden = false;
    const width = sendAction.offsetWidth || 128;
    const height = sendAction.offsetHeight || 30;
    // The focus end is where the caret sits; anchor the popover there so it
    // never looks detached from the cursor.
    const caret = (() => {
      try {
        const probe = document.createRange();
        probe.setStart(range.endContainer, range.endOffset);
        probe.collapse(true);
        return probe.getBoundingClientRect();
      } catch {
        return null;
      }
    })();
    const anchorRight = caret?.right || caret?.left || rect.right;
    const anchorCenter = caret?.left || rect.left + rect.width / 2;
    const host = root.getBoundingClientRect();
    const surface = root.querySelector(".f-code, .f-editor");
    const limit = surface ? surface.getBoundingClientRect() : host;
    const above = rect.top - height - 6;
    const below = rect.bottom + 6;
    const left = Math.min(
      Math.max(host.left + 6, anchorCenter - width / 2),
      host.right - width - 6,
    );
    const rightRoom = host.right - 6 - (anchorRight + 8);
    if (rightRoom >= width) {
      // Short code lines leave room beside the selection: sit there instead of
      // covering the following rows.
      sendAction.style.left = `${anchorRight + 8}px`;
      sendAction.style.top = `${Math.min(Math.max(rect.bottom - height, limit.top + 4), host.bottom - height - 6)}px`;
      return;
    }
    sendAction.style.left = `${left}px`;
    // Keep clear of the preview toolbar: drop under the selection when there
    // is no room above the code surface.
      sendAction.style.top = `${above >= limit.top + 4 ? above : Math.min(below, host.bottom - height - 6)}px`;
  };
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("selectionchange", trackSelection);
  root.addEventListener("scroll", hideSendAction, true);
  sendButton.addEventListener("mousedown", (event) => event.preventDefault());
  sendButton.addEventListener("click", () => {
    const current = pendingSelection;
    hideSendAction();
    if (!current) return;
    const snippet = formatSelectionSnippet({
      path: current.lines
        ? `${current.record.relativePath}:${current.lines}`
        : current.record.relativePath,
      language: languageForFile(current.record.name),
      text: current.text,
    });
    if (!snippet) return;
    window.dispatchEvent(
      new CustomEvent("workbench:composer-draft", { detail: { text: snippet, append: true } }),
    );
    api.ui.toast(t("files.toast.sentToChat"), "success");
  });
  /** @type {Array<() => void>} */
  let artifactCleanups = [];

  const activeTab = () => findActiveTab(tabs, activeId);

  /**
   * Re-rendering replaces the tab strip, so focus has to be restored by hand
   * for the inspector-scoped tab shortcuts to keep working after a click.
   */
  const focusActiveTab = () => {
    requestAnimationFrame(() => {
      body.querySelector(".f-ftab.active")?.focus({ preventScroll: true });
    });
  };

  const persistStore = (patch) => {
    storeData = { ...storeData, ...patch };
    void api.store.set(storeData).catch(() => {});
  };

  const persistTabs = () => {
    if (!sessionKey) return;
    sessionStates.set(sessionKey, { tabs, activeId, previewVisible, tab });
    const sessions = {
      ...(storeData.sessions && typeof storeData.sessions === "object"
        ? storeData.sessions
        : {}),
      [sessionKey]: {
        openFiles: tabs.map((entry) => entry.path),
        activeFile: activeId,
        filesVisible: previewVisible,
        tab,
      },
    };
    // Keep the map bounded; tabs are cheap to rebuild from disk.
    const keys = Object.keys(sessions);
    for (const key of keys.slice(0, Math.max(0, keys.length - 40))) delete sessions[key];
    persistStore({
      sessions,
      // Flat keys keep older builds able to restore the active session.
      openFiles: tabs.map((entry) => entry.path),
      activeFile: activeId,
      filesVisible: previewVisible,
    });
  };

  const setWordWrap = (next, persist = true) => {
    wordWrap = next;
    body.querySelector(".f-code")?.classList.toggle("wrapped", wordWrap);
    body.querySelector(".f-md")?.classList.toggle("wrapped", wordWrap);
    const button = body.querySelector('[data-action="wrap"]');
    button?.classList.toggle("active", wordWrap);
    button?.setAttribute("aria-pressed", String(wordWrap));
    if (persist) persistStore({ wordWrap });
  };

  const setTab = (next) => {
    captureScroll();
    tab = next;
    previewVisible = false;
    root.querySelectorAll(".f-tab").forEach((el) => el.classList.toggle("active", el.dataset.tab === tab));
    render();
    persistTabs();
  };
  root.querySelectorAll(".f-tab").forEach((el) => el.addEventListener("click", () => setTab(el.dataset.tab)));

  const loadArtifacts = async (epoch = sessionEpoch) => {
    const [entries, workspace] = await Promise.all([
      api.services.files.artifacts
        ? api.services.files.artifacts().catch(() => [])
        : api.services.files
            .recent()
            .then((paths) => paths.map(fallbackArtifact))
            .catch(() => []),
      api.services.workspace.state().catch(() => undefined),
    ]);
    if (epoch !== sessionEpoch) return;
    artifacts = Array.isArray(entries) ? entries : [];
    cwd = workspace?.cwd ?? cwd;
    const outputs = artifacts.filter((entry) => artifactBucket(entry) === "produced").length;
    const changed = artifacts.filter((entry) => artifactBucket(entry) === "changed").length;
    const count = root.querySelector('[data-count="artifacts"]');
    count.textContent = String(outputs);
    count.hidden = outputs === 0;
    if (!artifactFilterChosen) {
      artifactFilter = outputs > 0 ? "outputs" : changed > 0 ? "changed" : "all";
    }
  };

  /**
   * Artifact rows already print the file name, so the second line only needs
   * the containing folder. Inside the workspace that is a short relative path;
   * files from outside keep their absolute path so they stay unambiguous.
   */
  const artifactFolder = (path) => {
    if (!cwd || path === cwd) return cwd ? t("files.workspace") : path;
    if (!path.startsWith(`${cwd}/`)) return path;
    const relative = path.slice(cwd.length + 1);
    const slash = relative.lastIndexOf("/");
    return slash > 0 ? relative.slice(0, slash) : t("files.workspace");
  };

  const open = async (path, line) => {
    try {
      const file = await api.services.files.read(path);
      captureScroll();
      const result = openTab(tabs, file, { line: line ?? 0 });
      tabs = result.tabs;
      activeId = result.activeId;
      previewVisible = true;
      render();
      persistTabs();
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
      render();
    }
  };

  const closeFileTab = (id) => {
    const target = tabs.find((entry) => entry.id === id);
    if (!target) return;
    if (target.dirty && !window.confirm(t("files.confirm.discard", { name: target.name })))
      return;
    if (renamingId === id) renamingId = null;
    const result = closeTab(tabs, id, activeId);
    tabs = result.tabs;
    activeId = result.activeId;
    actualSizeImages.delete(id);
    if (tabs.length === 0) previewVisible = false;
    render();
    persistTabs();
  };

  const reload = async () => {
    tree?.cleanUp();
    tree = null;
    treeHost = null;
    await loadArtifacts();
    render();
  };

  const commitRename = async (record) => {
    const next = renameDraft.trim();
    renamingId = null;
    if (!next || next === record.name) {
      render();
      return;
    }
    try {
      const renamed = await api.services.files.rename(record.path, next);
      const result = renameTab(tabs, record.path, renamed);
      tabs = result.tabs;
      if (activeId === record.path) activeId = renamed.path;
      await reload();
      persistTabs();
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
      render();
    }
  };

  const remove = async (path) => {
    if (!window.confirm(t("files.confirm.delete", { name: path.split("/").pop() }))) return;
    try {
      await api.services.files.remove(path);
      const result = removeTab(tabs, path, activeId);
      tabs = result.tabs;
      activeId = result.activeId;
      if (tabs.length === 0) previewVisible = false;
      await reload();
      persistTabs();
      api.ui.toast(t("files.toast.deleted"), "success");
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
    }
  };

  const reveal = (path) => {
    void api.services.files.reveal(path).catch((error) => api.ui.toast(String(error), "error"));
  };

  const absolutePath = (path) => {
    if (!path) return path;
    const cleaned = path.replace(/\/+$/, "");
    if (!cleaned) return "/";
    if (cleaned.startsWith("/")) return cleaned;
    return cwd ? `${cwd.replace(/\/+$/, "")}/${cleaned}` : cleaned;
  };

  const isWebFile = (path) => /\.(?:html?|xhtml)$/i.test(path);

  /** file:// keeps relative CSS, scripts and images working in the preview. */
  const toFileUrl = (path) => {
    const target = absolutePath(path);
    const encoded = target
      .split("/")
      .map((part, index) => (index === 0 ? "" : encodeURIComponent(part)))
      .join("/");
    return `file://${encoded}`;
  };

  const openInBrowser = (path) => {
    window.dispatchEvent(
      new CustomEvent("workbench:browser-open", { detail: { url: toFileUrl(path) } }),
    );
  };

  const onMenuOutside = (event) => {
    if (treeMenu && !treeMenu.contains(event.target)) closeTreeMenu();
  };
  const onMenuKey = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeTreeMenu();
  };
  const closeTreeMenu = () => {
    if (!treeMenu) return;
    treeMenu.remove();
    treeMenu = null;
    document.removeEventListener("mousedown", onMenuOutside, true);
    document.removeEventListener("keydown", onMenuKey, true);
    window.removeEventListener("scroll", closeTreeMenu, true);
    window.removeEventListener("resize", closeTreeMenu);
  };

  const menuItem = (menu, label, icon, action, danger = false) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `f-menu-item${danger ? " danger" : ""}`;
    button.setAttribute("role", "menuitem");
    button.innerHTML = `${icon}<span>${escapeHtml(label)}</span>`;
    button.addEventListener("click", () => {
      closeTreeMenu();
      void action();
    });
    menu.appendChild(button);
  };

  const deleteTreePath = async (path, isFolder) => {
    const name = path.split("/").filter(Boolean).pop() ?? path;
    if (
      !window.confirm(
        isFolder
          ? t("files.confirm.deleteFolder", { name })
          : t("files.confirm.delete", { name }),
      )
    ) {
      return;
    }
    try {
      const target = absolutePath(path);
      await api.services.files.remove(path);
      const result = removeTabsUnder(tabs, target, activeId);
      tabs = result.tabs;
      activeId = result.activeId;
      if (tabs.length === 0) previewVisible = false;
      await reload();
      persistTabs();
      api.ui.toast(t("files.toast.deleted"), "success");
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
    }
  };

  const handleTreeRename = async ({ sourcePath, destinationPath }) => {
    const name = destinationPath.split("/").filter(Boolean).pop();
    if (!name) return;
    const fromPath = absolutePath(sourcePath);
    const toPath = absolutePath(destinationPath.replace(/\/+$/, ""));
    try {
      await api.services.files.rename(sourcePath, name);
      tabs = remapTabsUnder(
        tabs,
        fromPath,
        toPath,
        sourcePath.replace(/\/+$/, ""),
        destinationPath.replace(/\/+$/, ""),
      );
      if (activeId && (activeId === fromPath || activeId.startsWith(`${fromPath}/`))) {
        activeId = toPath + activeId.slice(fromPath.length);
      }
      await reload();
      persistTabs();
      api.ui.toast(t("files.toast.renamed"), "success");
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
      await reload();
    }
  };

  const IMAGE_EXT = /(^|\/)[^/]+\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i;
  const looksLikeImagePath = (path) => IMAGE_EXT.test(String(path ?? ""));

  /**
   * Puts a file's pixels on the clipboard.
   *
   * Fetched through `wander-media://` rather than `files.read`: that one answers with
   * text, and an image read as text is bytes that can no longer be decoded. The
   * fetch gives a Blob, which becomes a data URL the host can turn into a native
   * image.
   */
  const copyImageFile = async (path) => {
    try {
      const response = await fetch(mediaUrl(path));
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const blob = await response.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error("read failed"));
        reader.readAsDataURL(blob);
      });
      const ok = await api.ui.clipboard.writeImage(dataUrl);
      api.ui.toast(ok ? t("files.toast.imageCopied") : t("files.toast.imageCopyFailed"), ok ? "success" : "error");
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    }
  };

  const openTreeMenu = (item, context) => {
    context.close({ restoreFocus: false });
    closeTreeMenu();
    const menu = document.createElement("div");
    menu.className = "f-menu";
    menu.setAttribute("role", "menu");
    const isFolder = item.kind === "directory";
    if (!isFolder) {
      const web = isWebFile(item.path);
      menuItem(menu, web ? t("files.action.openInEditor") : t("files.action.open"), ICONS.artifact, () =>
        api.ui.openFile(item.path),
      );
      if (web) {
        menuItem(menu, t("files.action.openInBrowser"), ICONS.globe, () =>
          openInBrowser(item.path),
        );
      }
    }
    menuItem(menu, t("files.action.reveal"), ICONS.reveal, () => reveal(item.path));
    menuItem(menu, t("files.action.copyRelativePath"), ICONS.copy, async () => {
      try {
        await navigator.clipboard.writeText(item.path);
        api.ui.toast(t("files.toast.pathCopied"), "success");
      } catch (error) {
        api.ui.toast(String(error), "error");
      }
    });
    // The point of copying an image is pasting it into the chat box, which wants a
    // bitmap on the clipboard, not a path. Only offered for files whose bytes are
    // already an image the renderer can decode.
    if (looksLikeImagePath(item.path)) {
      menuItem(menu, t("files.action.copyImage"), ICONS.artifact, () => void copyImageFile(item.path));
    }
    const separator = document.createElement("div");
    separator.className = "f-menu-sep";
    menu.appendChild(separator);
    menuItem(menu, t("files.action.rename"), ICONS.pencil, () =>
      tree?.startRenaming(item.path),
    );
    menuItem(
      menu,
      t("files.action.delete"),
      ICONS.trash,
      () => deleteTreePath(item.path, isFolder),
      true,
    );
    const name = item.path.split("/").filter(Boolean).pop() ?? item.path;
    const ext = name.includes(".") ? `.${name.split(".").pop().toLowerCase()}` : "";
    const contributed =
      api.menus?.list("files.context", {
        resourcePath: item.path,
        resourceName: name,
        resourceExt: ext,
        resourceKind: item.kind,
      }) ?? [];
    if (contributed.length > 0) {
      const menuSeparator = document.createElement("div");
      menuSeparator.className = "f-menu-sep";
      menu.appendChild(menuSeparator);
      for (const entry of contributed) {
        menuItem(menu, entry.title, ICONS.artifact, () =>
          api.services.commands.invoke(entry.command),
        );
      }
    }
    menu.style.left = "-9999px";
    menu.style.top = "-9999px";
    root.appendChild(menu);
    treeMenu = menu;
    const rect = context.anchorRect;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8));
    const top = Math.max(
      8,
      Math.min(rect.top + (rect.height || 0), window.innerHeight - menu.offsetHeight - 8),
    );
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    document.addEventListener("mousedown", onMenuOutside, true);
    document.addEventListener("keydown", onMenuKey, true);
    window.addEventListener("scroll", closeTreeMenu, true);
    window.addEventListener("resize", closeTreeMenu);
  };

  const formatArtifactSize = (bytes) => {
    if (!bytes) return "";
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const artifactAge = (iso) => {
    if (!iso) return "";
    const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (seconds < 60) return t("files.age.now");
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return t("files.age.minutes", { count: minutes });
    const hours = Math.round(minutes / 60);
    if (hours < 24) return t("files.age.hours", { count: hours });
    return t("files.age.days", { count: Math.round(hours / 24) });
  };

  const artifactKindLabel = (entry) => {
    if (entry.extension) return entry.extension.toUpperCase().slice(0, 4);
    return {
      image: "IMG",
      video: "VIDEO",
      audio: "AUDIO",
      document: "DOC",
      web: "HTML",
      data: "DATA",
      code: "CODE",
    }[entry.kind] ?? "FILE";
  };

  const artifactSourceLabel = (entry) => {
    if (entry.change?.status === "modified") return t("files.source.changed");
    if (entry.change?.status === "created") return t("files.source.created");
    const key = `files.source.${entry.source}`;
    const label = t(key);
    return label === key ? entry.source : label;
  };

  function fallbackArtifact(path) {
    return {
      path,
      name: path.split("/").pop() ?? path,
      relativePath: path,
      folder: artifactFolder(path),
      kind: "other",
      extension: "",
      size: 0,
      modified: "",
      source: "opened",
      exists: true,
    };
  }

  const copyArtifactPath = (path) => {
    void navigator.clipboard
      .writeText(path)
      .then(() => api.ui.toast(t("files.toast.pathCopied"), "success"))
      .catch(() => api.ui.toast(t("files.toast.copyFailed"), "error"));
  };

  const openArtifact = (entry) => {
    if (!entry.exists) {
      api.ui.toast(t("files.toast.missing"), "warning");
      return;
    }
    void open(entry.path);
  };

  const thumbnailFor = (entry, image) => {
    if (!entry.exists || entry.kind !== "image") return;
    const cached = thumbCache.get(entry.path);
    if (cached) {
      image.src = cached;
      return;
    }
    const load = api.services.files.thumbnail;
    if (!load) return;
    void load(entry.path)
      .then((url) => {
        if (!url || !image.isConnected) return;
        thumbCache.set(entry.path, url);
        image.src = url;
      })
      .catch(() => {});
  };

  const watchThumbnail = (entry, image) => {
    if (!thumbObserver) {
      thumbObserver = new IntersectionObserver(
        (rows) => {
          for (const row of rows) {
            if (!row.isIntersecting) continue;
            thumbObserver.unobserve(row.target);
            thumbnailFor(row.target.artifact, row.target);
          }
        },
        { root: body, rootMargin: "120px" },
      );
    }
    image.artifact = entry;
    thumbObserver.observe(image);
  };

  const artifactAction = (icon, label, handler) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "f-mini";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = icon;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      handler();
    });
    return button;
  };

  const renderArtifactRow = (entry) => {
    const renderer = api.artifactRenderers?.match(entry)?.[0];
    if (renderer) {
      const custom = document.createElement("div");
      custom.className = "f-output f-output-plugin";
      const host = document.createElement("div");
      host.className = "f-output-renderer";
      custom.append(host);
      void api.artifactRenderers
        .mount(host, renderer, { entry })
        .then((dispose) => {
          artifactCleanups.push(dispose);
        })
        .catch((error) => {
          host.textContent = String(error instanceof Error ? error.message : error);
        });
      return custom;
    }
    const row = document.createElement("div");
    row.className = `f-output${entry.exists ? "" : " missing"}`;
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    row.title = entry.path;
    row.addEventListener("click", () => openArtifact(entry));
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openArtifact(entry);
    });

    const thumb = document.createElement("div");
    thumb.className = "f-output-thumb";
    if (entry.kind === "image" && entry.exists) {
      const image = document.createElement("img");
      image.alt = "";
      image.loading = "lazy";
      thumb.append(image);
      watchThumbnail(entry, image);
    } else if (entry.kind === "video" && entry.exists) {
      // The browser paints the poster frame for us; seeking to 0 makes it
      // deterministic instead of "first frame or black" depending on the codec.
      const frame = document.createElement("video");
      frame.className = "f-output-frame";
      frame.src = `${mediaUrl(entry.path)}#t=0.1`;
      frame.preload = "metadata";
      frame.muted = true;
      frame.playsInline = true;
      thumb.append(frame);
    } else {
      const kind = document.createElement("span");
      kind.className = "f-output-kind";
      kind.title = artifactKindLabel(entry);
      kind.innerHTML = artifactKindIcon(entry);
      thumb.append(kind);
    }

    const main = document.createElement("div");
    main.className = "f-output-main";
    const name = document.createElement("div");
    name.className = "f-output-name";
    name.textContent = entry.name;
    const meta = document.createElement("div");
    meta.className = "f-output-meta";
    const metaText = [
      artifactFilter === "all" ? artifactSourceLabel(entry) : "",
      entry.change ? "" : formatArtifactSize(entry.size),
      artifactAge(entry.modified),
      entry.folder,
      entry.exists ? "" : t("files.meta.missing"),
    ]
      .filter(Boolean)
      .join(" · ");
    if (entry.change) {
      const additions = document.createElement("span");
      additions.className = "f-diff-add";
      additions.textContent = `+${entry.change.additions}`;
      const deletions = document.createElement("span");
      deletions.className = "f-diff-del";
      deletions.textContent = ` -${entry.change.deletions}`;
      meta.append(additions, deletions);
      if (metaText) meta.append(document.createTextNode(` · ${metaText}`));
    } else {
      meta.textContent = metaText;
    }
    main.append(name, meta);

    const actions = document.createElement("div");
    actions.className = "f-output-actions";
    if ((entry.kind === "web" || isWebFile(entry.path)) && entry.exists) {
      actions.append(
        artifactAction(ICONS.globe, t("files.action.openInBrowser"), () =>
          openInBrowser(entry.path),
        ),
      );
    }
    actions.append(
      artifactAction(ICONS.copy, t("files.action.copyPath"), () => copyArtifactPath(entry.path)),
      artifactAction(ICONS.reveal, t("files.action.reveal"), () => reveal(entry.path)),
      artifactAction(ICONS.trash, t("files.action.delete"), () => void remove(entry.path)),
    );
    row.append(thumb, main, actions);
    return row;
  };

  const renderFeature = (entry) => {
    const card = document.createElement("div");
    card.className = "f-feature";
    card.setAttribute("role", "button");
    card.tabIndex = 0;
    card.title = entry.path;
    card.addEventListener("click", () => openArtifact(entry));
    card.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openArtifact(entry);
    });

    const thumb = document.createElement("div");
    thumb.className = "f-feature-thumb";
    const image = document.createElement("img");
    image.alt = entry.name;
    thumb.append(image);
    watchThumbnail(entry, image);
    const actions = document.createElement("div");
    actions.className = "f-feature-actions";
    actions.append(
      artifactAction(ICONS.copy, t("files.action.copyPath"), () => copyArtifactPath(entry.path)),
      artifactAction(ICONS.reveal, t("files.action.reveal"), () => reveal(entry.path)),
    );
    thumb.append(actions);

    const info = document.createElement("div");
    info.className = "f-feature-info";
    const title = document.createElement("div");
    title.className = "f-feature-name";
    const label = document.createElement("span");
    label.textContent = entry.name;
    const kind = document.createElement("span");
    kind.className = "f-kind";
    kind.textContent = artifactKindLabel(entry);
    title.append(label, kind);
    const meta = document.createElement("div");
    meta.className = "f-feature-meta";
    meta.textContent = [
      formatArtifactSize(entry.size),
      artifactAge(entry.modified),
      entry.folder,
    ]
      .filter(Boolean)
      .join(" · ");
    info.append(title, meta);
    card.append(thumb, info);
    return card;
  };

  const artifactEmpty = (title, text, actionLabel, action) => {
    const empty = document.createElement("div");
    empty.className = "f-artifact-empty";
    empty.innerHTML = `${ICONS.artifact}<strong></strong><p></p>`;
    empty.querySelector("strong").textContent = title;
    empty.querySelector("p").textContent = text;
    if (actionLabel && action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = actionLabel;
      button.addEventListener("click", action);
      empty.append(button);
    }
    return empty;
  };

  const renderArtifacts = () => {
    for (const dispose of artifactCleanups) dispose();
    artifactCleanups = [];
    thumbObserver?.disconnect();
    const outputs = artifacts.filter((entry) => artifactBucket(entry) === "produced");
    const changed = artifacts.filter((entry) => artifactBucket(entry) === "changed");
    const visible =
      artifactFilter === "outputs"
        ? outputs
        : artifactFilter === "changed"
          ? changed
          : artifacts;

    const bar = document.createElement("div");
    bar.className = "f-artifact-bar";
    const filters = document.createElement("div");
    filters.className = "f-filters";
    const addFilter = (value, label, count) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `f-filter${artifactFilter === value ? " active" : ""}`;
      button.textContent = label;
      const badge = document.createElement("span");
      badge.className = "f-filter-count";
      badge.textContent = String(count);
      button.append(badge);
      button.addEventListener("click", () => {
        artifactFilter = value;
        artifactFilterChosen = true;
        render();
      });
      filters.append(button);
    };
    addFilter("outputs", t("files.filter.outputs"), outputs.length);
    addFilter("changed", t("files.filter.changed"), changed.length);
    addFilter("all", t("files.filter.all"), artifacts.length);
    bar.append(filters);
    body.append(bar);

    if (artifacts.length === 0) {
      body.append(
        artifactEmpty(
          t("files.empty.title"),
          t("files.empty.note"),
        ),
      );
      return;
    }
    if (visible.length === 0) {
      const empty =
        artifactFilter === "changed"
          ? [
              t("files.empty.changedTitle"),
              t("files.empty.changedNote"),
              t("files.empty.showOutputs"),
              "outputs",
            ]
          : changed.length > 0
            ? [
                t("files.empty.newTitle"),
                t(
                  changed.length === 1 ? "files.empty.newNote.one" : "files.empty.newNote.other",
                  { count: changed.length },
                ),
                t("files.empty.showChanged"),
                "changed",
              ]
            : [
                t("files.empty.outputsTitle"),
                t(
                  artifacts.length === 1
                    ? "files.empty.outputsNote.one"
                    : "files.empty.outputsNote.other",
                  { count: artifacts.length },
                ),
                t("files.empty.showAll"),
                "all",
              ];
      body.append(
        artifactEmpty(
          empty[0],
          empty[1],
          empty[2],
          () => {
            artifactFilter = empty[3];
            artifactFilterChosen = true;
            render();
          },
        ),
      );
      return;
    }

    const featured = visible.find((entry) => entry.kind === "image" && entry.exists);
    if (featured) body.append(renderFeature(featured));
    const rest = featured ? visible.filter((entry) => entry.path !== featured.path) : visible;
    if (rest.length > 0) {
      const label = document.createElement("div");
      label.className = "f-section-label";
      label.textContent =
        artifactFilter === "outputs"
          ? "Recent outputs"
          : artifactFilter === "changed"
            ? "Changed files"
            : "Session files";
      body.append(label);
      for (const entry of rest) body.append(renderArtifactRow(entry));
    }
  };

  const loadTree = async (host) => {
    const paths = await api.services.files.tree();
    if (!host.isConnected || tree) return;
    treePaths = new Set(paths);
    tree = new FileTree({
      paths,
      initialExpansion: "closed",
      search: true,
      renaming: {
        onRename: (event) => void handleTreeRename(event),
        onError: (message) => api.ui.toast(message, "error"),
      },
      composition: {
        contextMenu: {
          enabled: true,
          triggerMode: "both",
          onOpen: (item, context) => openTreeMenu(item, context),
        },
      },
      density: "compact",
      /* The tree ships computed values inside its shadow root; unsafeCSS is the
         documented escape hatch for the few layout knobs without an override
         hook (indent guides, row radius, search field). */
      unsafeCSS: `
        :host {
          width: 100%;
          --trees-font-family-override: var(--font-ui);
          --trees-font-size-override: 12px;
          --trees-padding-inline-override: 4px;
          --trees-item-padding-x-override: 6px;
          --trees-item-margin-x-override: 0px;
          --trees-item-row-gap-override: 5px;
          --trees-level-gap-override: 9px;
          --trees-border-radius-override: 4px;
          --trees-icon-width-override: 15px;
          --trees-indent-guide-bg-override: color-mix(in srgb, var(--color-border) 70%, transparent);
        }
        [data-item-section="content"] { font-size: 12px; letter-spacing: .005em; }
        [data-item-section="spacing-item"] { margin-right: calc(var(--trees-level-gap) - 1px); }
        /* The tree ships its own search field, and it defaulted to a thick blue
           focus ring with a taller box than every other input in the app. Sized
           and focused to match the session search: border + a 2px soft glow, not
           an outline. */
        [data-file-tree-search-input] {
          font-size: 11.5px;
          box-sizing: border-box;
          padding: 4px 8px;
          border: 1px solid var(--color-border);
          border-radius: 7px;
          background: var(--color-code-bg);
          color: var(--color-text);
          outline: none;
        }
        [data-file-tree-search-input]:focus,
        [data-file-tree-search-input]:focus-visible {
          outline: none;
          border-color: var(--color-border-strong);
          box-shadow: 0 0 0 2px var(--color-accent-soft);
        }
      `,
      onSelectionChange: (selected) => {
        const path = selected[0];
        if (!path || path.endsWith("/")) return;
        void open(path);
      },
    });
    tree.render({ containerWrapper: host });
  };

  /**
   * Replaces the tree's path set without tearing the widget down.
   *
   * `resetPaths` swaps the store and re-renders the rows that differ, so the
   * scroll container and the mounted widget survive — that is what stops the list
   * from flashing on every toggle.
   *
   * A `batch` of adds and removes looks like the more surgical option and is not:
   * `addPath` throws when a path already exists and `removePath` throws on a
   * non-empty directory unless `recursive` is passed, and a single throw aborts
   * the whole batch. Toggling "show hidden" changes thousands of paths at once,
   * so the batch died on its first or second operation and the list never moved.
   *
   * The expanded set is read off the rendered rows (`data-item-path` +
   * `aria-expanded`) rather than `tree.getVisibleRows()`, which throws "Visible
   * child index NaN is out of range" on this build — `PathStore` handles the same
   * call fine, so the fault is in the controller's projection.
   *
   * A folder that the new listing no longer contains collapses, and that is
   * correct rather than a gap: expanding `.github/workflows` and then switching
   * hidden files off leaves nothing to keep open.
   */
  const syncTreePaths = async () => {
    if (!tree) return;
    const paths = await api.services.files.tree().catch(() => null);
    if (!paths) return;
    const expanded = [];
    const root = treeHost?.firstElementChild?.shadowRoot;
    for (const row of root?.querySelectorAll('[role="treeitem"][aria-expanded="true"]') ?? []) {
      const path = row.getAttribute("data-item-path");
      if (path) expanded.push(path.replace(/\/$/, ""));
    }
    tree.resetPaths(paths, { initialExpandedPaths: expanded });
    treePaths = new Set(paths);
  };

  /**
   * Persists a view option, then applies it to the mounted tree in place.
   *
   * The listing is computed on the host from the saved setting, so the new paths
   * only arrive after the write; the diff that follows is what makes the toggle
   * visible. Rebuilding instead would collapse every expanded folder and reset
   * the scroll position — for a change that only adds or removes a few rows.
   */
  const setFileTreeOption = async (key, value) => {
    if (fileTreeOptions[key] === value) return;
    fileTreeOptions = { ...fileTreeOptions, [key]: value };
    // The button flips immediately; the list follows when the new paths arrive.
    // The action id and the option key are different spellings (`show-hidden` /
    // `showHidden`), so they are mapped explicitly rather than by string surgery.
    const ACTION_KEYS = { "show-hidden": "showHidden", "respect-gitignore": "respectGitignore" };
    for (const button of body.querySelectorAll(".f-tree-btn[data-action]")) {
      const optionKey = ACTION_KEYS[button.dataset.action];
      if (!optionKey) continue;
      const on = Boolean(fileTreeOptions[optionKey]);
      button.classList.toggle("active", on);
      button.setAttribute("aria-pressed", String(on));
    }
    await api.services.settings.set({ fileTree: { [key]: value } }).catch(() => {});
    // NOT `reload()`. Toggling a filter changes which paths the listing contains,
    // but the tree itself does not have to be thrown away and rebuilt — that is
    // what made the whole list flash and collapse on every click. `syncTreePaths`
    // diffs the new listing against what is on screen and sends add/remove
    // operations, so unchanged rows stay mounted and expanded folders stay open.
    await syncTreePaths();
  };

  /**
   * Refresh / show-hidden / gitignore controls above the tree.
   *
   * The tree only re-reads the disk when it is rebuilt, so without an explicit
   * refresh a branch switch or an edit made in another editor never shows up.
   * The two switches are persisted because they are workspace preferences, not
   * one-off view state.
   */
  const renderTreeToolbar = () => {
    const bar = document.createElement("div");
    bar.className = "f-tree-toolbar";
    bar.dataset.testid = "tree-toolbar";

    const button = (role, icon, label, active, onClick) => {
      const node = document.createElement("button");
      node.type = "button";
      node.className = `f-tree-btn${active ? " active" : ""}`;
      node.dataset.action = role;
      node.title = label;
      node.setAttribute("aria-label", label);
      if (active !== undefined) node.setAttribute("aria-pressed", String(Boolean(active)));
      node.innerHTML = icon;
      node.addEventListener("click", onClick);
      return node;
    };

    const refresh = button("refresh", ICONS.refresh, t("files.action.refresh"), undefined, () => {
      refresh.classList.add("spinning");
      // `syncTreePaths` diffs the new listing against the one on screen and sends
      // the tree an add/remove batch, so expanded folders and the scroll position
      // survive. `reload()` throws the tree away and builds a new one, which is
      // why refreshing used to snap back to the top of the list.
      //
      // The artifact list still needs a real reload, and a file edited on disk
      // needs its contents re-read — neither is handled here; only the tree.
      void syncTreePaths()
        .then(() => loadArtifacts())
        .finally(() => refresh.classList.remove("spinning"));
    });

    const hidden = button(
      "show-hidden",
      ICONS.eye,
      t("files.action.showHiddenTip"),
      fileTreeOptions.showHidden,
      () => void setFileTreeOption("showHidden", !fileTreeOptions.showHidden),
    );

    const ignored = button(
      "respect-gitignore",
      ICONS.gitignore,
      t("files.action.respectGitignoreTip"),
      fileTreeOptions.respectGitignore,
      () => void setFileTreeOption("respectGitignore", !fileTreeOptions.respectGitignore),
    );

    bar.append(refresh, hidden, ignored);
    body.appendChild(bar);
  };

  const renderFiles = () => {
    renderTreeToolbar();
    if (!treeHost) treeHost = document.createElement("div");
    treeHost.className = "f-tree";
    body.appendChild(treeHost);
    if (!tree) void loadTree(treeHost);
  };

  const teardownEditor = () => {
    const session = activeEditor;
    activeEditor = null;
    if (!session) return;
    try {
      session.finish();
    } catch {
      // The surface may already be detached after a rerender.
    }
    try {
      session.view.cleanUp();
    } catch {
      // cleanUp is best-effort once the DOM is gone.
    }
  };

  const saveTab = async (id, draftOverride) => {
    const record = tabs.find((entry) => entry.id === id);
    if (!record) return false;
    const draft = draftOverride ?? record.draft;
    try {
      const saved = await api.services.files.write(record.path, draft, record.modified);
      tabs = patchTab(tabs, id, {
        editing: false,
        dirty: false,
        content: saved.content ?? draft,
        draft: saved.content ?? draft,
        size: saved.size ?? record.size,
        modified: saved.modified ?? record.modified,
      });
      api.ui.toast(t("files.toast.saved"), "success");
      return true;
    } catch (error) {
      api.ui.toast(String(error?.message ?? error), "error");
      return false;
    }
  };

  const cancelEdit = (id) => {
    const record = tabs.find((entry) => entry.id === id);
    if (!record) return;
    if (record.dirty && !window.confirm(t("files.confirm.discard", { name: record.name })))
      return;
    teardownEditor();
    tabs = patchTab(tabs, id, { editing: false, dirty: false, draft: record.content ?? "" });
    render();
  };

  /**
   * Video and audio preview.
   *
   * The element streams from `wander-media` so the main process can answer Range
   * requests — that is what makes scrubbing a long video work without loading
   * it into memory first. `controls` gives play/seek/volume for free, and
   * `playsinline` keeps macOS from going fullscreen on its own.
   */
  const mediaPreview = (record) => {
    const shell = document.createElement("div");
    shell.className = "f-media-wrap";
    const element = document.createElement(record.kind === "video" ? "video" : "audio");
    element.className = "f-media";
    element.src = mediaUrl(record.path);
    element.controls = true;
    element.preload = "metadata";
    element.playsInline = true;
    element.title = record.name;
    element.setAttribute("aria-label", record.name);
    shell.appendChild(element);

    const meta = document.createElement("div");
    meta.className = "f-media-meta";
    meta.textContent = `${record.name} · ${fmtSize(record.size)}`;
    shell.appendChild(meta);

    element.addEventListener("error", () => {
      shell.classList.add("failed");
      meta.textContent = t("files.media.unsupported", { name: record.name });
    });
    return shell;
  };

  const renderEditor = (record, wrap) => {
    ensureSyntaxTheme();
    const shell = document.createElement("div");
    shell.className = "f-editor";
    shell.dataset.testid = "file-editor";
    const surface = document.createElement("diffs-container");
    shell.appendChild(surface);

    const mark = wrap.querySelector('[data-role="dirty"]');
    const syncDirty = (draft) => {
      const dirty = draft !== (record.content ?? "");
      tabs = patchTab(tabs, record.id, { draft, dirty });
      if (mark) mark.style.display = dirty ? "" : "none";
      const stripDot = root.querySelector(`.f-ftab[data-file-tab="${cssEscape(record.id)}"] .f-dirty`);
      if (stripDot) stripDot.style.display = dirty ? "" : "none";
    };

    const view = new DiffFile({
      theme: SYNTAX_THEME,
      preferredHighlighter: "highlights",
      disableFileHeader: true,
      overflow: wordWrap ? "wrap" : "scroll",
      onEditChange: (event) => syncDirty(event.file.contents),
      onEditComplete: () => "reject",
    });
    view.render({
      file: { name: record.name, contents: record.draft },
      fileContainer: surface,
    });
    const editor = new Editor("file", {}, `workbench:file:${record.id}`);
    const finish = editor.edit(view);
    activeEditor = { view, editor, finish, recordId: record.id };

    const commit = async () => {
      if (activeEditor?.recordId !== record.id) return;
      if (await saveTab(record.id, editor.getText())) {
        teardownEditor();
        render();
      }
    };

    shell.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        void commit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancelEdit(record.id);
      }
    }, true);

    const bar = document.createElement("div");
    bar.className = "f-edit-bar";
    bar.innerHTML = `<span class="f-edit-mode">${t("files.edit.editing")}</span><span class="f-edit-hint">${t("files.edit.hint")}</span><button class="f-btn" data-role="cancel">${t("files.edit.cancel")}</button><button class="f-btn accent" data-role="save">${t("files.edit.save")}</button>`;
    bar.querySelector('[data-role="cancel"]').addEventListener("click", () => cancelEdit(record.id));
    bar.querySelector('[data-role="save"]').addEventListener("click", () => void commit());
    wrap.appendChild(bar);
    wrap.appendChild(shell);
    setTimeout(() => {
      editor.focus();
    }, 0);
  };

  const captureScroll = () => {
    const code = body.querySelector(".f-code, .f-md");
    const record = activeTab();
    if (!code || !record) return;
    tabs = patchTab(tabs, record.id, { scrollTop: code.scrollTop });
  };

  const renderTabStrip = () => {
    const strip = document.createElement("div");
    strip.className = "f-filetabs";
    strip.dataset.role = "filetabs";
    for (const record of tabs) {
      const entry = document.createElement("div");
      entry.className = `f-ftab${previewVisible && record.id === activeId ? " active" : ""}`;
      entry.dataset.fileTab = record.path;
      entry.title = record.relativePath;
      entry.tabIndex = 0;
      entry.innerHTML = `<span class="f-ftab-name">${escapeHtml(record.name)}</span><span class="f-dirty" title="${t("files.action.unsaved")}" style="${record.dirty ? "" : "display:none"}"></span><button class="f-ftab-close" type="button" title="${t("files.action.closeTab", { name: record.name })}" aria-label="${t("files.action.closeTab", { name: record.name })}">${ICONS.close}</button>`;
      entry.addEventListener("click", () => {
        captureScroll();
        activeId = record.id;
        previewVisible = true;
        render();
        persistTabs();
        focusActiveTab();
      });
      entry.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        entry.click();
      });
      entry.addEventListener("auxclick", (event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        closeFileTab(record.id);
      });
      entry.querySelector(".f-ftab-close").addEventListener("click", (event) => {
        event.stopPropagation();
        closeFileTab(record.id);
      });
      strip.appendChild(entry);
    }
    const activeEntry = strip.querySelector(".f-ftab.active");
    if (activeEntry) {
      requestAnimationFrame(() => activeEntry.scrollIntoView({ block: "nearest", inline: "nearest" }));
    }
    return strip;
  };

  /**
   * Highlights the rows already in the DOM. The plain-text pass paints first so
   * large files never wait on grammar loading; a stale job simply drops out
   * when the preview has been re-rendered or the tab switched.
   */
  const paintSyntax = async (code, record) => {
    const content = record.content ?? "";
    if (content.length > 240_000) return;
    const tokens = await highlightFile(content, record.name).catch(() => null);
    if (!tokens || !code.isConnected || activeId !== record.id) return;
    tokens.forEach((lineTokens, index) => {
      const target = code.children[index]?.lastElementChild;
      if (!target || lineTokens.length === 0) return;
      target.replaceChildren(...lineTokens.map((token) => createSpanFromToken(token, false)));
    });
  };

  /** Resolves "docs/a.png" and "../x.md" against the previewed file's folder. */
  const resolveRelative = (baseDir, href) => {
    const clean = decodeURI(String(href ?? "").split("#")[0].split("?")[0]);
    if (clean.startsWith("/")) return clean;
    const parts = `${baseDir}${clean}`.split("/");
    const out = [];
    for (const part of parts) {
      if (!part || part === ".") continue;
      if (part === "..") out.pop();
      else out.push(part);
    }
    return `${baseDir.startsWith("/") ? "/" : ""}${out.join("/")}`;
  };

  const paintCodeBlock = async (codeElement, language) => {
    const text = codeElement.textContent ?? "";
    if (!text || text.length > 60_000) return;
    const tokens = await highlightFile(text, `block.${language}`).catch(() => null);
    if (!tokens || !codeElement.isConnected) return;
    const nodes = [];
    tokens.forEach((lineTokens, index) => {
      if (index > 0) nodes.push("\n");
      for (const token of lineTokens) nodes.push(createSpanFromToken(token, false));
    });
    codeElement.replaceChildren(...nodes);
  };

  /**
   * Hydrates a rendered Markdown document: relative images load through the
   * file service, code fences pick up the shared syntax theme, and links reuse
   * the panel's own navigation instead of leaving the app.
   */
  const hydrateMarkdown = (doc, record) => {
    const baseDir = record.path.slice(0, record.path.lastIndexOf("/") + 1);
    const loadImage = (image) => {
      const relative = image.getAttribute("data-src");
      if (!relative) return;
      void api.services.files
        .read(resolveRelative(baseDir, relative))
        .then((file) => {
          if (file.kind === "image" && file.dataUrl) {
            image.src = file.dataUrl;
            image.removeAttribute("data-src");
          }
        })
        .catch(() => image.removeAttribute("data-src"));
    };
    // Long documents can reference dozens of screenshots; only read images
    // near the viewport so opening a README stays cheap.
    if (typeof IntersectionObserver === "function") {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer.unobserve(entry.target);
            loadImage(entry.target);
          }
        },
        { root: doc, rootMargin: "480px" },
      );
      for (const image of doc.querySelectorAll("img[data-src]")) observer.observe(image);
    } else {
      for (const image of doc.querySelectorAll("img[data-src]")) loadImage(image);
    }
    for (const codeElement of doc.querySelectorAll("pre > code")) {
      const language = /language-([\w-]+)/.exec(codeElement.className)?.[1];
      if (language) void paintCodeBlock(codeElement, language);
    }
    doc.addEventListener("click", (event) => {
      const anchor = event.target.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!href) return;
      if (/^(https?:|mailto:)/i.test(href)) {
        event.preventDefault();
        void api.ui.openExternal(href);
        return;
      }
      if (href.startsWith("#")) return;
      event.preventDefault();
      void open(resolveRelative(baseDir, href));
    });
  };

  const stepTab = (delta) => {
    if (tabs.length < 2) return;
    const index = tabs.findIndex((entry) => entry.id === activeId);
    if (index < 0) return;
    const next = tabs[(index + delta + tabs.length) % tabs.length];
    captureScroll();
    activeId = next.id;
    previewVisible = true;
    render();
    persistTabs();
    focusActiveTab();
  };

  /**
   * Tab shortcuts only fire while focus sits inside the inspector, so typing in
   * the composer can never close a file behind the user's back.
   */
  const onTabKey = (event) => {
    if (!previewVisible || tabs.length === 0) return;
    if (event.key === "F2" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const record = activeTab();
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        target.closest("input, textarea, [contenteditable='true']") !== null;
      if (!record || record.kind !== "text" || typing || renamingId) return;
      event.preventDefault();
      renamingId = record.id;
      renameDraft = record.name;
      render();
      return;
    }
    if (!(event.metaKey || event.ctrlKey)) return;
    // Shift turns "[" into "{" on macOS, so bracket chords key off the code.
    if (event.shiftKey && (event.code === "BracketLeft" || event.code === "BracketRight")) {
      event.preventDefault();
      stepTab(event.code === "BracketRight" ? 1 : -1);
      return;
    }
    if (!event.shiftKey && event.key.toLowerCase() === "w") {
      event.preventDefault();
      closeFileTab(activeId);
      focusActiveTab();
    }
  };
  root.addEventListener("keydown", onTabKey);

  /**
   * Rename is its own transient layer: Escape closes it before any panel or
   * page shortcut sees the key, even when focus sits on the preview title.
   */
  const onEscapeRename = (event) => {
    if (event.key !== "Escape" || event.isComposing || !renamingId) return;
    event.preventDefault();
    event.stopPropagation();
    renamingId = null;
    render();
  };
  // Cmd+A selects the open file. The preview and the source editor are not
  // focusable, so without this the shortcut selects the whole window. The shared
  // helper carries the reasoning and the scope rules.
  const stopSelectAll = selectPanelContent(root, [
    ".f-md",
    ".f-editor diffs-container",
    ".f-code",
  ]);

  root.addEventListener("keydown", onEscapeRename, true);

  const renderPreview = (record) => {
    const wrap = document.createElement("div");
    wrap.className = "f-preview";
    // Tab shortcuts (F2 / Cmd+W / tab switching) key off focus inside the
    // inspector; the preview needs to be a landing zone for plain clicks.
    wrap.tabIndex = -1;
    wrap.addEventListener("mousedown", (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, button, a, [contenteditable='true']")) return;
      wrap.focus({ preventScroll: true });
    });
    const editingText = record.editing && record.kind === "text";
    const renaming = renamingId === record.id;
    wrap.innerHTML = `
      <div class="f-preview-head">
        <div class="f-preview-title">${renaming ? `<input class="f-rename-input" data-role="rename-input" value="${escapeHtml(renameDraft)}" aria-label="${t("files.action.fileName")}" spellcheck="false" />` : `<div class="f-preview-name" title="${t("files.action.renameHint")}">${escapeHtml(record.name)}<span class="f-dirty" data-role="dirty" title="${t("files.action.unsaved")}" style="${record.dirty ? "" : "display:none"}"></span></div>`}<div class="f-preview-path">${escapeHtml(record.relativePath)} · ${fmtSize(record.size)}</div></div>
        <div class="f-actions">
          ${record.kind === "text" && !editingText && isWebFile(record.path) ? `<button class="f-mini" data-action="browser" title="${t("files.action.openInBrowser")}" aria-label="${t("files.action.openInBrowser")}">${ICONS.globe}</button>` : ""}
          <button class="f-mini" data-action="reveal" title="${t("files.action.reveal")}" aria-label="${t("files.action.reveal")}">${ICONS.reveal}</button>
          <button class="f-mini" data-action="save-copy" title="${t("files.action.saveCopy")}" aria-label="${t("files.action.saveCopy")}">${ICONS.download}</button>
          ${record.kind === "text" && !editingText && isMarkdownFile(record.name) ? `<button class="f-mini${record.markdown ? " active" : ""}" data-action="markdown" aria-pressed="${record.markdown === true}" title="${record.markdown ? t("files.action.source") : t("files.action.preview")}" aria-label="${record.markdown ? t("files.action.source") : t("files.action.preview")}">${record.markdown ? ICONS.source : ICONS.render}</button>` : ""}
          ${record.kind === "text" && !editingText ? `<button class="f-mini" data-action="edit" title="${t("files.action.edit")}" aria-label="${t("files.action.edit")}">${ICONS.pencil}</button>` : ""}
          ${record.kind === "text" && !editingText ? `<button class="f-mini${wordWrap ? " active" : ""}" data-action="wrap" aria-pressed="${wordWrap}" title="${t("files.action.wrapTip")}" aria-label="${t("files.action.wrap")}">${ICONS.wrap}</button>` : ""}
          <button class="f-mini danger" data-action="delete" title="${t("files.action.delete")}" aria-label="${t("files.action.delete")}">${ICONS.trash}</button>
          <button class="f-mini" data-action="close" title="${t("files.action.closePreview")}" aria-label="${t("files.action.closePreview")}">${ICONS.close}</button>
        </div>
      </div>
    `;
    wrap.querySelector('[data-action="close"]').addEventListener("click", () => closeFileTab(record.id));
    wrap
      .querySelector('[data-action="browser"]')
      ?.addEventListener("click", () => openInBrowser(record.path));
    wrap.querySelector('[data-action="reveal"]').addEventListener("click", () => reveal(record.path));
    wrap.querySelector('[data-action="save-copy"]').addEventListener("click", () => {
      void api.services.files
        .saveCopy(record.path)
        .then((saved) => {
          if (saved) api.ui.toast(t("files.toast.savedCopy", { path: saved }), "success");
        })
        .catch((error) => api.ui.toast(String(error instanceof Error ? error.message : error), "error"));
    });
    wrap.querySelector('[data-action="markdown"]')?.addEventListener("click", () => {
      tabs = patchTab(tabs, record.id, { markdown: record.markdown !== true, scrollTop: 0 });
      render();
    });
    wrap.querySelector('[data-action="wrap"]')?.addEventListener("click", () => {
      setWordWrap(!wordWrap);
    });
    wrap.querySelector('[data-action="edit"]')?.addEventListener("click", () => {
      tabs = patchTab(tabs, record.id, { editing: true, draft: record.content ?? "", dirty: false });
      render();
    });
    wrap.querySelector(".f-preview-name")?.addEventListener("dblclick", () => {
      renamingId = record.id;
      renameDraft = record.name;
      render();
    });
    wrap.querySelector('[data-action="delete"]').addEventListener("click", () => {
      void remove(record.path);
    });
    if (renaming) {
      const input = wrap.querySelector('[data-role="rename-input"]');
      input.addEventListener("input", () => {
        renameDraft = input.value;
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void commitRename(record);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          renamingId = null;
          render();
        }
      });
      setTimeout(() => {
        input.focus();
        const dot = input.value.lastIndexOf(".");
        input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
      }, 0);
    }
    const viewer = editingText ? undefined : api.fileViewers?.match(record.path)?.[0];
    if (viewer) {
      const host = document.createElement("div");
      host.className = "f-viewer-host";
      wrap.appendChild(host);
      void api.fileViewers
        .mount(host, viewer, { path: record.path, name: record.name, record })
        .then((dispose) => {
          viewerCleanup = dispose;
        })
        .catch((error) => {
          host.innerHTML = `<div class="f-binary"><p>${escapeHtml(
            String(error instanceof Error ? error.message : error),
          )}</p></div>`;
        });
    } else if (record.kind === "image") {
      const imageWrap = document.createElement("div");
      imageWrap.className = `f-image-wrap${actualSizeImages.has(record.id) ? " actual" : ""}`;
      imageWrap.innerHTML = `<img src="${record.dataUrl}" alt="${escapeHtml(record.name)}" />`;
      const img = imageWrap.querySelector("img");
      img.title = t("files.action.toggleFit");
      img.addEventListener("click", () => {
        const actual = actualSizeImages.has(record.id);
        if (actual) actualSizeImages.delete(record.id);
        else actualSizeImages.add(record.id);
        imageWrap.classList.toggle("actual", !actual);
      });
      wrap.appendChild(imageWrap);
    } else if (record.kind === "video" || record.kind === "audio") {
      wrap.appendChild(mediaPreview(record));
    } else if (record.kind === "text") {
      if (editingText) {
        renderEditor(record, wrap);
      } else if (record.markdown === true && isMarkdownFile(record.name) && record.highlightLine <= 0) {
        const doc = document.createElement("div");
        doc.className = wordWrap ? "f-md markdown wrapped" : "f-md markdown";
        doc.innerHTML = renderMarkdown(record.content ?? "");
        wrap.appendChild(doc);
        hydrateMarkdown(doc, record);
        if (typeof record.scrollTop === "number" && !record.scrollToHighlight) {
          doc.scrollTop = record.scrollTop;
        }
      } else {
        const code = document.createElement("div");
        code.className = wordWrap ? "f-code wrapped" : "f-code";
        code.append(plainCodeLines(record.content ?? ""));
        wrap.appendChild(code);
        void paintSyntax(code, record);
        if (typeof record.scrollTop === "number" && !record.scrollToHighlight) {
          code.scrollTop = record.scrollTop;
        }
        if (record.highlightLine > 0) {
          const target = code.children[record.highlightLine - 1];
          target?.classList.add("f-line-target");
          if (record.scrollToHighlight) {
            target?.scrollIntoView({ block: "center" });
            tabs = patchTab(tabs, record.id, { scrollToHighlight: false });
          }
        }
      }
    } else {
      const binary = document.createElement("div");
      binary.className = "f-binary";
      binary.innerHTML = `<p>${t("files.binary.note")}</p><button type="button" class="f-binary-action">${t("files.binary.open")}</button>`;
      binary.querySelector(".f-binary-action").addEventListener("click", () => {
        void api.services.files.openExternal(record.path).catch((error) => {
          api.ui.toast(String(error instanceof Error ? error.message : error), "error");
        });
      });
      wrap.appendChild(binary);
    }
    body.appendChild(wrap);
  };

  const render = () => {
    teardownEditor();
    viewerCleanup?.();
    viewerCleanup = null;
    body.innerHTML = "";
    if (tabs.length > 0) body.appendChild(renderTabStrip());
    const record = activeTab();
    if (previewVisible && record) {
      renderPreview(record);
      return;
    }
    if (tab === "artifacts") renderArtifacts();
    else renderFiles();
  };

  const refresh = async () => {
    await loadArtifacts();
    render();
  };

  const restoreTabs = async (data) => {
    if (!Array.isArray(data?.openFiles) || data.openFiles.length === 0) return;
    for (const path of data.openFiles) {
      if (typeof path !== "string") continue;
      try {
        const file = await api.services.files.read(path);
        tabs = openTab(tabs, file).tabs;
      } catch {
        // A file removed while the app was closed simply drops out of the list.
      }
    }
    if (tabs.length === 0) return;
    activeId = tabs.some((entry) => entry.path === data.activeFile)
      ? data.activeFile
      : tabs[tabs.length - 1].path;
    previewVisible = data.filesVisible === true;
    if (typeof data.tab === "string") tab = data.tab;
  };

  const syncTabChrome = () => {
    root
      .querySelectorAll(".f-tab")
      .forEach((el) => el.classList.toggle("active", el.dataset.tab === tab));
  };

  const resetSessionView = () => {
    teardownEditor();
    tabs = [];
    activeId = null;
    previewVisible = false;
    tab = "artifacts";
    artifacts = [];
    artifactFilter = "outputs";
    artifactFilterChosen = false;
    renamingId = null;
    renameDraft = "";
    tree?.cleanUp();
    tree = null;
    treeHost = null;
    treePaths = new Set();
  };

  /**
   * Session-owned inspector state: artifacts, open previews and drafts are
   * swapped with the active Pi session. Workspace-scoped surfaces (Git, the
   * terminal PTYs) stay outside this plugin.
   */
  const activateSession = async (nextKey, { initial = false } = {}) => {
    const key = nextKey || "scratch";
    if (!initial && key === sessionKey) return;
    if (sessionKey) persistTabs();
    sessionKey = key;
    const epoch = ++sessionEpoch;
    resetSessionView();
    const memory = sessionStates.get(key);
    if (memory) {
      tabs = memory.tabs;
      activeId = memory.activeId;
      previewVisible = memory.previewVisible;
      tab = memory.tab;
    } else {
      const stored = initial
        ? (storeData.sessions?.[key] ?? storeData)
        : storeData.sessions?.[key];
      if (stored && typeof stored === "object") {
        if (typeof stored.tab === "string") tab = stored.tab;
        await restoreTabs(stored);
      }
    }
    if (epoch !== sessionEpoch) return;
    syncTabChrome();
    render();
    await loadArtifacts(epoch);
    if (epoch !== sessionEpoch) return;
    render();
  };

  const offOpen = api.events.on("file:opened", (payload) => {
    if (!payload?.path) return;
    window.dispatchEvent(
      new CustomEvent("workbench:panel-focus", { detail: { panel: api.slot.id } }),
    );
    void open(payload.path, payload.line);
  });
  const offLocale = api.i18n.onChange(() => {
    const artifactsTab = root.querySelector('[data-tab="artifacts"]');
    if (artifactsTab?.firstChild) artifactsTab.firstChild.textContent = `${t("files.tab.artifacts")} `;
    const filesTab = root.querySelector('[data-tab="files"]');
    if (filesTab) filesTab.textContent = t("files.tab.files");
    const sendLabel = sendButton.querySelector("span");
    if (sendLabel) sendLabel.textContent = t("files.action.sendToChat");
    render();
  });
  const offAgent = api.events.on("agent", (payload) => {
    loadArtifacts().then(render);
    clearTimeout(treeSyncTimer);
    treeSyncTimer = setTimeout(() => void syncTreePaths(), 400);
  });
  const offWorkspace = api.events.on("workspace", () => {
    sessionStates.clear();
    sessionKey = "";
    sessionEpoch += 1;
    booted = false;
    resetSessionView();
    syncTabChrome();
    render();
    void bootstrap();
  });
  const offStatus = api.events.on("status", (state) => {
    if (state?.background) return;
    if (!booted) return;
    const next = state?.sessionId;
    if (typeof next === "string" && next) void activateSession(next);
    // Reload artifacts when the turn completes (status goes back to idle)
    // so the list reflects newly produced files.
    if (state?.status === "idle") {
      loadArtifacts().then(render);
    }
  });
  // Reload artifacts when switching back to this panel
  const offPanelShow = api.events.on("panel:show", (payload) => {
    if (payload?.panel === api.slot.id) {
      loadArtifacts().then(render);
    }
  });
  /** File code reuses the terminal family; keep preview and editor in sync. */
  let terminalFont = "";
  const applyTerminalFont = (settings) => {
    if (!settings?.terminal) return;
    const next = resolveTerminalFont(settings?.terminal?.fontFamily);
    if (next === terminalFont) return;
    terminalFont = next;
    root.style.setProperty("--font-terminal", next);
    // Editor metrics are measured once per attach; remount so carets follow
    // the new family while a draft is open in the panel.
    if (activeEditor) render();
  };
  const offSettings = api.events.on("settings", (payload) => applyTerminalFont(payload));
  void api.services.settings.get().then(applyTerminalFont).catch(() => {});
  const applyTreeOptions = (settings) => {
    const next = settings?.fileTree;
    if (!next || typeof next !== "object") return;
    fileTreeOptions = {
      showHidden: next.showHidden === true,
      respectGitignore: next.respectGitignore !== false,
    };
    // Another window may have changed these; rebuild rather than trust the DOM.
    if (tree) void reload();
  };
  void api.services.settings.get().then(applyTreeOptions).catch(() => {});
  const refreshListener = () => void refresh();
  window.addEventListener("workbench:files-refresh", refreshListener);
  const restoredListener = (event) => {
    const paths = new Set(
      (Array.isArray(event?.detail?.paths) ? event.detail.paths : []).map(String),
    );
    if (paths.size === 0) return;
    void Promise.all(
      tabs.map(async (tab) => {
        const touched = [...paths].some(
          (path) => tab.path === path || tab.path.endsWith(`/${path}`),
        );
        if (!touched) return null;
        try {
          return { id: tab.id, file: await api.services.files.read(tab.path) };
        } catch {
          return { id: tab.id, missing: true };
        }
      }),
    ).then((results) => {
      for (const result of results) {
        if (!result) continue;
        if (result.missing) {
          const closed = closeTab(tabs, result.id, activeId);
          tabs = closed.tabs;
          activeId = closed.activeId;
          continue;
        }
        tabs = patchTab(tabs, result.id, {
          content: result.file.content ?? "",
          draft: result.file.content ?? "",
          size: result.file.size,
          modified: result.file.modified,
          dirty: false,
          editing: false,
        });
      }
      if (tabs.length === 0) previewVisible = false;
      render();
      persistTabs();
    });
  };
  window.addEventListener("workbench:files-restored", restoredListener);
  const wrapListener = () => setWordWrap(!wordWrap);
  window.addEventListener("workbench:files-wrap", wrapListener);
  const focusListener = () => {
    setTab("files");
  };
  window.addEventListener("workbench:focus-files", focusListener);

  const bootstrap = async () => {
    const [data, sessions, activeId] = await Promise.all([
      api.store.get().catch(() => undefined),
      api.services.sessions.list().catch(() => []),
      api.services.sessions.activeId
        ? api.services.sessions.activeId().catch(() => undefined)
        : undefined,
    ]);
    if (data && typeof data === "object") storeData = { ...data };
    if (typeof data?.wordWrap === "boolean") setWordWrap(data.wordWrap, false);
    const active =
      activeId ??
      (Array.isArray(sessions)
        ? sessions.find((session) => session.active)?.id
        : undefined);
    await activateSession(active ?? "scratch", { initial: true });
    booted = true;
  };
  void bootstrap();

  return () => {
    offOpen();
    offLocale();
    offAgent();
    offStatus();
    offSettings();
    offWorkspace();
    closeTreeMenu();
    viewerCleanup?.();
    viewerCleanup = null;
    for (const dispose of artifactCleanups) dispose();
    artifactCleanups = [];
    clearTimeout(treeSyncTimer);
    tree?.cleanUp();
    tree = null;
    root.removeEventListener("keydown", onTabKey);
    stopSelectAll();
    root.removeEventListener("keydown", onEscapeRename, true);
    window.removeEventListener("workbench:files-refresh", refreshListener);
    window.removeEventListener("workbench:files-restored", restoredListener);
    window.removeEventListener("workbench:files-wrap", wrapListener);
    window.removeEventListener("workbench:focus-files", focusListener);
    document.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("selectionchange", trackSelection);
    root.removeEventListener("scroll", hideSendAction, true);
    sendAction.remove();
  };
}

function cssEscape(value) {
  return globalThis.CSS?.escape ? CSS.escape(value) : String(value).replaceAll('"', '\\"');
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
