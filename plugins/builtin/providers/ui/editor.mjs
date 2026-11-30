import {
  PROTOCOLS,
  defaultProviderIcon,
  formatTokenCount,
  inferModelCapabilities,
  isProviderIcon,
  parseTokenCount,
  slugify,
} from "../provider-spec.mjs";
import {
  GENERIC_PROVIDER_ICONS,
  PROVIDER_BRANDS,
  matchProviderBrand,
  providerBrandSvg,
} from "@wanderpilot/plugin-api/provider-brands";
import { capabilityIconSvg } from "@wanderpilot/plugin-api/capability-icons";
import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { Check, Eye, RefreshCw, Search, X } from "lucide";
import { findPreset, presetDraft, presetGroups } from "../presets.mjs";

// Real lucide glyphs, not hand-drawn approximations: a copied path drifts from the
// icon set at the next design pass, and these sit next to the app's own icons.
const EYE = iconSvg(Eye, { size: 12 });
const IMAGE = capabilityIconSvg("vision");
const BRAIN = capabilityIconSvg("reasoning");
const CLOSE = iconSvg(X, { size: 14 });
const REFRESH = iconSvg(RefreshCw, { size: 13 });
const CHECK = iconSvg(Check, { size: 13 });
const SEARCH = iconSvg(Search, { size: 13 });

const PROTOCOL_ICONS = {
  "openai-completions":
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M17 9.5a6.5 6.5 0 0 1-7 6.5 7 7 0 0 1-2.6-.5L3 17l1-3.2A6.5 6.5 0 1 1 17 9.5Z"/><path d="M7 9h.01M10 9h.01M13 9h.01"/></svg>',
  "openai-responses":
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="4.5" cy="5" r="1.6"/><circle cx="15.5" cy="15" r="1.6"/><path d="M6.1 5H10a4 4 0 0 1 0 8H8a2 2 0 0 0 0 4h5.9"/></svg>',
  "anthropic-messages":
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M8 4.6a2 2 0 0 0-2 2.5A2.2 2.2 0 0 0 4.6 9.3a2.2 2.2 0 0 0 1.1 2 2.1 2.1 0 0 0 1.3 3.5A2 2 0 0 0 10 13.8V5.6a2 2 0 0 0-2-1Z"/><path d="M12 4.6a2 2 0 0 1 2 2.5 2.2 2.2 0 0 1 1.4 2.2 2.2 2.2 0 0 1-1.1 2 2.1 2.1 0 0 1-1.3 3.5A2 2 0 0 1 10 13.8V5.6a2 2 0 0 1 2-1Z"/></svg>',
  "google-generative-ai":
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3.5 11.9 8 16.5 10l-4.6 2L10 16.5 8.1 12 3.5 10 8.1 8 10 3.5Z"/></svg>',
};

export const EDITOR_CSS = `
/* Preset picker: one click replaces "know four API details" with "paste a key". */
.pe-presets { display:flex; flex-direction:column; gap:14px; padding:0 2px; }
.pe-presets-title { font:600 13px/1.4 var(--font-ui); color:var(--color-text); }
.pe-presets-sub { font:400 11.5px/1.5 var(--font-ui); color:var(--color-text-muted); margin-top:-9px; }
.pe-preset-group { display:flex; flex-direction:column; gap:7px; }
.pe-preset-heading { font:600 10px/1 var(--font-ui); letter-spacing:.08em; text-transform:uppercase; color:var(--color-text-dim); }
.pe-preset-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:7px; }
.pe-preset {
  display:flex; align-items:center; gap:9px; padding:9px 10px; text-align:left;
  border:1px solid var(--color-border); border-radius:8px; background:var(--color-panel);
  color:var(--color-text); cursor:pointer; font:inherit; min-width:0;
}
.pe-preset:hover:not(:disabled) { border-color:color-mix(in srgb, var(--color-accent) 55%, var(--color-border)); background:color-mix(in srgb, var(--color-accent) 6%, var(--color-panel)); }
.pe-preset:disabled { cursor:default; opacity:.55; }
.pe-preset-icon { display:flex; align-items:center; justify-content:center; width:22px; height:22px; flex:none; color:var(--color-text-muted); }
.pe-preset-text { display:flex; flex-direction:column; gap:2px; min-width:0; }
.pe-preset-text strong { font:600 12px/1.3 var(--font-ui); }
.pe-preset-text small { font:400 10.5px/1.35 var(--font-ui); color:var(--color-text-muted); overflow:hidden; text-overflow:ellipsis; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
.pe-preset-check { margin-left:auto; color:var(--color-accent); display:flex; flex:none; }
.pe-preset-custom { grid-column:1/-1; }
.pe-key-link { margin-left:6px; font:400 11px/1 var(--font-ui); color:var(--color-accent); text-decoration:none; }
.pe-key-link:hover { text-decoration:underline; }
/* Marks are only emitted for a capability the model has, so this is the
   "supported" colour — the same accent the editor's toggle uses when it is on. */
.pe-marks { display:inline-flex; align-items:center; gap:4px; color:var(--color-accent); align-self:center; }
.pe-marks .pe-mark { display:inline-flex; align-items:center; line-height:0; }
.pe-marks .pe-mark svg { display:block; }
/* The form fills the editor's height and scrolls *inside* itself, so the
   buttons stay put. Before this the whole form was one tall block: opening a
   preset with twenty-seven models put 保存 104px below the fold, and nothing on
   screen said the panel scrolled. */
.pe-form { position:relative; display:flex; flex-direction:column; min-width:0; max-height:100%; border:1px solid var(--color-border); border-radius:10px; background:var(--color-panel); }
.pe-head { display:flex; align-items:flex-start; gap:10px; padding:12px 14px 0; }
.pe-heading { flex:1; min-width:0; }
.pe-title { font:600 13px var(--font-ui); color:var(--color-text); }
.pe-sub { margin-top:3px; font:10.5px/1.5 var(--font-ui); color:var(--color-text-dim); }
.pe-body { display:flex; flex-direction:column; gap:12px; padding:12px 14px 14px; min-height:0; overflow-y:auto; }
.pe-identity { display:flex; align-items:flex-start; gap:10px; }
.pe-icon-tile { display:grid; place-items:center; width:38px; height:38px; flex:none; padding:0; border:1px solid var(--color-border-strong); border-radius:9px; background:var(--color-code-bg); color:var(--color-text-muted); cursor:pointer; }
.pe-icon-tile:hover { border-color:var(--color-accent); color:var(--color-accent); }
.pe-identity-fields { flex:1; min-width:0; display:grid; grid-template-columns:minmax(0,1fr) minmax(0,0.8fr); gap:8px; }
.pe-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
.pe-label { font:600 10.5px var(--font-ui); letter-spacing:.08em; text-transform:uppercase; color:var(--color-text-dim); }
.pe-input, .pe-select { width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:11.5px var(--font-ui); outline:none; }
.pe-input.mono { font-family:var(--font-mono); font-size:10.5px; }
.pe-input:focus, .pe-select:focus { border-color:var(--color-accent); }
.pe-input[readonly] { opacity:.62; }
.pe-hint { font:10.5px/1.5 var(--font-ui); color:var(--color-text-dim); }
/* Where the list came from. Same size and weight as the hint above it: this is
   an explanation, not a control the eye should land on before the models. */
/* One quiet line. The label says where the list came from; the link is the only
   thing you can do about it. No colour: three sources is not a warning state, and
   tinting one of them orange made an explanation look like an alarm. */
.pe-source { display:flex; align-items:baseline; gap:6px; flex-wrap:nowrap; margin-top:5px; font:10.5px/1.6 var(--font-ui); color:var(--color-text-dim); }
/* The label and the sentence are two parts of one line: the label ends with a
   separator so they do not read as a single run-on phrase, and the sentence
   truncates rather than wrapping the link onto its own row below. */
.pe-source[hidden] { display:none; }
/* Medium, not bold: it labels the sentence rather than competing with it. The
   two are one thought and should read at the same weight. */
.pe-source-badge { flex:0 0 auto; font-weight:500; color:var(--color-text-dim); }
.pe-source-badge::after { content:"·"; margin-left:6px; color:var(--color-border-strong); }
.pe-source-text { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pe-link { flex:0 0 auto; padding:0; border:0; background:none; color:var(--color-text-dim); font:inherit; cursor:pointer; text-decoration:underline; text-underline-offset:2px; }
.pe-link:hover { color:var(--color-accent); }
.pe-link[hidden] { display:none; }
.pe-protocols { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
.pe-protocol { display:flex; align-items:flex-start; gap:7px; min-width:0; padding:7px 8px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); color:var(--color-text-muted); text-align:left; cursor:pointer; }
.pe-protocol:hover { border-color:var(--color-border-strong); }
.pe-protocol.on { border-color:var(--color-accent); background:var(--color-accent-soft); color:var(--color-text); }
.pe-protocol-icon { flex:none; margin-top:1px; color:var(--color-text-dim); }
.pe-protocol.on .pe-protocol-icon { color:var(--color-accent); }
.pe-protocol-text { min-width:0; }
.pe-protocol-text strong { display:block; font:600 10.5px/1.3 var(--font-ui); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pe-protocol-text small { display:block; margin-top:1px; font:9px/1.35 var(--font-ui); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pe-key-row { display:flex; align-items:center; gap:6px; }
.pe-key-row .pe-input { flex:1; min-width:0; }
.pe-models-head { display:flex; align-items:center; gap:8px; min-height:20px; }
.pe-status { margin-left:auto; min-width:0; font:10.5px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pe-status.loading { color:var(--color-accent); }
.pe-status.error { color:var(--color-warning); }
.pe-icon-btn { display:grid; place-items:center; width:24px; height:24px; flex:none; padding:0; border:1px solid transparent; border-radius:5px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
.pe-icon-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
.pe-icon-btn:disabled { opacity:.4; cursor:default; }
.pe-chipbox { display:flex; flex-wrap:wrap; align-items:center; gap:5px; min-height:36px; max-height:108px; overflow:auto; padding:6px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); }
.pe-chipbox:focus-within { border-color:var(--color-accent); }
.pe-chip-input { flex:1 1 120px; min-width:90px; padding:3px; border:0; background:transparent; color:var(--color-text); font:11px var(--font-mono); outline:none; }
.pe-chip-input::placeholder { color:var(--color-text-dim); }
.pe-chip { display:inline-flex; align-items:center; gap:3px; max-width:100%; padding:2px 3px 2px 6px; border:1px solid var(--color-border-strong); border-radius:5px; background:var(--color-panel-raised); font:10px var(--font-mono); color:var(--color-text); }
.pe-chip-id { min-width:0; max-width:190px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pe-chip-x { display:grid; place-items:center; width:16px; height:16px; flex:none; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
.pe-chip-x:hover { background:var(--color-selection); color:var(--color-danger); }
.pe-empty { padding:2px 3px; font:10.5px var(--font-ui); color:var(--color-text-dim); }
.pe-suggest { display:flex; flex-direction:column; gap:5px; padding:6px 7px; border:1px dashed var(--color-border); border-radius:7px; }
.pe-suggest[hidden] { display:none; }
.pe-suggest-head { display:flex; align-items:center; gap:8px; font:600 9px var(--font-ui); letter-spacing:.06em; text-transform:uppercase; color:var(--color-text-dim); }
.pe-suggest-head span { flex:1; min-width:0; }
.pe-addall { padding:2px 6px; border:1px solid var(--color-border); border-radius:4px; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-ui); cursor:pointer; }
.pe-addall:hover { border-color:var(--color-accent); color:var(--color-accent); }
.pe-suggest-list { display:flex; flex-wrap:wrap; gap:4px; max-height:84px; overflow:auto; }
.pe-suggest-chip { display:inline-flex; align-items:center; gap:4px; max-width:100%; padding:2px 6px; border:1px solid var(--color-border); border-radius:5px; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-mono); cursor:pointer; }
.pe-suggest-chip:hover { border-color:var(--color-accent); color:var(--color-text); }
/* A glyph that is shown at all means the model has that capability; draw it in
   the supported colour, the same one the editor's toggle uses when it is on. */
.pe-suggest-chip svg { color:var(--color-accent); }
.pe-advanced summary { cursor:pointer; font:600 10.5px var(--font-ui); letter-spacing:.06em; text-transform:uppercase; color:var(--color-text-dim); }
.pe-advanced-body { display:grid; grid-template-columns:1fr 1fr; gap:8px; padding-top:8px; }
.pe-sublabel { font:600 10.5px var(--font-ui); color:var(--color-text-muted); }
.pe-tokens-row { display:flex; flex-wrap:wrap; gap:4px; }
.pe-token-chip { padding:1px 7px; border:1px solid var(--color-border); border-radius:999px; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-mono); cursor:pointer; }
.pe-token-chip:hover { border-color:var(--color-accent); color:var(--color-accent); }
.pe-input[aria-invalid="true"] { border-color:var(--color-danger); }
.pe-chip .pe-mark { display:inline-flex; align-items:center; flex:none; line-height:0; color:var(--color-accent); }
.pe-chip .pe-mark svg { display:block; }
.pe-chip-limit { color:var(--color-text-dim); font-size:9px; }
.pe-limits { display:flex; flex-direction:column; gap:4px; margin-top:6px; max-height:180px; overflow:auto; }
.pe-limit-head, .pe-limit-row { display:grid; grid-template-columns:minmax(0,1fr) 78px 78px; gap:6px; align-items:center; }
.pe-limit-head { padding:0 2px 2px; }
.pe-limit-id { font:10px var(--font-mono); color:var(--color-text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pe-limit-row .pe-input { padding:4px 6px; font-size:10px; }
.pe-permodel .pe-hint { display:block; margin-top:6px; }
.pe-count { margin-left:4px; font:10.5px var(--font-mono); color:var(--color-text-dim); }
.pe-error { font:10.5px/1.5 var(--font-ui); color:var(--color-danger); }
.pe-error:empty { display:none; }
.pe-foot { display:flex; justify-content:flex-end; gap:6px; flex:0 0 auto; padding:0 14px 12px; }
.pe-btn { padding:6px 11px; border:1px solid var(--color-border-strong); border-radius:7px; background:var(--color-panel-raised); color:var(--color-text); font:600 11.5px var(--font-ui); cursor:pointer; }
.pe-btn:hover:not(:disabled) { border-color:var(--color-accent); }
.pe-btn.primary { border-color:var(--color-accent); background:var(--color-accent); color:var(--color-accent-contrast); }
.pe-btn:disabled { opacity:.5; cursor:default; }
.pe-icon-picker { position:absolute; z-index:8; top:64px; left:14px; width:284px; padding:8px; border:1px solid var(--color-border-strong); border-radius:9px; background:var(--color-panel-raised); box-shadow:0 18px 50px var(--color-shadow); }
.pe-icon-picker[hidden] { display:none; }
.pe-icon-search { display:flex; align-items:center; gap:6px; padding:0 7px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text-dim); }
.pe-icon-search:focus-within { border-color:var(--color-accent); }
.pe-icon-search input { flex:1; min-width:0; padding:5px 0; border:0; background:transparent; color:var(--color-text); font:11px var(--font-ui); outline:none; }
.pe-icon-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:3px; max-height:176px; overflow:auto; padding-top:6px; }
.pe-icon-option { display:flex; flex-direction:column; align-items:center; gap:3px; padding:6px 2px; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--color-text-muted); font:8.5px var(--font-ui); cursor:pointer; }
.pe-icon-option[hidden] { display:none; }
.pe-icon-option:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
.pe-icon-option.on { border-color:var(--color-accent); color:var(--color-accent); background:var(--color-accent-soft); }
.pe-icon-option span { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
`;

export function providerIconSvg(id) {
  return providerBrandSvg(id, 18);
}

export function providerTile(provider, size = 18) {
  const icon =
    provider?.icon && isProviderIcon(provider.icon)
      ? provider.icon
      : matchProviderBrand(provider ?? {});
  if (icon) return providerBrandSvg(icon, size);
  return `<span class="pe-monogram">${escapeHtml(String(provider?.name ?? "?").trim().slice(0, 1) || "?")}</span>`;
}

/** Capability glyphs shared by every provider/model list. */
export function capabilityMarks(model, t) {
  const vision = model?.input?.includes("image");
  const reasoning = model?.reasoning === true;
  if (!vision && !reasoning) return "";
  return `<span class="pe-marks">${
    vision
      ? `<span class="pe-mark" title="${escapeHtml(t("providers.vision"))}" aria-label="${escapeHtml(t("providers.vision"))}">${IMAGE}</span>`
      : ""
  }${
    reasoning
      ? `<span class="pe-mark" title="${escapeHtml(t("providers.reasoning"))}" aria-label="${escapeHtml(t("providers.reasoning"))}">${BRAIN}</span>`
      : ""
  }</span>`;
}

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function createProviderDraft(provider, mode = "new") {
  const api = provider?.api ?? "openai-completions";
  const name = provider?.name ?? "";
  return {
    mode,
    id: provider?.id ?? "",
    name,
    api,
    baseUrl: provider?.baseUrl ?? "",
    apiKey: "",
    storedApiKey: provider?.apiKey ?? "",
    icon:
      provider?.icon ??
      defaultProviderIcon(name, api, provider?.baseUrl, provider?.id),
    iconTouched: Boolean(provider?.icon),
    models: (provider?.models ?? []).map((model) => ({
      id: model.id,
      name: model.name ?? model.id,
      reasoning: model.reasoning === true,
      input: model.input?.includes("image") ? ["text", "image"] : ["text"],
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
    })),
    // Carried through the draft, or the flag is dropped on the first save and a
    // preset list becomes indistinguishable from a hand-written one — after
    // which a probe never replaces it and retired model ids stay forever.
    modelsFromPreset: provider?.modelsFromPreset === true,
    /**
     * Where this list came from, for the line under the chips.
     *
     * `modelsFromPreset` answers a different question — "may a probe replace
     * this?" — and conflates it with provenance, so it cannot say whether what
     * you are looking at is the preset, the endpoint's answer, or your own edit.
     * Three sources and no way to tell them apart is what makes a wrong list
     * impossible to reason about: you cannot decide whether to refresh.
     *
     * `preset` | `endpoint` | `manual`
     */
    modelSource:
      provider?.modelSource ??
      (provider?.modelsFromPreset === true ? "preset" : "manual"),
    // The preset this form came from, if any — the source row needs its name.
    presetName: provider?.presetName,
    contextWindow: provider?.contextWindow,
    maxTokens: provider?.maxTokens,
    invalidTokens: false,
  };
}

const protocolHint = (api) => PROTOCOLS.find((protocol) => protocol.id === api)?.hint ?? "";

const CONTEXT_PRESETS = [128_000, 200_000, 256_000, 400_000, 512_000, 1_000_000];
const OUTPUT_PRESETS = [8000, 16_000, 32_000, 64_000, 128_000];

const presetChips = (kind, values) =>
  values
    .map(
      (value) =>
        `<button class="pe-token-chip" type="button" data-token="${kind}" data-token-value="${value}">${formatTokenCount(value).toUpperCase()}</button>`,
    )
    .join("");

/**
 * Per-model limits are the only way to override a fetched model that already
 * declares its own context length. Blank inputs inherit the defaults above.
 */
export function renderLimitRows(models, t) {
  if (!models.length) return `<span class="pe-empty">${escapeHtml(t("providers.limitsEmpty"))}</span>`;
  return `<div class="pe-limit-head"><span></span><span class="pe-sublabel">${escapeHtml(
    t("providers.contextShort"),
  )}</span><span class="pe-sublabel">${escapeHtml(t("providers.outputShort"))}</span></div>
  ${models
    .map(
      (model) => `<div class="pe-limit-row" data-limit-row="${escapeHtml(model.id)}">
        <span class="pe-limit-id" title="${escapeHtml(model.id)}">${escapeHtml(model.id)}</span>
        <input class="pe-input mono" data-limit="context" data-model="${escapeHtml(model.id)}" type="text" inputmode="numeric" spellcheck="false" placeholder="${escapeHtml(t("providers.inherit"))}" value="${formatTokenCount(model.contextWindow)}" />
        <input class="pe-input mono" data-limit="output" data-model="${escapeHtml(model.id)}" type="text" inputmode="numeric" spellcheck="false" placeholder="${escapeHtml(t("providers.inherit"))}" value="${formatTokenCount(model.maxTokens)}" />
      </div>`,
    )
    .join("")}`;
}

/**
 * The picker shown when adding a provider.
 *
 * A blank form asks the user to know a base URL, a wire protocol, model ids and
 * their context windows — four things with silent failure modes. Picking a name
 * they recognise reduces that to pasting one key.
 */
/**
 * A group's heading.
 *
 * Company names stay as they are — "Alibaba Cloud" is not a phrase to translate.
 * `Local` is an ordinary word and does need to be, or the Chinese interface shows
 * the one group that describes a place instead of a vendor in English.
 */
const GROUP_LABELS = { Local: "providers.group.local" };

function groupLabel(name, t) {
  const key = GROUP_LABELS[name];
  return key ? t(key) : name;
}

export function renderPresetPicker({ t, taken = [] }) {
  const groups = presetGroups()
    .map(
      (group) => `<div class="pe-preset-group">
        <div class="pe-preset-heading">${escapeHtml(groupLabel(group.name, t))}</div>
        <div class="pe-preset-grid">
          ${group.presets
            .map((preset) => {
              // A multi-instance preset stays clickable after the first add: a
              // second local gateway is a different baseUrl, not a duplicate.
              const added = !preset.multiInstance && taken.includes(preset.id);
              return `<button class="pe-preset${added ? " added" : ""}" type="button" data-pe-preset="${preset.id}"${
                added ? " disabled" : ""
              }>
                <span class="pe-preset-icon">${providerIconSvg(preset.icon)}</span>
                <span class="pe-preset-text">
                  <strong>${escapeHtml(preset.name)}</strong>
                  <small>${escapeHtml(added ? t("providers.presetAdded") : preset.note ?? preset.baseUrl)}</small>
                </span>
                ${added ? `<span class="pe-preset-check">${CHECK}</span>` : ""}
              </button>`;
            })
            .join("")}
        </div>
      </div>`,
    )
    .join("");

  return `<div class="pe-presets" data-pe-presets>
    <div class="pe-presets-title">${escapeHtml(t("providers.choosePreset"))}</div>
    <div class="pe-presets-sub">${escapeHtml(t("providers.choosePresetHint"))}</div>
    ${groups}
    <button class="pe-preset pe-preset-custom" type="button" data-pe-preset="">
      <span class="pe-preset-icon">${providerIconSvg("generic")}</span>
      <span class="pe-preset-text">
        <strong>${escapeHtml(t("providers.customProvider"))}</strong>
        <small>${escapeHtml(t("providers.customProviderHint"))}</small>
      </span>
    </button>
  </div>`;
}

export function renderProviderForm({ draft, t, variant = "inline", title, error = "", saving = false, taken = [] }) {
  // A preset is chosen first; until then the picker stands in for the form.
  if (draft.mode === "new" && !draft.presetChosen) {
    return `<form class="pe-form" data-pe-form novalidate>
  <div class="pe-head">
    <div class="pe-heading">
      <div class="pe-title">${escapeHtml(title)}</div>
      <div class="pe-sub">${escapeHtml(t("providers.formHint"))}</div>
    </div>
    ${
      variant === "panel"
        ? `<button class="pe-icon-btn" type="button" data-pe-close title="${escapeHtml(t("providers.close"))}" aria-label="${escapeHtml(t("providers.close"))}">${CLOSE}</button>`
        : ""
    }
  </div>
  <div class="pe-body">${renderPresetPicker({ t, taken })}
    <div class="pe-foot"><button class="pe-btn" type="button" data-pe-cancel>${escapeHtml(t("providers.cancel"))}</button></div>
  </div>
</form>`;
  }

  const preset = draft.presetChosen ? findPreset(draft.preset) : undefined;
  return `<form class="pe-form" data-pe-form novalidate>
  <div class="pe-head">
    <div class="pe-heading">
      <div class="pe-title">${escapeHtml(title)}</div>
      <div class="pe-sub">${escapeHtml(t("providers.formHint"))}</div>
    </div>
    ${
      variant === "panel"
        ? `<button class="pe-icon-btn" type="button" data-pe-close title="${escapeHtml(t("providers.close"))}" aria-label="${escapeHtml(t("providers.close"))}">${CLOSE}</button>`
        : ""
    }
  </div>
  <div class="pe-body">
    <div class="pe-identity">
      <button class="pe-icon-tile" type="button" data-pe-icon-button title="${escapeHtml(t("providers.chooseIcon"))}" aria-label="${escapeHtml(t("providers.chooseIcon"))}">${providerIconSvg(draft.icon)}</button>
      <div class="pe-identity-fields">
        <label class="pe-field">
          <span class="pe-label">${escapeHtml(t("providers.name"))}</span>
          <input class="pe-input" data-pe-name spellcheck="false" placeholder="${escapeHtml(t("providers.namePlaceholder"))}" value="${escapeHtml(draft.name)}" />
        </label>
        <label class="pe-field">
          <span class="pe-label">${escapeHtml(t("providers.id"))}</span>
          <input class="pe-input mono" data-pe-id spellcheck="false" ${draft.mode === "edit" ? "readonly" : ""} value="${escapeHtml(draft.id)}" title="${escapeHtml(t("providers.idHint"))}" />
        </label>
      </div>
    </div>
    <div class="pe-field">
      <span class="pe-label">${escapeHtml(t("providers.protocol"))}</span>
      <div class="pe-protocols">
        ${PROTOCOLS.map(
          (protocol) => `<button class="pe-protocol${protocol.id === draft.api ? " on" : ""}" type="button" data-pe-api="${protocol.id}" aria-pressed="${protocol.id === draft.api}">
            <span class="pe-protocol-icon">${PROTOCOL_ICONS[protocol.id]}</span>
            <span class="pe-protocol-text"><strong>${escapeHtml(protocol.label)}</strong><small>${escapeHtml(protocolHint(protocol.id).split(".")[0])}</small></span>
          </button>`,
        ).join("")}
      </div>
      <span class="pe-hint" data-pe-protocol-hint>${escapeHtml(protocolHint(draft.api))}</span>
    </div>
    <label class="pe-field">
      <span class="pe-label">${escapeHtml(t("providers.baseUrl"))}</span>
      <input class="pe-input mono" data-pe-baseurl spellcheck="false" placeholder="${escapeHtml(t("providers.baseUrlPlaceholder"))}" value="${escapeHtml(draft.baseUrl)}" />
    </label>
    <label class="pe-field">
      <span class="pe-label">${escapeHtml(t("providers.apiKey"))}${
        preset?.keyUrl
          ? ` <a class="pe-key-link" href="${escapeHtml(preset.keyUrl)}" target="_blank" rel="noreferrer">${escapeHtml(t("providers.getKey"))}</a>`
          : ""
      }</span>
      <div class="pe-key-row">
        <input class="pe-input mono" data-pe-apikey type="password" spellcheck="false" autocomplete="off" placeholder="${escapeHtml(draft.storedApiKey ? t("settings.provider.keepKey") : t("providers.apiKeyPlaceholder"))}" value="${escapeHtml(draft.apiKey)}" />
        <button class="pe-icon-btn" type="button" data-pe-reveal title="${escapeHtml(t("providers.showKey"))}" aria-label="${escapeHtml(t("providers.showKey"))}">${EYE}</button>
      </div>
    </label>
    <div class="pe-field">
      <div class="pe-models-head">
        <span class="pe-label">${escapeHtml(t("providers.modelsLabel"))}</span>
        <span class="pe-status" data-pe-status>${escapeHtml(t("providers.modelsCount", { count: draft.models.length }))}</span>
        <button class="pe-icon-btn" type="button" data-pe-fetch title="${escapeHtml(t("providers.fetchModels"))}" aria-label="${escapeHtml(t("providers.fetchModels"))}">${REFRESH}</button>
        <button class="pe-icon-btn" type="button" data-pe-clear title="${escapeHtml(t("providers.clearModels"))}" aria-label="${escapeHtml(t("providers.clearModels"))}">${CLOSE}</button>
      </div>
      <div class="pe-chipbox" data-pe-chipbox>
        <div class="pe-chip-list" data-pe-chips></div>
        <input class="pe-chip-input" data-pe-model-input spellcheck="false" autocomplete="off" placeholder="${escapeHtml(t("providers.modelInputPlaceholder"))}" />
      </div>
      <div class="pe-suggest" data-pe-suggest hidden>
        <div class="pe-suggest-head"><span data-pe-suggest-count></span><button class="pe-addall" type="button" data-pe-addall>${escapeHtml(t("providers.addAll"))}</button></div>
        <div class="pe-suggest-list" data-pe-suggest-list></div>
      </div>
      <div class="pe-source" data-pe-source hidden>
        <span class="pe-source-badge" data-pe-source-badge></span>
        <span class="pe-source-text" data-pe-source-text></span>
        <button class="pe-link" type="button" data-pe-reset>${escapeHtml(t("providers.resetToPreset"))}</button>
      </div>
      <span class="pe-hint" data-pe-hint>${escapeHtml(t("providers.modelsAutoHint"))}</span>
    </div>
    <div class="pe-tokens">
      <div class="pe-models-head">
        <span class="pe-label">${escapeHtml(t("providers.defaults"))}</span>
        <span class="pe-status">${escapeHtml(t("providers.tokenUnitHint"))}</span>
      </div>
      <div class="pe-advanced-body">
        <div class="pe-field">
          <span class="pe-sublabel">${escapeHtml(t("providers.contextWindow"))}</span>
          <input class="pe-input mono" data-pe-context type="text" inputmode="numeric" spellcheck="false" placeholder="${escapeHtml(t("providers.tokenPlaceholder"))}" value="${formatTokenCount(draft.contextWindow)}" />
          <div class="pe-tokens-row">${presetChips("context", CONTEXT_PRESETS)}</div>
          <span class="pe-hint">${escapeHtml(t("providers.contextWindowHint"))}</span>
        </div>
        <div class="pe-field">
          <span class="pe-sublabel">${escapeHtml(t("providers.maxTokens"))}</span>
          <input class="pe-input mono" data-pe-maxtokens type="text" inputmode="numeric" spellcheck="false" placeholder="${escapeHtml(t("providers.tokenPlaceholder"))}" value="${formatTokenCount(draft.maxTokens)}" />
          <div class="pe-tokens-row">${presetChips("output", OUTPUT_PRESETS)}</div>
          <span class="pe-hint">${escapeHtml(t("providers.maxTokensHint"))}</span>
        </div>
      </div>
    </div>
    <details class="pe-advanced pe-permodel">
      <summary>${escapeHtml(t("providers.perModelLimits"))}<span class="pe-count" data-pe-limits-count></span></summary>
      <div class="pe-limits" data-pe-limits>${renderLimitRows(draft.models, t)}</div>
      <span class="pe-hint">${escapeHtml(t("providers.perModelHint"))}</span>
    </details>
    <div class="pe-error" data-pe-error>${escapeHtml(error)}</div>
  </div>
  <div class="pe-foot">
    <button class="pe-btn" type="button" data-pe-cancel>${escapeHtml(t("providers.cancel"))}</button>
    <button class="pe-btn primary" type="button" data-pe-save ${saving ? "disabled" : ""}>${escapeHtml(saving ? t("providers.saving") : t("providers.save"))}</button>
  </div>
  <div class="pe-icon-picker" data-pe-icon-picker hidden>
    <div class="pe-icon-search">${SEARCH}<input data-pe-icon-search placeholder="${escapeHtml(t("providers.searchIcons"))}" autocomplete="off" spellcheck="false" /></div>
    <div class="pe-icon-grid" data-pe-icon-grid>
      ${[...GENERIC_PROVIDER_ICONS, ...PROVIDER_BRANDS].map(
        (icon) => {
          const label = icon.id === "generic" ? t("providers.genericIcon") : icon.label;
          return `<button class="pe-icon-option${icon.id === draft.icon ? " on" : ""}" type="button" data-pe-icon="${icon.id}" data-pe-search="${escapeHtml(`${label} ${icon.aliases.join(" ")}`.toLowerCase())}" title="${escapeHtml(label)}">
          ${providerIconSvg(icon.id)}<span>${escapeHtml(label)}</span>
        </button>`;
        }
      ).join("")}
    </div>
  </div>
</form>`;
}

const isHttpUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const isLocalUrl = (value) => {
  try {
    const url = new URL(value);
    return ["localhost", "127.0.0.1", "::1", "0.0.0.0"].includes(url.hostname);
  } catch {
    return false;
  }
};

/**
 * Reads the model list entry a provider returned.
 *
 * `/models` is not one format. The OpenAI shape is `{ id }`, but gateways in front
 * of it publish more, and they do not agree on the names:
 *
 *   modalities.input / input        what it can take (text, image, video)
 *   reasoning / capabilities.reasoning
 *   context_length / context_window / contextWindow
 *   max_output_tokens / maxTokens
 *   display_name / name
 *
 * This used to read only the second-named keys, so a gateway that published
 * everything under the first set — images, reasoning, context, price — arrived as a
 * bare id and every capability had to be guessed from the string. Honouring both
 * spellings is the difference between "the endpoint knows" and "we asked and threw
 * it away".
 */
const firstDefined = (...values) => values.find((value) => value !== undefined && value !== null);

/** Input modalities, under either spelling, normalized to the app's `input` array. */
const readInput = (raw) => {
  const declared = firstDefined(raw.input, raw.modalities?.input);
  if (Array.isArray(declared) && declared.length) return ["text", ...declared.filter((m) => m !== "text")];
  return undefined;
};

const mergeModel = (raw, draft) => {
  const inferred = inferModelCapabilities(raw.id);
  const input = readInput(raw);
  const reasoning = firstDefined(raw.reasoning, raw.capabilities?.reasoning);
  return {
    id: raw.id,
    name: firstDefined(raw.display_name, raw.name, raw.id),
    input: input ?? inferred.input,
    reasoning: typeof reasoning === "boolean" ? reasoning : inferred.reasoning,
    contextWindow: firstDefined(raw.context_length, raw.context_window, raw.contextWindow, draft.contextWindow),
    maxTokens: firstDefined(raw.max_output_tokens, raw.maxTokens, draft.maxTokens),
  };
};

/**
 * Binds a provider form. The controller owns chip state, icon picker state and
 * the debounced model probe; the host only saves/cancels when asked.
 */
export function bindProviderForm(
  form,
  { draft, t, variant = "inline", probe, onSave, onCancel, onClose, onPreset },
) {
  const $ = (selector) => form.querySelector(selector);

  // The picker replaces the form on first open, so it has its own tiny binding:
  // choosing a preset hands a filled-in draft back to the host and re-renders.
  const presetButton = form.querySelector("[data-pe-preset]");
  if (presetButton || form.querySelector("[data-pe-presets]")) {
    form.querySelector("[data-pe-presets]")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-pe-preset]");
      if (!button || button.disabled) return;
      onPreset?.(button.dataset.pePreset ?? "");
    });
    form.querySelector("[data-pe-cancel]")?.addEventListener("click", () => onCancel?.());
    form.querySelector("[data-pe-close]")?.addEventListener("click", () => onClose?.());
    // Same shape as the full form's controller: the host calls .destroy().
    return { read: () => draft, setError() {}, setSaving() {}, destroy() {} };
  }

  const chips = $("[data-pe-chips]");
  const input = $("[data-pe-model-input]");
  const suggest = $("[data-pe-suggest]");
  const status = $("[data-pe-status]");
  const error = $("[data-pe-error]");
  const iconPicker = $("[data-pe-icon-picker]");
  const iconSearch = $("[data-pe-icon-search]");
  const limits = $("[data-pe-limits]");
  const saveButton = $("[data-pe-save]");
  let suggestions = [];
  let timer;
  let probeSeq = 0;
  let saving = false;

  const setStatus = (text, state) => {
    status.textContent = text;
    status.className = `pe-status${state ? ` ${state}` : ""}`;
  };

  const modelCount = () => t("providers.modelsCount", { count: draft.models.length });

  const renderLimits = () => {
    if (!limits) return;
    limits.innerHTML = renderLimitRows(draft.models, t);
    $("[data-pe-limits-count]").textContent = draft.models.length
      ? String(draft.models.length)
      : "";
  };

  /**
   * Where the current list came from, and how to get the preset's back.
   *
   * Three sources feed this list and the refresh button only makes sense for one
   * of them, so saying which is showing is the whole point of the row. "Reset"
   * exists because a cleared list used to be a dead end when the endpoint would
   * not answer: you could delete the preset's models and had no way back to them.
   */
  const renderSource = () => {
    const box = $("[data-pe-source]");
    const badge = $("[data-pe-source-badge]");
    const text = $("[data-pe-source-text]");
    const reset = $("[data-pe-reset]");
    if (!box) return;

    // Only a form opened from a preset has something to explain and somewhere to
    // go back to; a hand-made provider has neither.
    const presetName = draft.presetName;
    const hint = $("[data-pe-hint]");
    if (!presetName) {
      box.hidden = true;
      if (hint) hint.hidden = false;
      return;
    }
    box.hidden = false;
    // The source line already says how to refresh, so the generic hint under it
    // would be the same sentence twice with different words.
    if (hint) hint.hidden = true;

    const source = draft.modelSource ?? "manual";
    // No preset name in the badge: the name is already the 名称 field two rows
    // up, and repeating it took 129px of a 177px line, truncating the sentence
    // that actually explains the source.
    badge.textContent = t(`providers.source.${source}`);
    badge.className = `pe-source-badge is-${source}`;
    text.textContent = t(`providers.sourceHint.${source}`);
    // On the preset already — resetting would do nothing.
    reset.hidden = source === "preset";
  };

  const renderChips = () => {
    chips.innerHTML = draft.models.length
      ? draft.models
          .map((model) => {
            const vision = model.input?.includes("image");
            const window = formatTokenCount(model.contextWindow);
            return `<span class="pe-chip" data-chip="${escapeHtml(model.id)}">
              <span class="pe-chip-id" title="${escapeHtml(model.id)}">${escapeHtml(model.id)}</span>
              ${window ? `<span class="pe-chip-limit" title="${escapeHtml(t("providers.contextWindow"))}">${window}</span>` : ""}
              ${vision ? `<span class="pe-mark" title="${escapeHtml(t("providers.vision"))}" aria-label="${escapeHtml(t("providers.vision"))}">${IMAGE}</span>` : ""}
              ${model.reasoning ? `<span class="pe-mark" title="${escapeHtml(t("providers.reasoning"))}" aria-label="${escapeHtml(t("providers.reasoning"))}">${BRAIN}</span>` : ""}
              <button class="pe-chip-x" type="button" data-remove title="${escapeHtml(t("providers.removeModel", { id: model.id }))}" aria-label="${escapeHtml(t("providers.removeModel", { id: model.id }))}">${CLOSE}</button>
            </span>`;
          })
          .join("")
      : `<span class="pe-empty">${escapeHtml(t("providers.modelsEmpty"))}</span>`;
    renderLimits();
    renderSource();
    if (!saving) setStatus(modelCount());
  };

  const renderSuggestions = () => {
    suggest.hidden = suggestions.length === 0;
    if (!saving) {
      setStatus(
        suggestions.length
          ? t("providers.available", { count: suggestions.length })
          : modelCount(),
      );
    }
    if (!suggestions.length) {
      $("[data-pe-suggest-list]").replaceChildren();
      return;
    }
    $("[data-pe-suggest-count]").textContent = t("providers.available", {
      count: suggestions.length,
    });
    $("[data-pe-suggest-list]").innerHTML = suggestions
      .map((model) => {
        const inferred = mergeModel(model, draft);
        return `<button class="pe-suggest-chip" type="button" data-suggest="${escapeHtml(model.id)}">
          <span>${escapeHtml(model.id)}</span>
          ${inferred.input?.includes("image") ? IMAGE : ""}
          ${inferred.reasoning ? BRAIN : ""}
        </button>`;
      })
      .join("");
  };

  const addModel = (id, metadata) => {
    const modelId = String(id ?? "").trim();
    if (!modelId || draft.models.some((model) => model.id === modelId)) return false;
    draft.models.push(mergeModel({ ...metadata, id: modelId }, draft));
    suggestions = suggestions.filter((model) => model.id !== modelId);
    return true;
  };

  const addModels = (value) => {
    const ids = String(value ?? "")
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    let changed = false;
    for (const id of ids) changed = addModel(id) || changed;
    if (changed) {
      renderChips();
      renderSuggestions();
    }
    input.value = "";
  };

  const readTokenField = (selector) => {
    const field = $(selector);
    const raw = field.value.trim();
    const tokens = parseTokenCount(raw);
    const invalid = Boolean(raw) && tokens === undefined;
    field.setAttribute("aria-invalid", String(invalid));
    if (invalid) draft.invalidTokens = true;
    return tokens;
  };

  const read = () => {
    draft.invalidTokens = false;
    draft.name = $("[data-pe-name]").value;
    draft.id = $("[data-pe-id]").value;
    draft.baseUrl = $("[data-pe-baseurl]").value;
    draft.apiKey = $("[data-pe-apikey]").value;
    draft.contextWindow = readTokenField("[data-pe-context]");
    draft.maxTokens = readTokenField("[data-pe-maxtokens]");
    for (const field of limits?.querySelectorAll("[data-limit]") ?? []) {
      const model = draft.models.find((entry) => entry.id === field.dataset.model);
      if (!model) continue;
      const raw = field.value.trim();
      const tokens = parseTokenCount(raw);
      const invalid = Boolean(raw) && tokens === undefined;
      field.setAttribute("aria-invalid", String(invalid));
      if (invalid) {
        draft.invalidTokens = true;
        continue;
      }
      if (field.dataset.limit === "context") model.contextWindow = tokens;
      else model.maxTokens = tokens;
    }
    if (input.value.trim()) addModels(input.value);
    return draft;
  };

  const endpoint = () => ({
    id: draft.id || slugify(draft.name || "provider"),
    name: draft.name || "Provider",
    api: draft.api,
    baseUrl: draft.baseUrl.trim().replace(/\/+$/, ""),
    apiKey: draft.apiKey.trim() || draft.storedApiKey,
  });

  /**
   * Applies a /models answer to the form.
   *
   * Two cases, and the difference matters:
   *
   * - The form had no models, or only a preset's placeholder list: the answer
   *   becomes the model list. A preset is a starting guess about what a service
   *   offers, not something the user chose; keeping it meant a local gateway
   *   permanently showed the five entries this app was built with.
   * - The user built a list by hand: the answer only becomes suggestions. Their
   *   selection survives a probe.
   */
  const applyProbe = (data, auto) => {
    const list = Array.isArray(data?.details) && data.details.length
      ? data.details
      : (data?.models ?? []).map((id) => ({ id }));
    /*
     * Merge against the preset's own entries as well as the /models answer.
     *
     * A gateway lists ids and nothing else, so `mergeModel` had to guess every
     * capability from the id string — and `qwen-token-plan/glm-5.3` matches no
     * pattern, so five models that can all see images and think were saved as
     * text-only and non-reasoning. The preset knows; it is the one place a model's
     * capabilities were written down by hand. Adopting the probe must not throw
     * that away.
     */
    const presetModels = new Map((draft.presetModels ?? []).map((model) => [model.id, model]));
    const details = list.map((model) =>
      mergeModel({ ...(presetModels.get(model.id) ?? {}), ...model }, draft),
    );
    const adopting = auto && details.length > 0 && (draft.models.length === 0 || draft.modelsFromPreset);

    if (adopting) {
      draft.models = [];
      draft.modelsFromPreset = false;
      draft.modelSource = "endpoint";
      // Only take them all when the list is short enough to read as chips; a
      // hundred chips is worse than a suggestion list.
      if (details.length <= 8) {
        for (const model of details) addModel(model.id, model);
        suggestions = [];
        renderChips();
        renderSuggestions();
        setStatus(modelCount());
        return;
      }
      renderChips();
    }

    suggestions = details.filter((model) => !draft.models.some((entry) => entry.id === model.id));
    renderSuggestions();
    setStatus(
      details.length
        ? t("providers.available", { count: details.length })
        : t("providers.modelsFetchEmpty"),
    );
  };

  const runProbe = async ({ auto = false } = {}) => {
    const target = endpoint();
    if (!isHttpUrl(target.baseUrl)) {
      if (!auto) setStatus(t("providers.modelsFetchFailed"), "error");
      return;
    }
    if (!target.apiKey && !isLocalUrl(target.baseUrl)) {
      if (!auto) setStatus(t("providers.modelsNeedKey"), "error");
      return;
    }
    const seq = ++probeSeq;
    setStatus(t("providers.modelsFetching"), "loading");
    let data;
    try {
      const result = await probe(JSON.stringify({ provider: target }));
      data = result?.data ?? result;
    } catch (cause) {
      if (seq === probeSeq) setStatus(t("providers.modelsFetchFailed"), "error");
      return;
    }
    if (seq !== probeSeq) return;
    if (!data?.ok) {
      setStatus(t("providers.modelsFetchFailed"), "error");
      return;
    }
    applyProbe(data, auto);
  };

  const scheduleProbe = () => {
    clearTimeout(timer);
    // A preset's model list is a fallback, not a decision the user made.
    // Returning early whenever models were present meant a local gateway was
    // never asked for its real list: magpie ships five hardcoded entries, so the
    // provider permanently showed whatever the app was built with. Probing over
    // a preset list is safe — applyProbe replaces it, and a gateway that is down
    // leaves the fallback in place.
    if (draft.models.length > 0 && !draft.modelsFromPreset) return;
    timer = setTimeout(() => void runProbe({ auto: true }), 800);
  };

  const refreshAutoIcon = () => {
    if (draft.iconTouched) return;
    draft.icon = defaultProviderIcon(draft.name, draft.api, draft.baseUrl, draft.id);
    $("[data-pe-icon-button]").innerHTML = providerIconSvg(draft.icon);
    form.querySelectorAll("[data-pe-icon]").forEach((button) => {
      button.classList.toggle("on", button.dataset.peIcon === draft.icon);
    });
  };

  const selectProtocol = (api) => {
    draft.api = api;
    form.querySelectorAll("[data-pe-api]").forEach((button) => {
      const on = button.dataset.peApi === api;
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
    });
    $("[data-pe-protocol-hint]").textContent = protocolHint(api);
    refreshAutoIcon();
    scheduleProbe();
  };

  const toggleIconPicker = (open) => {
    iconPicker.hidden = open === undefined ? !iconPicker.hidden : !open;
    if (!iconPicker.hidden) {
      iconSearch.value = "";
      form.querySelectorAll("[data-pe-icon]").forEach((button) => {
        button.hidden = false;
      });
      iconSearch.focus();
    }
  };

  const onDocumentClick = (event) => {
    if (iconPicker.hidden) return;
    if (form.contains(event.target)) return;
    toggleIconPicker(false);
  };

  const onEscape = (event) => {
    if (event.key !== "Escape" || event.isComposing || !form.isConnected) return;
    event.preventDefault();
    event.stopPropagation();
    if (!iconPicker.hidden) {
      toggleIconPicker(false);
      return;
    }
    read();
    onCancel?.(draft);
  };

  const wire = () => {
    const name = $("[data-pe-name]");
    const id = $("[data-pe-id]");
    const idTouched = draft.mode === "edit";
    name.addEventListener("input", () => {
      if (!idTouched) {
        id.value = slugify(name.value);
        draft.id = id.value;
      }
      draft.name = name.value;
      refreshAutoIcon();
    });
    id.addEventListener("input", () => {
      if (!idTouched) id.dataset.touched = "true";
      draft.id = id.value;
    });
    for (const field of [name, id]) {
      field.addEventListener("input", () => {
        draft.name = name.value;
        draft.id = id.value;
      });
    }
    $("[data-pe-baseurl]").addEventListener("input", () => {
      draft.baseUrl = $("[data-pe-baseurl]").value;
      refreshAutoIcon();
      scheduleProbe();
    });
    $("[data-pe-apikey]").addEventListener("input", () => {
      draft.apiKey = $("[data-pe-apikey]").value;
      scheduleProbe();
    });
    for (const [selector, key] of [
      ["[data-pe-context]", "contextWindow"],
      ["[data-pe-maxtokens]", "maxTokens"],
    ]) {
      const field = $(selector);
      field.addEventListener("input", () => {
        const raw = field.value.trim();
        const tokens = parseTokenCount(raw);
        const invalid = Boolean(raw) && tokens === undefined;
        field.setAttribute("aria-invalid", String(invalid));
        if (!invalid) draft[key] = tokens;
      });
    }
    form.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-token]");
      if (!chip) return;
      const kind = chip.dataset.token;
      const value = Number(chip.dataset.tokenValue);
      const field = kind === "context" ? $("[data-pe-context]") : $("[data-pe-maxtokens]");
      field.value = formatTokenCount(value);
      field.setAttribute("aria-invalid", "false");
      if (kind === "context") draft.contextWindow = value;
      else draft.maxTokens = value;
    });
    limits?.addEventListener("input", (event) => {
      const field = event.target.closest("[data-limit]");
      if (!field) return;
      const model = draft.models.find((entry) => entry.id === field.dataset.model);
      if (!model) return;
      const raw = field.value.trim();
      const tokens = parseTokenCount(raw);
      const invalid = Boolean(raw) && tokens === undefined;
      field.setAttribute("aria-invalid", String(invalid));
      if (invalid) return;
      if (field.dataset.limit === "context") model.contextWindow = tokens;
      else model.maxTokens = tokens;
    });
    $("[data-pe-reveal]").addEventListener("click", () => {
      const key = $("[data-pe-apikey]");
      const show = key.type === "password";
      key.type = show ? "text" : "password";
      const button = $("[data-pe-reveal]");
      button.title = show ? t("providers.hideKey") : t("providers.showKey");
      button.setAttribute("aria-label", button.title);
    });
    for (const button of form.querySelectorAll("[data-pe-api]")) {
      button.addEventListener("click", () => selectProtocol(button.dataset.peApi));
    }
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === ",") {
        event.preventDefault();
        addModels(input.value);
      } else if (event.key === "Backspace" && !input.value && draft.models.length) {
        draft.models.pop();
        renderChips();
      }
    });
    input.addEventListener("paste", (event) => {
      const text = event.clipboardData?.getData("text");
      if (text && /[\n,]/.test(text)) {
        event.preventDefault();
        addModels(text);
      }
    });
    chips.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      const chip = event.target.closest("[data-chip]");
      if (!button || !chip) return;
      const model = draft.models.find((entry) => entry.id === chip.dataset.chip);
      if (!model) return;
      if (button.dataset.remove !== undefined) {
        draft.models = draft.models.filter((entry) => entry.id !== model.id);
        // Editing by hand ends the "these are just the preset defaults" state:
        // a later probe must not wipe a choice the user made.
        draft.modelsFromPreset = false;
        draft.modelSource = "manual";
        renderChips();
        return;
      }
    });
    suggest.addEventListener("click", (event) => {
      const button = event.target.closest("[data-suggest]");
      if (!button) return;
      const model = suggestions.find((entry) => entry.id === button.dataset.suggest);
      if (model && addModel(model.id, model)) {
        renderChips();
        renderSuggestions();
      }
    });
    $("[data-pe-addall]").addEventListener("click", () => {
      for (const model of [...suggestions]) addModel(model.id, model);
      renderChips();
      renderSuggestions();
    });
    $("[data-pe-fetch]").addEventListener("click", () => void runProbe({ auto: false }));
    // A preset's list goes stale when the provider retires a model, and there was
    // no way to drop the whole thing — only removing chips one at a time. This
    // also clears the preset flag, so the next probe adopts the live list
    // wholesale instead of merging into the old one.
    $("[data-pe-clear]").addEventListener("click", () => {
      if (draft.models.length === 0) return;
      draft.models = [];
      draft.modelsFromPreset = false;
      draft.modelSource = "manual";
      suggestions = [];
      renderChips();
      renderSuggestions();
      setStatus(modelCount());
    });
    /**
     * Put back the list the preset was built with.
     *
     * Clear-then-probe leaves a hole when the endpoint will not answer: the list
     * is empty, the probe fails, and the preset's own models are gone with no way
     * to get them back. `presetModels` is carried in the draft for exactly this.
     */
    $("[data-pe-reset]")?.addEventListener("click", () => {
      const original = draft.presetModels ?? [];
      if (original.length === 0) return;
      draft.models = original.map((model) => ({ ...model }));
      draft.modelsFromPreset = true;
      draft.modelSource = "preset";
      suggestions = [];
      renderChips();
      renderSuggestions();
      setStatus(modelCount());
      api.ui.toast(t("providers.modelsResetDone"), "success");
    });
    $("[data-pe-icon-button]").addEventListener("click", () => toggleIconPicker());
    iconSearch.addEventListener("input", () => {
      const needle = iconSearch.value.trim().toLowerCase();
      for (const button of form.querySelectorAll("[data-pe-icon]")) {
        button.hidden = needle.length > 0 && !button.dataset.peSearch.includes(needle);
      }
    });
    form.querySelectorAll("[data-pe-icon]").forEach((button) => {
      button.addEventListener("click", () => {
        draft.icon = button.dataset.peIcon;
        draft.iconTouched = true;
        $("[data-pe-icon-button]").innerHTML = providerIconSvg(draft.icon);
        form.querySelectorAll("[data-pe-icon]").forEach((entry) => {
          entry.classList.toggle("on", entry.dataset.peIcon === draft.icon);
        });
        toggleIconPicker(false);
      });
    });
    $("[data-pe-cancel]").addEventListener("click", () => {
      read();
      onCancel?.(draft);
    });
    $("[data-pe-close]")?.addEventListener("click", () => {
      read();
      onClose?.(draft);
    });
    $("[data-pe-save]").addEventListener("click", () => {
      const next = read();
      if (next.invalidTokens) {
        setError(t("providers.errorTokens"));
        return;
      }
      onSave?.(draft);
    });
    // The editor is a side panel: Escape must close it even when focus sits on
    // the backdrop or another control, not only inside the form.
    document.addEventListener("keydown", onEscape, true);
    document.addEventListener("mousedown", onDocumentClick);
    renderChips();
    renderSuggestions();
    // Probe on open, not only when a field changes.
    //
    // Choosing a preset rebuilds the form with the URL and key already filled in,
    // so nothing ever fires an `input` event and the endpoint was never asked for
    // its models. That was invisible while every preset shipped its own list; with
    // a preset that deliberately ships none, opening it showed an empty form and
    // no explanation. `scheduleProbe` still decides whether to run.
    scheduleProbe();
  };

  wire();

  return {
    read,
    setError(message) {
      error.textContent = message ?? "";
    },
    setSaving(value) {
      saving = value;
      saveButton.disabled = value;
      saveButton.textContent = value ? t("providers.saving") : t("providers.save");
      if (!value) setStatus(modelCount());
    },
    destroy() {
      clearTimeout(timer);
      document.removeEventListener("keydown", onEscape, true);
      document.removeEventListener("mousedown", onDocumentClick);
    },
  };
}
