/**
 * Builds both macOS architectures and publishes them as a GitHub release.
 *
 * Release artifacts are produced on this machine rather than in CI: the
 * repository is private, macOS runners bill at 10x the Linux rate, and the
 * artifacts are large enough that uploading them from a workstation is cheaper
 * than re-running the whole pipeline in Actions.
 *
 * Three commands, and they are deliberately separate:
 *
 *   node scripts/release-local.mjs build              # both arches → release/
 *   node scripts/release-local.mjs publish            # create + upload
 *   node scripts/release-local.mjs upload             # upload only, to an existing release
 *   node scripts/release-local.mjs plugins            # 选装插件的 zip → 滚动 tag
 *
 * They used to be one `--upload` flag on a command that always built, so
 * re-running an upload that had been interrupted rebuilt 660 MB of dmgs first:
 * six minutes of work to re-send files that were already on disk and unchanged.
 * A failed upload is the common case — the upload endpoint kills idle
 * connections — so the retry path is the one that has to be cheap.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, resolve } from "node:path";
import { KEEP_BUILDS, staleBuilds } from "./keep-builds.mjs";

const root = resolve(import.meta.dirname, "..");
const releaseDir = resolve(root, "release");

/**
 * 选装插件的 tag 就是版本 tag —— 跟 dmg 同一个 release，同一个可见性。
 * `scripts/build-market.mjs` 里拼 `download` 时用的是同一个规则。
 */
const USAGE = `usage: node scripts/release-local.mjs <build|publish|upload|plugins> [--prerelease]

  build    compile both architectures into release/ and write SHA256SUMS.txt
  publish  create the GitHub release, then upload whatever is in release/
  upload   upload to an existing release (resumes; skips assets already there)
  plugins  upload the插件 zips that do not ship in the app to the rolling tag

--prerelease keeps "Latest release" pointing at the previous version.`;

const argv = process.argv.slice(2);
const command = argv.find((a) => !a.startsWith("--"));
const flags = argv.filter((a) => a.startsWith("--"));
const knownFlags = new Set(["--prerelease"]);
const unknownFlag = flags.find((a) => !knownFlags.has(a));
if (unknownFlag || !["build", "publish", "upload", "plugins"].includes(command)) {
  console.error(unknownFlag ? `unknown flag: ${unknownFlag}\n` : "");
  console.error(USAGE);
  process.exit(1);
}
// A pre-release keeps "Latest release" on the previous version, so an early
// build does not become what every visitor is pointed at.
const prerelease = flags.includes("--prerelease");

const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const version = pkg.version;
const tag = `v${version}`;

const ARCHES = [
  { arch: "arm64", appDir: "mac-arm64", runsOn: "Apple Silicon (M1 and later)" },
  { arch: "x64", appDir: "mac", runsOn: "Intel Macs" },
];

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function humanSize(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(0)}M`;
}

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

/**
 * The artifacts this version produces, read off disk.
 *
 * Named by electron-builder, not reconstructed here: x64 has no arch suffix
 * (`-0.7.2.dmg`), arm64 does (`-0.7.2-arm64.dmg`), and an `artifactName`
 * override in package.json would change both. Reading the directory means
 * `upload` works on a tree that `build` produced in an earlier session.
 */
function artifacts() {
  const files = readdirSync(releaseDir);
  const out = [];
  for (const { arch, runsOn } of ARCHES) {
    const name = files
      .filter((f) => f.endsWith(".dmg") && f.includes(`-${version}`))
      .filter((f) => (arch === "x64" ? !f.includes("-arm64") : f.includes(`-${arch}`)))
      .sort()[0];
    if (!name) continue;
    out.push({ arch, runsOn, file: resolve(releaseDir, name), name });
  }
  return out;
}

// ── build ───────────────────────────────────────────────────────────────────

function build() {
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
    const made = artifacts().find((a) => a.arch === arch);
    if (!made) {
      console.error(`\nno .dmg for ${arch} in release/`);
      process.exit(1);
    }
    console.log(
      `\n${arch} ok — ${made.name} (${humanSize(statSync(made.file).size)}, runs on ${runsOn}, ${((Date.now() - started) / 60000).toFixed(1)} min)\n`,
    );
    built.push(made);
  }

  // Checksums so a download can be verified after the fact. GitHub shows them
  // next to the assets but does not compute them.
  const lines = built.map(({ file, name }) => `${sha256(file)}  ${name}`);
  writeFileSync(resolve(releaseDir, "SHA256SUMS.txt"), `${lines.join("\n")}\n`);

  console.log("── artifacts ───────────────────────────────────────");
  for (const { file, name } of built) {
    console.log(`  ${name}  ${humanSize(statSync(file).size)}  ${sha256(file).slice(0, 16)}…`);
  }
  console.log("  SHA256SUMS.txt");

  const pruned = pruneOldBuilds();
  if (pruned.count > 0) {
    console.log(
      `\npruned ${pruned.count} file(s) from older builds — kept the newest ${KEEP_BUILDS} versions, freed ${humanSize(pruned.bytes)}`,
    );
  }

  console.log("\nNext: node scripts/release-local.mjs publish");
}

/**
 * Deletes artifacts from builds older than the newest `KEEP_BUILDS` versions.
 *
 * Every artifact here has already been uploaded to its release, so the local
 * copy is a convenience. Keeping two versions means the previous one is a
 * double-click away when the new one misbehaves; anything older costs 1.3 GB
 * per release and is one `git checkout <tag> && build` from being reproduced.
 *
 * Runs after `SHA256SUMS.txt` is written, so the checksums still describe the
 * files that remain.
 */
function pruneOldBuilds() {
  const { remove } = staleBuilds(readdirSync(releaseDir));
  let bytes = 0;
  let count = 0;
  for (const name of remove) {
    const file = resolve(releaseDir, name);
    try {
      bytes += statSync(file).size;
      rmSync(file, { force: true });
      count += 1;
    } catch {
      // A file that vanished or cannot be removed is not worth failing a build
      // over; it will be a candidate again next time.
    }
  }
  return { count, bytes };
}

// ── release notes ───────────────────────────────────────────────────────────

/**
 * The body of the release.
 *
 * `docs/releases/vX.Y.Z.md` is the source, not a file this script invents: the
 * notes are prose about what changed and why, and generating them here produced
 * a different shape every release. Missing notes are an error — publishing a
 * version nobody wrote up is how "what changed in 0.7.3?" becomes unanswerable.
 */
function notesText(assets) {
  const file = resolve(root, "docs", "releases", `${tag}.md`);
  if (!existsSync(file)) {
    console.error(`\nmissing ${file}`);
    console.error("Write the release notes before publishing — see docs/releases/v0.7.2.md for the shape.");
    process.exit(1);
  }
  const prose = readFileSync(file, "utf8").trimEnd();
  const table = [
    "## Downloads",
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
    ...assets.map(({ name, runsOn }) => `| \`${name}\` | ${runsOn} |`),
  ].join("\n");
  // The title line of the doc repeats the tag, which GitHub already shows above
  // the body; drop it rather than render the version twice.
  return `${prose.replace(/^#\s+\S+\n+/, "")}\n\n${table}\n`;
}

// ── upload ──────────────────────────────────────────────────────────────────

function github() {
  const repo = execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const token = execFileSync("gh", ["auth", "token"], { cwd: root, encoding: "utf8" }).trim();
  return { repo, token };
}

function releaseId() {
  try {
    return execFileSync("gh", ["release", "view", tag, "--json", "databaseId", "--jq", ".databaseId"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    return undefined;
  }
}

function uploadedNames() {
  try {
    const json = execFileSync("gh", ["release", "view", tag, "--json", "assets"], {
      cwd: root,
      encoding: "utf8",
    });
    return new Set(JSON.parse(json).assets.map((asset) => asset.name));
  } catch {
    return new Set();
  }
}

function uploadAssets(id, assets, { announce }) {
  const { repo, token } = github();
  const already = uploadedNames();
  const files = [...assets.map(({ file }) => file), resolve(releaseDir, "SHA256SUMS.txt")];
  for (const file of files) {
    const name = basename(file);
    if (already.has(name)) {
      console.log(`  ${name} already uploaded`);
      continue;
    }
    const bytes = statSync(file).size;
    if (announce) console.log(`  uploading ${name} (${humanSize(bytes)})`);
    // `-T` streams the file; `--data-binary @file` would read 340 MB into memory.
    // `Content-Length` is explicit because the endpoint otherwise waits for a
    // body it has not been told the size of, and an idle-killed connection then
    // returns 408 even though the same bytes had gone through at 900 KB/s.
    execFileSync(
      "curl",
      [
        "-sSf",
        "--retry", "3",
        "--retry-delay", "5",
        // Slow is dead: without this a stalled connection burns the whole
        // timeout instead of reconnecting, which is what turned a 6-minute
        // upload into an hour of nothing.
        "--speed-limit", "50000",
        "--speed-time", "60",
        "--max-time", "1800",
        "-X", "POST",
        `https://uploads.github.com/repos/${repo}/releases/${id}/assets?name=${encodeURIComponent(name)}`,
        "-H", `Authorization: token ${token}`,
        "-H", "Content-Type: application/octet-stream",
        "-H", `Content-Length: ${bytes}`,
        "-T", file,
      ],
      { cwd: root, stdio: ["ignore", "ignore", "inherit"] },
    );
    if (announce) console.log(`  ${name} done`);
  }
}

/**
 * Upload the plugin zips that do not ship inside the app.
 *
 * They go to **this version's tag**, next to the dmgs — same visibility
 * boundary: whoever can download the app can download its plugins. The
 * repository is private, so a separate public tag would not make the zips any
 * more reachable; it would only add a release to manage.
 *
 * Runs after `publish`, which is where the tag gets created. Doing it the other
 * way round leaves a release whose notes and dmgs are missing while the plugin
 * zip sits there alone.
 */
function publishPlugins() {
  const dir = resolve(root, "release", "plugins");
  if (!existsSync(dir)) {
    console.log("  (no non-bundled plugin zips to upload)");
    return;
  }
  const zips = readdirSync(dir).filter((name) => name.endsWith(".zip")).sort();
  // 没有选装插件要发 —— 不是错误。挂在 `publish` 末尾时，一个只有内置
  // 插件的版本不该因此失败。
  if (zips.length === 0) {
    console.log("  (no non-bundled plugin zips to upload)");
    return;
  }

  if (!releaseId()) {
    console.error(`\nrelease ${tag} does not exist — the plugin zips go next to the dmgs.`);
    console.error("Run: node scripts/release-local.mjs publish");
    process.exit(1);
  }

  const { repo, token } = github();
  const existing = new Map();
  const listed = execFileSync(
    "gh",
    ["release", "view", tag, "--json", "assets"],
    { cwd: root, encoding: "utf8" },
  );
  for (const asset of JSON.parse(listed).assets) existing.set(asset.name, asset.databaseId);

  // Delete first, upload second. The upload endpoint refuses a duplicate name,
  // and deleting is one call we can retry — much cheaper than discovering a 422
  // after pushing 7 MB.
  for (const name of zips) {
    const old = existing.get(name);
    if (!old) continue;
    console.log(`  replacing ${name}`);
    execFileSync("gh", ["api", "-X", "DELETE", `repos/${repo}/releases/assets/${old}`], {
      cwd: root,
      stdio: "ignore",
    });
  }

  for (const name of zips) {
    const file = resolve(dir, name);
    const bytes = statSync(file).size;
    console.log(`  uploading ${name} (${humanSize(bytes)})`);
    execFileSync(
      "curl",
      [
        "-sSf", "--retry", "3", "--retry-delay", "5",
        "--speed-limit", "50000", "--speed-time", "60", "--max-time", "1800",
        "-X", "POST",
        `https://uploads.github.com/repos/${repo}/releases/${releaseId()}/assets?name=${encodeURIComponent(name)}`,
        "-H", `Authorization: token ${token}`,
        "-H", "Content-Type: application/octet-stream",
        "-H", `Content-Length: ${bytes}`,
        "-T", file,
      ],
      { cwd: root, stdio: ["ignore", "ignore", "inherit"] },
    );
  }
  console.log(`\n  ${zips.length} plugin zip(s) on ${tag}`);
}

// ── main ────────────────────────────────────────────────────────────────────

if (command === "build") {
  build();
  process.exit(0);
}

if (command === "plugins") {
  publishPlugins();
  process.exit(0);
}

const assets = artifacts();
if (assets.length !== ARCHES.length) {
  console.error(`\nexpected ${ARCHES.length} dmgs for ${version} in release/, found ${assets.length}`);
  console.error(`Run: node scripts/release-local.mjs build`);
  process.exit(1);
}

if (command === "publish") {
  const existing = releaseId();
  if (existing) {
    console.error(`\nrelease ${tag} already exists.`);
    console.error(`  node scripts/release-local.mjs upload   # add the missing assets to it`);
    console.error("  gh release delete " + tag + "        # start over");
    process.exit(1);
  }
  const notesFile = resolve(releaseDir, "release-notes.md");
  writeFileSync(notesFile, notesText(assets));

  // Create first, then POST each asset. `gh release create <tag> <files…>` does
  // it in one call, but when the upload half fails the release is left
  // half-populated — once as a *draft*, which looks published in
  // `gh release view` while being invisible to everyone else.
  try {
    execFileSync(
      "gh",
      ["release", "create", tag, "--title", `WanderPilot ${version}`, "--notes-file", notesFile,
        ...(prerelease ? ["--prerelease"] : [])],
      { cwd: root, stdio: "inherit" },
    );
  } catch {
    console.error(`\ngh release create failed — artifacts are still in release/`);
    process.exit(1);
  }
}

const id = releaseId();
if (!id) {
  console.error(`\nrelease ${tag} does not exist. Run: node scripts/release-local.mjs publish`);
  process.exit(1);
}
uploadAssets(id, assets, { announce: true });

/*
 * 选装插件的 zip 一起传，不等另一个人想起来。
 *
 * registry 里那些 `distribution: "release"` 的条目指向本版本的 asset ——
 * 漏传的话，市场里那张卡片看起来正常、点下去 404。而「想起来再跑一次
 * `plugins`」正是会忘的那一步。`publishPlugins` 在没有 zip 时直接跳过，
 * 所以只有内置插件的版本不会因此失败。
 */
if (existsSync(resolve(releaseDir, "plugins"))) publishPlugins();

console.log(`
── released ${tag} ──────────────────────────────────`);
for (const { name, file } of assets) {
  console.log(`  ${name}  ${humanSize(statSync(file).size)}`);
}
console.log("  SHA256SUMS.txt");
console.log(`\nhttps://github.com/${github().repo}/releases/tag/${tag}`);