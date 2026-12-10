// A verdict survives a rebase when `git patch-id` is unchanged (AGENTS.md ›
// Every PR › 5). Shared by scripts/gate.mjs and scripts/merge.mjs.
import { spawnSync } from "node:child_process";

// The stable patch id of sha's change since its merge base with origin/main,
// or "" when git can't tell.
function patchId(cwd, sha) {
  const r = spawnSync(
    "sh",
    [
      "-c",
      `git diff "$(git merge-base origin/main ${sha})" ${sha} | git patch-id --stable`,
    ],
    { cwd, encoding: "utf8" },
  );
  return r.status === 0 ? r.stdout.split(" ")[0] : "";
}

/** samePatch(sha): true when sha is a known commit with head's patch, read in cwd. */
export function samePatchAs(cwd, head) {
  const headPatch = patchId(cwd, head);
  return (sha) => {
    if (!/^[0-9a-f]{7,40}$/.test(sha) || headPatch === "") return false;
    const known = spawnSync("git", ["cat-file", "-e", `${sha}^{commit}`], {
      cwd,
    });
    return known.status === 0 && patchId(cwd, sha) === headPatch;
  };
}
