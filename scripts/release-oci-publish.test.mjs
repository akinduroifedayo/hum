import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  assertCiOnlyPublishContext,
  assertPrivateGhcrVisibility,
  assertTagMatchesHead,
  buildFlyRegistryMirrorPlan,
  buildPublishPlan,
  summarizePublishMetadata,
  validateFlyAppName,
  validatePlatforms,
  validateRegistry,
  validateRepository,
  verifyFlyMirrorDestinationDigest,
} from "./release-oci-publish.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const SAMPLE_REVISION = "3ccfb83492764d62c467e40eea6b4423b8457d1c";
const SAMPLE_CREATED = "2026-12-16T17:25:41Z";
const SAMPLE_INDEX_DIGEST = `sha256:${"a".repeat(64)}`;
const SAMPLE_MANIFEST_DIGEST = `sha256:${"b".repeat(64)}`;
const SAMPLE_CONFIG_DIGEST = `sha256:${"c".repeat(64)}`;

function makeCiTagEnv(overrides = {}) {
  return {
    GITHUB_ACTIONS: "true",
    GITHUB_EVENT_NAME: "push",
    GITHUB_REF_TYPE: "tag",
    GITHUB_REF: "refs/tags/v0.1.0-ashburn.1",
    GITHUB_SHA: SAMPLE_REVISION,
    GITHUB_REPOSITORY: "akinduroifedayo/hum",
    GITHUB_WORKFLOW: "Release Image (Private OCI)",
    GITHUB_RUN_ID: "90000001",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_ACTOR: "akinduroifedayo",
    ...overrides,
  };
}

test("publish validators restrict registry to ghcr.io and validate repo and multi-arch platforms", () => {
  assert.equal(validateRegistry("ghcr.io"), "ghcr.io");
  assert.throws(() => validateRegistry("docker.io"));
  assert.throws(() => validateRegistry("registry.fly.io"));

  assert.equal(
    validateRepository("AkinduroIfedayo/Hum"),
    "akinduroifedayo/hum",
  );
  assert.throws(() => validateRepository("hum"));
  assert.throws(() => validateRepository("owner/repo/extra"));

  assert.deepEqual(validatePlatforms("linux/amd64,linux/arm64"), [
    "linux/amd64",
    "linux/arm64",
  ]);
  assert.deepEqual(validatePlatforms(["linux/amd64"]), ["linux/amd64"]);
  assert.throws(() => validatePlatforms(""));
  assert.throws(() => validatePlatforms("linux/amd64,linux/amd64"));
  assert.throws(() => validatePlatforms("linux/amd64,darwin"));
});

test("assertCiOnlyPublishContext enforces CI-only tag push provenance and blocks PRs or branches", () => {
  const ctx = assertCiOnlyPublishContext(makeCiTagEnv());
  assert.equal(ctx.tagVersion, "v0.1.0-ashburn.1");
  assert.equal(ctx.sha, SAMPLE_REVISION);
  assert.equal(ctx.repository, "akinduroifedayo/hum");

  // Non-CI local environment must be rejected.
  assert.throws(
    () =>
      assertCiOnlyPublishContext(makeCiTagEnv({ GITHUB_ACTIONS: undefined })),
    /CI-only provenance violation/,
  );

  // Pull request and workflow_dispatch events must be rejected.
  assert.throws(
    () =>
      assertCiOnlyPublishContext(
        makeCiTagEnv({ GITHUB_EVENT_NAME: "pull_request" }),
      ),
    /Refusing to publish on event "pull_request"/,
  );
  assert.throws(
    () =>
      assertCiOnlyPublishContext(
        makeCiTagEnv({ GITHUB_EVENT_NAME: "workflow_dispatch" }),
      ),
    /Refusing to publish on event "workflow_dispatch"/,
  );

  // Branch push must be rejected.
  assert.throws(
    () =>
      assertCiOnlyPublishContext(
        makeCiTagEnv({
          GITHUB_REF_TYPE: "branch",
          GITHUB_REF: "refs/heads/main",
        }),
      ),
    /Publishing requires a Git tag ref/,
  );

  // Non-SemVer and malformed SemVer tags (leading zeroes) must be rejected.
  assert.throws(
    () =>
      assertCiOnlyPublishContext(
        makeCiTagEnv({ GITHUB_REF: "refs/tags/latest" }),
      ),
    /Invalid release version/,
  );
  assert.throws(
    () =>
      assertCiOnlyPublishContext(
        makeCiTagEnv({ GITHUB_REF: "refs/tags/v01.2.3" }),
      ),
    /Invalid release version/,
  );
  assert.throws(
    () =>
      assertCiOnlyPublishContext(
        makeCiTagEnv({ GITHUB_REF: "refs/tags/v1.2.3-01" }),
      ),
    /Invalid release version/,
  );
});

test("buildPublishPlan generates dry-run local OCI plan without --push and CI-only multi-arch plan with --push", () => {
  const dryPlan = buildPublishPlan({
    publish: false,
    version: "v0.1.0-ashburn.1",
    revision: SAMPLE_REVISION,
    created: SAMPLE_CREATED,
    outputDir: "/tmp/hum-publish-dry-test",
    env: {},
  });

  assert.equal(dryPlan.publishEnabled, false);
  assert.equal(dryPlan.publishMode, "dry-run-local-oci");
  assert.equal(dryPlan.visibility, "private");
  assert.deepEqual(dryPlan.targetPlatforms, ["linux/amd64"]);
  assert.equal(
    dryPlan.imageReference,
    "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
  );
  assert.ok(!dryPlan.buildCommand.includes("--push"));
  assert.ok(
    dryPlan.buildCommand.some((arg) => arg.startsWith("type=oci,dest=")),
  );
  assert.ok(
    dryPlan.buildCommand.some((arg) =>
      arg.startsWith("manifest:org.opencontainers.image.revision="),
    ),
  );

  const ciPlan = buildPublishPlan({
    publish: true,
    created: SAMPLE_CREATED,
    outputDir: "/tmp/hum-publish-ci-test",
    env: makeCiTagEnv(),
  });

  assert.equal(ciPlan.publishEnabled, true);
  assert.equal(ciPlan.publishMode, "ci-private-ghcr");
  assert.equal(ciPlan.visibility, "private");
  assert.deepEqual(ciPlan.targetPlatforms, ["linux/amd64", "linux/arm64"]);
  assert.equal(
    ciPlan.imageReference,
    "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
  );
  assert.ok(ciPlan.buildCommand.includes("--push"));
  assert.ok(ciPlan.buildCommand.includes("--provenance=false"));
  assert.ok(ciPlan.buildCommand.includes("--sbom=false"));
  assert.ok(
    ciPlan.buildCommand.some((arg) =>
      arg.startsWith("index:org.opencontainers.image.version=v0.1.0-ashburn.1"),
    ),
  );
  assert.equal(ciPlan.provenance.ciOnly, true);
  assert.equal(ciPlan.provenance.runId, "90000001");

  // Version or revision mismatch against CI tag/SHA must fail.
  assert.throws(
    () =>
      buildPublishPlan({
        publish: true,
        version: "v9.9.9",
        created: SAMPLE_CREATED,
        env: makeCiTagEnv(),
      }),
    /Version mismatch/,
  );
  assert.throws(
    () =>
      buildPublishPlan({
        publish: true,
        revision: "0".repeat(40),
        created: SAMPLE_CREATED,
        env: makeCiTagEnv(),
      }),
    /Revision mismatch/,
  );
});

test("summarizePublishMetadata emits immutable digest references for multi-arch and single-arch builds", () => {
  const multiPlan = buildPublishPlan({
    publish: true,
    created: SAMPLE_CREATED,
    outputDir: "/tmp/hum-publish-meta-multi",
    env: makeCiTagEnv(),
  });
  const multiSummary = summarizePublishMetadata({
    plan: multiPlan,
    metadataJson: {
      "containerimage.digest": SAMPLE_INDEX_DIGEST,
      "image.name": "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
      "containerimage.descriptor": {
        mediaType: "application/vnd.oci.image.index.v1+json",
        digest: SAMPLE_INDEX_DIGEST,
      },
    },
  });

  assert.equal(multiSummary.digestKind, "oci-image-index");
  assert.equal(multiSummary.ociDigest, SAMPLE_INDEX_DIGEST);
  assert.equal(
    multiSummary.immutableDigestReference,
    `ghcr.io/akinduroifedayo/hum@${SAMPLE_INDEX_DIGEST}`,
  );
  assert.match(
    multiSummary.downstreamTemplates.selfHostByDigest,
    new RegExp(
      `HUM_IMAGE=ghcr\\.io/akinduroifedayo/hum@${SAMPLE_INDEX_DIGEST}`,
    ),
  );

  const singlePlan = buildPublishPlan({
    publish: true,
    platforms: "linux/amd64",
    created: SAMPLE_CREATED,
    outputDir: "/tmp/hum-publish-meta-single",
    env: makeCiTagEnv(),
  });
  const singleSummary = summarizePublishMetadata({
    plan: singlePlan,
    metadataJson: {
      "containerimage.digest": SAMPLE_MANIFEST_DIGEST,
      "containerimage.config.digest": SAMPLE_CONFIG_DIGEST,
      "image.name": "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
      "containerimage.descriptor": {
        mediaType: "application/vnd.oci.image.manifest.v1+json",
        digest: SAMPLE_MANIFEST_DIGEST,
      },
    },
  });

  assert.equal(singleSummary.digestKind, "oci-image-manifest");
  assert.equal(singleSummary.ociDigest, SAMPLE_MANIFEST_DIGEST);
  assert.equal(singleSummary.imageConfigDigest, SAMPLE_CONFIG_DIGEST);

  // Reject malformed digest, mismatched image name, or identical config/manifest digest.
  assert.throws(
    () =>
      summarizePublishMetadata({
        plan: multiPlan,
        metadataJson: { "containerimage.digest": "not-a-digest" },
      }),
    /Invalid or missing containerimage\.digest/,
  );
  assert.throws(
    () =>
      summarizePublishMetadata({
        plan: multiPlan,
        metadataJson: {
          "containerimage.digest": SAMPLE_INDEX_DIGEST,
          "image.name": "ghcr.io/other/repo:v0.1.0-ashburn.1",
        },
      }),
    /does not include planned reference/,
  );
  assert.throws(
    () =>
      summarizePublishMetadata({
        plan: singlePlan,
        metadataJson: {
          "containerimage.digest": SAMPLE_MANIFEST_DIGEST,
          "containerimage.config.digest": SAMPLE_MANIFEST_DIGEST,
          "image.name": "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
        },
      }),
    /must be distinct from the OCI image config digest/,
  );
});

test("assertTagMatchesHead verifies annotated and lightweight tags match HEAD and rejects mismatched or missing tags", () => {
  const repoDir = mkdtempSync(path.join(tmpdir(), "hum-oci-tag-guard-"));
  try {
    const git = (args) =>
      execFileSync("git", args, { cwd: repoDir, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@northwind.example"]);
    git(["config", "user.name", "Northwind Test"]);
    writeFileSync(path.join(repoDir, "a.txt"), "one\n");
    git(["add", "a.txt"]);
    git(["commit", "-m", "first"]);
    const firstSha = git(["rev-parse", "HEAD"]);
    git(["tag", "v0.1.0-old.1"]);

    writeFileSync(path.join(repoDir, "a.txt"), "two\n");
    git(["add", "a.txt"]);
    git(["commit", "-m", "second"]);
    const headSha = git(["rev-parse", "HEAD"]);
    git(["tag", "-a", "v0.1.0-ashburn.1", "-m", "Ashburn test candidate"]);

    // Annotated tag pointing at HEAD succeeds.
    assert.deepEqual(
      assertTagMatchesHead({
        version: "v0.1.0-ashburn.1",
        revision: headSha,
        repoRoot: repoDir,
      }),
      {
        tagRef: "refs/tags/v0.1.0-ashburn.1",
        revision: headSha,
      },
    );

    // Older tag pointing to previous commit fails.
    assert.notEqual(firstSha, headSha);
    assert.throws(
      () =>
        assertTagMatchesHead({
          version: "v0.1.0-old.1",
          revision: headSha,
          repoRoot: repoDir,
        }),
      /Tag\/revision mismatch/,
    );

    // Missing tag fails.
    assert.throws(
      () =>
        assertTagMatchesHead({
          version: "v0.1.0-missing.1",
          revision: headSha,
          repoRoot: repoDir,
        }),
      /does not exist/,
    );
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test("release-image workflow enforces tag-only private GHCR publish, test gate, least-privilege permissions, and no PR publish", () => {
  const workflow = readFileSync(
    path.join(REPO_ROOT, ".github/workflows/release-image.yml"),
    "utf8",
  );

  // Trigger boundaries: SemVer v* tags + manual dry-run only; never PRs, branches, releases, or schedules.
  assert.match(
    workflow,
    /^\s*push:\n\s*tags:\n\s*-\s*"v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+"/m,
  );
  assert.match(workflow, /^\s*workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^\s*branches:/m);
  assert.doesNotMatch(workflow, /^\s*pull_request:/m);
  assert.doesNotMatch(workflow, /^\s*pull_request_target:/m);
  assert.doesNotMatch(workflow, /^\s*release:/m);
  assert.doesNotMatch(workflow, /^\s*schedule:/m);

  // Least-privilege permissions: top-level contents: read; packages: write scoped only to publish-private-oci; never contents: write.
  assert.match(workflow, /^permissions:\n\s*contents:\s*read$/m);
  assert.doesNotMatch(workflow, /contents:\s*write/);
  const packagesWriteMatches = workflow.match(/packages:\s*write/g) ?? [];
  assert.equal(
    packagesWriteMatches.length,
    1,
    "packages: write must appear only once, scoped to publish-private-oci",
  );

  // All 3 jobs run exclusively on the sole custom `hum-release` label with no default labels or hosted fallback.
  const runsOnLines = workflow.match(/^\s*runs-on:.*$/gm) ?? [];
  assert.equal(
    runsOnLines.length,
    3,
    "expected exactly 3 runs-on declarations (test, build-oci-dry-run, publish-private-oci)",
  );
  for (const line of runsOnLines) {
    assert.equal(
      line.trim(),
      "runs-on: hum-release",
      `unexpected runner target: ${line.trim()}`,
    );
  }
  assert.doesNotMatch(
    workflow,
    /^\s*runs-on:.*\b(self-hosted|linux|x64|arm64)\b/im,
  );
  assert.doesNotMatch(workflow, /\bubuntu-/i);
  assert.doesNotMatch(workflow, /\bmacos-/i);
  assert.doesNotMatch(workflow, /\bwindows-/i);
  assert.doesNotMatch(workflow, /runs-on:\s*\$\{\{/);

  // Test gate precedes both dry-run and publish jobs, and only trusted main workflow_dispatch or v* tags may run.
  assert.match(
    workflow,
    /^\s*test:\n\s*if:\s*\(github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'\) \|\| \(github\.event_name == 'push' && github\.ref_type == 'tag' && startsWith\(github\.ref, 'refs\/tags\/v'\)\)\n\s*runs-on:\s*hum-release$/m,
  );
  assert.match(workflow, /run:\s*pnpm check/);
  assert.match(
    workflow,
    /build-oci-dry-run:\n\s*if:\s*github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'\n\s*needs:\s*test\n\s*runs-on:\s*hum-release$/m,
  );
  assert.match(
    workflow,
    /publish-private-oci:\n\s*if:\s*github\.event_name == 'push' && github\.ref_type == 'tag' && startsWith\(github\.ref, 'refs\/tags\/v'\)\n\s*needs:\s*test\n\s*runs-on:\s*hum-release$/m,
  );

  // Private GHCR only; visibility guard runs before publish; no Fly deploy, no public GitHub Release, no artifact upload.
  assert.match(workflow, /registry:\s*ghcr\.io/);
  assert.match(workflow, /scripts\/release-oci-publish\.mjs plan/);
  assert.match(
    workflow,
    /scripts\/release-oci-publish\.mjs check-private-target/,
  );
  assert.match(workflow, /scripts\/release-oci-publish\.mjs publish/);
  assert.match(workflow, /scripts\/release-oci-publish\.mjs mirror-fly/);
  assert.match(
    workflow,
    /if:\s*vars\.HUM_FLY_REGISTRY_MIRROR_ENABLED == 'true' && vars\.HUM_FLY_REGISTRY_APP != ''/,
  );
  assert.ok(
    workflow.indexOf("check-private-target") <
      workflow.indexOf("release-oci-publish.mjs publish"),
    "check-private-target must run before publish",
  );
  assert.ok(
    workflow.indexOf("release-oci-publish.mjs publish") <
      workflow.indexOf("release-oci-publish.mjs mirror-fly"),
    "mirror-fly must run only after private GHCR publish",
  );
  assert.doesNotMatch(workflow, /\bfly(?:ctl)?\s+deploy\b/);
  assert.doesNotMatch(workflow, /\bgh\s+release\b/);
  assert.doesNotMatch(workflow, /actions\/upload-artifact/);
  assert.doesNotMatch(workflow, /docker\.io/);

  // Every job must enforce exact case-sensitive refs/heads/main and strict SemVer tags BEFORE actions/checkout.
  const checkoutIndices = [
    ...workflow.matchAll(/uses:\s*actions\/checkout@v4/g),
  ].map((m) => m.index);
  assert.equal(
    checkoutIndices.length,
    3,
    "expected 3 checkout steps across the 3 jobs",
  );
  const testGuardIdx = workflow.indexOf(
    "name: Enforce exact ref and SemVer boundary before checkout",
  );
  const dryRunGuardIdx = workflow.indexOf(
    "name: Enforce exact refs/heads/main boundary before checkout",
  );
  const publishGuardIdx = workflow.indexOf(
    "name: Enforce exact SemVer release tag boundary before checkout",
  );
  assert.ok(
    testGuardIdx > 0 && testGuardIdx < checkoutIndices[0],
    "test job must enforce exact ref/SemVer guard before checkout",
  );
  assert.ok(
    dryRunGuardIdx > checkoutIndices[0] && dryRunGuardIdx < checkoutIndices[1],
    "build-oci-dry-run must enforce exact refs/heads/main guard before checkout",
  );
  assert.ok(
    publishGuardIdx > checkoutIndices[1] &&
      publishGuardIdx < checkoutIndices[2],
    "publish-private-oci must enforce exact SemVer tag guard before checkout",
  );
});

test("workflow pre-checkout guard rejects case-variant main refs and non-SemVer tags", () => {
  const workflow = readFileSync(
    path.join(REPO_ROOT, ".github/workflows/release-image.yml"),
    "utf8",
  );
  const match = workflow.match(
    /name: Enforce exact ref and SemVer boundary before checkout\n\s*shell: bash\n\s*run: \|\n([\s\S]*?)\n\s*- uses: actions\/checkout@v4/,
  );
  assert.ok(match, "pre-checkout guard script must exist in test job");
  const script = match[1].replace(/^ {10}/gm, "");

  const runGuard = (env) =>
    spawnSync("bash", ["-e", "-c", script], {
      env: { PATH: process.env.PATH ?? "", ...env },
      encoding: "utf8",
    });

  // Allowed: exact lowercase refs/heads/main on workflow_dispatch and strict SemVer tags on push.
  assert.equal(
    runGuard({
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_REF: "refs/heads/main",
    }).status,
    0,
  );
  assert.equal(
    runGuard({
      GITHUB_EVENT_NAME: "push",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF: "refs/tags/v0.1.0-rc.1",
      GITHUB_REF_NAME: "v0.1.0-rc.1",
    }).status,
    0,
  );
  assert.equal(
    runGuard({
      GITHUB_EVENT_NAME: "push",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF: "refs/tags/v1.2.3",
      GITHUB_REF_NAME: "v1.2.3",
    }).status,
    0,
  );

  // Rejected: case-variant MAIN branch, feature branch, leading-zero SemVer, bad prerelease, or pull_request.
  for (const env of [
    { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/MAIN" },
    { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/feat/x" },
    {
      GITHUB_EVENT_NAME: "push",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF: "refs/tags/v01.2.3",
      GITHUB_REF_NAME: "v01.2.3",
    },
    {
      GITHUB_EVENT_NAME: "push",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF: "refs/tags/v1.2.3-01",
      GITHUB_REF_NAME: "v1.2.3-01",
    },
    {
      GITHUB_EVENT_NAME: "push",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF: "refs/tags/v1.2.3-bad_tag",
      GITHUB_REF_NAME: "v1.2.3-bad_tag",
    },
    {
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_REF: "refs/pull/1/merge",
    },
  ]) {
    assert.notEqual(
      runGuard(env).status,
      0,
      `expected guard to reject ${JSON.stringify(env)}`,
    );
  }
});

test("assertPrivateGhcrVisibility allows only private repos with new or private GHCR packages", () => {
  assert.deepEqual(
    assertPrivateGhcrVisibility({
      repositoryPrivate: true,
      packageStatus: 404,
      packageVisibility: null,
    }),
    { status: "new-private-default", visibility: "private" },
  );
  assert.deepEqual(
    assertPrivateGhcrVisibility({
      repositoryPrivate: true,
      packageStatus: 200,
      packageVisibility: "private",
    }),
    { status: "verified-private", visibility: "private" },
  );
  assert.throws(
    () =>
      assertPrivateGhcrVisibility({
        repositoryPrivate: false,
        packageStatus: 404,
        packageVisibility: null,
      }),
    /repository must be private/,
  );
  assert.throws(
    () =>
      assertPrivateGhcrVisibility({
        repositoryPrivate: true,
        packageStatus: 200,
        packageVisibility: "public",
      }),
    /existing GHCR package visibility is "public"/,
  );
  assert.throws(
    () =>
      assertPrivateGhcrVisibility({
        repositoryPrivate: true,
        packageStatus: 403,
        packageVisibility: null,
      }),
    /Unable to verify existing GHCR package visibility \(HTTP 403\)/,
  );
});

test("buildFlyRegistryMirrorPlan stays pending by default and plans skopeo preserve-digests transfer when enabled", () => {
  const ciPlan = buildPublishPlan({
    publish: true,
    created: SAMPLE_CREATED,
    outputDir: "/tmp/hum-publish-fly-mirror",
    env: makeCiTagEnv(),
  });
  const summary = summarizePublishMetadata({
    plan: ciPlan,
    metadataJson: {
      "containerimage.digest": SAMPLE_INDEX_DIGEST,
      "image.name": "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
    },
  });

  // Emitted flyStagingByDigest must never point directly at private GHCR.
  assert.doesNotMatch(
    summary.downstreamTemplates.flyStagingByDigest,
    /ghcr\.io/,
  );
  assert.match(
    summary.downstreamTemplates.flyStagingByDigest,
    /registry\.fly\.io\/<fly-app>@<verifiedDestinationDigest>/,
  );

  // Default embedded mirror plan is strictly pending approval with no commands.
  assert.equal(summary.flyRegistryMirror.enabled, false);
  assert.equal(summary.flyRegistryMirror.status, "pending-approval");
  assert.equal(summary.flyRegistryMirror.preserveDigests, true);
  assert.equal(summary.flyRegistryMirror.copyCommand, null);
  assert.equal(summary.flyRegistryMirror.inspectCommand, null);

  // Enabled in CI: copies exact immutable digest with skopeo copy --all --preserve-digests (no rebuild).
  const enabledPlan = buildFlyRegistryMirrorPlan({
    summary,
    flyApp: "hum-ashburn-test",
    enabled: true,
    env: makeCiTagEnv(),
  });
  assert.equal(enabledPlan.enabled, true);
  assert.equal(enabledPlan.noRebuild, true);
  assert.equal(enabledPlan.preserveDigests, true);
  assert.equal(enabledPlan.ciOnly, true);
  assert.equal(
    enabledPlan.destinationTagReference,
    "registry.fly.io/hum-ashburn-test:v0.1.0-ashburn.1",
  );
  assert.equal(
    enabledPlan.destinationDigestReference,
    `registry.fly.io/hum-ashburn-test@${SAMPLE_INDEX_DIGEST}`,
  );
  assert.deepEqual(enabledPlan.copyCommand, [
    "skopeo",
    "copy",
    "--all",
    "--preserve-digests",
    `docker://ghcr.io/akinduroifedayo/hum@${SAMPLE_INDEX_DIGEST}`,
    "docker://registry.fly.io/hum-ashburn-test:v0.1.0-ashburn.1",
  ]);
  assert.deepEqual(enabledPlan.inspectCommand, [
    "skopeo",
    "inspect",
    "--format",
    "{{.Digest}}",
    "docker://registry.fly.io/hum-ashburn-test:v0.1.0-ashburn.1",
  ]);

  // Independent destination digest verification emits only verified Fly digest reference.
  const verified = verifyFlyMirrorDestinationDigest({
    mirrorPlan: enabledPlan,
    observedDestinationDigest: `${SAMPLE_INDEX_DIGEST}\n`,
  });
  assert.equal(verified.status, "verified-destination-digest");
  assert.equal(verified.verifiedDestinationDigest, SAMPLE_INDEX_DIGEST);
  assert.equal(
    verified.verifiedDestinationDigestReference,
    `registry.fly.io/hum-ashburn-test@${SAMPLE_INDEX_DIGEST}`,
  );
  assert.equal(
    verified.flyDeployCommand,
    `fly deploy --image registry.fly.io/hum-ashburn-test@${SAMPLE_INDEX_DIGEST}`,
  );

  // Mismatched or malformed destination digest must be rejected.
  assert.throws(
    () =>
      verifyFlyMirrorDestinationDigest({
        mirrorPlan: enabledPlan,
        observedDestinationDigest: SAMPLE_MANIFEST_DIGEST,
      }),
    /Destination digest mismatch/,
  );
  assert.throws(
    () =>
      verifyFlyMirrorDestinationDigest({
        mirrorPlan: enabledPlan,
        observedDestinationDigest: "not-a-digest",
      }),
    /Invalid observed Fly registry destination digest/,
  );

  // Refuses local/non-CI execution, invalid Fly app names, and non-private sources.
  assert.throws(
    () =>
      buildFlyRegistryMirrorPlan({
        summary,
        flyApp: "hum-ashburn-test",
        enabled: true,
        env: {},
      }),
    /CI-only provenance violation/,
  );
  assert.throws(() => validateFlyAppName("Invalid_App"));
  assert.throws(
    () =>
      buildFlyRegistryMirrorPlan({
        summary: { ...summary, visibility: "public" },
        flyApp: "hum-ashburn-test",
        enabled: true,
        env: makeCiTagEnv(),
      }),
    /visibility must be "private"/,
  );
});

test("no-publish mirror-fly CLI fixture verifies skopeo copy --all --preserve-digests and rejects destination digest mismatch", () => {
  const fixtureDir = mkdtempSync(
    path.join(tmpdir(), "hum-fly-mirror-fixture-"),
  );
  try {
    const ciPlan = buildPublishPlan({
      publish: true,
      created: SAMPLE_CREATED,
      outputDir: fixtureDir,
      env: makeCiTagEnv(),
    });
    const summary = summarizePublishMetadata({
      plan: ciPlan,
      metadataJson: {
        "containerimage.digest": SAMPLE_INDEX_DIGEST,
        "image.name": "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
      },
    });
    const summaryPath = path.join(fixtureDir, "publish-summary.json");
    writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

    const logPath = path.join(fixtureDir, "skopeo-calls.log");
    const stubPath = path.join(fixtureDir, "skopeo");
    writeFileSync(
      stubPath,
      [
        "#!/bin/sh",
        'printf "%s\\n" "$*" >> "$STUB_SKOPEO_LOG"',
        'if [ "$1" = "copy" ]; then exit 0; fi',
        'if [ "$1" = "inspect" ]; then printf "%s\\n" "$STUB_INSPECT_DIGEST"; exit 0; fi',
        "exit 2",
      ].join("\n"),
      "utf8",
    );
    chmodSync(stubPath, 0o755);

    const baseEnv = {
      ...process.env,
      ...makeCiTagEnv(),
      PATH: `${fixtureDir}:${process.env.PATH ?? ""}`,
      STUB_SKOPEO_LOG: logPath,
    };

    // Matching destination digest succeeds and emits fly-mirror-summary.json.
    const okRun = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, "scripts/release-oci-publish.mjs"),
        "mirror-fly",
        "--summary",
        summaryPath,
        "--fly-app",
        "hum-ashburn-test",
      ],
      {
        cwd: REPO_ROOT,
        env: { ...baseEnv, STUB_INSPECT_DIGEST: SAMPLE_INDEX_DIGEST },
        encoding: "utf8",
      },
    );
    assert.equal(okRun.status, 0, okRun.stderr);
    const mirrorSummaryPath = path.join(fixtureDir, "fly-mirror-summary.json");
    const written = JSON.parse(readFileSync(mirrorSummaryPath, "utf8"));
    assert.equal(
      written.verifiedDestinationDigestReference,
      `registry.fly.io/hum-ashburn-test@${SAMPLE_INDEX_DIGEST}`,
    );
    assert.equal(
      written.flyDeployCommand,
      `fly deploy --image registry.fly.io/hum-ashburn-test@${SAMPLE_INDEX_DIGEST}`,
    );
    const calls = readFileSync(logPath, "utf8").trim().split("\n");
    assert.equal(calls.length, 2);
    assert.equal(
      calls[0],
      `copy --all --preserve-digests docker://ghcr.io/akinduroifedayo/hum@${SAMPLE_INDEX_DIGEST} docker://registry.fly.io/hum-ashburn-test:v0.1.0-ashburn.1`,
    );
    assert.equal(
      calls[1],
      "inspect --format {{.Digest}} docker://registry.fly.io/hum-ashburn-test:v0.1.0-ashburn.1",
    );

    // Mismatched destination digest fails closed and must not write fly-mirror-summary.json.
    rmSync(mirrorSummaryPath, { force: true });
    const badRun = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, "scripts/release-oci-publish.mjs"),
        "mirror-fly",
        "--summary",
        summaryPath,
        "--fly-app",
        "hum-ashburn-test",
      ],
      {
        cwd: REPO_ROOT,
        env: { ...baseEnv, STUB_INSPECT_DIGEST: SAMPLE_MANIFEST_DIGEST },
        encoding: "utf8",
      },
    );
    assert.notEqual(badRun.status, 0);
    assert.match(badRun.stderr, /Destination digest mismatch/);
    assert.equal(existsSync(mirrorSummaryPath), false);
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
});

test("CLI rejects publish --dry-run and mirror-fly --dry-run with zero docker or skopeo calls in a valid CI tag repo", () => {
  const fixtureBase = realpathSync(
    mkdtempSync(path.join(tmpdir(), "hum-dry-run-sentinel-")),
  );
  try {
    const repoDir = path.join(fixtureBase, "repo");
    const scriptsDir = path.join(repoDir, "scripts");
    const binDir = path.join(fixtureBase, "bin");
    const outDir = path.join(fixtureBase, "out");
    mkdirSync(scriptsDir, { recursive: true });
    mkdirSync(binDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });

    copyFileSync(
      path.join(REPO_ROOT, "scripts/release-oci-image.mjs"),
      path.join(scriptsDir, "release-oci-image.mjs"),
    );
    copyFileSync(
      path.join(REPO_ROOT, "scripts/release-oci-publish.mjs"),
      path.join(scriptsDir, "release-oci-publish.mjs"),
    );

    const git = (args) =>
      execFileSync("git", args, { cwd: repoDir, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@northwind.example"]);
    git(["config", "user.name", "Northwind Test"]);
    git(["add", "scripts/"]);
    git(["commit", "-m", "release fixture"]);
    const headSha = git(["rev-parse", "HEAD"]);
    git(["tag", "v0.1.0-ashburn.1"]);

    const dockerLog = path.join(fixtureBase, "docker-calls.log");
    const dockerStub = path.join(binDir, "docker");
    writeFileSync(
      dockerStub,
      '#!/bin/sh\nprintf "%s\\n" "$*" >> "$STUB_DOCKER_LOG"\nexit 42\n',
      "utf8",
    );
    chmodSync(dockerStub, 0o755);

    const skopeoLog = path.join(fixtureBase, "skopeo-calls.log");
    const skopeoStub = path.join(binDir, "skopeo");
    writeFileSync(
      skopeoStub,
      '#!/bin/sh\nprintf "%s\\n" "$*" >> "$STUB_SKOPEO_LOG"\nexit 43\n',
      "utf8",
    );
    chmodSync(skopeoStub, 0o755);

    const ciEnv = {
      ...process.env,
      ...makeCiTagEnv({ GITHUB_SHA: headSha }),
      PATH: `${binDir}:${process.env.PATH ?? ""}`,
      STUB_DOCKER_LOG: dockerLog,
      STUB_SKOPEO_LOG: skopeoLog,
    };
    const fixtureScript = path.join(scriptsDir, "release-oci-publish.mjs");

    const publishDry = spawnSync(
      process.execPath,
      [fixtureScript, "publish", "--dry-run", "--output-dir", outDir],
      {
        cwd: repoDir,
        env: ciEnv,
        encoding: "utf8",
      },
    );
    assert.notEqual(publishDry.status, 0);
    assert.match(publishDry.stderr, /Cannot pass --dry-run to "publish"/);
    assert.equal(
      existsSync(dockerLog),
      false,
      "publish --dry-run must never invoke docker",
    );
    assert.equal(
      existsSync(skopeoLog),
      false,
      "publish --dry-run must never invoke skopeo",
    );

    const ciPlan = buildPublishPlan({
      publish: true,
      created: SAMPLE_CREATED,
      outputDir: outDir,
      env: makeCiTagEnv({ GITHUB_SHA: headSha }),
    });
    const summary = summarizePublishMetadata({
      plan: ciPlan,
      metadataJson: {
        "containerimage.digest": SAMPLE_INDEX_DIGEST,
        "image.name": "ghcr.io/akinduroifedayo/hum:v0.1.0-ashburn.1",
      },
    });
    const summaryPath = path.join(outDir, "publish-summary.json");
    writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

    const mirrorDry = spawnSync(
      process.execPath,
      [
        fixtureScript,
        "mirror-fly",
        "--dry-run",
        "--summary",
        summaryPath,
        "--fly-app",
        "hum-ashburn-test",
      ],
      {
        cwd: repoDir,
        env: ciEnv,
        encoding: "utf8",
      },
    );
    assert.notEqual(mirrorDry.status, 0);
    assert.match(mirrorDry.stderr, /Cannot pass --dry-run to "mirror-fly"/);
    assert.equal(
      existsSync(dockerLog),
      false,
      "mirror-fly --dry-run must never invoke docker",
    );
    assert.equal(
      existsSync(skopeoLog),
      false,
      "mirror-fly --dry-run must never invoke skopeo",
    );
  } finally {
    rmSync(fixtureBase, { recursive: true, force: true });
  }
});
