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
const RUN_ID_PATTERN = /^[1-9][0-9]*$/;
const TAG_REF_PREFIX = "refs/tags/";
const MAIN_BRANCH_REF = "refs/heads/main";
const RELEASE_IMAGE_WORKFLOW_PATH = ".github/workflows/release-image.yml";
const RELEASE_PUBLISH_JOB_NAME = "publish-private-oci";
const GITHUB_API_BASE_URL = "https://api.github.com";

export function validateDigest(digest) {
  const normalized = typeof digest === "string" ? digest.trim() : "";
  if (!DIGEST_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid OCI digest "${digest}". Expected "sha256:<64-lowercase-hex>".`,
    );
  }
  return normalized;
}

export function validateRunId(runId) {
  const normalized =
    typeof runId === "number" && Number.isSafeInteger(runId)
      ? String(runId)
      : typeof runId === "string"
        ? runId.trim()
        : "";
  if (!RUN_ID_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid GitHub Actions run ID "${runId}". Expected a positive integer run ID.`,
    );
  }
  return normalized;
}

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

export function assertTagMatchesRevision({
  version,
  sourceRevision,
  repoRoot = REPO_ROOT,
}) {
  const validatedVersion = validateVersion(version);
  const validatedRevision = validateRevision(sourceRevision);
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
  if (tagRevision !== validatedRevision) {
    throw new Error(
      `Tag/revision mismatch: ${tagRef} points to ${tagRevision}, expected ${validatedRevision}.`,
    );
  }
  return {
    tagRef,
    revision: validatedRevision,
  };
}

export function assertCiOnlyMirrorDispatchContext(env = process.env) {
  if (env.GITHUB_ACTIONS !== "true") {
    throw new Error(
      "CI-only provenance violation: mirror-only Fly digest recovery is only permitted inside GitHub Actions (GITHUB_ACTIONS=true).",
    );
  }
  if (env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    throw new Error(
      `Refusing mirror-only Fly digest recovery on event "${env.GITHUB_EVENT_NAME ?? ""}". Expected "workflow_dispatch".`,
    );
  }
  if (env.GITHUB_REF !== MAIN_BRANCH_REF) {
    throw new Error(
      `Refusing mirror-only Fly digest recovery on ref "${env.GITHUB_REF ?? ""}". Expected exact "${MAIN_BRANCH_REF}".`,
    );
  }
  const repository = validateRepository(env.GITHUB_REPOSITORY ?? "");
  return {
    repository,
    ref: env.GITHUB_REF,
    workflow: env.GITHUB_WORKFLOW ?? "Mirror Release Digest to Fly Registry",
    runId: env.GITHUB_RUN_ID ?? null,
    runAttempt: env.GITHUB_RUN_ATTEMPT ?? null,
    actor: env.GITHUB_ACTOR ?? null,
  };
}

export function assertCompletedReleaseRun({
  runJson,
  jobsJson,
  version,
  sourceRevision,
  sourceRunId,
}) {
  const validatedVersion = validateVersion(version);
  const validatedRevision = validateRevision(sourceRevision);
  const validatedRunId = validateRunId(sourceRunId);
  if (!runJson || typeof runJson !== "object") {
    throw new Error("Completed release run response must be a JSON object.");
  }
  if (runJson.id !== undefined && String(runJson.id) !== validatedRunId) {
    throw new Error(
      `Original release run ID mismatch: expected ${validatedRunId}, got ${runJson.id}.`,
    );
  }
  if (runJson.path !== RELEASE_IMAGE_WORKFLOW_PATH) {
    throw new Error(
      `Refusing mirror recovery: run ${validatedRunId} belongs to workflow "${runJson.path ?? ""}", expected "${RELEASE_IMAGE_WORKFLOW_PATH}".`,
    );
  }
  if (runJson.event !== "push") {
    throw new Error(
      `Refusing mirror recovery: run ${validatedRunId} event is "${runJson.event ?? ""}", expected "push".`,
    );
  }
  if (runJson.head_branch !== validatedVersion) {
    throw new Error(
      `Refusing mirror recovery: run ${validatedRunId} head_branch is "${runJson.head_branch ?? ""}", expected "${validatedVersion}".`,
    );
  }
  if (runJson.head_sha !== validatedRevision) {
    throw new Error(
      `Refusing mirror recovery: run ${validatedRunId} head_sha is "${runJson.head_sha ?? ""}", expected "${validatedRevision}".`,
    );
  }
  if (runJson.status !== "completed" || runJson.conclusion !== "success") {
    throw new Error(
      `Refusing mirror recovery: run ${validatedRunId} is not a completed successful run (status="${runJson.status ?? ""}", conclusion="${runJson.conclusion ?? ""}").`,
    );
  }
  const jobs = Array.isArray(jobsJson?.jobs) ? jobsJson.jobs : null;
  if (!jobs) {
    throw new Error(
      `Refusing mirror recovery: unable to inspect jobs for run ${validatedRunId}.`,
    );
  }
  const publishJob = jobs.find((job) => job?.name === RELEASE_PUBLISH_JOB_NAME);
  if (
    publishJob?.status !== "completed" ||
    publishJob?.conclusion !== "success"
  ) {
    throw new Error(
      `Refusing mirror recovery: job "${RELEASE_PUBLISH_JOB_NAME}" in run ${validatedRunId} did not complete successfully (status="${publishJob?.status ?? "missing"}", conclusion="${publishJob?.conclusion ?? "missing"}").`,
    );
  }
  return {
    status: "verified-completed-release-run",
    sourceRunId: validatedRunId,
    workflowPath: runJson.path,
    event: runJson.event,
    headBranch: runJson.head_branch,
    headSha: runJson.head_sha,
    conclusion: runJson.conclusion,
    publishJobName: publishJob.name,
    publishJobStatus: publishJob.status,
    publishJobConclusion: publishJob.conclusion,
  };
}

export async function verifyCompletedReleaseRun({
  repository,
  sourceRunId,
  version,
  sourceRevision,
  token,
  apiBaseUrl = GITHUB_API_BASE_URL,
}) {
  if (!token) {
    throw new Error(
      "Missing GITHUB_TOKEN: required to verify the completed original release run before mirroring.",
    );
  }
  const validatedRepository = validateRepository(repository);
  const validatedRunId = validateRunId(sourceRunId);
  const baseUrl = apiBaseUrl.replace(/\/+$/, "");
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const runResp = await fetch(
    `${baseUrl}/repos/${validatedRepository}/actions/runs/${validatedRunId}`,
    { headers },
  );
  if (!runResp.ok) {
    throw new Error(
      `Failed to read original release run ${validatedRunId} for ${validatedRepository} (HTTP ${runResp.status}).`,
    );
  }
  const runJson = await runResp.json();
  const jobsResp = await fetch(
    `${baseUrl}/repos/${validatedRepository}/actions/runs/${validatedRunId}/jobs?per_page=100`,
    { headers },
  );
  if (!jobsResp.ok) {
    throw new Error(
      `Failed to read jobs for original release run ${validatedRunId} (HTTP ${jobsResp.status}).`,
    );
  }
  const jobsJson = await jobsResp.json();
  return assertCompletedReleaseRun({
    runJson,
    jobsJson,
    version,
    sourceRevision,
    sourceRunId: validatedRunId,
  });
}

export function buildFlyDigestRecoveryMirrorPlan({
  version,
  ociDigest,
  sourceRevision,
  sourceRunId,
  flyApp = null,
  expectedFlyApp = null,
  repository = null,
  outputDir = null,
  enabled = false,
  env = process.env,
}) {
  const validatedVersion = validateVersion(version);
  const validatedDigest = validateDigest(ociDigest);
  const validatedRevision = validateRevision(sourceRevision);
  const validatedRunId = validateRunId(sourceRunId);

  const envApprovedFlyApp =
    typeof env.HUM_FLY_REGISTRY_APP === "string"
      ? env.HUM_FLY_REGISTRY_APP.trim()
      : "";
  const hasExplicitExpectedFlyApp =
    expectedFlyApp !== null && expectedFlyApp !== undefined;
  const argExpectedFlyApp = hasExplicitExpectedFlyApp
    ? typeof expectedFlyApp === "string"
      ? expectedFlyApp.trim()
      : ""
    : "";

  if (hasExplicitExpectedFlyApp && !argExpectedFlyApp) {
    throw new Error(
      `Invalid approved Fly destination (--expected-fly-app): "${expectedFlyApp}". Expected a non-empty Fly app name.`,
    );
  }

  let rawExpectedFlyApp = "";
  if (enabled) {
    if (!envApprovedFlyApp) {
      throw new Error(
        "Refusing mirror-only Fly digest recovery: approved Fly destination (HUM_FLY_REGISTRY_APP) is unset.",
      );
    }
    if (hasExplicitExpectedFlyApp && argExpectedFlyApp !== envApprovedFlyApp) {
      throw new Error(
        `Approved Fly destination mismatch: --expected-fly-app "${argExpectedFlyApp}" does not match HUM_FLY_REGISTRY_APP "${envApprovedFlyApp}".`,
      );
    }
    rawExpectedFlyApp = envApprovedFlyApp;
  } else {
    if (
      envApprovedFlyApp &&
      hasExplicitExpectedFlyApp &&
      argExpectedFlyApp !== envApprovedFlyApp
    ) {
      throw new Error(
        `Approved Fly destination mismatch: --expected-fly-app "${argExpectedFlyApp}" does not match HUM_FLY_REGISTRY_APP "${envApprovedFlyApp}".`,
      );
    }
    rawExpectedFlyApp = envApprovedFlyApp || argExpectedFlyApp;
  }

  if (!rawExpectedFlyApp) {
    throw new Error(
      "Refusing mirror-only Fly digest recovery: approved Fly destination (HUM_FLY_REGISTRY_APP) is unset.",
    );
  }
  const validatedExpectedFlyApp = validateFlyAppName(rawExpectedFlyApp);
  const hasExplicitFlyApp = flyApp !== null && flyApp !== undefined;
  const rawFlyApp = hasExplicitFlyApp ? flyApp : validatedExpectedFlyApp;
  const validatedFlyApp = validateFlyAppName(rawFlyApp);
  if (validatedFlyApp !== validatedExpectedFlyApp) {
    throw new Error(
      `Fly destination mismatch: requested "${validatedFlyApp}" does not match approved destination "${validatedExpectedFlyApp}".`,
    );
  }

  let ciContext = null;
  if (enabled) {
    if (env.HUM_FLY_REGISTRY_MIRROR_ENABLED !== "true") {
      throw new Error(
        `Refusing mirror-only Fly digest recovery: HUM_FLY_REGISTRY_MIRROR_ENABLED must be "true", got "${env.HUM_FLY_REGISTRY_MIRROR_ENABLED ?? ""}".`,
      );
    }
    ciContext = assertCiOnlyMirrorDispatchContext(env);
  }

  const validatedRepository = validateRepository(
    repository ??
      ciContext?.repository ??
      env.GITHUB_REPOSITORY ??
      DEFAULT_REPOSITORY,
  );
  const resolvedOutputDir = path.resolve(
    outputDir ?? path.join(REPO_ROOT, ".hum", "release-oci", validatedVersion),
  );
  const sourceTagReference = `${DEFAULT_REGISTRY}/${validatedRepository}:${validatedVersion}`;
  const sourceDigestReference = `${DEFAULT_REGISTRY}/${validatedRepository}@${validatedDigest}`;
  const destinationTagReference = `${FLY_REGISTRY}/${validatedFlyApp}:${validatedVersion}`;
  const destinationDigestReference = `${FLY_REGISTRY}/${validatedFlyApp}@${validatedDigest}`;
  const sourceInspectTagCommand = [
    "skopeo",
    "inspect",
    "--format",
    "{{.Digest}}",
    `docker://${sourceTagReference}`,
  ];
  const sourceInspectDigestCommand = [
    "skopeo",
    "inspect",
    "--format",
    "{{.Digest}}",
    `docker://${sourceDigestReference}`,
  ];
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
    enabled: Boolean(enabled),
    mode: "mirror-fly-digest-recovery",
    status: enabled
      ? "ready-ci-digest-recovery-copy"
      : "dry-run-digest-recovery-plan",
    ciOnly: true,
    noRebuild: true,
    noGhcrWrite: true,
    preserveDigests: true,
    repository: validatedRepository,
    version: validatedVersion,
    sourceRevision: validatedRevision,
    sourceRunId: validatedRunId,
    destinationRegistry: FLY_REGISTRY,
    flyApp: validatedFlyApp,
    approvedFlyApp: validatedExpectedFlyApp,
    sourceDigest: validatedDigest,
    sourceTagReference,
    sourceDigestReference,
    destinationTagReference,
    destinationDigestReference,
    outputDir: resolvedOutputDir,
    mirrorSummaryPath: path.join(resolvedOutputDir, "fly-mirror-summary.json"),
    sourceInspectTagCommand,
    sourceInspectTagCommandString: formatShellCommand(sourceInspectTagCommand),
    sourceInspectDigestCommand,
    sourceInspectDigestCommandString: formatShellCommand(
      sourceInspectDigestCommand,
    ),
    copyCommand,
    copyCommandString: formatShellCommand(copyCommand),
    inspectCommand,
    inspectCommandString: formatShellCommand(inspectCommand),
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
  };
}

export function verifySourceDigestAttestation({
  mirrorPlan,
  observedSourceTagDigest,
  observedSourceDigest,
}) {
  if (!mirrorPlan || typeof mirrorPlan.sourceDigest !== "string") {
    throw new Error(
      "A Fly digest recovery mirror plan is required to verify source digest attestation.",
    );
  }
  const normalizedTagDigest = validateDigest(observedSourceTagDigest);
  const normalizedImmutableDigest = validateDigest(observedSourceDigest);
  if (normalizedTagDigest !== mirrorPlan.sourceDigest) {
    throw new Error(
      `Source tag digest mismatch for ${mirrorPlan.sourceTagReference}: expected ${mirrorPlan.sourceDigest}, observed ${normalizedTagDigest}.`,
    );
  }
  if (normalizedImmutableDigest !== mirrorPlan.sourceDigest) {
    throw new Error(
      `Source immutable digest mismatch for ${mirrorPlan.sourceDigestReference}: expected ${mirrorPlan.sourceDigest}, observed ${normalizedImmutableDigest}.`,
    );
  }
  return {
    status: "verified-source-digest",
    sourceTagReference: mirrorPlan.sourceTagReference,
    sourceDigestReference: mirrorPlan.sourceDigestReference,
    sourceDigest: mirrorPlan.sourceDigest,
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
  requireExisting = false,
}) {
  if (repositoryPrivate !== true) {
    throw new Error(
      "Refusing to publish: repository must be private before pre-launch gates clear.",
    );
  }
  if (packageStatus === 404) {
    if (requireExisting) {
      throw new Error(
        "Refusing to mirror: private GHCR package does not exist (HTTP 404).",
      );
    }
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

export async function verifyLivePrivateGhcrTarget({
  repository,
  token,
  requireExisting = false,
  apiBaseUrl = GITHUB_API_BASE_URL,
}) {
  if (!token) {
    throw new Error(
      "Missing GITHUB_TOKEN: required to verify repository and GHCR package visibility before publishing.",
    );
  }
  const [owner, pkgName] = validateRepository(repository).split("/");
  const baseUrl = apiBaseUrl.replace(/\/+$/, "");
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const repoResp = await fetch(`${baseUrl}/repos/${owner}/${pkgName}`, {
    headers,
  });
  if (!repoResp.ok) {
    throw new Error(
      `Failed to read repository visibility for ${owner}/${pkgName} (HTTP ${repoResp.status}).`,
    );
  }
  const repoJson = await repoResp.json();
  const ownerScope = repoJson.owner?.type === "Organization" ? "orgs" : "users";
  const encodedPkg = encodeURIComponent(pkgName);
  const pkgResp = await fetch(
    `${baseUrl}/${ownerScope}/${owner}/packages/container/${encodedPkg}`,
    { headers },
  );
  const pkgJson = pkgResp.ok ? await pkgResp.json() : null;
  return assertPrivateGhcrVisibility({
    repositoryPrivate: repoJson.private === true,
    packageStatus: pkgResp.status,
    packageVisibility: pkgJson?.visibility ?? null,
    requireExisting,
  });
}

export async function executeFlyDigestRecoveryMirror({
  version,
  ociDigest,
  sourceRevision,
  sourceRunId,
  flyApp = null,
  expectedFlyApp = null,
  repository = null,
  outputDir = null,
  env = process.env,
  repoRoot = REPO_ROOT,
  apiBaseUrl = GITHUB_API_BASE_URL,
}) {
  const mirrorPlan = buildFlyDigestRecoveryMirrorPlan({
    version,
    ociDigest,
    sourceRevision,
    sourceRunId,
    flyApp,
    expectedFlyApp,
    repository,
    outputDir,
    enabled: true,
    env,
  });
  const tagVerification = assertTagMatchesRevision({
    version: mirrorPlan.version,
    sourceRevision: mirrorPlan.sourceRevision,
    repoRoot,
  });
  const token = env.GITHUB_TOKEN ?? env.GH_TOKEN ?? "";
  const releaseRunVerification = await verifyCompletedReleaseRun({
    repository: mirrorPlan.repository,
    sourceRunId: mirrorPlan.sourceRunId,
    version: mirrorPlan.version,
    sourceRevision: mirrorPlan.sourceRevision,
    token,
    apiBaseUrl,
  });
  const privateTargetVerification = await verifyLivePrivateGhcrTarget({
    repository: mirrorPlan.repository,
    token,
    requireExisting: true,
    apiBaseUrl,
  });

  const inspectTag = spawnSync(
    mirrorPlan.sourceInspectTagCommand[0],
    mirrorPlan.sourceInspectTagCommand.slice(1),
    { cwd: repoRoot, env, encoding: "utf8" },
  );
  if (inspectTag.status !== 0) {
    throw new Error(
      `Failed to inspect source tag ${mirrorPlan.sourceTagReference}: ${(inspectTag.stderr ?? "").trim() || `exit ${inspectTag.status}`}`,
    );
  }
  const inspectDigest = spawnSync(
    mirrorPlan.sourceInspectDigestCommand[0],
    mirrorPlan.sourceInspectDigestCommand.slice(1),
    { cwd: repoRoot, env, encoding: "utf8" },
  );
  if (inspectDigest.status !== 0) {
    throw new Error(
      `Failed to inspect source digest ${mirrorPlan.sourceDigestReference}: ${(inspectDigest.stderr ?? "").trim() || `exit ${inspectDigest.status}`}`,
    );
  }
  const sourceVerification = verifySourceDigestAttestation({
    mirrorPlan,
    observedSourceTagDigest: inspectTag.stdout,
    observedSourceDigest: inspectDigest.stdout,
  });

  const copy = spawnSync(
    mirrorPlan.copyCommand[0],
    mirrorPlan.copyCommand.slice(1),
    { cwd: repoRoot, env, stdio: "inherit" },
  );
  if (copy.status !== 0) {
    throw new Error(
      `skopeo copy failed for ${mirrorPlan.sourceDigestReference} -> ${mirrorPlan.destinationTagReference} (exit ${copy.status ?? 1}).`,
    );
  }

  const inspectDest = spawnSync(
    mirrorPlan.inspectCommand[0],
    mirrorPlan.inspectCommand.slice(1),
    { cwd: repoRoot, env, encoding: "utf8" },
  );
  if (inspectDest.status !== 0) {
    throw new Error(
      `Failed to inspect Fly destination ${mirrorPlan.destinationTagReference}: ${(inspectDest.stderr ?? "").trim() || `exit ${inspectDest.status}`}`,
    );
  }

  const verifiedDestination = verifyFlyMirrorDestinationDigest({
    mirrorPlan,
    observedDestinationDigest: inspectDest.stdout,
  });
  const result = {
    ...verifiedDestination,
    mode: mirrorPlan.mode,
    noGhcrWrite: true,
    version: mirrorPlan.version,
    sourceRevision: mirrorPlan.sourceRevision,
    sourceRunId: mirrorPlan.sourceRunId,
    tagVerification,
    releaseRunVerification,
    privateTargetVerification,
    sourceVerification,
  };

  mkdirSync(mirrorPlan.outputDir, { recursive: true });
  writeFileSync(
    mirrorPlan.mirrorSummaryPath,
    `${JSON.stringify(result, null, 2)}\n`,
    "utf8",
  );
  const summaryFile = env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    appendFileSync(
      summaryFile,
      [
        "### Fly Private Registry Digest Recovery Handoff (verified, mirror-only)",
        "",
        `- **Version:** \`${result.version}\``,
        `- **Source Revision:** \`${result.sourceRevision}\``,
        `- **Original Release Run:** \`${result.sourceRunId}\``,
        `- **Verified Destination Digest:** \`${result.verifiedDestinationDigestReference}\``,
        `- **Deploy Command (manual/wave-tool only):** \`${result.flyDeployCommand}\``,
        "",
      ].join("\n"),
      "utf8",
    );
  }
  return result;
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
        "  node scripts/release-oci-publish.mjs mirror-fly-digest-plan --version <vX.Y.Z> --oci-digest <sha256:...> --source-revision <sha> --source-run-id <id> --expected-fly-app <app> [--fly-app <app>] [--output-dir <dir>] [--enabled]",
        "  node scripts/release-oci-publish.mjs mirror-fly-digest --version <vX.Y.Z> --oci-digest <sha256:...> --source-revision <sha> --source-run-id <id> --expected-fly-app <app> [--fly-app <app>] [--output-dir <dir>]",
      ].join("\n"),
    );
    return;
  }

  if (command === "mirror-fly-digest-plan" || command === "mirror-fly-digest") {
    if (command === "mirror-fly-digest" && opts["dry-run"]) {
      throw new Error(
        'Cannot pass --dry-run to "mirror-fly-digest". Use "mirror-fly-digest-plan" for a dry-run recovery plan.',
      );
    }
    if (command === "mirror-fly-digest-plan") {
      const enabled = Boolean(opts.enabled);
      const mirrorPlan = buildFlyDigestRecoveryMirrorPlan({
        version: opts.version,
        ociDigest: opts["oci-digest"],
        sourceRevision: opts["source-revision"],
        sourceRunId: opts["source-run-id"],
        flyApp: opts["fly-app"] ?? null,
        expectedFlyApp: opts["expected-fly-app"] ?? null,
        repository: opts.repository ?? null,
        outputDir: opts["output-dir"] ?? null,
        enabled,
        env: process.env,
      });
      if (enabled) {
        assertTagMatchesRevision({
          version: mirrorPlan.version,
          sourceRevision: mirrorPlan.sourceRevision,
          repoRoot: REPO_ROOT,
        });
      }
      if (opts["output-dir"]) {
        mkdirSync(mirrorPlan.outputDir, { recursive: true });
        writeFileSync(
          path.join(mirrorPlan.outputDir, "fly-mirror-plan.json"),
          `${JSON.stringify(mirrorPlan, null, 2)}\n`,
          "utf8",
        );
      }
      console.log(JSON.stringify(mirrorPlan, null, 2));
      return;
    }
    const verified = await executeFlyDigestRecoveryMirror({
      version: opts.version,
      ociDigest: opts["oci-digest"],
      sourceRevision: opts["source-revision"],
      sourceRunId: opts["source-run-id"],
      flyApp: opts["fly-app"] ?? null,
      expectedFlyApp: opts["expected-fly-app"] ?? null,
      repository: opts.repository ?? null,
      outputDir: opts["output-dir"] ?? null,
      env: process.env,
      repoRoot: REPO_ROOT,
    });
    console.log(JSON.stringify(verified, null, 2));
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
