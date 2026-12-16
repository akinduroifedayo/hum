#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertCommittedBuildSource,
  formatShellCommand,
  validateCreated,
  validatePlatform,
  validateRevision,
  validateVersion,
} from "./release-oci-image.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const DEFAULT_REGISTRY = "ghcr.io";
const FLY_REGISTRY = "registry.fly.io";
const DEFAULT_REPOSITORY = "akinduroifedayo/hum";
const DEFAULT_PUBLISH_PLATFORMS = ["linux/amd64", "linux/arm64"];
const DEFAULT_DRY_RUN_PLATFORMS = ["linux/amd64"];

const REPOSITORY_PATTERN = /^[a-z0-9-]+(?:\/[a-z0-9._-]+)$/;
const FLY_APP_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TAG_REF_PREFIX = "refs/tags/";

export function validateFlyAppName(appName) {
  if (typeof appName !== "string" || !FLY_APP_PATTERN.test(appName)) {
    throw new Error(
      `Invalid Fly app name "${appName}". Expected lowercase DNS-safe app slug (for example hum-staging-ashburn).`,
    );
  }
  return appName;
}

export function validateRepository(repository) {
  if (typeof repository !== "string") {
    throw new Error(
      `Invalid container repository "${repository}". Expected "<owner>/<repo>".`,
    );
  }
  const normalized = repository.trim().toLowerCase();
  if (!REPOSITORY_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid container repository "${repository}". Expected lowercase "<owner>/<repo>".`,
    );
  }
  return normalized;
}

export function validateRegistry(registry) {
  if (registry !== DEFAULT_REGISTRY) {
    throw new Error(
      `Unsupported container registry "${registry}". Private CI publishing is restricted to "${DEFAULT_REGISTRY}".`,
    );
  }
  return registry;
}

export function validatePlatforms(platformsInput) {
  const rawList = Array.isArray(platformsInput)
    ? platformsInput
    : typeof platformsInput === "string"
      ? platformsInput.split(",")
      : [];
  const platforms = rawList.map((item) => item.trim()).filter(Boolean);
  if (platforms.length === 0) {
    throw new Error(
      "At least one target platform is required (for example linux/amd64 or linux/amd64,linux/arm64).",
    );
  }
  const seen = new Set();
  for (const platform of platforms) {
    validatePlatform(platform);
    if (seen.has(platform)) {
      throw new Error(`Duplicate target platform "${platform}".`);
    }
    seen.add(platform);
  }
  return platforms;
}

export function assertCiOnlyPublishContext(env = process.env) {
  if (env.GITHUB_ACTIONS !== "true") {
    throw new Error(
      "CI-only provenance violation: publishing is only permitted inside GitHub Actions (GITHUB_ACTIONS=true).",
    );
  }
  if (env.GITHUB_EVENT_NAME !== "push") {
    throw new Error(
      `Refusing to publish on event "${env.GITHUB_EVENT_NAME ?? ""}". Private tagged publishing requires a tag push event.`,
    );
  }
  const ref = env.GITHUB_REF ?? "";
  if (env.GITHUB_REF_TYPE !== "tag" || !ref.startsWith(TAG_REF_PREFIX)) {
    throw new Error(
      `Refusing to publish ref "${ref}" (ref_type="${env.GITHUB_REF_TYPE ?? ""}"). Publishing requires a Git tag ref under refs/tags/.`,
    );
  }
  const tagVersion = validateVersion(ref.slice(TAG_REF_PREFIX.length));
  const sha = validateRevision(env.GITHUB_SHA ?? "");
  const repository = validateRepository(env.GITHUB_REPOSITORY ?? "");
  return {
    tagVersion,
    sha,
    repository,
    workflow: env.GITHUB_WORKFLOW ?? "Release Image (Private OCI)",
    runId: env.GITHUB_RUN_ID ?? null,
    runAttempt: env.GITHUB_RUN_ATTEMPT ?? null,
    ref,
    actor: env.GITHUB_ACTOR ?? null,
  };
}

export function assertTagMatchesHead({
  version,
  revision,
  repoRoot = REPO_ROOT,
}) {
  const validatedVersion = validateVersion(version);
  const headRevision = assertCommittedBuildSource({ revision, repoRoot });
  const tagRef = `${TAG_REF_PREFIX}${validatedVersion}`;
  let tagRevision;
  try {
    tagRevision = execFileSync("git", ["rev-list", "-n", "1", tagRef], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    throw new Error(
      `Release tag "${tagRef}" does not exist in the checked-out repository.`,
    );
  }
  if (tagRevision !== headRevision) {
    throw new Error(
      `Tag/revision mismatch: ${tagRef} points to ${tagRevision}, but HEAD is ${headRevision}.`,
    );
  }
  return {
    tagRef,
    revision: headRevision,
  };
}

export function buildPublishPlan(options) {
  const publish = Boolean(options.publish);
  const env = options.env ?? process.env;
  let ciContext = null;

  if (publish) {
    ciContext = assertCiOnlyPublishContext(env);
    if (options.version && options.version !== ciContext.tagVersion) {
      throw new Error(
        `Version mismatch: requested "${options.version}" does not match CI tag "${ciContext.tagVersion}".`,
      );
    }
    if (options.revision && options.revision !== ciContext.sha) {
      throw new Error(
        `Revision mismatch: requested "${options.revision}" does not match GITHUB_SHA "${ciContext.sha}".`,
      );
    }
  }

  const version = validateVersion(options.version ?? ciContext?.tagVersion);
  const revision = validateRevision(options.revision ?? ciContext?.sha);
  const created = validateCreated(options.created);
  const registry = validateRegistry(options.registry ?? DEFAULT_REGISTRY);
  const repository = validateRepository(
    options.repository ??
      ciContext?.repository ??
      env.GITHUB_REPOSITORY ??
      DEFAULT_REPOSITORY,
  );
  const platforms = validatePlatforms(
    options.platforms ??
      (publish ? DEFAULT_PUBLISH_PLATFORMS : DEFAULT_DRY_RUN_PLATFORMS),
  );
  const outputDir = path.resolve(
    options.outputDir ?? path.join(REPO_ROOT, ".hum", "release-oci", version),
  );
  const imageReference = `${registry}/${repository}:${version}`;
  const sourceUrl = `https://github.com/${repository}`;
  const metadataPath = path.join(outputDir, "buildx-metadata.json");
  const planPath = path.join(outputDir, "publish-plan.json");
  const summaryPath = path.join(outputDir, "publish-summary.json");
  const platformSlug = platforms
    .map((item) => item.replace(/\//g, "-"))
    .join("_");
  const ociArchivePath = path.join(
    outputDir,
    `hum-${version}-${platformSlug}.oci.tar`,
  );

  const labels = {
    "org.opencontainers.image.title": "Hum",
    "org.opencontainers.image.description":
      "Hum CMMS server and web application",
    "org.opencontainers.image.source": sourceUrl,
    "org.opencontainers.image.version": version,
    "org.opencontainers.image.revision": revision,
    "org.opencontainers.image.created": created,
  };

  const annotationScope = platforms.length > 1 ? "index" : "manifest";
  const buildArgs = [
    "buildx",
    "build",
    ...(options.builder ? ["--builder", options.builder] : []),
    "--file",
    "Dockerfile",
    "--platform",
    platforms.join(","),
    "--provenance=false",
    "--sbom=false",
    "--build-arg",
    `HUM_RELEASE_VERSION=${version}`,
    "--build-arg",
    `HUM_RELEASE_REVISION=${revision}`,
    "--build-arg",
    `HUM_RELEASE_CREATED=${created}`,
    "--tag",
    imageReference,
    "--metadata-file",
    metadataPath,
  ];

  for (const [key, value] of Object.entries(labels)) {
    buildArgs.push("--label", `${key}=${value}`);
    buildArgs.push("--annotation", `${annotationScope}:${key}=${value}`);
  }

  if (publish) {
    buildArgs.push("--push");
  } else {
    buildArgs.push("--output", `type=oci,dest=${ociArchivePath}`);
  }

  buildArgs.push(".");

  return {
    publishEnabled: publish,
    publishMode: publish ? "ci-private-ghcr" : "dry-run-local-oci",
    visibility: "private",
    ciOnly: true,
    registry,
    repository,
    version,
    sourceRevision: revision,
    created,
    targetPlatforms: platforms,
    imageReference,
    dockerfile: "Dockerfile",
    outputDir,
    ociArchivePath: publish ? null : ociArchivePath,
    metadataPath,
    planPath,
    summaryPath,
    labels,
    provenance: ciContext
      ? {
          ciOnly: true,
          workflow: ciContext.workflow,
          runId: ciContext.runId,
          runAttempt: ciContext.runAttempt,
          ref: ciContext.ref,
          actor: ciContext.actor,
        }
      : {
          ciOnly: false,
          workflow: null,
          runId: null,
          runAttempt: null,
          ref: null,
          actor: null,
        },
    buildCommand: ["docker", ...buildArgs],
    buildCommandString: formatShellCommand(["docker", ...buildArgs]),
  };
}

export function buildFlyRegistryMirrorPlan({
  summary,
  flyApp = null,
  enabled = false,
  env = process.env,
}) {
  if (!summary || typeof summary !== "object") {
    throw new Error("Publish summary object is required for Fly mirror plan.");
  }
  if (summary.visibility !== "private") {
    throw new Error(
      `Refusing Fly registry mirror: source summary visibility must be "private", got "${summary.visibility}".`,
    );
  }
  if (
    typeof summary.ociDigest !== "string" ||
    !DIGEST_PATTERN.test(summary.ociDigest)
  ) {
    throw new Error(
      `Invalid source ociDigest for Fly registry mirror: "${summary.ociDigest}".`,
    );
  }
  const sourceDigestReference = summary.immutableDigestReference;
  if (
    typeof sourceDigestReference !== "string" ||
    !sourceDigestReference.startsWith(`${DEFAULT_REGISTRY}/`) ||
    !sourceDigestReference.endsWith(`@${summary.ociDigest}`)
  ) {
    throw new Error(
      `Invalid source immutableDigestReference for Fly registry mirror: "${sourceDigestReference}".`,
    );
  }
  const version = validateVersion(summary.version);

  if (!enabled) {
    return {
      enabled: false,
      status: "pending-approval",
      ciOnly: true,
      noRebuild: true,
      preserveDigests: true,
      destinationRegistry: FLY_REGISTRY,
      flyApp: null,
      sourceDigest: summary.ociDigest,
      sourceDigestReference,
      destinationTagReference: null,
      destinationDigestReference: null,
      copyCommand: null,
      copyCommandString: null,
      inspectCommand: null,
      inspectCommandString: null,
      requiredApprovalConfig: [
        "vars.HUM_FLY_REGISTRY_MIRROR_ENABLED=true",
        "vars.HUM_FLY_REGISTRY_APP=<org-scoped-fly-app>",
        "secrets.FLY_REGISTRY_TOKEN=<fly-deploy-or-registry-token>",
      ],
      note: "Pending owner approval and destination credentials. Copies exact CI-built OCI digest from private GHCR into org-scoped registry.fly.io via skopeo copy --all --preserve-digests, then independently inspects and compares the destination digest with no local push, no rebuild, and no public image.",
    };
  }

  const ciContext = assertCiOnlyPublishContext(env);
  if (version !== ciContext.tagVersion) {
    throw new Error(
      `Fly mirror version mismatch: summary version "${version}" does not match CI tag "${ciContext.tagVersion}".`,
    );
  }
  if (summary.sourceRevision !== ciContext.sha) {
    throw new Error(
      `Fly mirror revision mismatch: summary revision "${summary.sourceRevision}" does not match GITHUB_SHA "${ciContext.sha}".`,
    );
  }
  const validatedFlyApp = validateFlyAppName(flyApp);
  const destinationTagReference = `${FLY_REGISTRY}/${validatedFlyApp}:${version}`;
  const destinationDigestReference = `${FLY_REGISTRY}/${validatedFlyApp}@${summary.ociDigest}`;
  const copyCommand = [
    "skopeo",
    "copy",
    "--all",
    "--preserve-digests",
    `docker://${sourceDigestReference}`,
    `docker://${destinationTagReference}`,
  ];
  const inspectCommand = [
    "skopeo",
    "inspect",
    "--format",
    "{{.Digest}}",
    `docker://${destinationTagReference}`,
  ];

  return {
    enabled: true,
    status: "ready-ci-digest-copy",
    ciOnly: true,
    noRebuild: true,
    preserveDigests: true,
    destinationRegistry: FLY_REGISTRY,
    flyApp: validatedFlyApp,
    sourceDigest: summary.ociDigest,
    sourceDigestReference,
    destinationTagReference,
    destinationDigestReference,
    copyCommand,
    copyCommandString: formatShellCommand(copyCommand),
    inspectCommand,
    inspectCommandString: formatShellCommand(inspectCommand),
    note: "CI-only zero-rebuild digest copy from private GHCR to org-scoped private registry.fly.io using skopeo copy --all --preserve-digests, followed by independent destination digest comparison.",
  };
}

export function verifyFlyMirrorDestinationDigest({
  mirrorPlan,
  observedDestinationDigest,
}) {
  if (!mirrorPlan || mirrorPlan.enabled !== true) {
    throw new Error(
      "An enabled Fly mirror plan is required to verify destination digest.",
    );
  }
  const normalizedObserved = String(observedDestinationDigest ?? "").trim();
  if (!DIGEST_PATTERN.test(normalizedObserved)) {
    throw new Error(
      `Invalid observed Fly registry destination digest: "${normalizedObserved}".`,
    );
  }
  if (normalizedObserved !== mirrorPlan.sourceDigest) {
    throw new Error(
      `Destination digest mismatch: expected ${mirrorPlan.sourceDigest}, observed ${normalizedObserved}. Refusing to emit deployment reference.`,
    );
  }
  const verifiedDestinationDigestReference = `${mirrorPlan.destinationRegistry}/${mirrorPlan.flyApp}@${normalizedObserved}`;
  return {
    status: "verified-destination-digest",
    ciOnly: true,
    noRebuild: true,
    preserveDigests: true,
    sourceDigestReference: mirrorPlan.sourceDigestReference,
    destinationTagReference: mirrorPlan.destinationTagReference,
    verifiedDestinationDigest: normalizedObserved,
    verifiedDestinationDigestReference,
    flyDeployCommand: `fly deploy --image ${verifiedDestinationDigestReference}`,
  };
}

export function summarizePublishMetadata({ plan, metadataJson }) {
  if (!metadataJson || typeof metadataJson !== "object") {
    throw new Error("Buildx metadata must be a JSON object.");
  }
  const digest = metadataJson["containerimage.digest"];
  if (typeof digest !== "string" || !DIGEST_PATTERN.test(digest)) {
    throw new Error(
      `Invalid or missing containerimage.digest in Buildx metadata: "${digest}"`,
    );
  }
  const reportedImageNames = String(metadataJson["image.name"] ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (
    reportedImageNames.length > 0 &&
    !reportedImageNames.includes(plan.imageReference)
  ) {
    throw new Error(
      `Buildx metadata image.name (${reportedImageNames.join(", ")}) does not include planned reference ${plan.imageReference}.`,
    );
  }

  const imageConfigDigest =
    typeof metadataJson["containerimage.config.digest"] === "string" &&
    DIGEST_PATTERN.test(metadataJson["containerimage.config.digest"])
      ? metadataJson["containerimage.config.digest"]
      : null;
  if (imageConfigDigest && imageConfigDigest === digest) {
    throw new Error(
      "Published OCI digest must be distinct from the OCI image config digest.",
    );
  }

  const descriptorMediaType =
    metadataJson["containerimage.descriptor"]?.mediaType ?? null;
  const isMultiArch = plan.targetPlatforms.length > 1;
  const digestKind = isMultiArch ? "oci-image-index" : "oci-image-manifest";
  const immutableDigestReference = `${plan.registry}/${plan.repository}@${digest}`;

  const summary = {
    publishEnabled: plan.publishEnabled,
    publishMode: plan.publishMode,
    visibility: plan.visibility,
    version: plan.version,
    sourceRevision: plan.sourceRevision,
    created: plan.created,
    targetPlatforms: plan.targetPlatforms,
    registry: plan.registry,
    repository: plan.repository,
    imageReference: plan.imageReference,
    immutableDigestReference,
    ociDigest: digest,
    digestKind,
    descriptorMediaType,
    imageConfigDigest,
    labels: plan.labels,
    provenance: plan.provenance,
    downstreamTemplates: {
      selfHostByDigest: `HUM_IMAGE=${immutableDigestReference} docker compose -f deploy/self-host/compose.yml up -d --no-build`,
      flyStagingByDigest: `fly deploy --image ${FLY_REGISTRY}/<fly-app>@<verifiedDestinationDigest> # run only after CI skopeo copy --all --preserve-digests and independent destination digest check; never run by CI`,
    },
  };
  summary.flyRegistryMirror = buildFlyRegistryMirrorPlan({
    summary,
    enabled: false,
  });
  return summary;
}

export function assertPrivateGhcrVisibility({
  repositoryPrivate,
  packageStatus,
  packageVisibility,
}) {
  if (repositoryPrivate !== true) {
    throw new Error(
      "Refusing to publish: repository must be private before pre-launch gates clear.",
    );
  }
  if (packageStatus === 404) {
    return {
      status: "new-private-default",
      visibility: "private",
    };
  }
  if (packageStatus !== 200) {
    throw new Error(
      `Unable to verify existing GHCR package visibility (HTTP ${packageStatus}). Refusing to publish.`,
    );
  }
  if (packageVisibility !== "private") {
    throw new Error(
      `Refusing to publish: existing GHCR package visibility is "${packageVisibility}", expected "private".`,
    );
  }
  return {
    status: "verified-private",
    visibility: "private",
  };
}

async function verifyLivePrivateGhcrTarget({ repository, token }) {
  if (!token) {
    throw new Error(
      "Missing GITHUB_TOKEN: required to verify repository and GHCR package visibility before publishing.",
    );
  }
  const [owner, pkgName] = validateRepository(repository).split("/");
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const repoResp = await fetch(
    `https://api.github.com/repos/${owner}/${pkgName}`,
    {
      headers,
    },
  );
  if (!repoResp.ok) {
    throw new Error(
      `Failed to read repository visibility for ${owner}/${pkgName} (HTTP ${repoResp.status}).`,
    );
  }
  const repoJson = await repoResp.json();
  const ownerScope = repoJson.owner?.type === "Organization" ? "orgs" : "users";
  const encodedPkg = encodeURIComponent(pkgName);
  const pkgResp = await fetch(
    `https://api.github.com/${ownerScope}/${owner}/packages/container/${encodedPkg}`,
    { headers },
  );
  const pkgJson = pkgResp.ok ? await pkgResp.json() : null;
  return assertPrivateGhcrVisibility({
    repositoryPrivate: repoJson.private === true,
    packageStatus: pkgResp.status,
    packageVisibility: pkgJson?.visibility ?? null,
  });
}

function readGitHeadRevision() {
  return execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  }).trim();
}

function readGitHeadCreatedUtc() {
  const iso = execFileSync("git", ["show", "-s", "--format=%cI", "HEAD"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  }).trim();
  return new Date(iso).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (!flag.startsWith("--")) {
      throw new Error(`Unexpected positional argument: "${flag}"`);
    }
    const key = flag.slice(2);
    if (key === "publish" || key === "dry-run" || key === "enabled") {
      opts[key] = true;
      continue;
    }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Missing value for flag --${key}`);
    }
    opts[key] = value;
    i++;
  }
  return { command, opts };
}

function writeStepSummary(summary) {
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryFile) return;
  const lines = [
    `### Hum Private OCI Release (${summary.publishMode})`,
    "",
    `- **Version:** \`${summary.version}\``,
    `- **Revision:** \`${summary.sourceRevision}\``,
    `- **Platforms:** \`${summary.targetPlatforms.join(", ")}\``,
    `- **Image Reference:** \`${summary.imageReference}\``,
    `- **Immutable Digest (${summary.digestKind}):** \`${summary.immutableDigestReference}\``,
    "",
  ];
  appendFileSync(summaryFile, `${lines.join("\n")}\n`, "utf8");
}

async function main() {
  const { command, opts } = parseCliArgs(process.argv.slice(2));
  if (!command || command === "--help" || command === "-h") {
    console.log(
      [
        "Usage:",
        "  node scripts/release-oci-publish.mjs plan [--publish | --dry-run] [--version vX.Y.Z] [--platforms linux/amd64,linux/arm64] [--revision <sha>] [--created <iso-utc>] [--output-dir <dir>]",
        "  node scripts/release-oci-publish.mjs check-private-target [--repository owner/repo]",
        "  node scripts/release-oci-publish.mjs publish [--platforms linux/amd64,linux/arm64] [--output-dir <dir>]",
        "  node scripts/release-oci-publish.mjs mirror-fly-plan --summary <path> [--fly-app <app>] [--enabled]",
        "  node scripts/release-oci-publish.mjs mirror-fly --summary <path> --fly-app <app>",
      ].join("\n"),
    );
    return;
  }

  if (command === "mirror-fly-plan" || command === "mirror-fly") {
    if (command === "mirror-fly" && opts["dry-run"]) {
      throw new Error(
        'Cannot pass --dry-run to "mirror-fly". Use "mirror-fly-plan" for a dry-run mirror plan.',
      );
    }
    if (!opts.summary) {
      throw new Error(
        `${command} requires --summary <path-to-publish-summary.json>`,
      );
    }
    const summaryPath = path.resolve(opts.summary);
    const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
    const enabled = command === "mirror-fly" || Boolean(opts.enabled);
    const mirrorPlan = buildFlyRegistryMirrorPlan({
      summary,
      flyApp: opts["fly-app"] ?? null,
      enabled,
      env: process.env,
    });
    if (command === "mirror-fly-plan") {
      console.log(JSON.stringify(mirrorPlan, null, 2));
      return;
    }
    const copy = spawnSync(
      mirrorPlan.copyCommand[0],
      mirrorPlan.copyCommand.slice(1),
      { cwd: REPO_ROOT, stdio: "inherit" },
    );
    if (copy.status !== 0) {
      process.exit(copy.status ?? 1);
    }
    const inspect = spawnSync(
      mirrorPlan.inspectCommand[0],
      mirrorPlan.inspectCommand.slice(1),
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    if (inspect.status !== 0) {
      if (inspect.stderr) process.stderr.write(inspect.stderr);
      process.exit(inspect.status ?? 1);
    }
    const verified = verifyFlyMirrorDestinationDigest({
      mirrorPlan,
      observedDestinationDigest: inspect.stdout,
    });
    const mirrorSummaryPath = path.join(
      path.dirname(summaryPath),
      "fly-mirror-summary.json",
    );
    writeFileSync(
      mirrorSummaryPath,
      `${JSON.stringify(verified, null, 2)}\n`,
      "utf8",
    );
    const summaryFile = process.env.GITHUB_STEP_SUMMARY;
    if (summaryFile) {
      appendFileSync(
        summaryFile,
        [
          "### Fly Private Registry Digest Handoff (verified)",
          "",
          `- **Verified Destination Digest:** \`${verified.verifiedDestinationDigestReference}\``,
          `- **Deploy Command (manual/wave-tool only):** \`${verified.flyDeployCommand}\``,
          "",
        ].join("\n"),
        "utf8",
      );
    }
    console.log(JSON.stringify(verified, null, 2));
    return;
  }

  if (command === "check-private-target") {
    const repository = validateRepository(
      opts.repository ?? process.env.GITHUB_REPOSITORY ?? DEFAULT_REPOSITORY,
    );
    const result = await verifyLivePrivateGhcrTarget({
      repository,
      token: process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? "",
    });
    console.log(JSON.stringify({ repository, ...result }, null, 2));
    return;
  }

  if (command !== "plan" && command !== "publish") {
    throw new Error(
      `Unknown command "${command}". Expected "plan", "check-private-target", or "publish".`,
    );
  }

  if (command === "publish" && opts["dry-run"]) {
    throw new Error(
      'Cannot pass --dry-run to "publish". Use "plan --dry-run" for a dry-run build plan.',
    );
  }

  if (opts.publish && opts["dry-run"]) {
    throw new Error("Cannot combine --publish and --dry-run.");
  }

  const publish = command === "publish" || Boolean(opts.publish);
  const plan = buildPublishPlan({
    publish,
    version: opts.version,
    platforms: opts.platforms,
    revision: opts.revision ?? readGitHeadRevision(),
    created: opts.created ?? readGitHeadCreatedUtc(),
    registry: opts.registry,
    repository: opts.repository,
    outputDir: opts["output-dir"],
    builder: opts.builder,
    env: process.env,
  });

  if (publish) {
    assertTagMatchesHead({
      version: plan.version,
      revision: plan.sourceRevision,
      repoRoot: REPO_ROOT,
    });
  }

  if (command === "plan") {
    if (opts["output-dir"]) {
      mkdirSync(plan.outputDir, { recursive: true });
      writeFileSync(
        plan.planPath,
        `${JSON.stringify(plan, null, 2)}\n`,
        "utf8",
      );
    }
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  mkdirSync(plan.outputDir, { recursive: true });
  writeFileSync(plan.planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");

  const build = spawnSync(plan.buildCommand[0], plan.buildCommand.slice(1), {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }

  const metadataJson = JSON.parse(readFileSync(plan.metadataPath, "utf8"));
  const summary = summarizePublishMetadata({ plan, metadataJson });
  writeFileSync(
    plan.summaryPath,
    `${JSON.stringify(summary, null, 2)}\n`,
    "utf8",
  );
  writeStepSummary(summary);
  console.log(JSON.stringify(summary, null, 2));
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  await main();
}
