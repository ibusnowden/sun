import { spawn } from "node:child_process";

/**
 * The little Git that `/diff` needs.
 *
 * Sun used to carry a repository module because its agent loop reported a
 * per-turn diff. pi reports its own tool results, so all that survives is the
 * one question the pager asks: what does the working tree look like right now,
 * untracked files included.
 */

export interface WorkingTree {
  /** The patch, or an empty string for a clean tree. */
  diff: string;
  /** Set when Git could not be read at all, which is not the same as clean. */
  unreadable: string | null;
}

export async function workingTree(cwd: string): Promise<WorkingTree> {
  const inside = await git(["rev-parse", "--is-inside-work-tree"], cwd);
  if (inside.code !== 0) {
    return { diff: "", unreadable: "Not a Git repository, so there is no diff to show." };
  }

  const tracked = await git(["diff", "HEAD"], cwd);
  if (tracked.code !== 0 && !tracked.stdout) {
    // A repository with no commits yet has no HEAD to diff against; that is a
    // normal state, not a failure, and every file in it is untracked anyway.
    const staged = await git(["diff"], cwd);
    if (staged.code !== 0) {
      return { diff: "", unreadable: tracked.stderr.trim() || "git diff failed" };
    }
    tracked.stdout = staged.stdout;
  }

  const untracked = await git(
    ["ls-files", "--others", "--exclude-standard"],
    cwd,
  );
  const parts = [tracked.stdout];
  for (const path of untracked.stdout.split("\n").filter(Boolean)) {
    // `--no-index` is what makes an untracked file diffable at all; it exits 1
    // whenever there is a difference, which here is always.
    const added = await git(["diff", "--no-index", "--", "/dev/null", path], cwd);
    if (added.stdout) parts.push(added.stdout);
  }
  return { diff: parts.filter(Boolean).join("\n"), unreadable: null };
}

interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

function git(args: string[], cwd: string): Promise<GitResult> {
  return new Promise((resolve) => {
    const child = spawn("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => resolve({ code: 127, stdout, stderr: String(error) }));
    child.on("close", (code) => resolve({ code: code ?? 0, stdout, stderr }));
  });
}
