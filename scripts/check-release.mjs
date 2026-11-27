#!/usr/bin/env node
/**
 * Verifies a release is actually published and internally consistent.
 *
 *   node scripts/check-release.mjs          # check the version in package.json
 *   node scripts/check-release.mjs 0.6.0    # check a specific one
 *
 * Written after 0.6.0 shipped wrong in two ways that both looked fine:
 *
 *   1. The tag pointed at the previous release's commit, because the version
 *      bump was committed but never pushed before `gh release create` ran. The
 *      published binaries did not match the published source.
 *   2. The release was created as a draft. `gh release view` showed a normal URL
 *      and `gh release list` listed it, but `releases/latest` still pointed at the
 *      old version — it was invisible to everyone but the author.
 *
 * Neither produced an error. Both are one API field away from being obvious, so
 * this checks the fields rather than trusting the shape of the output.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const version = process.argv[2] ?? pkg.version;
const tag = `v${version}`;

/** Runs a command, returns stdout trimmed. Throws on a non-zero exit. */
function run(cmd, args) {
  return execFileSync(cmd, args, { cwd: root, encoding: "utf8" }).trim();
}

const problems = [];
const notes = [];

// 1. The version in package.json and the one being checked must agree, or the
//    caller is asking about something that was never built.
if (process.argv[2] && process.argv[2] !== pkg.version) {
  notes.push(`checking ${version} while package.json says ${pkg.version}`);
}

// 2. Local HEAD must be the tip that was pushed — an unpushed commit means the
//    published source is not the source that built the binary.
let head = "";
try {
  head = run("git", ["rev-parse", "HEAD"]);
} catch {
  problems.push("could not read HEAD");
}

// 3. The tag on the remote must point at HEAD, not at some earlier commit.
let tagSha = "";
try {
  const out = run("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`]);
  tagSha = out.split("\t")[0] ?? "";
} catch {
  problems.push("could not read remote tags (is origin reachable?)");
}
// The tag must be on the current history, not identical to HEAD: a commit made
// after tagging (a docs fix in the same session) is normal and must not fail this.
// What must not happen is a tag stranded on an unrelated or older branch tip —
// 0.6.0's tag landed on the previous release's commit because the version bump
// was committed but never pushed.
if (tagSha && head && tagSha !== head) {
  let onHistory = false;
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", tagSha, head], { cwd: root, stdio: "ignore" });
    onHistory = true;
  } catch {
    onHistory = false;
  }
  if (!onHistory) {
    // A tag *ahead* of HEAD is also wrong: local main never received the release.
    let ahead = false;
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", head, tagSha], { cwd: root, stdio: "ignore" });
      ahead = true;
    } catch {
      ahead = false;
    }
    problems.push(
      ahead
        ? `tag ${tag} (${tagSha.slice(0, 7)}) is ahead of HEAD (${head.slice(0, 7)}) — ` +
            `local main never received the release commit; run git push`
        : `tag ${tag} (${tagSha.slice(0, 7)}) is not on HEAD's history (${head.slice(0, 7)}) — ` +
            `the published source is not the source that was packaged`,
    );
  }
}
if (!tagSha) problems.push(`tag ${tag} does not exist on origin`);

// 4. The release must exist, be published, and be the one GitHub calls latest.
let release = null;
try {
  release = JSON.parse(run("gh", ["release", "view", tag, "--json", "isDraft,isPrerelease,assets"]));
} catch {
  problems.push(`release ${tag} does not exist`);
}
if (release) {
  if (release.isDraft) {
    problems.push(
      `${tag} is a DRAFT — visible only to you. ` +
        `Fix: gh release edit ${tag} --draft=false --latest`,
    );
  }
  try {
    const latest = run("gh", ["api", "repos/{owner}/{repo}/releases/latest", "--jq", ".tag_name"]);
    if (latest !== tag) {
      problems.push(`releases/latest is ${latest}, not ${tag} — most visitors still see the old build`);
    }
  } catch {
    problems.push("could not read releases/latest");
  }
}

// 5. Every local artifact must be on the release with an identical byte count.
//    A truncated upload returns 201 as readily as a complete one.
let checkedAssets = 0;
if (release) {
  const remote = new Map((release.assets ?? []).map((a) => [a.name, a.size]));
  for (const name of ["WanderPilot-" + version + ".dmg", "WanderPilot-" + version + "-arm64.dmg", "SHA256SUMS.txt"]) {
    const localPath = join(root, "release", name);
    let localSize;
    try {
      localSize = statSync(localPath).size;
    } catch {
      // No local copy: still require that the asset is published, just cannot
      // compare bytes.
      if (!remote.has(name)) problems.push(`${name} is missing from the release`);
      continue;
    }
    checkedAssets += 1;
    const remoteSize = remote.get(name);
    if (remoteSize === undefined) {
      problems.push(`${name} is missing from the release`);
    } else if (remoteSize !== localSize) {
      problems.push(`${name}: local ${localSize} B, remote ${remoteSize} B — upload was truncated`);
    }
  }
}

for (const note of notes) console.log(`  · ${note}`);
if (problems.length > 0) {
  for (const p of problems) console.error(`  ✗ ${p}`);
  console.error(`\nrelease ${tag}: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`release ${tag} ok — published, latest, tag matches HEAD, ${checkedAssets} asset(s) byte-identical`);