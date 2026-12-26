import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function checkReview(body, head) {
  const lines = [];
  let fence;
  for (const line of (body ?? "")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .split(/\r?\n/)) {
    if (fence) {
      if (line.trim().startsWith(fence) && /^(`+|~+)$/.test(line.trim()))
        fence = undefined;
      continue;
    }
    fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (
      !fence &&
      /^\s*(?:[-*+>]\s*|\d+[.)]\s*)?visual\s+review\s*\|/i.test(line)
    ) {
      if (!line.startsWith("Visual review |"))
        throw Error("Use a plain visual review line.");
      lines.push(line);
    }
  }
  if (!lines.length) throw Error("Declare the visual scope of this PR.");
  const seen = new Set();
  for (const line of lines) {
    const [label, platform, verdict, sha, model, images, motion, ...extra] =
      line.split("|").map((field) => field.trim());
    if (label !== "Visual review" || extra.length)
      throw Error("Invalid visual review format.");
    if (
      platform === "None" &&
      lines.length === 1 &&
      sha === undefined &&
      /\w/.test(verdict ?? "") &&
      !/^(PASS|FAIL|BLOCKED|PENDING|concrete reason|TODO|N\/A)$/i.test(verdict)
    )
      return;
    if (!["Web", "iOS", "Android"].includes(platform) || seen.has(platform))
      throw Error("Give one verdict per affected platform.");
    seen.add(platform);
    if (verdict !== "PASS" || sha !== head)
      throw Error("Visual PASS required for the current head.");
    if (!["GPT-6.3 Astra", "Claude Opus 5.6"].includes(model))
      throw Error("Use an approved visual reviewer.");
    if (
      ![images, motion].every((link) =>
        /^https:\/\/[^\s/]+\/\S+$/.test(link),
      ) ||
      images === motion
    )
      throw Error("Link the screenshots and interaction recording separately.");
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { pull_request: pr } = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"),
  );
  try {
    checkReview(pr.body, pr.head.sha);
    console.log(
      "Receipt format checked. Shipping reviewer must verify scope and evidence.",
    );
  } catch (error) {
    console.error(
      error.message,
      "See .agents/skills/verify-hum/references/visual-review.md",
    );
    process.exitCode = 1;
  }
}
