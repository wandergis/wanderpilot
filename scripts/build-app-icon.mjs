// App icon: a scalloped sticker badge holding a prompt caret, on a soft-field squircle.
// Geometry is the artwork, so this script is the single source of truth for build/icon.*
// Design rationale and the rejected directions live in docs/icon.md.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "build");
const ICONSET = join(OUT, "icon.iconset");

const SIZE = 1024;
const CORNER = 230;
// macOS icon grid: the visible tile is 824px inset 100px in a 1024 canvas, corner radius 185.
// Drawing edge-to-edge makes the icon look larger than its neighbours in the Dock.
const GRID = { inset: 100, scale: 824 / 1024 };

const THEMES = {
  light: { field: "#F6F4F1", glow: "#FFFFFF", badge: "#23503B", glyph: "#F7F7F4", shade: "#0B1A13" },
  dark: { field: "#151F1A", glow: "#3B5245", badge: "#EDF1EC", glyph: "#1B3B2C", shade: "#000000" },
};

// No outer keyline: a border does not survive size changes, so the field runs to the squircle edge
// and the content carries the identity instead.
const BADGE = { cx: 512, cy: 512, base: 360, lobes: 6, amplitude: 22, stroke: 26 };
const CARET = "M644 512 L478 360 M644 512 L478 664";

function squircle(corner = CORNER) {
  const r = corner;
  const s = SIZE;
  return `M ${r} 0 L ${s - r} 0 A ${r} ${r} 0 0 1 ${s} ${r} L ${s} ${s - r} A ${r} ${r} 0 0 1 ${s - r} ${s} L ${r} ${s} A ${r} ${r} 0 0 1 0 ${s - r} L 0 ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
}

/** Even scalloped silhouette: every lobe identical, so it reads as a sticker rather than a cloud. */
function scallop({ cx, cy, base, lobes, amplitude }) {
  const steps = lobes * 24;
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const radius = base + amplitude * Math.cos(lobes * angle);
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return `${points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join("")}Z`;
}

function art(theme) {
  return `<defs>
    <radialGradient id="glow" cx="0.42" cy="0.34" r="0.75">
      <stop offset="0" stop-color="${theme.glow}" stop-opacity="0.5"/>
      <stop offset="1" stop-color="${theme.glow}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="tile"><path d="${squircle()}"/></clipPath>
    <filter id="lift" x="-25%" y="-25%" width="150%" height="150%">
      <feDropShadow dx="0" dy="14" stdDeviation="20" flood-color="${theme.shade}" flood-opacity="0.22"/>
    </filter>
  </defs>
  <path d="${squircle()}" fill="${theme.field}"/>
  <g clip-path="url(#tile)"><rect width="${SIZE}" height="${SIZE}" fill="url(#glow)"/></g>
  <g filter="url(#lift)">
    <path d="${scallop(BADGE)}" fill="${theme.badge}" stroke="${theme.field}" stroke-width="${BADGE.stroke}" stroke-linejoin="round"/>
  </g>
  <path d="${CARET}" fill="none" stroke="${theme.glyph}" stroke-width="112" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function svg(theme) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <g transform="translate(${GRID.inset} ${GRID.inset}) scale(${GRID.scale})">${art(theme)}</g>
</svg>`;
}

function raster(source, size, out) {
  execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-o", out, join(OUT, source)]);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "icon.svg"), svg(THEMES.light));
writeFileSync(join(OUT, "icon-dark.svg"), svg(THEMES.dark));
// Development Dock icon is the same artwork: app.dock.setIcon skips the OS icon pipeline, so it
// needs the shaped file rather than a flattened square.
writeFileSync(join(OUT, "icon-mac.svg"), svg(THEMES.light));

raster("icon.svg", 1024, join(OUT, "icon.png"));
raster("icon-dark.svg", 1024, join(OUT, "icon-dark.png"));
raster("icon-mac.svg", 1024, join(OUT, "icon-mac.png"));

rmSync(ICONSET, { recursive: true, force: true });
mkdirSync(ICONSET, { recursive: true });
const SET = [
  [16, "icon_16x16.png"], [32, "icon_16x16@2x.png"], [32, "icon_32x32.png"],
  [64, "icon_32x32@2x.png"], [128, "icon_128x128.png"], [256, "icon_128x128@2x.png"],
  [256, "icon_256x256.png"], [512, "icon_256x256@2x.png"], [512, "icon_512x512.png"],
  [1024, "icon_512x512@2x.png"],
];
for (const [size, name] of SET) raster("icon-mac.svg", size, join(ICONSET, name));
execFileSync("iconutil", ["-c", "icns", ICONSET, "-o", join(OUT, "icon.icns")]);

console.log("icon: icon.svg, icon.png, icon-mac.png, icon-dark.png, iconset x10, icon.icns");
