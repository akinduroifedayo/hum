import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Agent proposals in the database (#572; AI rules 2, 3 and 7). Invented
// sample data only.

const SETUP = "system:test-setup";

interface Proposal extends RecordFields {
  status: string;
  work_order_id: string | null;
}

describe("agent proposals in the database (#572)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org = "";
  let planner = "";
  let bot = "";
  let botKey = "";
  let otherBot = "";
  let otherKey = "";
  let siteId = "";
  let order = "";
  let elsewhere = "";
  let keys = 0;
  // Per site, S1 then S2: a location, an asset in it and a Sent request.
  const halls: string[] = [];
  const pumps: string[] = [];
  const requests: string[] = [];

  const addAgent = (name: string) =>
    withActor(pool, SETUP, async (tx) => {
      const id = (
        await createRecord(tx, "person", { organisation_id: org, name })
      ).id;
      await createRecord(tx, "agent", { id, organisation_id: org });
      const key = await createRecord(tx, "agent_key", {
        organisation_id: org,
        agent_id: id,
        key_hash: (++keys).toString(16).padStart(64, "0"),
        last_four: "x9Q_",
      });
      return [id, key.id];
    });

  const propose = (
    fields: Record<string, unknown> = {},
    as = bot,
    key = botKey,
  ) =>
    withActor(pool, as, (tx) =>
      createRecord<Proposal>(tx, "agent_proposal", {
        site_id: siteId,
        agent_id: as,
        agent_key_id: key,
        acting_role: "Planner",
        acting_company: false,
        kind: "change",
        work_order_id: order,
        proposed: JSON.stringify({ estimated_hours: 3 }),
        reason: "Bearing noise rose",
        ...fields,
      }),
    );

  const update = (id: string, fields: Record<string, unknown>) =>
    withActor(pool, planner, (tx) =>
      updateRecord(tx, "agent_proposal", id, fields),
    );

  const pendingConfirm = (undo = new Date(Date.now() + 10_000)) => ({
    pending: "confirm",
    decided_by: planner,
    decided_at: new Date(),
    decision: JSON.stringify({ fields: {} }),
    undo_until: undo,
  });

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      org = (
        await createRecord<Organisation>(tx, "organisation", {
          name: "Example Foods Ltd",
        })
      ).id;
      planner = (
        await createRecord(tx, "person", {
          organisation_id: org,
          name: "Priya Sample",
        })
      ).id;
      const sites: string[] = [];
      const orders: string[] = [];
      for (const code of ["S1", "S2"]) {
        const site = await createRecord<Site>(tx, "site", {
          organisation_id: org,
          name: `Sample Plant ${code}`,
          code,
          time_zone: "UTC",
          currency: "EUR",
        });
        const hall = await createRecord(tx, "location", {
          site_id: site.id,
          name: "Hall 1",
        });
        sites.push(site.id);
        halls.push(hall.id);
        pumps.push(
          (
            await createRecord(tx, "asset", {
              site_id: site.id,
              location_id: hall.id,
              name: "Sample Pump P-101",
            })
          ).id,
        );
        requests.push(
          (
            await createRecord(tx, "request", {
              id: randomUUID(),
              site_id: site.id,
              location_id: hall.id,
              description: "Drip under the pump since the morning shift.",
              token_hash: (code === "S1" ? "b" : "c").repeat(64),
              device_hash: "a".repeat(64),
              ip_hash: "a".repeat(64),
            })
          ).id,
        );
        orders.push(
          (
            await createRecord(tx, "work_order", {
              site_id: site.id,
              location_id: hall.id,
              title: "Check guard",
              work_type: "corrective",
              status: "approved",
              urgency: "normal",
              priority: 3,
              target_from: new Date(),
              finish_by: new Date(),
            })
          ).id,
        );
      }
      [siteId] = sites as [string];
      [order, elsewhere] = orders as [string, string];
    });
    [bot, botKey] = (await addAgent("Plant Copilot")) as [string, string];
    [otherBot, otherKey] = (await addAgent("Parts Bot")) as [string, string];
  });
  after(() => close());

  it("is made only by an agent, as itself, with one of its own keys", async () => {
    await assert.rejects(
      propose({}, planner, botKey),
      /agent_proposal_not_agent/,
    );
    await assert.rejects(
      withActor(pool, planner, (tx) =>
        createRecord(tx, "agent_proposal", {
          site_id: siteId,
          agent_id: bot,
          agent_key_id: botKey,
          acting_role: "Planner",
          acting_company: false,
          kind: "change",
          work_order_id: order,
          proposed: JSON.stringify({ estimated_hours: 3 }),
          reason: "Bearing noise rose",
        }),
      ),
      /agent_proposal_not_agent/,
    );
    await assert.rejects(
      propose({}, bot, otherKey),
      /agent_proposal_not_agent/,
    );
    const made = await propose({}, otherBot, otherKey);
    assert.equal(made.status, "waiting");
  });

  it("starts waiting, needs a trimmed reason, and points at a work order of its own site", async () => {
    await assert.rejects(
      propose({ status: "confirmed" }),
      /agent_proposal_starts_waiting|agent_proposal_decided|agent_proposal_saved/,
    );
    for (const reason of ["", " padded ", "x".repeat(501)])
      await assert.rejects(propose({ reason }), /agent_proposal_reason_check/);
    await assert.rejects(
      propose({ work_order_id: elsewhere }),
      /agent_proposal_wrong_site/,
    );
    await assert.rejects(
      propose({ work_order_id: null }),
      /agent_proposal_work_order/,
    );
    await assert.rejects(
      propose({ kind: "create" }),
      /agent_proposal_work_order/,
    );
    const create = await propose({ kind: "create", work_order_id: null });
    assert.equal(create.work_order_id, null);
  });

  it("never changes what the agent proposed", async () => {
    const made = await propose();
    for (const fields of [
      { proposed: JSON.stringify({ estimated_hours: 9 }) },
      { reason: "Something else" },
      { acting_role: "Admin" },
      { sources: JSON.stringify([{ kind: "asset", id: order }]) },
    ])
      await assert.rejects(update(made.id, fields), /agent_proposal_fixed/);
  });

  it("records a decision whole: who and when, the values or the reason, and its Undo", async () => {
    const made = await propose();
    const { decision: _, ...noValues } = pendingConfirm();
    await assert.rejects(update(made.id, noValues), /agent_proposal_decision/);
    const { undo_until: __, ...noUndo } = pendingConfirm();
    await assert.rejects(update(made.id, noUndo), /agent_proposal_undo/);
    const { decided_by: ___, ...noDecider } = pendingConfirm();
    await assert.rejects(update(made.id, noDecider), /agent_proposal_decided/);
    await assert.rejects(
      update(made.id, {
        pending: "reject",
        decided_by: planner,
        decided_at: new Date(),
        undo_until: new Date(),
      }),
      /agent_proposal_reject_reason/,
    );
    await assert.rejects(
      update(made.id, { status: "closed" }),
      /agent_proposal_decided|agent_proposal_closed_as/,
    );
    await update(made.id, pendingConfirm());
  });

  it("keeps a final proposal as decided and never removes one", async () => {
    const waiting = await propose();
    await assert.rejects(
      withActor(pool, planner, (tx) =>
        removeRecord(tx, "agent_proposal", waiting.id),
      ),
      /agent_proposal_kept/,
    );
    const made = await propose();
    await update(made.id, {
      status: "rejected",
      decided_by: planner,
      decided_at: new Date(),
      decision_reason: "Checked on Monday",
    });
    await assert.rejects(
      update(made.id, { decision_reason: "Checked on Tuesday" }),
      /agent_proposal_decided/,
    );
    await assert.rejects(
      update(made.id, {
        status: "waiting",
        decided_by: null,
        decided_at: null,
        decision_reason: null,
      }),
      /agent_proposal_decided/,
    );
  });

  it("writes no audit entry when only the Undo clock moves", async () => {
    const made = await propose();
    await update(made.id, pendingConfirm());
    const before = (await readAuditTrail(pool, "agent_proposal", made.id))
      .length;
    await update(made.id, {
      undo_until: new Date(Date.now() + 25_000),
      undo_held_until: new Date(Date.now() + 15_000),
    });
    assert.equal(
      (await readAuditTrail(pool, "agent_proposal", made.id)).length,
      before,
    );
  });
  it("links each new kind to its own record on its own site, set once (#575)", async () => {
    const [hall, otherHall] = halls as [string, string];
    const [pump, otherPump] = pumps as [string, string];
    const [request, otherRequest] = requests as [string, string];
    const plain = { work_order_id: null };
    const made = await propose({
      ...plain,
      kind: "asset_change",
      asset_id: pump,
    });
    await propose({ ...plain, kind: "location_change", location_id: hall });
    await propose({
      ...plain,
      kind: "triage",
      request_id: request,
      proposed: JSON.stringify({ decision: "reject" }),
    });
    const created = await propose({
      ...plain,
      kind: "asset_create",
      proposed: JSON.stringify({ name: "Sample Fan F-2" }),
    });
    assert.equal(created.status, "waiting");
    await propose({
      ...plain,
      kind: "location_create",
      proposed: JSON.stringify({ name: "Hall 2" }),
    });
    for (const fields of [
      { kind: "asset_change" },
      { kind: "location_change" },
      { kind: "triage" },
      { kind: "asset_create", asset_id: pump },
      { kind: "location_create", location_id: hall },
      { kind: "asset_change", asset_id: pump, location_id: hall },
      { kind: "triage", request_id: request, work_order_id: order },
      { kind: "change", work_order_id: order, asset_id: pump },
    ])
      await assert.rejects(
        propose({ ...plain, ...fields }),
        /agent_proposal_work_order/,
        JSON.stringify(fields),
      );
    for (const fields of [
      { kind: "asset_change", asset_id: otherPump },
      { kind: "location_change", location_id: otherHall },
      { kind: "triage", request_id: otherRequest },
    ])
      await assert.rejects(
        propose({ ...plain, ...fields }),
        /agent_proposal_wrong_site/,
        JSON.stringify(fields),
      );
    await assert.rejects(
      update(made.id, { asset_id: otherPump }),
      /agent_proposal_fixed/,
    );
  });

  it("links a confirmed create to what it made, and a triage approve to its work order (#575)", async () => {
    const [hall] = halls as [string];
    const [request] = requests as [string];
    const decided = {
      status: "confirmed",
      decided_by: planner,
      decided_at: new Date(),
      decision: JSON.stringify({ fields: {} }),
    };
    const location = await propose({
      work_order_id: null,
      kind: "location_create",
      proposed: JSON.stringify({ name: "Hall 3" }),
    });
    await assert.rejects(
      update(location.id, decided),
      /agent_proposal_work_order/,
    );
    await update(location.id, { ...decided, location_id: hall });
    const approve = await propose({
      work_order_id: null,
      kind: "triage",
      request_id: request,
      proposed: JSON.stringify({ decision: "approve", title: "Fix drip" }),
    });
    await assert.rejects(
      update(approve.id, decided),
      /agent_proposal_work_order/,
    );
    await update(approve.id, { ...decided, work_order_id: order });
    const reject = await propose({
      work_order_id: null,
      kind: "triage",
      request_id: request,
      proposed: JSON.stringify({ decision: "reject" }),
    });
    await assert.rejects(
      update(reject.id, { ...decided, work_order_id: order }),
      /agent_proposal_work_order/,
    );
    await update(reject.id, decided);
  });

  it("requires a status move to link only its own site's work order (#1474)", async () => {
    const move = { kind: "status_move" };
    const made = await propose(move);
    assert.equal(made.work_order_id, order);
    await assert.rejects(
      propose({ ...move, work_order_id: null }),
      /agent_proposal_status_move/,
    );
    await assert.rejects(
      propose({ ...move, asset_id: pumps[0] }),
      /agent_proposal_status_move/,
    );
    await assert.rejects(
      propose({ ...move, work_order_id: elsewhere }),
      /agent_proposal_wrong_site/,
    );
    await assert.rejects(
      update(made.id, { work_order_id: null }),
      /agent_proposal_fixed/,
    );
  });

  it("links a confirmed request to what it made, once and on its own site, and nothing else (#1475)", async () => {
    const [request, otherRequest] = requests as [string, string];
    const ask = {
      kind: "request_create",
      work_order_id: null,
      proposed: JSON.stringify({ description: "Guard rattles" }),
    };
    const decided = {
      status: "confirmed",
      decided_by: planner,
      decided_at: new Date(),
      decision: JSON.stringify({ fields: {} }),
    };
    const made = await propose(ask);
    await assert.rejects(
      update(made.id, decided),
      /agent_proposal_request_create/,
      "confirmed without its request",
    );
    await assert.rejects(
      update(made.id, { request_id: request }),
      /agent_proposal_request_create/,
      "a request before it is confirmed",
    );
    await assert.rejects(
      update(made.id, { ...decided, request_id: otherRequest }),
      /agent_proposal_wrong_site/,
    );
    await update(made.id, { ...decided, request_id: request });
    await assert.rejects(
      update(made.id, { request_id: otherRequest }),
      /agent_proposal_fixed/,
      "a second request",
    );
    await assert.rejects(
      update(made.id, { request_id: null }),
      /agent_proposal_fixed/,
    );

    // The checks alone, with every trigger off, and then each other kind.
    const { rows: kinds } = await pool.query<{ kind: string }>(
      `SELECT (regexp_matches(pg_get_constraintdef(oid), '''([^'']+)''', 'g'))[1] AS kind
       FROM pg_constraint WHERE conname = 'agent_proposal_kind_check'`,
    );
    const others = kinds.map((k) => k.kind).filter((k) => k !== ask.kind);
    assert.equal(others.length, 13);
    const links: Record<string, string[]> = {
      change: ["work_order_id"],
      priority: ["work_order_id"],
      asset_change: ["asset_id"],
      location_change: ["location_id"],
      triage: ["request_id"],
      meter_reading: ["meter_id", "asset_id"],
      comment: ["work_order_id"],
      comment_edit: ["work_order_id", "comment_id"],
      comment_withdraw: ["work_order_id", "comment_id"],
      status_move: ["work_order_id"],
    };
    const client = await pool.connect();
    const stored = async (kind: string, linked: string[]) => {
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL session_replication_role = replica");
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO agent_proposal (site_id, agent_id, agent_key_id, acting_role,
             acting_company, kind, proposed, reason${linked.map((l) => `, ${l}`).join("")})
           VALUES ($1, $2, $3, 'Planner', false, $4, '{}', 'Bearing noise rose'
             ${linked.map(() => ", $5").join("")})
           RETURNING id`,
          [siteId, bot, botKey, kind, ...(linked.length ? [request] : [])],
        );
        await client.query("COMMIT");
        return rows[0]?.id as string;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    };
    try {
      for (const link of [
        "work_order_id",
        "asset_id",
        "location_id",
        "request_id",
        "meter_id",
        "comment_id",
      ])
        await assert.rejects(
          stored(ask.kind, [link]),
          /agent_proposal_(request_create|meter|comment)"/,
          link,
        );
      for (const kind of others)
        await assert.rejects(
          update(await stored(kind, links[kind] ?? []), {
            request_id: otherRequest,
          }),
          /agent_proposal_fixed/,
          kind,
        );
    } finally {
      client.release();
    }
  });

  it("closes a proposal as retired or as decided by hand (#575)", async () => {
    const [pump] = pumps as [string];
    const [request] = requests as [string];
    const closed = (closed_as: string) => ({
      status: "closed",
      closed_as,
      decided_by: planner,
      decided_at: new Date(),
    });
    const onAsset = await propose({
      work_order_id: null,
      kind: "asset_change",
      asset_id: pump,
    });
    await update(onAsset.id, closed("retired"));
    const onRequest = await propose({
      work_order_id: null,
      kind: "triage",
      request_id: request,
      proposed: JSON.stringify({ decision: "merge" }),
    });
    await update(onRequest.id, closed("request_decided"));
    const other = await propose();
    await assert.rejects(
      update(other.id, closed("forgotten")),
      /agent_proposal_closed_as_check/,
    );
  });

  it("keeps a program's comments on work orders, and an edit on its own comment there (#1473)", async () => {
    const comment = (as: string, on: Record<string, unknown>) =>
      withActor(pool, as, async (tx) => {
        const id = randomUUID();
        await createRecord(tx, "comment", {
          id,
          site_id: siteId,
          to_requester: false,
          ...on,
        });
        await createRecord(tx, "comment_version", {
          id,
          site_id: siteId,
          comment_id: id,
          number: 1,
          kind: "post",
          body: "Same fault as last week",
          mentions: JSON.stringify([]),
        });
        return id;
      });
    await assert.rejects(
      comment(bot, { asset_id: pumps[0] }),
      /comment_needs_person/,
    );
    await assert.rejects(
      comment(bot, { request_id: requests[0], to_requester: true }),
      /comment_needs_person/,
    );
    await comment(planner, { asset_id: pumps[0] });
    const own = await comment(bot, { work_order_id: order });
    const words = {
      proposed: JSON.stringify({ comment: "Same fault", mentions: [] }),
    };
    const edit = { kind: "comment_edit", ...words };
    await propose({ kind: "comment", ...words });
    const made = await propose({ ...edit, comment_id: own });
    assert.equal(made.work_order_id, order);
    for (const bad of [
      { kind: "comment", ...words, comment_id: own },
      { kind: "comment", ...words, work_order_id: null },
      edit,
      { comment_id: own },
    ])
      await assert.rejects(propose(bad), /agent_proposal_(comment|work_order)/);
    for (const theirs of [
      await comment(planner, { work_order_id: order }),
      await comment(otherBot, { work_order_id: order }),
    ])
      await assert.rejects(
        propose({ ...edit, comment_id: theirs }),
        /comment_not_author/,
      );
    const again = await comment(bot, { work_order_id: order });
    await assert.rejects(
      update(made.id, { comment_id: again }),
      /agent_proposal_fixed/,
    );
  });
});
