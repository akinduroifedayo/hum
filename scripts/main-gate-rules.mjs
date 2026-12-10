// Pure rules for scripts/main-gate.mjs (batched post-merge main gates).
//
// - findCulprit: bisects a failed batch to its first failing merge.
// - receipt: the "Post-merge main gate PASS|FAIL · <sha>" comment body.

const short = (sha) => sha.slice(0, 7);

/**
 * The culprit of a batch whose base passed and whose last merge failed.
 * shas is oldest first; passes(sha) gates one commit. Binary search, so a
 * batch of n merges costs about log2(n) extra gates; the last SHA is known bad
 * and never gated again. Like git bisect, it assumes main stays red once a
 * merge breaks it (one breakage per batch, the usual case); then the culprit
 * is the first failing merge. If main broke, recovered and broke again inside
 * one batch, the result is a merge that fails right after a passing one, not
 * necessarily the first or the last breakage.
 * Returns { culprit, gated: [{ sha, pass }] } in the order gated.
 */
export async function findCulprit(shas, passes) {
  const gated = [];
  let lo = 0;
  let hi = shas.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const pass = await passes(shas[mid]);
    gated.push({ sha: shas[mid], pass });
    if (pass) lo = mid + 1;
    else hi = mid;
  }
  return { culprit: shas[lo], gated };
}

const mergeName = ({ sha, pr }) =>
  pr ? `#${pr} (${short(sha)})` : `${short(sha)} (no PR)`;

/**
 * The receipt posted on every PR merged in the batch.
 * - verdict: "PASS" | "FAIL"; sha: the gated main; since: the last gated main
 *   or null; batch: [{ sha, pr }] oldest first; failure: the gate's FAIL line.
 */
export function receipt({ verdict, sha, since, batch, failure }) {
  const lines = [
    `**Post-merge main gate ${verdict}** · \`${sha}\``,
    "",
    `Gated main at \`${short(sha)}\` (full gate, CI=1, slot heavy), covering ${batch.length === 1 ? "this merge" : `${batch.length} merges`}${since ? ` since \`${short(since)}\`` : ""}: ${batch.map(mergeName).join(", ")}.`,
  ];
  if (verdict === "FAIL") {
    if (failure) lines.push("", `Gate: ${failure}`);
    lines.push(
      "",
      `main is red: scripts/merge.mjs refuses every merge except the fix. Mark the fix's PR with a comment whose first line is \`Fix for red · ${sha}\`. When the batch has more than one merge, a bisect names the culprit next.`,
    );
  }
  return lines.join("\n");
}

/** The note posted on the PR whose merge first fails, after a bisect. */
export function culpritNote({ culprit, red, gated }) {
  const tried = gated.length
    ? ` Bisect gates: ${gated.map((g) => `\`${short(g.sha)}\` ${g.pass ? "PASS" : "FAIL"}`).join(", ")}.`
    : "";
  return `**Red main culprit** · \`${culprit.sha}\`

This merge is the first in its batch to fail the main gate (red main \`${short(red)}\`).${tried} Fix it in a new PR whose first comment line is \`Fix for red · ${red}\`; only that PR can merge until main is green.`;
}
