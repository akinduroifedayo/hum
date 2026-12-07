import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const SETUP = "system:test-setup";
const PAT = "00000000-0000-4000-8000-0000000000b1";
const SUE = "00000000-0000-4000-8000-0000000000b2";
const PART = 64 * 1024;

type Role = "Technician" | "Planner" | "Supervisor" | "Manager" | "Admin";

interface Document extends RecordFields {
  kind: string;
  safety: boolean;
  issued_version_id: string | null;
  keep_on_phones: boolean;
  archived_at: Date | null;
}
interface DocumentVersion extends RecordFields {
  number: number | null;
  verified_at: Date | null;
  approved_at: Date | null;
  approved_by: string | null;
  approved_by_name: string | null;
  approved_role: string | null;
}
interface WorkOrder extends RecordFields {
  status: string;
}

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest();

function fileOf(byteSize = PART + 10) {
  const bytes = new Uint8Array(byteSize).map((_, i) => i % 251);
  const parts: Buffer[] = [];
  for (let at = 0; at < byteSize; at += PART)
    parts.push(Buffer.from(bytes.subarray(at, at + PART)));
  const digest = createHash("sha256")
    .update(Buffer.concat(parts.map(sha)))
    .digest("hex");
  return { byteSize, parts, digest };
}

const refused = (promise: Promise<unknown>, message: string) =>
  assert.rejects(promise, (err: Error) => {
    assert.equal(err.message, message);
    return true;
  });

describe("work instructions in the database (#173)", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let org: Organisation;
  let north: Site;
  let south: Site;
  let hall = "";
  let southHall = "";
  let motor = "";
  let shift = "";

  const as = <T>(
    actor: string,
    role: Role | null,
    fn: (tx: ActorTx) => Promise<T>,
  ) =>
    withActor(appPool, actor, async (tx) => {
      if (role) await setAuditContext(tx, { role: { role, company: false } });
      return fn(tx);
    });

  const newOrder = (siteId = north.id, locationId = hall) =>
    as(PAT, "Planner", (tx) =>
      createRecord<WorkOrder>(tx, "work_order", {
        site_id: siteId,
        location_id: locationId,
        title: "Replace belt",
        work_type: "corrective",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      }),
    );

  const move = (id: string, status: string, reason = "") =>
    as(PAT, "Planner", async (tx) => {
      if (reason)
        await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
          reason,
        ]);
      return updateRecord<WorkOrder>(tx, "work_order", id, {
        status,
        ...(status === "scheduled"
          ? { scheduled_day: "2026-12-07", scheduled_shift_id: shift }
          : {}),
      });
    });

  const walk = async (id: string, statuses: string[]) => {
    for (const status of statuses) await move(id, status);
  };

  const addDocument = (fields: Record<string, unknown>, siteId = north.id) =>
    as(PAT, "Planner", (tx) =>
      createRecord<Document>(tx, "document", {
        id: randomUUID(),
        organisation_id: org.id,
        site_id: siteId,
        title: "Belt change steps",
        ...fields,
      }),
    );

  const instruction = (workOrderId: string, safety = false) =>
    addDocument({ work_order_id: workOrderId, kind: "instruction", safety });

  /** Uploads and verifies a new version of the document as its author. */
  const upload = (documentId: string) =>
    as(PAT, "Planner", async (tx) => {
      const file = fileOf();
      const version = await createRecord<DocumentVersion>(
        tx,
        "document_version",
        {
          id: randomUUID(),
          organisation_id: org.id,
          document_id: documentId,
          file_name: "belt-change.pdf",
          mime_type: "application/pdf",
          byte_size: file.byteSize,
          part_size: PART,
          part_count: file.parts.length,
          digest: file.digest,
        },
      );
      for (const [i, data] of file.parts.entries())
        await createRecord(tx, "document_part", {
          organisation_id: org.id,
          version_id: version.id,
          part_index: i,
          byte_size: data.length,
          sha256: sha(data).toString("hex"),
          data,
        });
      return updateRecord<DocumentVersion>(tx, "document_version", version.id, {
        verified_at: new Date(),
      });
    });

  const approve = (versionId: string, actor = SUE, role: Role = "Supervisor") =>
    as(actor, role, (tx) =>
      updateRecord<DocumentVersion>(tx, "document_version", versionId, {
        approved_at: new Date("2000-01-01"),
        approved_by: "someone else",
      }),
    );

  const use = (documentId: string, versionId: string) =>
    as(PAT, "Planner", (tx) =>
      updateRecord<Document>(tx, "document", documentId, {
        issued_version_id: versionId,
      }),
    );

  const issued = async (documentId: string) =>
    (
      await pool.query<{ issued_version_id: string | null }>(
        "SELECT issued_version_id FROM document WHERE id = $1",
        [documentId],
      )
    ).rows[0]?.issued_version_id;

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      org = await createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      });
      for (const [id, name] of [
        [PAT, "Pat Planner"],
        [SUE, "Sue Supervisor"],
      ])
        await createRecord(tx, "person", {
          id,
          organisation_id: org.id,
          name,
        });
      north = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "North Plant",
        code: "NP",
        time_zone: "UTC",
        currency: "USD",
      });
      south = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "South Plant",
        code: "SP",
        time_zone: "UTC",
        currency: "USD",
      });
      hall = (
        await createRecord<RecordFields>(tx, "location", {
          site_id: north.id,
          name: "Hall 1",
        })
      ).id;
      southHall = (
        await createRecord<RecordFields>(tx, "location", {
          site_id: south.id,
          name: "Hall 9",
        })
      ).id;
      motor = (
        await createRecord<RecordFields>(tx, "asset", {
          site_id: north.id,
          location_id: hall,
          name: "Drive Motor M-304",
        })
      ).id;
      shift = (
        await createRecord<RecordFields>(tx, "site_shift", {
          site_id: north.id,
          name: "Day shift",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5],
          effective_on: "2026-11-30",
        })
      ).id;
      const workTypes = [
        "breakdown",
        "corrective",
        "preventive",
        "inspection",
        "safety",
        "improvement",
      ];
      await createRecord(tx, "site_closeout_setting", {
        site_id: north.id,
        rules: JSON.stringify(
          Object.fromEntries(
            workTypes.map((t) => [
              t,
              { required: [], close_automatically: false },
            ]),
          ),
        ),
        lists: JSON.stringify(
          Object.fromEntries(
            workTypes.map((t) => [t, { problem: [], cause: [], remedy: [] }]),
          ),
        ),
      });
    });
  });
  after(() => close());

  it("an instruction belongs to a live work order in its site, and a work order owns only instructions", async () => {
    const order = await newOrder();
    const made = await instruction(order.id);
    assert.equal(made.kind, "instruction");
    assert.equal(made.issued_version_id, null);
    await refused(
      addDocument({ work_order_id: order.id, kind: "instruction" }, south.id),
      "document_owner_missing",
    );
    await assert.rejects(
      addDocument({ work_order_id: order.id }),
      /document_instruction_owner/,
    );
    await assert.rejects(
      addDocument({ asset_id: motor, kind: "instruction" }),
      /document_instruction_owner/,
    );
    await assert.rejects(
      addDocument({ asset_id: motor, safety: true }),
      /document_safety/,
    );
    await assert.rejects(
      addDocument({
        work_order_id: order.id,
        asset_id: motor,
        kind: "instruction",
      }),
      /document_one_owner/,
    );
    const southOrder = await newOrder(south.id, southHall);
    await refused(instruction(southOrder.id), "document_owner_missing");
  });

  it("refuses a new instruction on Closed or Cancelled work, and keeps the safety mark and owner fixed", async () => {
    const cancelled = await newOrder();
    await move(cancelled.id, "cancelled", "Not needed");
    await refused(instruction(cancelled.id), "work_order_locked");

    const closed = await newOrder();
    await walk(closed.id, [
      "planned",
      "scheduled",
      "in_progress",
      "complete",
      "closed",
    ]);
    await refused(instruction(closed.id), "work_order_locked");

    const open = await newOrder();
    const doc = await instruction(open.id);
    await refused(
      as(PAT, "Planner", (tx) =>
        updateRecord(tx, "document", doc.id, { safety: true }),
      ),
      "document_fixed",
    );
    const other = await newOrder();
    await refused(
      as(PAT, "Planner", (tx) =>
        updateRecord(tx, "document", doc.id, { work_order_id: other.id }),
      ),
      "document_fixed",
    );
  });

  it("issues an instruction with its first verified version; only Use vN moves it, and never once work has started", async () => {
    const order = await newOrder();
    const doc = await instruction(order.id);
    const v1 = await upload(doc.id);
    assert.equal(await issued(doc.id), v1.id);
    const v2 = await upload(doc.id);
    assert.equal(await issued(doc.id), v1.id, "a new version never moves it");

    await use(doc.id, v2.id);
    assert.equal(await issued(doc.id), v2.id);
    await use(doc.id, v1.id);
    assert.equal(await issued(doc.id), v1.id);

    await refused(
      as(PAT, "Planner", (tx) =>
        updateRecord(tx, "document", doc.id, { issued_version_id: null }),
      ),
      "document_fixed",
    );
    const elsewhere = await instruction(order.id);
    const foreign = await upload(elsewhere.id);
    await refused(use(doc.id, foreign.id), "document_version_unknown");

    await walk(order.id, ["planned", "scheduled", "in_progress"]);
    await refused(use(doc.id, v2.id), "work_order_started");
    await move(order.id, "scheduled", "Wrong crew");
    await refused(use(doc.id, v2.id), "work_order_started");
    assert.equal(await issued(doc.id), v1.id);
  });

  it("refuses Use vN on Cancelled work, and archiving keeps the issued version", async () => {
    const order = await newOrder();
    const doc = await instruction(order.id);
    const v1 = await upload(doc.id);
    const v2 = await upload(doc.id);
    await move(order.id, "cancelled", "Duplicate");
    await refused(use(doc.id, v2.id), "work_order_locked");

    const kept = await newOrder();
    const archived = await instruction(kept.id);
    const first = await upload(archived.id);
    await as(PAT, "Planner", (tx) =>
      updateRecord(tx, "document", archived.id, { archived_at: new Date() }),
    );
    assert.equal(await issued(archived.id), first.id);
    assert.equal(await issued(doc.id), v1.id);
  });

  it("issues an instruction added to work already in progress with its first version", async () => {
    const order = await newOrder();
    await walk(order.id, ["planned", "scheduled", "in_progress"]);
    const doc = await instruction(order.id);
    const v1 = await upload(doc.id);
    assert.equal(await issued(doc.id), v1.id);
  });

  it("approves a verified safety version once, by a person acting as Supervisor, Manager or Admin", async () => {
    const order = await newOrder();
    const doc = await instruction(order.id, true);
    const v1 = await upload(doc.id);
    assert.equal(await issued(doc.id), null, "verified is not approved");

    await refused(
      approve(v1.id, PAT, "Planner"),
      "document_approval_role_refused",
    );
    await refused(
      approve(v1.id, PAT, "Technician"),
      "document_approval_role_refused",
    );
    await refused(
      approve(v1.id, "system:migration", "Supervisor"),
      "document_approval_needs_person",
    );
    await refused(
      as(SUE, "Supervisor", async (tx) => {
        await setAuditContext(tx, { source: "agent" });
        return updateRecord(tx, "document_version", v1.id, {
          approved_at: new Date(),
        });
      }),
      "document_approval_needs_person",
    );

    const approved = await approve(v1.id);
    assert.equal(approved.approved_by, SUE);
    assert.equal(approved.approved_by_name, "Sue Supervisor");
    assert.equal(approved.approved_role, "Supervisor");
    assert.ok((approved.approved_at as Date).getFullYear() > 2000);
    assert.equal(await issued(doc.id), v1.id, "the first approval issues it");

    await refused(approve(v1.id, SUE, "Manager"), "document_version_fixed");
    await refused(
      as(SUE, "Supervisor", (tx) =>
        updateRecord(tx, "document_version", v1.id, { approved_at: null }),
      ),
      "document_version_fixed",
    );

    const v2 = await upload(doc.id);
    await approve(v2.id, SUE, "Admin");
    assert.equal(
      await issued(doc.id),
      v1.id,
      "a later approval never moves it",
    );
    const v3 = await upload(doc.id);
    await refused(use(doc.id, v3.id), "document_version_unapproved");
    await use(doc.id, v2.id);
    assert.equal(await issued(doc.id), v2.id);
  });

  it("approves only a verified version of a live safety procedure", async () => {
    const order = await newOrder();
    const plain = await instruction(order.id);
    const plainVersion = await upload(plain.id);
    await refused(approve(plainVersion.id), "document_not_safety");

    const safety = await instruction(order.id, true);
    const unverified = await as(PAT, "Planner", (tx) =>
      createRecord<DocumentVersion>(tx, "document_version", {
        id: randomUUID(),
        organisation_id: org.id,
        document_id: safety.id,
        file_name: "lockout.pdf",
        mime_type: "application/pdf",
        byte_size: 10,
        part_size: PART,
        part_count: 1,
        digest: "0".repeat(64),
        approved_at: new Date(),
      }),
    );
    assert.equal(unverified.approved_at, null);
    await refused(approve(unverified.id), "document_version_unverified");

    const verified = await upload(safety.id);
    await as(PAT, "Planner", (tx) =>
      updateRecord(tx, "document", safety.id, { archived_at: new Date() }),
    );
    await refused(approve(verified.id), "document_archived");
  });

  it("keeps Keep on phones off on a create, and only on a technical document", async () => {
    const order = await newOrder();
    const doc = await instruction(order.id);
    await refused(
      as(PAT, "Planner", (tx) =>
        updateRecord(tx, "document", doc.id, { keep_on_phones: true }),
      ),
      "document_not_technical",
    );
    const manual = await addDocument({ asset_id: motor, keep_on_phones: true });
    assert.equal(manual.keep_on_phones, false);
    const kept = await as(PAT, "Planner", (tx) =>
      updateRecord<Document>(tx, "document", manual.id, {
        keep_on_phones: true,
      }),
    );
    assert.equal(kept.keep_on_phones, true);
  });

  it("puts an instruction's entries on its work order in the audit trail", async () => {
    const order = await newOrder();
    const doc = await instruction(order.id);
    await upload(doc.id);
    const owner = await pool.query<{ kind: string; id: string }>(
      "SELECT * FROM hum_document_owner($1)",
      [doc.id],
    );
    assert.deepEqual(owner.rows[0], { kind: "work_order", id: order.id });
    const trail = await readAuditTrail(pool, "document", doc.id);
    assert.deepEqual(
      trail.map((e) => e.action),
      ["create", "update"],
      "the create, then the issued version",
    );
  });
});
