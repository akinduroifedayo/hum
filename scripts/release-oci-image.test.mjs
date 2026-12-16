import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  assertCommittedBuildSource,
  assertInspectedMatchesPlan,
  buildReleasePlan,
  inspectOciLayoutDir,
  validateCreated,
  validatePlatform,
  validateRevision,
  validateVersion,
} from "./release-oci-image.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const SAMPLE_REVISION = "6c1a22a96c13d1186798e26fd96ebce022c3d3ef";
const SAMPLE_CREATED = "2026-12-16T12:00:00Z";

function writeBlob(layoutDir, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  const hex = createHash("sha256").update(buf).digest("hex");
  const blobDir = path.join(layoutDir, "blobs", "sha256");
  mkdirSync(blobDir, { recursive: true });
  writeFileSync(path.join(blobDir, hex), buf);
  return {
    digest: `sha256:${hex}`,
    size: buf.length,
  };
}

test("release input validators accept valid SemVer, platform, revision, and UTC timestamps", () => {
  assert.equal(validateVersion("v0.1.0"), "v0.1.0");
  assert.equal(validateVersion("v0.1.0-local.1"), "v0.1.0-local.1");
  assert.throws(() => validateVersion("0.1.0"));
  assert.throws(() => validateVersion("v01.2.3"));
  assert.throws(() => validateVersion("v1.2.3-01"));
  assert.throws(() => validateVersion("v1.2.3-"));
  assert.throws(() => validateVersion("v1.2.3-a..b"));
  assert.throws(() => validateVersion("latest"));
  assert.throws(() => validateVersion("v0.1.0; rm -rf /"));

  assert.equal(validatePlatform("linux/amd64"), "linux/amd64");
  assert.equal(validatePlatform("linux/arm64"), "linux/arm64");
  assert.throws(() => validatePlatform("darwin"));
  assert.throws(() => validatePlatform("linux/amd64,linux/arm64"));

  assert.equal(validateRevision(SAMPLE_REVISION), SAMPLE_REVISION);
  assert.throws(() => validateRevision("6c1a22a9"));
  assert.throws(() => validateRevision("Z".repeat(40)));

  assert.equal(validateCreated(SAMPLE_CREATED), SAMPLE_CREATED);
  assert.throws(() => validateCreated("2026-12-16"));
});

test("buildReleasePlan produces a no-publish local OCI build plan with OCI metadata", () => {
  const plan = buildReleasePlan({
    version: "v0.1.0-local.1",
    platform: "linux/arm64",
    revision: SAMPLE_REVISION,
    created: SAMPLE_CREATED,
    outputDir: "/tmp/hum-oci-plan-test",
  });

  assert.equal(plan.publishEnabled, false);
  assert.equal(plan.version, "v0.1.0-local.1");
  assert.equal(plan.sourceRevision, SAMPLE_REVISION);
  assert.equal(plan.targetPlatform, "linux/arm64");
  assert.equal(plan.tagReference, "hum:v0.1.0-local.1");
  assert.ok(!plan.buildCommand.includes("--push"));
  assert.ok(plan.buildCommand.includes("--provenance=false"));
  assert.ok(plan.buildCommand.includes("--sbom=false"));
  assert.ok(
    !plan.buildCommand.some((arg) => arg.startsWith("index:")),
    "single-platform OCI export must not pass index: annotations",
  );
  assert.ok(
    plan.buildCommand.some((arg) =>
      arg.startsWith("manifest:org.opencontainers.image.revision="),
    ),
  );
  assert.ok(
    plan.buildCommand.some((arg) =>
      arg.startsWith(
        "type=oci,dest=/tmp/hum-oci-plan-test/hum-v0.1.0-local.1-linux-arm64.oci.tar",
      ),
    ),
  );
  assert.equal(
    plan.labels["org.opencontainers.image.version"],
    "v0.1.0-local.1",
  );
  assert.equal(
    plan.labels["org.opencontainers.image.revision"],
    SAMPLE_REVISION,
  );
  assert.equal(plan.labels["org.opencontainers.image.created"], SAMPLE_CREATED);
});

test("inspectOciLayoutDir verifies blob digests and distinguishes OCI manifest digest from image ID", () => {
  const layoutDir = mkdtempSync(path.join(tmpdir(), "hum-oci-layout-test-"));
  try {
    writeFileSync(
      path.join(layoutDir, "oci-layout"),
      JSON.stringify({ imageLayoutVersion: "1.0.0" }),
    );

    const layer = writeBlob(layoutDir, "fake-layer-content");
    const config = writeBlob(
      layoutDir,
      JSON.stringify({
        os: "linux",
        architecture: "arm64",
        config: {
          Labels: {
            "org.opencontainers.image.version": "v0.1.0-local.1",
            "org.opencontainers.image.revision": SAMPLE_REVISION,
            "org.opencontainers.image.created": SAMPLE_CREATED,
            "org.opencontainers.image.source":
              "https://github.com/akinduroifedayo/hum",
          },
        },
      }),
    );
    const manifest = writeBlob(
      layoutDir,
      JSON.stringify({
        schemaVersion: 2,
        mediaType: "application/vnd.oci.image.manifest.v1+json",
        config: {
          mediaType: "application/vnd.oci.image.config.v1+json",
          digest: config.digest,
          size: config.size,
        },
        layers: [
          {
            mediaType: "application/vnd.oci.image.layer.v1.tar+gzip",
            digest: layer.digest,
            size: layer.size,
          },
        ],
      }),
    );
    const imageIndex = writeBlob(
      layoutDir,
      JSON.stringify({
        schemaVersion: 2,
        mediaType: "application/vnd.oci.image.index.v1+json",
        manifests: [
          {
            mediaType: "application/vnd.oci.image.manifest.v1+json",
            digest: manifest.digest,
            size: manifest.size,
            platform: { os: "linux", architecture: "arm64" },
          },
        ],
      }),
    );

    writeFileSync(
      path.join(layoutDir, "index.json"),
      JSON.stringify({
        schemaVersion: 2,
        mediaType: "application/vnd.oci.image.index.v1+json",
        manifests: [
          {
            mediaType: "application/vnd.oci.image.index.v1+json",
            digest: imageIndex.digest,
            size: imageIndex.size,
          },
        ],
      }),
    );

    const inspected = inspectOciLayoutDir(layoutDir);
    assert.equal(inspected.ociIndexDigest, imageIndex.digest);
    assert.equal(inspected.ociManifestDigest, manifest.digest);
    assert.equal(inspected.imageConfigDigest, config.digest);
    assert.equal(inspected.manifestDiffersFromImageId, true);
    assert.notEqual(inspected.ociManifestDigest, inspected.imageConfigDigest);
    assert.equal(inspected.targetPlatform, "linux/arm64");
    assert.equal(inspected.version, "v0.1.0-local.1");
    assert.equal(inspected.sourceRevision, SAMPLE_REVISION);
    assert.equal(inspected.created, SAMPLE_CREATED);
    assert.equal(inspected.layerCount, 1);

    // Same-length tampered layer blob must fail SHA-256 verification.
    const layerHex = layer.digest.slice("sha256:".length);
    const layerPath = path.join(layoutDir, "blobs", "sha256", layerHex);
    const originalLayer = readFileSync(layerPath);
    const tamperedLayer = Buffer.from("FAKE-layer-content", "utf8");
    assert.equal(tamperedLayer.length, originalLayer.length);
    writeFileSync(layerPath, tamperedLayer);
    assert.throws(
      () => inspectOciLayoutDir(layoutDir),
      /Layer digest mismatch/,
    );
    writeFileSync(layerPath, originalLayer);

    // Tampering with the manifest blob must fail verification.
    const manifestHex = manifest.digest.slice("sha256:".length);
    writeFileSync(path.join(layoutDir, "blobs", "sha256", manifestHex), "{}");
    assert.throws(() => inspectOciLayoutDir(layoutDir), /Digest mismatch/);
  } finally {
    rmSync(layoutDir, { recursive: true, force: true });
  }
});

test("release-image workflow keeps dry-run workflow_dispatch wired to scripts/release-oci-image.mjs", () => {
  const workflow = readFileSync(
    path.join(REPO_ROOT, ".github/workflows/release-image.yml"),
    "utf8",
  );

  assert.match(workflow, /^\s*workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^\s*pull_request:/m);
  assert.doesNotMatch(workflow, /^\s*release:/m);
  assert.doesNotMatch(workflow, /^\s*schedule:/m);
  assert.match(workflow, /^permissions:\n\s*contents:\s*read$/m);
  assert.doesNotMatch(workflow, /\bfly(?:ctl)?\s+deploy\b/);
  assert.doesNotMatch(workflow, /\bgh\s+release\b/);
  assert.doesNotMatch(workflow, /actions\/upload-artifact/);
  assert.match(workflow, /scripts\/release-oci-image\.mjs/);
});

test("Dockerfile and README include OCI release metadata and digest documentation", () => {
  const dockerfile = readFileSync(path.join(REPO_ROOT, "Dockerfile"), "utf8");
  assert.match(dockerfile, /^ARG HUM_RELEASE_VERSION=""$/m);
  assert.match(dockerfile, /^ARG HUM_RELEASE_REVISION=""$/m);
  assert.match(dockerfile, /^ARG HUM_RELEASE_CREATED=""$/m);
  assert.match(dockerfile, /org\.opencontainers\.image\.version=/);
  assert.match(dockerfile, /org\.opencontainers\.image\.revision=/);
  assert.match(dockerfile, /org\.opencontainers\.image\.created=/);

  const readme = readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
  assert.match(readme, /scripts\/release-oci-image\.mjs/);
  assert.match(readme, /OCI manifest digest/i);
  assert.match(readme, /Docker image ID/i);
});

test("assertCommittedBuildSource rejects mislabelled revisions and dirty or untracked trees", () => {
  const repoDir = mkdtempSync(path.join(tmpdir(), "hum-oci-git-guard-"));
  try {
    const git = (args) =>
      execFileSync("git", args, { cwd: repoDir, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@northwind.example"]);
    git(["config", "user.name", "Northwind Test"]);
    writeFileSync(path.join(repoDir, "tracked.txt"), "initial\n");
    git(["add", "tracked.txt"]);
    git(["commit", "-m", "initial"]);
    const head = git(["rev-parse", "HEAD"]);

    // Clean tree matching HEAD succeeds.
    assert.equal(
      assertCommittedBuildSource({ revision: head, repoRoot: repoDir }),
      head,
    );

    // Mismatched --revision is rejected.
    const wrongSha = head.startsWith("0")
      ? `1${head.slice(1)}`
      : `0${head.slice(1)}`;
    assert.throws(
      () =>
        assertCommittedBuildSource({ revision: wrongSha, repoRoot: repoDir }),
      /Revision mismatch/,
    );

    // Modified tracked file is rejected.
    writeFileSync(path.join(repoDir, "tracked.txt"), "modified\n");
    assert.throws(
      () => assertCommittedBuildSource({ revision: head, repoRoot: repoDir }),
      /Dirty working tree/,
    );
    git(["checkout", "--", "tracked.txt"]);

    // Untracked file is rejected.
    writeFileSync(path.join(repoDir, "untracked.txt"), "stray\n");
    assert.throws(
      () => assertCommittedBuildSource({ revision: head, repoRoot: repoDir }),
      /Dirty working tree/,
    );
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test("assertInspectedMatchesPlan rejects label or target platform mismatches", () => {
  const plan = buildReleasePlan({
    version: "v0.1.0-local.1",
    platform: "linux/arm64",
    revision: SAMPLE_REVISION,
    created: SAMPLE_CREATED,
    outputDir: "/tmp/hum-oci-match-test",
  });
  const matching = {
    version: "v0.1.0-local.1",
    sourceRevision: SAMPLE_REVISION,
    created: SAMPLE_CREATED,
    targetPlatform: "linux/arm64",
    manifestDiffersFromImageId: true,
  };

  assert.doesNotThrow(() => assertInspectedMatchesPlan(matching, plan));
  assert.throws(
    () =>
      assertInspectedMatchesPlan(
        { ...matching, sourceRevision: "0".repeat(40) },
        plan,
      ),
    /Inspected OCI revision/,
  );
  assert.throws(
    () => assertInspectedMatchesPlan({ ...matching, version: "v9.9.9" }, plan),
    /Inspected OCI version/,
  );
  assert.throws(
    () =>
      assertInspectedMatchesPlan(
        { ...matching, targetPlatform: "linux/amd64" },
        plan,
      ),
    /Inspected OCI platform/,
  );
});
