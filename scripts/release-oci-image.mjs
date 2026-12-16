#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const DEFAULT_IMAGE_NAME = "hum";
const DEFAULT_PLATFORM = "linux/amd64";
const DEFAULT_SOURCE_URL = "https://github.com/akinduroifedayo/hum";

const VERSION_PATTERN =
  /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?$/;
const PLATFORM_PATTERN = /^[a-z0-9_]+\/[a-z0-9_]+(?:\/[a-z0-9_]+)?$/;
const REVISION_PATTERN = /^[0-9a-f]{40}$/;
const CREATED_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const IMAGE_NAME_PATTERN =
  /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

const INDEX_MEDIA_TYPES = new Set([
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
]);

const MANIFEST_MEDIA_TYPES = new Set([
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
]);

export function validateVersion(version) {
  if (typeof version !== "string" || !VERSION_PATTERN.test(version)) {
    throw new Error(
      `Invalid release version "${version}". Expected SemVer with leading "v" (for example v0.1.0 or v0.1.0-local.1).`,
    );
  }
  return version;
}

export function validatePlatform(platform) {
  if (typeof platform !== "string" || !PLATFORM_PATTERN.test(platform)) {
    throw new Error(
      `Invalid target platform "${platform}". Expected <os>/<arch> (for example linux/amd64 or linux/arm64).`,
    );
  }
  return platform;
}

export function validateRevision(revision) {
  if (typeof revision !== "string" || !REVISION_PATTERN.test(revision)) {
    throw new Error(
      `Invalid source revision "${revision}". Expected a 40-character lowercase hex Git commit SHA.`,
    );
  }
  return revision;
}

export function validateCreated(created) {
  if (typeof created !== "string" || !CREATED_PATTERN.test(created)) {
    throw new Error(
      `Invalid created timestamp "${created}". Expected UTC ISO-8601 format YYYY-MM-DDTHH:MM:SSZ.`,
    );
  }
  return created;
}

export function validateImageName(imageName) {
  if (typeof imageName !== "string" || !IMAGE_NAME_PATTERN.test(imageName)) {
    throw new Error(
      `Invalid image name "${imageName}". Expected lowercase repository name (for example hum).`,
    );
  }
  return imageName;
}

export function formatShellCommand(argv) {
  return argv
    .map((arg) =>
      /^[A-Za-z0-9_./:@=+-]+$/.test(arg)
        ? arg
        : `'${arg.replace(/'/g, "'\\''")}'`,
    )
    .join(" ");
}

export function buildReleasePlan(options) {
  const version = validateVersion(options.version);
  const platform = validatePlatform(options.platform ?? DEFAULT_PLATFORM);
  const revision = validateRevision(options.revision);
  const created = validateCreated(options.created);
  const imageName = validateImageName(options.imageName ?? DEFAULT_IMAGE_NAME);
  const sourceUrl = options.sourceUrl ?? DEFAULT_SOURCE_URL;
  const outputDir = path.resolve(
    options.outputDir ?? path.join(REPO_ROOT, ".hum", "release-oci", version),
  );
  const platformSlug = platform.replace(/\//g, "-");
  const ociArchivePath = path.join(
    outputDir,
    `hum-${version}-${platformSlug}.oci.tar`,
  );
  const metadataPath = path.join(outputDir, "buildx-metadata.json");
  const manifestSummaryPath = path.join(outputDir, "release-manifest.json");

  const labels = {
    "org.opencontainers.image.title": "Hum",
    "org.opencontainers.image.description":
      "Hum CMMS server and web application",
    "org.opencontainers.image.source": sourceUrl,
    "org.opencontainers.image.version": version,
    "org.opencontainers.image.revision": revision,
    "org.opencontainers.image.created": created,
  };

  const buildArgs = [
    "buildx",
    "build",
    ...(options.builder ? ["--builder", options.builder] : []),
    "--file",
    "Dockerfile",
    "--platform",
    platform,
    "--provenance=false",
    "--sbom=false",
    "--build-arg",
    `HUM_RELEASE_VERSION=${version}`,
    "--build-arg",
    `HUM_RELEASE_REVISION=${revision}`,
    "--build-arg",
    `HUM_RELEASE_CREATED=${created}`,
    "--tag",
    `${imageName}:${version}`,
    "--metadata-file",
    metadataPath,
    "--output",
    `type=oci,dest=${ociArchivePath}`,
  ];

  for (const [key, value] of Object.entries(labels)) {
    buildArgs.push("--label", `${key}=${value}`);
    buildArgs.push("--annotation", `manifest:${key}=${value}`);
  }

  buildArgs.push(".");

  return {
    publishEnabled: false,
    version,
    sourceRevision: revision,
    created,
    targetPlatform: platform,
    imageName,
    tagReference: `${imageName}:${version}`,
    dockerfile: "Dockerfile",
    outputDir,
    ociArchivePath,
    metadataPath,
    manifestSummaryPath,
    labels,
    buildCommand: ["docker", ...buildArgs],
    buildCommandString: formatShellCommand(["docker", ...buildArgs]),
    reproducibleCommands: {
      plan: formatShellCommand([
        "node",
        "scripts/release-oci-image.mjs",
        "plan",
        "--version",
        version,
        "--platform",
        platform,
        "--revision",
        revision,
        "--created",
        created,
        "--output-dir",
        outputDir,
      ]),
      build: formatShellCommand([
        "node",
        "scripts/release-oci-image.mjs",
        "build",
        "--version",
        version,
        "--platform",
        platform,
        "--revision",
        revision,
        "--created",
        created,
        "--output-dir",
        outputDir,
        ...(options.builder ? ["--builder", options.builder] : []),
      ]),
      inspect: formatShellCommand([
        "node",
        "scripts/release-oci-image.mjs",
        "inspect",
        "--oci-archive",
        ociArchivePath,
      ]),
      selfHostByDigestTemplate:
        "HUM_IMAGE=<registry>/hum@<ociManifestDigest> docker compose -f deploy/self-host/compose.yml up -d --no-build --pull never",
      flyStagingByDigestTemplate:
        "fly deploy --image <fly-registry>/hum@<ociManifestDigest> # disabled in T18 local slice; publishing is off",
    },
  };
}

function sha256File(filePath) {
  const hash = createHash("sha256");
  const fd = openSync(filePath, "r");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    for (;;) {
      const bytesRead = readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      hash.update(
        bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead),
      );
    }
  } finally {
    closeSync(fd);
  }
  return `sha256:${hash.digest("hex")}`;
}

function readVerifiedBlob(layoutDir, digest, label) {
  if (typeof digest !== "string" || !DIGEST_PATTERN.test(digest)) {
    throw new Error(`Invalid ${label} digest: "${digest}"`);
  }
  const hex = digest.slice("sha256:".length);
  const blobPath = path.join(layoutDir, "blobs", "sha256", hex);
  const actualDigest = sha256File(blobPath);
  if (actualDigest !== digest) {
    throw new Error(
      `Digest mismatch for ${label}: expected ${digest}, actual ${actualDigest}`,
    );
  }
  const raw = readFileSync(blobPath, "utf8");
  return {
    blobPath,
    sizeBytes: statSync(blobPath).size,
    json: JSON.parse(raw),
  };
}

export function inspectOciLayoutDir(layoutDir) {
  const layoutFile = JSON.parse(
    readFileSync(path.join(layoutDir, "oci-layout"), "utf8"),
  );
  if (layoutFile.imageLayoutVersion !== "1.0.0") {
    throw new Error(
      `Unsupported OCI layout version: "${layoutFile.imageLayoutVersion}"`,
    );
  }

  const rootIndexPath = path.join(layoutDir, "index.json");
  const rootIndex = JSON.parse(readFileSync(rootIndexPath, "utf8"));
  const rootManifests = Array.isArray(rootIndex.manifests)
    ? rootIndex.manifests
    : [];
  if (rootManifests.length === 0) {
    throw new Error("OCI index.json contains no manifests.");
  }

  const entry = rootManifests[0];
  let ociIndexDigest = null;
  let indexAnnotations = {};
  let manifestDescriptor = entry;

  if (INDEX_MEDIA_TYPES.has(entry.mediaType)) {
    ociIndexDigest = entry.digest;
    indexAnnotations = entry.annotations ?? {};
    const indexBlob = readVerifiedBlob(layoutDir, entry.digest, "OCI index");
    const children = Array.isArray(indexBlob.json.manifests)
      ? indexBlob.json.manifests.filter(
          (item) =>
            item.annotations?.["vnd.docker.reference.type"] !==
            "attestation-manifest",
        )
      : [];
    if (children.length === 0) {
      throw new Error("OCI image index contains no runnable image manifests.");
    }
    manifestDescriptor = children[0];
    indexAnnotations = {
      ...indexAnnotations,
      ...(indexBlob.json.annotations ?? {}),
    };
  }

  if (!MANIFEST_MEDIA_TYPES.has(manifestDescriptor.mediaType)) {
    throw new Error(
      `Unsupported OCI manifest mediaType: "${manifestDescriptor.mediaType}"`,
    );
  }

  const ociManifestDigest = manifestDescriptor.digest;
  const manifestBlob = readVerifiedBlob(
    layoutDir,
    ociManifestDigest,
    "OCI image manifest",
  );
  const manifestJson = manifestBlob.json;

  const imageConfigDigest = manifestJson.config?.digest;
  const configBlob = readVerifiedBlob(
    layoutDir,
    imageConfigDigest,
    "OCI image config (Docker image ID)",
  );
  const configJson = configBlob.json;

  if (ociManifestDigest === imageConfigDigest) {
    throw new Error(
      "Unexpected OCI layout: manifest digest must be distinct from image config digest (Docker image ID).",
    );
  }

  const layers = Array.isArray(manifestJson.layers) ? manifestJson.layers : [];
  for (const layer of layers) {
    if (
      typeof layer.digest !== "string" ||
      !DIGEST_PATTERN.test(layer.digest)
    ) {
      throw new Error(`Invalid OCI layer digest: "${layer.digest}"`);
    }
    const hex = layer.digest.slice("sha256:".length);
    const layerPath = path.join(layoutDir, "blobs", "sha256", hex);
    const actualLayerSize = statSync(layerPath).size;
    if (typeof layer.size === "number" && actualLayerSize !== layer.size) {
      throw new Error(
        `Layer size mismatch for ${layer.digest}: expected ${layer.size}, actual ${actualLayerSize}`,
      );
    }
    const actualLayerDigest = sha256File(layerPath);
    if (actualLayerDigest !== layer.digest) {
      throw new Error(
        `Layer digest mismatch for ${layer.digest}: actual ${actualLayerDigest}`,
      );
    }
  }

  const labels = configJson.config?.Labels ?? {};
  const manifestAnnotations = {
    ...(manifestDescriptor.annotations ?? {}),
    ...(manifestJson.annotations ?? {}),
  };

  return {
    ociLayoutVersion: layoutFile.imageLayoutVersion,
    ociIndexDigest,
    ociManifestDigest,
    imageConfigDigest,
    manifestDiffersFromImageId: ociManifestDigest !== imageConfigDigest,
    distinctionNote:
      "ociManifestDigest is the content-addressed OCI image manifest digest used for immutable pulls (image@sha256:...) in self-host Compose and future Fly staging. imageConfigDigest is the OCI image config digest (classic Docker Image ID; Docker engines using the containerd image store report the manifest/index digest in .Id instead). Always pin ociManifestDigest / RepoDigests.",
    manifestMediaType: manifestDescriptor.mediaType,
    configMediaType: manifestJson.config?.mediaType ?? null,
    targetPlatform: `${configJson.os}/${configJson.architecture}`,
    os: configJson.os ?? null,
    architecture: configJson.architecture ?? null,
    layerCount: layers.length,
    version: labels["org.opencontainers.image.version"] ?? null,
    sourceRevision: labels["org.opencontainers.image.revision"] ?? null,
    created: labels["org.opencontainers.image.created"] ?? null,
    sourceUrl: labels["org.opencontainers.image.source"] ?? null,
    labels,
    indexAnnotations,
    manifestAnnotations,
  };
}

export function assertCommittedBuildSource({ revision, repoRoot = REPO_ROOT }) {
  const validatedRevision = validateRevision(revision);
  const headRevision = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  if (validatedRevision !== headRevision) {
    throw new Error(
      `Revision mismatch: --revision ${validatedRevision} does not match git HEAD ${headRevision}. Refusing to label an artifact with a different commit.`,
    );
  }
  const statusOutput = execFileSync(
    "git",
    ["status", "--porcelain=v1", "--untracked-files=all"],
    {
      cwd: repoRoot,
      encoding: "utf8",
    },
  ).trim();
  if (statusOutput.length > 0) {
    const preview = statusOutput.split(/\r?\n/).slice(0, 5).join("; ");
    throw new Error(
      `Dirty working tree: refusing to build release OCI image from uncommitted or untracked files (${preview}).`,
    );
  }
  return headRevision;
}

export function assertInspectedMatchesPlan(inspected, plan) {
  if (inspected.version !== plan.version) {
    throw new Error(
      `Inspected OCI version "${inspected.version}" does not match planned version "${plan.version}".`,
    );
  }
  if (inspected.sourceRevision !== plan.sourceRevision) {
    throw new Error(
      `Inspected OCI revision "${inspected.sourceRevision}" does not match planned revision "${plan.sourceRevision}".`,
    );
  }
  if (inspected.created !== plan.created) {
    throw new Error(
      `Inspected OCI created "${inspected.created}" does not match planned created "${plan.created}".`,
    );
  }
  if (inspected.targetPlatform !== plan.targetPlatform) {
    throw new Error(
      `Inspected OCI platform "${inspected.targetPlatform}" does not match planned platform "${plan.targetPlatform}".`,
    );
  }
  if (!inspected.manifestDiffersFromImageId) {
    throw new Error(
      "Inspected OCI manifest digest must be distinct from image config digest.",
    );
  }
}

export function inspectOciArchive(archivePath, options = {}) {
  const scratchBase = path.resolve(
    options.scratchDir ??
      process.env.HUM_OCI_TMPDIR ??
      path.dirname(path.resolve(archivePath)),
  );
  mkdirSync(scratchBase, { recursive: true });
  const tempDir = mkdtempSync(path.join(scratchBase, ".hum-oci-inspect-"));
  try {
    const extract = spawnSync("tar", ["-xf", archivePath, "-C", tempDir], {
      encoding: "utf8",
    });
    if (extract.status !== 0) {
      throw new Error(
        `Failed to extract OCI archive ${archivePath}: ${extract.stderr || extract.stdout}`,
      );
    }
    return inspectOciLayoutDir(tempDir);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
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
    const value = rest[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Missing value for flag --${key}`);
    }
    opts[key] = value;
    i++;
  }
  return { command, opts };
}

function main() {
  const { command, opts } = parseCliArgs(process.argv.slice(2));
  if (!command || command === "--help" || command === "-h") {
    console.log(
      [
        "Usage:",
        "  node scripts/release-oci-image.mjs plan --version vX.Y.Z [--platform linux/amd64] [--revision <sha>] [--created <iso-utc>] [--output-dir <dir>] [--builder <name>]",
        "  node scripts/release-oci-image.mjs build --version vX.Y.Z [--platform linux/amd64] [--revision <sha>] [--created <iso-utc>] [--output-dir <dir>] [--builder <name>]",
        "  node scripts/release-oci-image.mjs inspect --oci-archive <path-to-oci.tar>",
      ].join("\n"),
    );
    return;
  }

  if (command === "inspect") {
    if (!opts["oci-archive"]) {
      throw new Error("inspect requires --oci-archive <path>");
    }
    const summary = inspectOciArchive(path.resolve(opts["oci-archive"]));
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (command !== "plan" && command !== "build") {
    throw new Error(
      `Unknown command "${command}". Expected plan, build, or inspect.`,
    );
  }

  const plan = buildReleasePlan({
    version: opts.version,
    platform: opts.platform ?? DEFAULT_PLATFORM,
    revision: opts.revision ?? readGitHeadRevision(),
    created: opts.created ?? readGitHeadCreatedUtc(),
    imageName: opts["image-name"] ?? DEFAULT_IMAGE_NAME,
    outputDir: opts["output-dir"],
    builder: opts.builder,
  });

  if (command === "plan") {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  assertCommittedBuildSource({
    revision: plan.sourceRevision,
    repoRoot: REPO_ROOT,
  });

  mkdirSync(plan.outputDir, { recursive: true });
  const build = spawnSync(plan.buildCommand[0], plan.buildCommand.slice(1), {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }

  const inspected = inspectOciArchive(plan.ociArchivePath, {
    scratchDir: plan.outputDir,
  });
  assertInspectedMatchesPlan(inspected, plan);
  const archiveStats = statSync(plan.ociArchivePath);
  const summary = {
    publishEnabled: false,
    version: plan.version,
    sourceRevision: plan.sourceRevision,
    created: plan.created,
    targetPlatform: inspected.targetPlatform,
    imageName: plan.imageName,
    tagReference: plan.tagReference,
    ociArchivePath: plan.ociArchivePath,
    ociArchiveSizeBytes: archiveStats.size,
    ociIndexDigest: inspected.ociIndexDigest,
    ociManifestDigest: inspected.ociManifestDigest,
    imageConfigDigest: inspected.imageConfigDigest,
    manifestDiffersFromImageId: inspected.manifestDiffersFromImageId,
    distinctionNote: inspected.distinctionNote,
    manifestMediaType: inspected.manifestMediaType,
    configMediaType: inspected.configMediaType,
    layerCount: inspected.layerCount,
    labels: inspected.labels,
    reproducibleCommands: plan.reproducibleCommands,
  };

  writeFileSync(
    plan.manifestSummaryPath,
    `${JSON.stringify(summary, null, 2)}\n`,
    "utf8",
  );
  console.log(JSON.stringify(summary, null, 2));
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main();
}
