import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type Role, roles } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Invented sample data only.
const PART = 64 * 1024;

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
type Answer = any;

let h: SyncHarness;
let organisationId = "";
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let companyManager = "";
let companyPlanner = "";
let outsider = "";

const as = (role: Role) => tokens.get(role) ?? "";
const id = (role: Role) => people.get(role) ?? "";

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const raw = body instanceof Uint8Array;
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(token),
      ...(body === undefined
        ? {}
        : {
            "content-type": raw
              ? "application/octet-stream"
              : "application/json",
          }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    headers: res.headers,
    body: (type.includes("json") ? await res.json() : {}) as Answer,
  };
}

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function fileOf(name = "belt-change.pdf", mimeType = "application/pdf") {
  const bytes = randomBytes(PART + 10);
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    parts.push(bytes.subarray(at, at + PART));
  return {
    parts,
    meta: {
      version_id: randomUUID(),
      file_name: name,
      mime_type: mimeType,
      byte_size: bytes.length,
      part_size: PART,
      part_count: parts.length,
      digest: mediaDigest(parts.map((p) => sha256(p))),
    },
  };
}

const hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function upload(
  token: string,
  versionId: string,
  file: ReturnType<typeof fileOf>,
) {
  let last: Awaited<ReturnType<typeof call>> | undefined;
  for (const [i, part] of file.parts.entries())
    last = await call(
      token,
      "PUT",
      `/api/document-versions/${versionId}/parts/${i}`,
      part,
      { "x-hum-part-sha256": hex(part) },
    );
  assert.ok(last?.body.verified_at, JSON.stringify(last?.body));
  digests.set(versionId, file.meta.digest);
}

/** Each uploaded version's digest, which Approve sends back as the file it read. */
const digests = new Map<string, string>();

const approve = (
  token: string,
  versionId: string,
  digest = digests.get(versionId),
) =>
  call(token, "POST", `/api/document-versions/${versionId}/approve`, {
    digest,
  });

const approvedAt = async (versionId: string) =>
  (
    await h.pool.query<{ approved_at: Date | null }>(
      "SELECT approved_at FROM document_version WHERE id = $1",
      [versionId],
    )
  ).rows[0]?.approved_at;

type Owner = {
  kind: "asset" | "location" | "asset_type" | "work_order";
  id: string;
};

/** Adds a document and uploads its first version. */
async function add(
  token: string,
  owner: Owner,
  title: string,
  extra: Record<string, unknown> = {},
  file = fileOf(),
) {
  const made = await call(token, "POST", "/api/documents", {
    owner,
    title,
    file: file.meta,
    ...extra,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await upload(token, made.body.version_id, file);
  return {
    id: made.body.document_id as string,
    version: made.body.version_id as string,
  };
}

async function newVersion(
  token: string,
  documentId: string,
  file = fileOf("belt-change-v2.pdf"),
) {
  const made = await call(
    token,
    "POST",
    `/api/documents/${documentId}/versions`,
    file.meta,
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await upload(token, made.body.version_id, file);
  return made.body.version_id as string;
}

/** A site with one person in each role, a location, and an asset of a type under a parent. */
async function site(name: string) {
  const made = await h.createSite(name, [], ["Viewer"]);
  await noCloseOutRequired(h.pool, made.id);
  return withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: made.id,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: made.id,
      name: "Line 3",
    });
    const type = await createRecord(tx, "asset_type", {
      organisation_id: organisationId,
      name: `Case packer ${name}`,
    });
    const parent = await createRecord(tx, "asset", {
      site_id: made.id,
      name: "Main Conveyor C-3",
      location_id: line.id,
    });
    const asset = await createRecord(tx, "asset", {
      site_id: made.id,
      name: "Case Packer CP-04",
      location_id: line.id,
      parent_id: parent.id,
      asset_type_id: type.id,
    });
    return {
      id: made.id,
      line: line.id,
      type: type.id,
      parent: parent.id,
      asset: asset.id,
    };
  });
}

/** A work order on the site's asset (or a location), led by the Technician unless `lead` says otherwise. */
async function workOrder(
  s: Awaited<ReturnType<typeof site>>,
  place: { asset_id: string } | { location_id: string } = {
    asset_id: s.asset,
  },
  lead: Role | null = "Technician",
) {
  const made = await call(
    as("Planner"),
    "POST",
    `/api/sites/${s.id}/work-orders`,
    {
      asset_id: null,
      location_id: null,
      ...place,
      title: "Replace case packer belt",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 2,
      urgency: "normal",
    },
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const wo = made.body.work_order.id as string;
  if (lead) {
    const led = await call(as("Planner"), "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id(lead),
    });
    assert.equal(led.status, 200, JSON.stringify(led.body));
  }
  return wo;
}

async function start(wo: string) {
  await call(as("Planner"), "POST", `/api/work-orders/${wo}/plan`, {
    from: "approved",
  });
  await readyToSchedule(h.pool, id("Planner"), wo);
  await call(as("Planner"), "POST", `/api/work-orders/${wo}/schedule`, {
    from: "planned",
  });
  const started = await call(
    as("Technician"),
    "POST",
    `/api/work-orders/${wo}/start`,
    { from: "scheduled" },
  );
  assert.equal(started.status, 200, JSON.stringify(started.body));
}

const documentsOf = (token: string, wo: string) =>
  call(token, "GET", `/api/work-orders/${wo}/documents`);

const rowOf = (answer: Answer, documentId: string) =>
  (answer.body.instructions as Answer[]).find((r) => r.id === documentId);

const content = (token: string, versionId: string) =>
  call(token, "GET", `/api/document-versions/${versionId}/content`);

before(async () => {
  h = await startSyncHarness();
  organisationId = (
    await h.pool.query<{ id: string }>("SELECT id FROM organisation LIMIT 1")
  ).rows[0]?.id as string;
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  companyManager = (await h.signIn(await h.person("Kim Manager", "Manager")))
    .token;
  companyPlanner = (await h.signIn(await h.person("Lee Planner", "Planner")))
    .token;
  const elsewhere = await h.createSite("Elsewhere Plant", [], ["Viewer"]);
  const stranger = await h.person("Outsider Person");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: elsewhere.id,
      person_id: stranger,
      roles: ["Technician"],
    }),
  );
  outsider = (await h.signIn(stranger)).token;
});
after(() => h.close());

describe("work instructions on a work order (Doc rules 1, 2 and 4, #173)", () => {
  it("lets the document roles add instructions, and refuses them on Cancelled work", async () => {
    const s = await site("Instruction Plant");
    const wo = await workOrder(s);
    const owner = { kind: "work_order", id: wo } as const;
    for (const role of ["Planner", "Storekeeper", "Supervisor"] as Role[])
      await add(as(role), owner, `Steps by ${role}`);
    for (const role of ["Technician", "Team lead", "Viewer"] as Role[]) {
      const refused = await call(as(role), "POST", "/api/documents", {
        owner,
        title: "Not mine to add",
        file: fileOf().meta,
      });
      assert.equal(refused.status, 403, role);
    }
    const technicalOnWork = await call(
      as("Planner"),
      "POST",
      "/api/documents",
      {
        owner,
        kind: "technical",
        title: "Manual",
        file: fileOf().meta,
      },
    );
    assert.equal(technicalOnWork.status, 400);
    const safetyOnAsset = await call(as("Planner"), "POST", "/api/documents", {
      owner: { kind: "asset", id: s.asset },
      title: "Manual",
      safety: true,
      file: fileOf().meta,
    });
    assert.equal(safetyOnAsset.status, 400);

    const before = await workOrder(s);
    const steps = await add(
      as("Planner"),
      { kind: "work_order", id: before },
      "Belt steps",
    );
    await newVersion(as("Planner"), steps.id);
    assert.ok(
      rowOf(await documentsOf(as("Planner"), before), steps.id).use_newest,
    );
    await call(as("Planner"), "POST", `/api/work-orders/${before}/cancel`, {
      from: "approved",
      reason: "Raised twice",
    });
    assert.equal(
      rowOf(await documentsOf(as("Planner"), before), steps.id).use_newest,
      null,
      "Cancelled work offers no Use vN",
    );

    const cancelled = await workOrder(s);
    await call(as("Planner"), "POST", `/api/work-orders/${cancelled}/cancel`, {
      from: "approved",
      reason: "Raised twice",
    });
    const late = await call(as("Planner"), "POST", "/api/documents", {
      owner: { kind: "work_order", id: cancelled },
      kind: "instruction",
      title: "Too late",
      file: fileOf().meta,
    });
    assert.equal(late.status, 409);
    assert.equal(late.body.error, "work_order_locked");
  });

  it("lists instructions first, then the asset's, parent's, type's and location's documents once each", async () => {
    const s = await site("Order Plant");
    const wo = await workOrder(s);
    const steps = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Belt steps",
    );
    const old = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Old steps",
    );
    await call(as("Planner"), "POST", `/api/documents/${old.id}/archive`, {});
    const own = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Packer manual",
    );
    const gone = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Retired manual",
    );
    await call(as("Planner"), "POST", `/api/documents/${gone.id}/archive`, {});
    const parent = await add(
      as("Planner"),
      { kind: "asset", id: s.parent },
      "Conveyor layout",
    );
    const type = await add(
      companyManager,
      { kind: "asset_type", id: s.type },
      "Type sheet",
    );
    const line = await add(
      as("Planner"),
      { kind: "location", id: s.line },
      "Line wiring",
    );

    const seen = await documentsOf(as("Technician"), wo);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    assert.deepEqual(
      (seen.body.instructions as Answer[]).map((r) => [r.id, r.status]),
      [
        [steps.id, ["Issued with work order"]],
        [old.id, ["Issued with work order", "Archived"]],
      ],
    );
    assert.deepEqual(
      (seen.body.groups as Answer[]).map((g) => [
        g.source,
        g.documents.map((d: Answer) => d.id),
      ]),
      [
        ["asset", [own.id]],
        ["parent", [parent.id]],
        ["asset_type", [type.id]],
        ["location", [line.id]],
      ],
    );
    assert.equal(rowOf(seen, steps.id).open.id, steps.version);
    assert.equal(seen.body.powers.edit, false);
    assert.equal(typeof seen.body.max_file_bytes, "number");

    const onLine = await workOrder(s, { location_id: s.line });
    const lineOnly = await documentsOf(as("Viewer"), onLine);
    assert.deepEqual(
      (lineOnly.body.groups as Answer[]).map((g) => g.source),
      ["location"],
    );

    assert.equal((await documentsOf(as("Requester"), wo)).status, 404);
    assert.equal((await documentsOf(outsider, wo)).status, 404);
    assert.equal((await content(outsider, steps.version)).status, 404);
    assert.equal((await content(as("Technician"), steps.version)).status, 200);
  });
});

describe("safety procedures (Doc rule 6, AI rule 5)", () => {
  it("shows each role only what it may see, and approval never moves the issued version", async () => {
    const s = await site("Safety Plant");
    const wo = await workOrder(s);
    const lockout = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Lockout procedure",
      { kind: "instruction", safety: true },
    );

    assert.equal(
      rowOf(await documentsOf(as("Technician"), wo), lockout.id),
      undefined,
    );
    assert.equal(
      (await content(as("Technician"), lockout.version)).status,
      404,
    );
    const supervisor = rowOf(
      await documentsOf(as("Supervisor"), wo),
      lockout.id,
    );
    assert.deepEqual(supervisor.state, {
      kind: "unapproved",
      waiting: {
        version_id: lockout.version,
        number: 1,
        mime_type: "application/pdf",
        approve: true,
      },
    });
    assert.deepEqual(supervisor.status, [
      "Safety procedure",
      "Waiting for approval · not shown on field work",
    ]);
    const planner = rowOf(await documentsOf(as("Planner"), wo), lockout.id);
    assert.equal(planner.state.waiting.approve, false);
    assert.equal((await content(as("Planner"), lockout.version)).status, 200);

    for (const role of ["Planner", "Technician", "Storekeeper"] as Role[])
      assert.equal(
        (await approve(as(role), lockout.version)).body.error,
        "not_allowed",
        role,
      );
    const approved = await approve(as("Supervisor"), lockout.version);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const issued = rowOf(approved, lockout.id);
    assert.equal(issued.state.kind, "issued");
    assert.equal(issued.state.issued.approval.by_name, "Supervisor Person");
    assert.equal(issued.state.issued.approval.role, "Supervisor");
    const again = await approve(as("Manager"), lockout.version);
    assert.equal(again.status, 200);
    assert.equal(
      rowOf(again, lockout.id).state.issued.approval.role,
      "Supervisor",
    );

    const field = rowOf(await documentsOf(as("Technician"), wo), lockout.id);
    assert.equal(field.open.id, lockout.version);
    assert.equal(
      (await content(as("Technician"), lockout.version)).status,
      200,
    );

    await start(wo);
    const v2 = await newVersion(as("Planner"), lockout.id);
    const waiting = rowOf(await documentsOf(as("Admin"), wo), lockout.id);
    assert.deepEqual(waiting.state.waiting, {
      version_id: v2,
      number: 2,
      mime_type: "application/pdf",
      approve: true,
    });
    assert.ok(waiting.status.includes("v2 waiting for approval"));
    assert.equal(
      rowOf(await documentsOf(as("Technician"), wo), lockout.id).state.waiting,
      null,
    );
    assert.equal((await content(as("Technician"), v2)).status, 404);
    const detail = await call(
      as("Technician"),
      "GET",
      `/api/documents/${lockout.id}`,
    );
    assert.deepEqual(
      (detail.body.versions as Answer[]).map((v) => v.number),
      [1],
      "a field role sees only the issued, approved version",
    );

    const later = await approve(as("Admin"), v2);
    assert.equal(later.status, 200);
    assert.equal(rowOf(later, lockout.id).open.id, lockout.version);
    const after = rowOf(await documentsOf(as("Technician"), wo), lockout.id);
    assert.equal(
      after.open.id,
      lockout.version,
      "work started on v1, so it keeps v1",
    );
    assert.equal(
      (await content(as("Technician"), v2)).status,
      404,
      "an approved version the work order never issued stays off field work",
    );
    const afterDetail = await call(
      as("Technician"),
      "GET",
      `/api/documents/${lockout.id}`,
    );
    assert.deepEqual(
      (afterDetail.body.versions as Answer[]).map((v) => v.number),
      [1],
    );

    const plain = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Belt steps",
    );
    const notSafety = await approve(as("Supervisor"), plain.version);
    assert.equal(notSafety.status, 409);
    assert.equal(notSafety.body.error, "document_not_safety");
  });
});

describe("Approve vN is bound to the file Hum holds (Doc rule 6, #173)", () => {
  /** A safety procedure on its own work order, v1 uploaded and waiting. */
  async function procedure(plant: string, file = fileOf()) {
    const s = await site(plant);
    const wo = await workOrder(s);
    const made = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Lockout procedure",
      { safety: true },
      file,
    );
    return { wo, ...made };
  }

  const refused = async (
    answer: Awaited<ReturnType<typeof approve>>,
    status: number,
    error: string,
    versionId: string,
  ) => {
    assert.equal(answer.status, status, JSON.stringify(answer.body));
    assert.equal(answer.body.error, error);
    assert.equal(await approvedAt(versionId), null, "nothing was written");
  };

  it("returns 404 for an unknown version", async () => {
    const answer = await approve(
      as("Supervisor"),
      randomUUID(),
      "a".repeat(64),
    );
    assert.equal(answer.status, 404);
    assert.equal(answer.body.error, "not_found");
  });

  it("refuses an archived procedure that no longer offers approval", async () => {
    const lockout = await procedure("Bound Archive Plant");
    const archived = await call(
      as("Planner"),
      "POST",
      `/api/documents/${lockout.id}/archive`,
      {},
    );
    assert.equal(archived.status, 200);
    await refused(
      await approve(as("Supervisor"), lockout.version),
      409,
      "document_version_not_waiting",
      lockout.version,
    );
  });

  it("refuses a role without approve power: 403 not_allowed", async () => {
    const lockout = await procedure("Bound Role Plant");
    for (const role of ["Planner", "Technician", "Storekeeper"] as Role[])
      await refused(
        await approve(as(role), lockout.version),
        403,
        "not_allowed",
        lockout.version,
      );
  });

  it("refuses a version that no longer waits, a newer one being approved: 409 document_version_not_waiting", async () => {
    const lockout = await procedure("Bound Waiting Plant");
    const v2 = await newVersion(as("Planner"), lockout.id);
    assert.equal((await approve(as("Supervisor"), v2)).status, 200);
    await refused(
      await approve(as("Supervisor"), lockout.version),
      409,
      "document_version_not_waiting",
      lockout.version,
    );
  });

  it("refuses a file that isn't a PDF or image: 409 document_not_approvable", async () => {
    const lockout = await procedure(
      "Bound Type Plant",
      fileOf("lockout.docx", DOCX),
    );
    await refused(
      await approve(as("Supervisor"), lockout.version),
      409,
      "document_not_approvable",
      lockout.version,
    );
  });

  it("refuses a version whose upload never finished: 409 document_version_unverified", async () => {
    const lockout = await procedure("Bound Upload Plant");
    const file = fileOf("lockout-v2.pdf");
    const started = await call(
      as("Planner"),
      "POST",
      `/api/documents/${lockout.id}/versions`,
      file.meta,
    );
    assert.equal(started.status, 201, JSON.stringify(started.body));
    await refused(
      await approve(
        as("Supervisor"),
        started.body.version_id,
        file.meta.digest,
      ),
      409,
      "document_version_unverified",
      started.body.version_id,
    );
  });

  it("refuses a digest that isn't the stored file's, and a body with none: 409 document_digest_mismatch", async () => {
    const lockout = await procedure("Bound Digest Plant");
    const other = fileOf().meta.digest;
    for (const digest of [other, "", "not a digest", 7, null])
      await refused(
        await call(
          as("Supervisor"),
          "POST",
          `/api/document-versions/${lockout.version}/approve`,
          { digest },
        ),
        409,
        "document_digest_mismatch",
        lockout.version,
      );
    for (const body of [{}, []])
      await refused(
        await call(
          as("Supervisor"),
          "POST",
          `/api/document-versions/${lockout.version}/approve`,
          body,
        ),
        409,
        "document_digest_mismatch",
        lockout.version,
      );
    assert.equal(
      (await approve(as("Supervisor"), lockout.version)).status,
      200,
    );
  });

  it("refuses a document that isn't a safety procedure: 409 document_not_safety", async () => {
    const s = await site("Bound Plain Plant");
    const wo = await workOrder(s);
    const plain = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Belt steps",
    );
    await refused(
      await approve(as("Supervisor"), plain.version),
      409,
      "document_not_safety",
      plain.version,
    );
    const manual = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Drive manual",
    );
    await refused(
      await approve(as("Supervisor"), manual.version),
      409,
      "document_not_safety",
      manual.version,
    );
  });

  it("approves v2 by its own digest while v3 waits, and v3 still waits (2A)", async () => {
    const lockout = await procedure("Bound Newer Plant");
    assert.equal(
      (await approve(as("Supervisor"), lockout.version)).status,
      200,
    );
    const v2 = await newVersion(as("Planner"), lockout.id);
    const v3 = await newVersion(as("Planner"), lockout.id);
    await refused(
      await approve(as("Supervisor"), v2, digests.get(v3)),
      409,
      "document_digest_mismatch",
      v2,
    );
    const approved = await approve(as("Supervisor"), v2);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.ok(await approvedAt(v2));
    assert.equal(await approvedAt(v3), null);
    assert.deepEqual(rowOf(approved, lockout.id).state.waiting, {
      version_id: v3,
      number: 3,
      mime_type: "application/pdf",
      approve: true,
    });
  });

  it("answers a repeat of an approved version with the current state, whatever it sends", async () => {
    const lockout = await procedure("Bound Repeat Plant");
    const first = await approve(as("Supervisor"), lockout.version);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const at = await approvedAt(lockout.version);
    for (const body of [{ digest: digests.get(lockout.version) }, {}]) {
      const again = await call(
        as("Manager"),
        "POST",
        `/api/document-versions/${lockout.version}/approve`,
        body,
      );
      assert.equal(again.status, 200, JSON.stringify(again.body));
      assert.equal(
        rowOf(again, lockout.id).state.issued.approval.role,
        "Supervisor",
      );
    }
    assert.deepEqual(await approvedAt(lockout.version), at);
    assert.equal(
      (await approve(as("Planner"), lockout.version)).body.error,
      "not_allowed",
    );
  });

  it("names a waiting version's file type only to those who already read that version", async () => {
    const lockout = await procedure("Bound Field Plant");
    assert.equal(
      (await approve(as("Supervisor"), lockout.version)).status,
      200,
    );
    const v2 = await newVersion(
      as("Planner"),
      lockout.id,
      fileOf("lockout-v2.docx", DOCX),
    );
    const told: Role[] = [];
    for (const role of roles) {
      const answer = await documentsOf(as(role), lockout.wo);
      const waiting =
        answer.status === 200 ? rowOf(answer, lockout.id)?.state.waiting : null;
      if (!waiting) {
        assert.ok(
          !JSON.stringify(answer.body).includes(DOCX),
          `${role} is told nothing about v2`,
        );
        assert.notEqual((await content(as(role), v2)).status, 200, role);
        continue;
      }
      told.push(role);
      assert.deepEqual(
        waiting,
        {
          version_id: v2,
          number: 2,
          mime_type: DOCX,
          approve: ["Supervisor", "Manager", "Admin"].includes(role),
        },
        role,
      );
      const detail = await call(
        as(role),
        "GET",
        `/api/documents/${lockout.id}`,
      );
      assert.equal(
        (detail.body.versions as Answer[]).find((v) => v.id === v2)?.mime_type,
        DOCX,
        `${role} already reads v2's type on the document`,
      );
      assert.equal((await content(as(role), v2)).status, 200, role);
    }
    assert.deepEqual(told, [
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
      "Admin",
    ]);
  });
});

describe("Use vN (Doc rule 5)", () => {
  it("moves the work order to another version before work starts, and never after, even moved back to Scheduled", async () => {
    const s = await site("Version Plant");
    const wo = await workOrder(s);
    const steps = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Belt steps",
    );
    const v2 = await newVersion(as("Supervisor"), steps.id);
    const use = (role: Role, body: unknown) =>
      call(
        as(role),
        "POST",
        `/api/work-orders/${wo}/documents/${steps.id}/use`,
        body,
      );

    const planner = rowOf(await documentsOf(as("Planner"), wo), steps.id);
    assert.deepEqual(planner.use_newest, { version_id: v2, number: 2 });
    assert.equal(
      rowOf(await documentsOf(as("Supervisor"), wo), steps.id).use_newest,
      null,
    );

    assert.equal(
      (await use("Supervisor", { version_id: v2, seen: steps.version })).status,
      403,
    );
    const stale = await use("Planner", { version_id: v2, seen: v2 });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, "work_order_changed");
    assert.equal((await use("Planner", { version_id: v2 })).status, 400);

    const moved = await use("Planner", { version_id: v2, seen: steps.version });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(rowOf(moved, steps.id).open.id, v2);
    assert.equal(rowOf(moved, steps.id).use_newest, null);
    const repeat = await use("Planner", {
      version_id: v2,
      seen: steps.version,
    });
    assert.equal(repeat.status, 200);
    assert.equal(
      rowOf(await documentsOf(as("Technician"), wo), steps.id).open.id,
      v2,
    );

    await start(wo);
    const started = await use("Planner", {
      version_id: steps.version,
      seen: v2,
    });
    assert.equal(started.status, 409);
    assert.deepEqual(started.body, {
      error: "work_order_started",
      issued_number: 2,
    });
    const back = await call(
      as("Planner"),
      "POST",
      `/api/work-orders/${wo}/back`,
      {
        from: "in_progress",
        reason: "Wrong crew",
      },
    );
    assert.equal(back.status, 200, JSON.stringify(back.body));
    const stillStarted = await use("Planner", {
      version_id: steps.version,
      seen: v2,
    });
    assert.equal(stillStarted.body.error, "work_order_started");
    const v3 = await newVersion(as("Planner"), steps.id);
    assert.ok(v3);
    assert.equal(
      rowOf(await documentsOf(as("Planner"), wo), steps.id).use_newest,
      null,
    );
  });

  it("still moves the version while work is on hold from before it started", async () => {
    const s = await site("Held Plant");
    const wo = await workOrder(s);
    const steps = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Belt steps",
    );
    const v2 = await newVersion(as("Supervisor"), steps.id);
    const held = await call(
      as("Planner"),
      "POST",
      `/api/work-orders/${wo}/hold`,
      {
        from: "approved",
        reason_key: "parts",
      },
    );
    assert.equal(held.status, 200, JSON.stringify(held.body));
    const moved = await call(
      as("Planner"),
      "POST",
      `/api/work-orders/${wo}/documents/${steps.id}/use`,
      { version_id: v2, seen: steps.version },
    );
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(rowOf(moved, steps.id).open.id, v2);
  });

  it("moves a safety procedure only to an approved version", async () => {
    const s = await site("Safety Version Plant");
    const wo = await workOrder(s);
    const lockout = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Lockout procedure",
      { safety: true },
    );
    await approve(as("Supervisor"), lockout.version);
    const v2 = await newVersion(as("Planner"), lockout.id);
    assert.equal(
      rowOf(await documentsOf(as("Planner"), wo), lockout.id).use_newest,
      null,
    );
    const refused = await call(
      as("Planner"),
      "POST",
      `/api/work-orders/${wo}/documents/${lockout.id}/use`,
      { version_id: v2, seen: lockout.version },
    );
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "document_version_unapproved");
    await approve(as("Supervisor"), v2);
    assert.deepEqual(
      rowOf(await documentsOf(as("Planner"), wo), lockout.id).use_newest,
      { version_id: v2, number: 2 },
    );
  });
});

describe("Keep on phones (Doc rule 7)", () => {
  it("is the Planner's, on a technical document only; an asset type's needs a company Planner", async () => {
    const s = await site("Keep Plant");
    const wo = await workOrder(s);
    const manual = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Packer manual",
    );
    const keep = (token: string, documentId: string, value: unknown) =>
      call(token, "PUT", `/api/documents/${documentId}/keep-on-phones`, {
        keep: value,
      });

    assert.equal((await keep(as("Supervisor"), manual.id, true)).status, 403);
    assert.equal((await keep(as("Planner"), manual.id, "yes")).status, 400);
    const kept = await keep(as("Planner"), manual.id, true);
    assert.equal(kept.status, 200);
    assert.deepEqual(kept.body, {
      document_id: manual.id,
      keep_on_phones: true,
    });
    assert.equal((await keep(as("Planner"), manual.id, true)).status, 200);
    const listed = await call(
      as("Viewer"),
      "GET",
      `/api/assets/${s.asset}/documents`,
    );
    assert.equal(listed.body.groups[0].documents[0].keep_on_phones, true);

    const steps = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Belt steps",
    );
    const onInstruction = await keep(as("Planner"), steps.id, true);
    assert.equal(onInstruction.status, 409);
    assert.equal(onInstruction.body.error, "document_not_technical");

    const sheet = await add(
      companyManager,
      { kind: "asset_type", id: s.type },
      "Type sheet",
    );
    assert.equal((await keep(as("Planner"), sheet.id, true)).status, 403);
    assert.equal((await keep(companyPlanner, sheet.id, true)).status, 200);
  });
});

describe("the phone's documents (Doc rule 7)", () => {
  it("answers field views of the person's open assigned work and the files to keep", async () => {
    const s = await site("Phone Plant");
    const mine = await workOrder(s);
    const theirs = await workOrder(s, { asset_id: s.asset }, "Team lead");
    const unassigned = await workOrder(s, { asset_id: s.asset }, null);
    const steps = await add(
      as("Planner"),
      { kind: "work_order", id: mine },
      "Belt steps",
    );
    await newVersion(as("Planner"), steps.id);
    const lockout = await add(
      as("Planner"),
      { kind: "work_order", id: mine },
      "Lockout",
      {
        safety: true,
      },
    );
    await approve(as("Supervisor"), lockout.version);
    await newVersion(as("Planner"), lockout.id);
    const draft = await add(
      as("Planner"),
      { kind: "work_order", id: mine },
      "Draft lockout",
      {
        safety: true,
      },
    );
    const old = await add(
      as("Planner"),
      { kind: "work_order", id: mine },
      "Old steps",
    );
    await call(as("Planner"), "POST", `/api/documents/${old.id}/archive`, {});
    const manual = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Packer manual",
    );
    const manualV2 = await newVersion(as("Planner"), manual.id);
    await call(
      as("Planner"),
      "PUT",
      `/api/documents/${manual.id}/keep-on-phones`,
      { keep: true },
    );
    await add(as("Planner"), { kind: "location", id: s.line }, "Line wiring");
    const other = await add(
      as("Planner"),
      { kind: "work_order", id: theirs },
      "Their steps",
    );
    await add(
      as("Planner"),
      { kind: "work_order", id: unassigned },
      "Nobody's steps",
    );

    const phone = await call(as("Technician"), "GET", "/api/phone-documents");
    assert.equal(phone.status, 200, JSON.stringify(phone.body));
    const here = (phone.body.work_orders as Answer[]).filter(
      (w) => w.site_id === s.id,
    );
    assert.deepEqual(
      here.map((w) => w.work_order_id),
      [mine],
    );
    assert.deepEqual(
      (here[0].view.instructions as Answer[]).map((r) => r.id).sort(),
      [steps.id, lockout.id, old.id].sort(),
      "no draft safety procedure on field work",
    );
    const keep = phone.body.keep as Answer[];
    assert.ok(
      keep.every((f) => f.part_size === PART),
      "each kept file names the parts its digest was taken over",
    );
    const keptHere = keep
      .filter((f) =>
        [steps.id, lockout.id, draft.id, old.id, manual.id, other.id].includes(
          f.document_id,
        ),
      )
      .map((f) => f.version_id)
      .sort();
    assert.deepEqual(
      keptHere,
      [steps.version, lockout.version, old.version, manualV2].sort(),
    );
    const file = keep.find((f) => f.version_id === manualV2);
    const fetched = await content(as("Technician"), file.version_id);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.headers.get("etag"), `"${file.digest}"`);

    const lead = await call(as("Team lead"), "GET", "/api/phone-documents");
    assert.deepEqual(
      (lead.body.work_orders as Answer[])
        .filter((w) => w.site_id === s.id)
        .map((w) => w.work_order_id),
      [theirs],
    );
    await call(as("Planner"), "POST", `/api/work-orders/${mine}/cancel`, {
      from: "approved",
      reason: "Not needed",
    });
    const afterCancel = await call(
      as("Technician"),
      "GET",
      "/api/phone-documents",
    );
    assert.ok(
      !(afterCancel.body.work_orders as Answer[]).some(
        (w) => w.work_order_id === mine,
      ),
    );
    assert.equal((await call("", "GET", "/api/phone-documents")).status, 401);
  });
});

describe("the audit trail (Doc rule 8)", () => {
  it("shows instruction steps on the work order's Activity under Documents", async () => {
    const s = await site("Trail Plant");
    const wo = await workOrder(s);
    const steps = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Belt steps",
    );
    const v2 = await newVersion(as("Planner"), steps.id);
    await call(
      as("Planner"),
      "POST",
      `/api/work-orders/${wo}/documents/${steps.id}/use`,
      {
        version_id: v2,
        seen: steps.version,
      },
    );
    const lockout = await add(
      as("Planner"),
      { kind: "work_order", id: wo },
      "Lockout",
      {
        safety: true,
      },
    );
    await approve(as("Supervisor"), lockout.version);
    const activity = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?table=work_order&record=${wo}&activity=Documents`,
    );
    assert.equal(activity.status, 200, JSON.stringify(activity.body));
    const entries = activity.body.entries as Answer[];
    const actions = entries.map((e) => e.action);
    for (const action of [
      "Work instruction added",
      "Issued with version 1",
      "Work order moved to version 2",
      "Safety procedure approved",
    ])
      assert.ok(actions.includes(action), `${action} in ${actions}`);
    const added = entries.find(
      (e) =>
        e.action === "Work instruction added" &&
        e.fields[0]?.after === "Lockout",
    );
    assert.deepEqual(added.fields, [
      { name: "Title", before: null, after: "Lockout" },
      { name: "Safety procedure", before: null, after: "Yes" },
    ]);
    const moved = entries.find(
      (e) => e.action === "Work order moved to version 2",
    );
    assert.deepEqual(moved.fields, [
      {
        name: "Issued version",
        before: "Belt steps, version 1",
        after: "Belt steps, version 2",
      },
    ]);
    assert.equal(moved.actorRole, "Planner");
    const approved = entries.find(
      (e) => e.action === "Safety procedure approved",
    );
    assert.equal(approved.actorRole, "Supervisor");

    const manual = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Packer manual",
    );
    for (const keep of [true, false])
      await call(
        as("Planner"),
        "PUT",
        `/api/documents/${manual.id}/keep-on-phones`,
        { keep },
      );
    const asset = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?table=asset&record=${s.asset}&activity=Documents`,
    );
    const assetActions = (asset.body.entries as Answer[]).map((e) => e.action);
    assert.ok(assetActions.includes("Kept on phones"), String(assetActions));
    assert.ok(assetActions.includes("No longer kept on phones"));
  });
});
