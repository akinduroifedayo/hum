import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  removeRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

interface DraftRow extends RecordFields {
  state: string;
  pm_id: string | null;
  requested_by_name: string;
  decided_by: string | null;
  decided_by_name: string | null;
}

const proposal = {
  fields: [
    {
      key: "title",
      value: "Clean the inlet air filter",
      why: "The manual names the task.",
      source: { kind: "description", quote: "clean the filter" },
    },
    {
      key: "interval_days",
      value: 90,
      why: "Every 3 months.",
      source: { kind: "description", quote: "every 3 months" },
    },
    { key: "estimated_hours", value: null, why: null, source: null },
    {
      key: "parts.1",
      value: { name: "Filter pad", quantity: 1 },
      why: "Listed as a spare.",
      source: null,
    },
  ],
  safety_left_out: [],
};

describe("AI PM drafts in the database (#525)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org: Organisation;
  let site: Site;
  let south: Site;
  let fanType: string;
  let fan: string;
  let pump: string;
  let pat: string;
  let sue: string;

  const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(pool, actor, async (tx) => {
      await setAuditContext(tx, {
        role: { role: "Supervisor", company: false },
      });
      return fn(tx);
    });
  const ai = <T>(fn: (tx: ActorTx) => Promise<T>) =>
    withActor(pool, "system:ai", fn);

  async function refused(fn: () => Promise<unknown>, code: string) {
    await assert.rejects(fn, (err: Error) => {
      assert.equal(err.message, code);
      return true;
    });
  }

  const newPm = (assetId = fan, siteId = site.id) =>
    as(pat, (tx) =>
      createRecord<RecordFields>(tx, "pm", {
        site_id: siteId,
        asset_id: assetId,
        title: "Inspect fan",
        interval_days: 90,
        lead_days: 7,
        start_on: "2026-12-14",
      }),
    );

  async function document(fields: Record<string, unknown>, approved = true) {
    const bytes = Buffer.from(`sample ${randomUUID()}`);
    const part = createHash("sha256").update(bytes).digest();
    return as(sue, async (tx) => {
      const doc = await createRecord<RecordFields>(tx, "document", {
        id: randomUUID(),
        organisation_id: org.id,
        ...fields,
      });
      const version = await addVersion(tx, doc.id, bytes, part);
      if (fields.safety && approved)
        await updateRecord(tx, "document_version", version, {
          approved_at: new Date(),
        });
      return { id: doc.id, version };
    });
  }

  async function addVersion(
    tx: ActorTx,
    documentId: string,
    bytes: Buffer,
    part: Buffer,
  ) {
    const version = await createRecord<RecordFields>(tx, "document_version", {
      id: randomUUID(),
      organisation_id: org.id,
      document_id: documentId,
      file_name: "cf-07.pdf",
      mime_type: "application/pdf",
      byte_size: bytes.length,
      part_size: 64 * 1024,
      part_count: 1,
      digest: createHash("sha256").update(part).digest("hex"),
    });
    await createRecord(tx, "document_part", {
      organisation_id: org.id,
      version_id: version.id,
      part_index: 0,
      byte_size: bytes.length,
      sha256: part.toString("hex"),
      data: bytes,
    });
    await updateRecord(tx, "document_version", version.id, {
      verified_at: new Date(),
    });
    return version.id;
  }

  const fromWords = (fields: Record<string, unknown> = {}) => ({
    site_id: site.id,
    asset_id: fan,
    description: "Every 3 months, clean the filter",
    language: "en",
    proposal: JSON.stringify(proposal),
    requested_by: pat,
    ...fields,
  });
  const draft = (fields: Record<string, unknown> = {}) =>
    ai((tx) => createRecord<DraftRow>(tx, "pm_ai_draft", fromWords(fields)));

  const decide = (
    actor: string,
    draftId: string,
    field: string,
    decision: string,
    saved: unknown,
  ) =>
    withActor(pool, actor, async (tx) => {
      const res = await tx.client.query<{
        seq: number;
        ai_value: unknown;
        saved_value: unknown;
        decided_by_name: string;
      }>(
        `INSERT INTO pm_ai_field (site_id, draft_id, field, decision, ai_value, saved_value)
         VALUES ($1, $2, $3, $4, '"forged"', $5)
         RETURNING seq, ai_value, saved_value, decided_by_name`,
        [
          site.id,
          draftId,
          field,
          decision,
          saved === null ? null : JSON.stringify(saved),
        ],
      );
      return res.rows[0];
    });

  const approve = (actor: string, draftId: string, pmId: string) =>
    as(actor, (tx) =>
      updateRecord<DraftRow>(tx, "pm_ai_draft", draftId, {
        state: "approved",
        pm_id: pmId,
      }),
    );

  const versions = async (pmId: string) =>
    (
      await pool.query<{
        instructions: { document_id: string; version_id: string }[];
      }>(
        "SELECT snapshot -> 'instructions' AS instructions FROM pm_version WHERE pm_id = $1 ORDER BY number",
        [pmId],
      )
    ).rows.map((row) => row.instructions);

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, "system:migration", async (tx) => {
      const make = async (table: string, fields: Record<string, unknown>) =>
        (await createRecord<RecordFields>(tx, table, fields)).id;
      org = await createRecord<Organisation>(tx, "organisation", {
        name: "Northfield Foods",
      });
      const newSite = (name: string, code: string) =>
        createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name,
          code,
          time_zone: "UTC",
          currency: "USD",
        });
      site = await newSite("Dallas Plant 02", "D02");
      south = await newSite("Austin Plant 01", "A01");
      pat = await make("person", {
        organisation_id: org.id,
        name: "Pat Planner",
      });
      sue = await make("person", {
        organisation_id: org.id,
        name: "Sue Supervisor",
      });
      fanType = await make("asset_type", {
        organisation_id: org.id,
        name: "Cooling fan",
      });
      const hall = await make("location", { site_id: site.id, name: "Line 3" });
      fan = await make("asset", {
        site_id: site.id,
        location_id: hall,
        name: "Cooling Fan CF-07",
        asset_type_id: fanType,
      });
      pump = await make("asset", {
        site_id: site.id,
        location_id: hall,
        name: "Pump P-11",
      });
    });
  });
  after(() => close());

  it("validates linked planned part scope and catalogue facts in the database", async () => {
    const pm = await newPm();
    type Part = RecordFields & {
      code: string;
      name: string;
      stock_unit: string;
    };
    const makePart = (site_id: string | null) =>
      as(pat, (tx) =>
        createRecord<Part>(tx, "part", {
          organisation_id: org.id,
          site_id,
          name: "Sample pad",
          stock_unit: "box",
        }),
      );
    const part = await makePart(south.id);
    const shared = await makePart(null);
    const link = (item: Part) => ({
      part_id: item.id,
      part_code: item.code,
      name: item.name,
      stock_unit: item.stock_unit,
      quantity: 1.25,
    });
    const write = (value: unknown) =>
      as(pat, (tx) =>
        updateRecord<RecordFields & { parts: unknown }>(tx, "pm", pm.id, {
          parts: JSON.stringify(value),
        }),
      );
    await refused(() => write([link(part)]), "pm_part_invalid");
    await refused(
      () => write([{ ...link(shared), stock_unit: "each" }]),
      "pm_part_invalid",
    );
    const planned = [{ name: "Legacy pad", quantity: 1 }, link(shared)];
    assert.deepEqual((await write(planned)).parts, planned);
  });

  it("takes a draft only from Hum, undecided, on an asset at the site", async () => {
    await refused(
      () => as(pat, (tx) => createRecord(tx, "pm_ai_draft", fromWords())),
      "pm_draft_kept",
    );
    await refused(() => draft({ site_id: south.id }), "pm_draft_invalid");
    const made = await draft({ requested_by_name: "Somebody else" });
    assert.equal(made.state, "ready");
    assert.equal(made.requested_by_name, "Pat Planner");
    assert.equal(made.pm_id, null);
  });

  it("takes a document draft only from a technical document on the asset or its type", async () => {
    const from = (version: string) =>
      draft({
        description: null,
        source_version_id: version,
        pages_read: 2,
        pages_total: 4,
      });
    const manual = (fields: Record<string, unknown>) =>
      document({ title: "CF-07 manual", kind: "technical", ...fields });
    await from((await manual({ site_id: site.id, asset_id: fan })).version);
    await from((await manual({ asset_type_id: fanType })).version);
    const other = await manual({ site_id: site.id, asset_id: pump });
    await refused(() => from(other.version), "pm_draft_invalid");
    const pm = await newPm();
    const steps = await document({
      site_id: site.id,
      pm_id: pm.id,
      title: "Steps",
      kind: "instruction",
    });
    await refused(() => from(steps.version), "pm_draft_invalid");
  });

  it("keeps each field decision in order, with Hum's value and the person's name", async () => {
    const made = await draft();
    await refused(
      () => decide("system:ai", made.id, "title", "confirmed", "x"),
      "pm_draft_needs_person",
    );
    assert.deepEqual(
      await decide(pat, made.id, "interval_days", "edited", 60),
      {
        seq: 1,
        ai_value: 90,
        saved_value: 60,
        decided_by_name: "Pat Planner",
      },
    );
    assert.deepEqual(
      await decide(sue, made.id, "estimated_hours", "edited", 2),
      {
        seq: 2,
        ai_value: null,
        saved_value: 2,
        decided_by_name: "Sue Supervisor",
      },
    );
    assert.deepEqual(await decide(sue, made.id, "parts.1", "cleared", null), {
      seq: 3,
      ai_value: { name: "Filter pad", quantity: 1 },
      saved_value: null,
      decided_by_name: "Sue Supervisor",
    });
    assert.equal(
      (await decide(pat, made.id, "parts.1", "undone", null))?.seq,
      4,
    );
    const kept = await pool.query(
      "SELECT source FROM pm_ai_field WHERE draft_id = $1 ORDER BY seq",
      [made.id],
    );
    assert.deepEqual(kept.rows[0]?.source, {
      kind: "description",
      quote: "every 3 months",
    });
    assert.equal(kept.rows[1]?.source, null);
    await assert.rejects(decide(pat, made.id, "title", "confirmed", "Other"));
    await assert.rejects(
      as(pat, (tx) => tx.client.query("DELETE FROM pm_ai_field")),
    );
    const audit = await pool.query(
      "SELECT DISTINCT created_by FROM audit_entry WHERE table_name = 'pm_ai_field' ORDER BY 1",
    );
    assert.deepEqual(
      audit.rows.map((row) => row.created_by),
      [pat, sue].sort(),
    );
  });

  it("is approved or rejected once, by a person, with its PM", async () => {
    const made = await draft();
    const pm = await newPm();
    await refused(
      () =>
        ai((tx) =>
          updateRecord(tx, "pm_ai_draft", made.id, {
            state: "approved",
            pm_id: pm.id,
          }),
        ),
      "pm_draft_needs_person",
    );
    await refused(
      () =>
        as(pat, (tx) =>
          updateRecord(tx, "pm_ai_draft", made.id, {
            state: "rejected",
            proposal: JSON.stringify({ ...proposal, fields: [] }),
          }),
        ),
      "pm_draft_kept",
    );
    const elsewhere = await newPm(pump);
    await refused(
      () => approve(sue, made.id, elsewhere.id),
      "pm_draft_invalid",
    );
    const done = await approve(sue, made.id, pm.id);
    assert.equal(done.decided_by, sue);
    assert.equal(done.decided_by_name, "Sue Supervisor");
    await refused(
      () =>
        as(pat, (tx) =>
          updateRecord(tx, "pm_ai_draft", made.id, {
            state: "rejected",
            reject_reason: "Wrong asset",
          }),
        ),
      "pm_draft_decided",
    );
    await refused(
      () => decide(pat, made.id, "title", "cleared", null),
      "pm_draft_decided",
    );
  });

  it("links only an approved safety procedure another PM at the site owns", async () => {
    const owner = await newPm();
    const pm = await newPm(pump);
    const link = (documentId: string, pmId = pm.id) =>
      as(pat, (tx) =>
        createRecord<RecordFields>(tx, "pm_procedure", {
          site_id: site.id,
          pm_id: pmId,
          document_id: documentId,
        }),
      );
    const procedure = (safety: boolean, approved: boolean) =>
      document(
        {
          site_id: site.id,
          pm_id: owner.id,
          title: "Fan lockout",
          kind: "instruction",
          safety,
        },
        approved,
      );
    const waiting = await procedure(true, false);
    await refused(() => link(waiting.id), "pm_procedure_unapproved");
    const plain = await procedure(false, false);
    await refused(() => link(plain.id), "pm_procedure_unapproved");
    const approved = await procedure(true, true);
    await refused(() => link(approved.id, owner.id), "pm_procedure_unapproved");
    await refused(
      () =>
        ai((tx) =>
          createRecord(tx, "pm_procedure", {
            site_id: site.id,
            pm_id: pm.id,
            document_id: approved.id,
          }),
        ),
      "pm_procedure_needs_person",
    );

    const early = randomUUID();
    await as(pat, async (tx) => {
      await createRecord(tx, "pm_procedure", {
        site_id: site.id,
        pm_id: early,
        document_id: approved.id,
      });
      await createRecord(tx, "pm", {
        id: early,
        site_id: site.id,
        asset_id: pump,
        title: "Inspect pump",
        interval_days: 90,
        lead_days: 7,
        start_on: "2026-12-14",
      });
    });
    assert.deepEqual(
      (await versions(early)).map((list) => list.map((i) => i.version_id)),
      [[approved.version]],
    );
    await assert.rejects(link(approved.id, randomUUID()));

    const linked = await link(approved.id);
    assert.deepEqual(
      (await versions(pm.id)).at(-1)?.map((i) => i.version_id),
      [approved.version],
    );

    const bytes = Buffer.from("sample, second version");
    const next = await as(sue, async (tx) => {
      const id = await addVersion(
        tx,
        approved.id,
        bytes,
        createHash("sha256").update(bytes).digest(),
      );
      await updateRecord(tx, "document_version", id, {
        approved_at: new Date(),
      });
      return id;
    });
    for (const id of [pm.id, owner.id])
      assert.ok(
        (await versions(id)).at(-1)?.some((i) => i.version_id === next),
      );

    await as(pat, (tx) => removeRecord(tx, "pm_procedure", linked.id));
    assert.deepEqual((await versions(pm.id)).at(-1), []);
  });
});
