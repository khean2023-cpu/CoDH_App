import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../", import.meta.url)));
const debounceMs = 8000;

const git = (args, { cwd = repoRoot, env = {}, allowFailure = false } = {}) => {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    throw new Error((result.stderr || result.stdout || `git ${args[0]} failed`).trim());
  }
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
};

const requireMainBranch = () => {
  const branch = git(["branch", "--show-current"]).stdout.trim();
  if (branch !== "main") {
    throw new Error(`Auto-sync only pushes main; current branch is "${branch || "(detached)"}".`);
  }
};

const fetchMain = () => {
  git(["fetch", "--quiet", "origin", "main"]);
  return git(["rev-parse", "origin/main"]).stdout.trim();
};

const bumpAppVersion = worktreePath => {
  const indexPath = resolve(worktreePath, "index.html");
  const html = readFileSync(indexPath, "utf8");
  const versionMeta = html.match(/(<meta name="app-version" content=")(\d+)\.(\d+)(")/);
  if (!versionMeta) throw new Error('Could not find a numeric "major.minor" app version in index.html.');
  const nextVersion = `${versionMeta[2]}.${Number(versionMeta[3]) + 1}`;
  const updatedHtml = html.replace(versionMeta[0], `${versionMeta[1]}${nextVersion}${versionMeta[4]}`);
  writeFileSync(indexPath, updatedHtml, "utf8");
  console.log(`Bumped app version to ${nextVersion}.`);
};
const sensitivePath = path => {
  const normalized = path.replaceAll("\\", "/");
  const segments = normalized.split("/");
  const fileName = segments.at(-1) || "";
  return segments.some(segment => /^\.env(?:$|\.)/i.test(segment)) ||
    /\.(?:pem|key|p12|pfx)$/i.test(fileName) ||
    /^(?:id_rsa|id_ed25519|credentials\.json|service-account(?:-key)?\.json)$/i.test(fileName);
};

const createSnapshotCommit = (parent, message) => {
  const indexPath = join(tmpdir(), `codh-auto-sync-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.index`);
  const env = { GIT_INDEX_FILE: indexPath };
  try {
    git(["read-tree", parent], { env });
    git(["add", "--all"], { env });
    const stagedPaths = git(["ls-files", "-z"], { env }).stdout.split("\0").filter(Boolean);
    const blockedPaths = stagedPaths.filter(sensitivePath);
    blockedPaths.forEach(path => git(["update-index", "--force-remove", "--", path], { env }));
    const tree = git(["write-tree"], { env }).stdout.trim();
    const commit = git(["-c", "commit.gpgsign=false", "commit-tree", tree, "-p", parent, "-m", message]).stdout.trim();
    return { commit, blockedPaths };
  } finally {
    for (const path of [indexPath, `${indexPath}.lock`]) {
      if (existsSync(path)) unlinkSync(path);
    }
  }
};

const publishSnapshot = snapshotCommit => {
  const originMain = fetchMain();
  const worktreePath = join(tmpdir(), `codh-auto-sync-publish-${process.pid}-${Date.now()}`);
  let worktreeAdded = false;
  try {
    git(["worktree", "add", "--detach", worktreePath, originMain]);
    worktreeAdded = true;
    try {
      git(["cherry-pick", "--no-commit", snapshotCommit], { cwd: worktreePath });
    } catch (error) {
      throw new Error(`New edits could not be merged onto origin/main; the workspace was left untouched. ${error.message}`);
    }

    const stagedPaths = git(["diff", "--cached", "--name-only", "-z"], { cwd: worktreePath })
      .stdout.split("\0").filter(Boolean);
    if (stagedPaths.length === 0) return false;

    const blockedPaths = stagedPaths.filter(sensitivePath);
    if (blockedPaths.length > 0) {
      throw new Error(`Sensitive-looking files were not committed: ${blockedPaths.join(", ")}`);
    }

    bumpAppVersion(worktreePath);
    git(["add", "--", "index.html"], { cwd: worktreePath });
    git(["commit", "-m", `Auto-save from VS Code (${new Date().toISOString()})`], { cwd: worktreePath });
    git(["push", "origin", "HEAD:main"], { cwd: worktreePath });
    return true;
  } finally {
    if (worktreeAdded) {
      git(["cherry-pick", "--abort"], { cwd: worktreePath, allowFailure: true });
      git(["worktree", "remove", worktreePath], { allowFailure: true });
    }
  }
};

if (process.argv.includes("--check")) {
  requireMainBranch();
  const originMain = fetchMain();
  console.log(`Auto-sync is ready on main (origin/main ${originMain.slice(0, 7)}). Existing edits will stay local.`);
  process.exit(0);
}

const baselineRef = `refs/auto-sync/baseline-${process.pid}`;
let baselineCommit;
try {
  requireMainBranch();
  const originMain = fetchMain();
  const baseline = createSnapshotCommit(originMain, "Auto-sync startup snapshot (not deployed)");
  baselineCommit = baseline.commit;
  git(["update-ref", baselineRef, baselineCommit]);
  if (baseline.blockedPaths.length > 0) {
    console.warn(`Auto-sync will keep sensitive-looking files local: ${baseline.blockedPaths.join(", ")}`);
  }
} catch (error) {
  git(["update-ref", "-d", baselineRef], { allowFailure: true });
  console.error(`Auto-sync not started: ${error.message}`);
  process.exit(1);
}

console.log("Auto-sync is watching this workspace. Existing edits stay local; only new changes are merged onto origin/main and pushed after 8 seconds of inactivity.");

let timer;
let stopped = false;
const reportedSensitivePaths = new Set();
const watcher = watch(repoRoot, { recursive: true }, (_event, fileName) => {
  const relativePath = fileName?.toString().replaceAll("\\", "/") || "";
  const segments = relativePath.split("/");
  if (
    segments.some(segment =>
      [".git", ".vercel", "node_modules", "dist", "local-demo-blobs"].includes(segment) ||
      /^\.env(?:$|\.)/i.test(segment),
    )
  ) return;

  clearTimeout(timer);
  timer = setTimeout(() => {
    if (stopped) return;
    try {
      requireMainBranch();
      const snapshot = createSnapshotCommit(
        baselineCommit,
        `Auto-sync snapshot (${new Date().toISOString()})`
      );
      snapshot.blockedPaths.forEach(path => {
        if (reportedSensitivePaths.has(path)) return;
        reportedSensitivePaths.add(path);
        console.warn(`Auto-sync is keeping sensitive-looking file local: ${path}`);
      });

      const changedPaths = git([
        "diff-tree", "--no-commit-id", "--name-only", "-r", "-z", baselineCommit, snapshot.commit
      ]).stdout.split("\0").filter(Boolean);
      if (changedPaths.length === 0) return;

      const blockedPaths = changedPaths.filter(sensitivePath);
      if (blockedPaths.length > 0) {
        throw new Error(`Sensitive-looking files were not committed: ${blockedPaths.join(", ")}`);
      }

      const pushed = publishSnapshot(snapshot.commit);
      git(["update-ref", baselineRef, snapshot.commit, baselineCommit]);
      baselineCommit = snapshot.commit;
      if (pushed) {
        console.log("New edits were pushed to origin/main. Vercel will deploy the pushed commit.");
      }
    } catch (error) {
      stopped = true;
      watcher.close();
      clearTimeout(timer);
      git(["update-ref", "-d", baselineRef], { allowFailure: true });
      console.error(`Auto-sync stopped: ${error.message}`);
      process.exitCode = 1;
    }
  }, debounceMs);
});

const cleanup = () => {
  if (!stopped) {
    stopped = true;
    watcher.close();
    clearTimeout(timer);
  }
  git(["update-ref", "-d", baselineRef], { allowFailure: true });
};
process.once("SIGINT", () => {
  cleanup();
  process.exit(130);
});
process.once("SIGTERM", () => {
  cleanup();
  process.exit(143);
});
process.once("exit", cleanup);

watcher.on("error", error => {
  stopped = true;
  clearTimeout(timer);
  git(["update-ref", "-d", baselineRef], { allowFailure: true });
  console.error(`Auto-sync watcher failed: ${error.message}`);
  process.exitCode = 1;
});
