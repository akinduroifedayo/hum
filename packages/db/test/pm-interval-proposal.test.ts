import assert from "node:assert/strict";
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

interface ProposalRow extends RecordFields {
  state: string;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  result_version_id: string | null;
  dismiss_reason: string | null;
}

describe("PM interval proposals in the database (#526)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let site: Site;
  let south: Site;
  let fan: string;
  let southFan: string;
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

  async function refused(fn: () => Promise<unknown>, code: string | RegExp) {
    await assert.rejects(fn, (err: Error) => {
      if (typeof code === "string") assert.equal(err.message, code);
      else assert.match(err.message, code);
      return true;
    });
  }

  const newPm = (assetId = fan, siteId = site.id) =>
    as(pat, (tx) =>
      createRecord<RecordFields>(tx, "pm", {
        site_id: siteId,
        asset_id: assetId,
        title: "Inspect fan belts",
        interval_days: 90,
        lead_days: 7,
        start_on: "2026-12-14",
      }),
    );
  const versionIds = async (pmId: string) =>
    (
      await pool.query<{ id: string }>(
        "SELECT id FROM pm_version WHERE pm_id = $1 ORDER BY number",
        [pmId],
      )
    ).rows.map((row) => row.id);
  const changeInterval = (pmId: string, days: number) =>
    as(pat, (tx) => updateRecord(tx, "pm", pmId, { interval_days: days }));

  const fields = (pmId: string, versionId: string, more = {}) => ({
    site_id: site.id,
    pm_id: pmId,
    pm_version_id: versionId,
    from_interval_days: 90,
    to_interval_days: 60,
    evidence: JSON.stringify({ cycles: 4 }),
    evidence_count: 3,
    ...more,
  });
  const propose = (pmId: string, versionId: string, more = {}) =>
    ai((tx) =>
      createRecord<ProposalRow>(
        tx,
        "pm_interval_proposal",
        fields(pmId, versionId, more),
      ),
    );

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, "system:migration", async (tx) => {
      const make = async (table: string, values: Record<string, unknown>) =>
        (await createRecord<RecordFields>(tx, table, values)).id;
      const org = await createRecord<Organisation>(tx, "organisation", {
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
      const hall = await make("location", { site_id: site.id, name: "Line 3" });
      fan = await make("asset", {
        site_id: site.id,
        location_id: hall,
        name: "Cooling Fan CF-07",
      });
      const yard = await make("location", { site_id: south.id, name: "Yard" });
      southFan = await make("asset", {
        site_id: south.id,
        location_id: yard,
        name: "Cooling Fan CF-01",
      });
    });
  });
  after(() => close());

  it("takes a proposal only from Hum, waiting, on a version of its own PM", async () => {
    const pm = await newPm();
    const [first] = await versionIds(pm.id);
    assert.ok(first);
    await refused(
      () =>
        as(pat, (tx) =>
          createRecord(tx, "pm_interval_proposal", fields(pm.id, first)),
        ),
      "pm_interval_proposal_kept",
    );
    await refused(
      () => propose(pm.id, first, { state: "dismissed", dismiss_reason: "No" }),
      "pm_interval_proposal_kept",
    );
    const other = await newPm();
    const [otherVersion] = await versionIds(other.id);
    assert.ok(otherVersion);
    await refused(
      () => propose(pm.id, otherVersion),
      "pm_interval_proposal_invalid",
    );
    const southPm = await newPm(southFan, south.id);
    const [southVersion] = await versionIds(southPm.id);
    assert.ok(southVersion);
    await refused(
      () => propose(southPm.id, southVersion),
      "pm_interval_proposal_invalid",
    );
    await refused(
      () => propose(pm.id, first, { to_interval_days: 90 }),
      /pm_interval_proposal_check/,
    );
    await refused(
      () => propose(pm.id, first, { to_interval_days: null }),
      /pm_interval_proposal_check/,
    );
    const made = await propose(pm.id, first);
    assert.equal(made.state, "ready");
    assert.equal(made.decided_by, null);
  });

  it("keeps one waiting proposal per PM version", async () => {
    const pm = await newPm();
    const [first] = await versionIds(pm.id);
    assert.ok(first);
    await propose(pm.id, first);
    await refused(
      () => propose(pm.id, first),
      /pm_interval_proposal_waiting_idx/,
    );
    await changeInterval(pm.id, 80);
    const [, second] = await versionIds(pm.id);
    assert.ok(second);
    await propose(pm.id, second, { from_interval_days: 80 });
  });

  it("lets only a signed-in person decide, once, and stamps who and when", async () => {
    const pm = await newPm();
    const [first] = await versionIds(pm.id);
    assert.ok(first);
    const made = await propose(pm.id, first);
    await refused(
      () =>
        ai((tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "dismissed",
            dismiss_reason: "Not now",
          }),
        ),
      "pm_interval_proposal_needs_person",
    );
    await refused(
      () =>
        as(pat, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "approved",
          }),
        ),
      /pm_interval_proposal_check/,
    );
    await refused(
      () =>
        as(pat, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "dismissed",
          }),
        ),
      /pm_interval_proposal_check/,
    );
    const other = await newPm();
    const [otherVersion] = await versionIds(other.id);
    await refused(
      () =>
        as(pat, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "approved",
            result_version_id: otherVersion,
          }),
        ),
      "pm_interval_proposal_invalid",
    );
    await refused(
      () =>
        as(pat, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "approved",
            result_version_id: first,
          }),
        ),
      "pm_interval_proposal_invalid",
    );
    await refused(
      () =>
        as(pat, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "dismissed",
            dismiss_reason: "Not now",
            to_interval_days: 45,
          }),
        ),
      "pm_interval_proposal_kept",
    );
    await changeInterval(pm.id, 60);
    const [, second] = await versionIds(pm.id);
    const approved = await as(pat, (tx) =>
      updateRecord<ProposalRow>(tx, "pm_interval_proposal", made.id, {
        state: "approved",
        result_version_id: second,
        decided_by_name: "Somebody else",
      }),
    );
    assert.equal(approved.state, "approved");
    assert.equal(approved.decided_by, pat);
    assert.equal(approved.decided_by_name, "Pat Planner");
    assert.ok(approved.decided_at instanceof Date);
    await refused(
      () =>
        as(sue, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "dismissed",
            result_version_id: null,
            dismiss_reason: "Too late",
          }),
        ),
      "pm_interval_proposal_decided",
    );
  });

  it("keeps a dismissal's reason, and nothing changes or goes afterwards", async () => {
    const pm = await newPm();
    const [first] = await versionIds(pm.id);
    assert.ok(first);
    const made = await propose(pm.id, first);
    await refused(
      () =>
        as(sue, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            state: "dismissed",
            dismiss_reason: "   ",
          }),
        ),
      /pm_interval_proposal_dismiss_reason_check/,
    );
    await refused(
      () => as(sue, (tx) => removeRecord(tx, "pm_interval_proposal", made.id)),
      "pm_interval_proposal_kept",
    );
    const dismissed = await as(sue, (tx) =>
      updateRecord<ProposalRow>(tx, "pm_interval_proposal", made.id, {
        state: "dismissed",
        dismiss_reason: "Belts were replaced last month",
      }),
    );
    assert.equal(dismissed.dismiss_reason, "Belts were replaced last month");
    assert.equal(dismissed.decided_by_name, "Sue Supervisor");
    await refused(
      () =>
        as(sue, (tx) =>
          updateRecord(tx, "pm_interval_proposal", made.id, {
            dismiss_reason: "Another reason",
          }),
        ),
      "pm_interval_proposal_decided",
    );
    await refused(
      () => as(sue, (tx) => removeRecord(tx, "pm_interval_proposal", made.id)),
      "pm_interval_proposal_decided",
    );
    await assert.rejects(
      as(sue, (tx) =>
        tx.client.query("DELETE FROM pm_interval_proposal WHERE id = $1", [
          made.id,
        ]),
      ),
    );
    const audit = await pool.query<{ action: string; created_by: string }>(
      "SELECT action, created_by FROM audit_entry WHERE record_id = $1 ORDER BY id",
      [made.id],
    );
    assert.deepEqual(
      audit.rows.map((row) => [row.action, row.created_by]),
      [
        ["create", "system:ai"],
        ["update", sue],
      ],
    );
  });
});
