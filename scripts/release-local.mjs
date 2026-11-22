/**
 * Builds both macOS architectures and prepares them for a GitHub release.
 *
 * Release artifacts are produced on this machine rather than in CI: the
 * repository is private, macOS runners bill at 10x the Linux rate, and the
 * artifacts are large enough that uploading them from a workstation is cheaper
 * than re-running the whole pipeline in Actions.
 *
 *   node scripts/release-local.mjs            # build + verify + checksums
 *   node scripts/release-local.mjs --upload   # ...then create the release
 *
 * Each architecture is built separately because the bundled runtime tools
 * (rg / fd / node / git / duckdb) are downloaded per target architecture, and
 * electron-builder has to fetch the matching Electron. Building both in one
 * pass would mix them.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const releaseDir = resolve(root, "release");
const argv = process.argv.slice(2);
const known = new Set(["--upload", "--prerelease"]);
const unknownFlag = argv.find((a) => !known.has(a));
if (unknownFlag) {
  console.error(`unknown flag: ${unknownFlag}`);
  console.error("usage: node scripts/release-local.mjs [--upload] [--prerelease]");
  process.exit(1);
}
const upload = argv.includes("--upload");
// A pre-release keeps "Latest release" on the previous version, so an early
// build does not become what every visitor is pointed at.
const prerelease = argv.includes("--prerelease");

const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const version = pkg.version;
const tag = `v${version}`;

const ARCHES = [
  { arch: "arm64", appDir: "mac-arm64", runsOn: "Apple Silicon (M1 and later)" },
  { arch: "x64", appDir: "mac", runsOn: "Intel Macs" },
];

/** Reads the real architecture out of the packaged binary, not the request. */
function binaryArch(appDir) {
  const binary = resolve(appDir, "WanderPilot.app", "Contents", "MacOS", "WanderPilot");
  try {
    const info = execFileSync("lipo", ["-info", binary], { encoding: "utf8" });
    return /arm64/.test(info) ? "arm64" : "x64";
  } catch {
    return undefined;
  }
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function humanSize(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(0)}M`;
}

console.log(`WanderPilot ${version} → ${tag}\n`);

const built = [];
for (const { arch, appDir, runsOn } of ARCHES) {
  console.log(`── ${arch} ──────────────────────────────────────────`);
  const started = Date.now();
  try {
    execFileSync("pnpm", ["dist"], {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, WANDERPILOT_ARCH: arch },
    });
  } catch {
    console.error(`\nbuild failed for ${arch}`);
    process.exit(1);
  }

  // `dist.mjs` already asserts this and exits non-zero on a mismatch, but the
  // check is cheap and this is the last gate before an artifact goes public.
  const actual = binaryArch(resolve(releaseDir, appDir));
  if (actual !== arch) {
    console.error(`\nexpected ${arch}, the bundle is ${actual ?? "unreadable"}`);
    process.exit(1);
  }

  // Take the filename electron-builder produced rather than reconstructing it:
  // x64 has no arch suffix (`-0.1.0.dmg`), arm64 does (`-0.1.0-arm64.dmg`), and
  // an artifactName override in package.json would change both.
  const dmg = readdirSync(releaseDir)
    .filter((f) => f.endsWith(".dmg") && (arch === "x64" ? !f.includes("-arm64") : f.includes(`-${arch}`)))
    .map((f) => resolve(releaseDir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  if (!dmg) {
    console.error(`\nno .dmg for ${arch} in release/`);
    process.exit(1);
  }
  const name = dmg.slice(dmg.lastIndexOf("/") + 1);
  const size = statSync(dmg).size;
  console.log(`\n${arch} ok — ${name} (${humanSize(size)}, runs on ${runsOn}, ${((Date.now() - started) / 60000).toFixed(1)} min)\n`);
  built.push({ arch, dmg, name, runsOn });
}

// Checksums so a download can be verified after the fact. GitHub shows them
// next to the assets but does not compute them.
const lines = built.map(({ dmg, name }) => `${sha256(dmg)}  ${name}`);
const sumsFile = resolve(releaseDir, "SHA256SUMS.txt");
writeFileSync(sumsFile, `${lines.join("\n")}\n`);

console.log("── artifacts ───────────────────────────────────────");
for (const { dmg, name } of built) {
  console.log(`  ${name}  ${humanSize(statSync(dmg).size)}  ${sha256(dmg).slice(0, 16)}…`);
}
console.log(`  SHA256SUMS.txt`);

if (!upload) {
  console.log(`\nNext: gh release create ${tag} release/*.dmg release/SHA256SUMS.txt --title "${tag}"${prerelease ? " --prerelease" : ""} --notes-file <file>`);
  process.exit(0);
}

// A tag that already exists would either fail the upload or silently attach to
// a released version, so check before touching anything.
try {
  execFileSync("gh", ["release", "view", tag], { cwd: root, stdio: "ignore" });
  console.error(`\nrelease ${tag} already exists — bump the version or delete it first`);
  process.exit(1);
} catch {
  // Absent is what we want.
}

const notesFile = resolve(releaseDir, "release-notes.md");
const notes = [
  `WanderPilot ${version}${prerelease ? " (pre-release)" : ""}`,
  "",
  "Unsigned macOS builds. On first launch, right-click the app and choose Open —",
  "or clear the quarantine attribute:",
  "",
  "```",
  'xattr -dr com.apple.quarantine "/Applications/WanderPilot.app"',
  "```",
  "",
  "| Asset | Runs on |",
  "| --- | --- |",
  ...built.map(({ name, runsOn }) => `| \`${name}\` | ${runsOn} |`),
].join("\n");
writeFileSync(notesFile, `${notes}\n`);

/**
 * Two steps, not one.
 *
 * `gh release create <tag> <files…>` does the whole thing in one call, and when
 * the upload half fails the release is left half-populated — once as a *draft*,
 * which looks published in `gh release view` while being invisible to everyone
 * else.
 *
 * It also cannot set `Content-Length`. Without that header the upload endpoint
 * sits waiting for a body it has not been told the size of, and an idle-killed
 * connection returns 408 even though the same bytes went through a second
 * earlier at 900 KB/s. Measured on this repo: 2.5 KB/s with `gh`, 923 KB/s with
 * an explicit length. That is the difference between failing at five minutes
 * and finishing in five.
 *
 * So: create the empty release first, then POST each asset. A failure leaves a
 * visible release with fewer files — obvious, and re-running fills in the rest
 * because uploaded assets are skipped by name.
 */
try {
  execFileSync(
    "gh",
    [
      "release", "create", tag,
      "--title", `WanderPilot ${version}`,
      "--notes-file", notesFile,
      ...(prerelease ? ["--prerelease"] : []),
    ],
    { cwd: root, stdio: "inherit" },
  );
} catch {
  console.error(`\ngh release create failed — artifacts are still in release/`);
  try {
    unlinkSync(notesFile);
  } catch {
    // Nothing to clean up.
  }
  process.exit(1);
}
try {
  unlinkSync(notesFile);
} catch {
  // Nothing to clean up.
}

// The upload endpoint needs the numeric release id, which only exists after the
// release itself. The repository comes from the git remote so a fork cannot
// accidentally publish into the upstream project.
const repo = execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], {
  cwd: root,
  encoding: "utf8",
}).trim();
const releaseId = execFileSync("gh", ["release", "view", tag, "--json", "databaseId", "--jq", ".databaseId"], {
  cwd: root,
  encoding: "utf8",
}).trim();
const token = execFileSync("gh", ["auth", "token"], { cwd: root, encoding: "utf8" }).trim();

const uploaded = new Set(
  JSON.parse(
    execFileSync("gh", ["release", "view", tag, "--json", "assets"], {
      cwd: root,
      encoding: "utf8",
    }),
  ).assets.map((asset) => asset.name),
);

for (const file of [...built.map(({ dmg }) => dmg), sumsFile]) {
  const name = basename(file);
  if (uploaded.has(name)) {
    console.log(`  ${name} already uploaded`);
    continue;
  }
  const bytes = statSync(file).size;
  console.log(`  uploading ${name} (${humanSize(bytes)})`);
  // `--data-binary @file` reads the whole payload into memory for large files;
  // `-T` streams it, which matters at 280 MB.
  execFileSync(
    "curl",
    [
      "-sSf",
      "--retry", "2",
      "--max-time", "3600",
      "-X", "POST",
      `https://uploads.github.com/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
      "-H", `Authorization: token ${token}`,
      "-H", "Content-Type: application/octet-stream",
      "-H", `Content-Length: ${bytes}`,
      "-T", file,
    ],
    { cwd: root, stdio: "inherit" },
  );
}
console.log(`\nreleased ${tag}`);
