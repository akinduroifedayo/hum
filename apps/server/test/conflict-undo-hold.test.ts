import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, withActor } from "@hum/db";
import type { Change, Json, Receipt } from "@hum/sync";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * Undo after a web choice (#76, DESIGN.md #57): 10 seconds of unpaused
 * time, paused while the toast has hover or focus. Hum keeps the time left,
 * on its own clock, for the chooser's browser.
 */
describe("Undo time Hum keeps for the chooser's browser (#76)", () => {
  let h: SyncHarness;
  let site: Site;
  let ADA: string;
  let PIA: string;
  let adaToken: string;
  let piaToken: string;
  let clock = Date.now();
  const tick = (ms: number) => {
    clock += ms;
  };

  before(async () => {
    h = await startSyncHarness({ now: () => clock });
    ADA = h.admin;
    PIA = await h.person("Pia Planner");
    site = await h.createSite("Hold Plant", []);
    await withActor(h.pool, ADA, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: PIA,
        roles: ["Supervisor"],
      }),
    );
    adaToken = (await h.signIn(ADA)).token;
    piaToken = (await h.signIn(PIA)).token;
  });
  after(() => h.close());

  async function push(
    token: string,
    change: Omit<Change, "change_id" | "made_at" | "site_id">,
  ): Promise<Receipt> {
    const { receipts } = await h.httpTransport(token).push({
      changes: [
        {
          change_id: randomUUID(),
          made_at: new Date(clock).toISOString(),
          site_id: site.id,
          ...change,
        },
      ],
    });
    assert.ok(receipts[0]);
    return receipts[0];
  }

  const rename = (token: string, id: string, name: string, base: number) =>
    push(token, {
      table: "location",
      record_id: id,
      op: "update",
      fields: { name },
      base: { name: base },
    });

  async function location(id: string) {
    const res = await h.pool.query<{ name: string; v: number }>(
      "SELECT name, (field_versions ->> 'name')::int AS v FROM location WHERE id = $1",
      [id],
    );
    const row = res.rows[0];
    assert.ok(row);
    return row;
  }

  /** Ada renames it in Hum, Pia's stale device clashes, and Pia keeps her device's value. */
  async function chosen() {
    const id = randomUUID();
    const made = await push(adaToken, {
      table: "location",
      record_id: id,
      op: "create",
      fields: { name: "Boiler House", parent_id: null },
      base: {},
    });
    assert.equal(made.outcome, "applied");
    assert.equal(
      (await rename(adaToken, id, "Boiler House North", 0)).outcome,
      "applied",
    );
    const clashed = await rename(piaToken, id, "North Boiler House", 0);
    assert.ok(clashed.outcome === "conflict");
    const conflict = clashed.conflicts[0]?.id ?? "";
    const choice = await push(piaToken, {
      table: "sync_conflict",
      record_id: conflict,
      op: "command",
      fields: { kind: "settle", keep: "device", seen: (await location(id)).v },
      base: {},
    });
    assert.equal(choice.outcome, "applied");
    assert.equal((await location(id)).name, "North Boiler House");
    return { id, conflict, choice: choice.change_id };
  }

  const undo = (token: string, conflict: string, choice: string) =>
    push(token, {
      table: "sync_conflict",
      record_id: conflict,
      op: "command",
      fields: { kind: "undo", change_id: choice },
      base: {},
    });

  async function hold(
    token: string,
    conflict: string,
    choice: string,
    held: boolean,
  ) {
    const res = await h.app.request(`/api/conflicts/${conflict}/undo-hold`, {
      method: "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify({ change_id: choice, hold: held }),
    });
    return { status: res.status, body: (await res.json()) as Json };
  }

  async function entries(conflict: string): Promise<number> {
    const res = await h.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_entry WHERE table_name = 'sync_conflict' AND record_id = $1",
      [conflict],
    );
    return res.rows[0]?.n ?? 0;
  }

  it("keeps Undo while the toast stays held past 30 seconds, then undoes once with one audit entry", async () => {
    const { id, conflict, choice } = await chosen();
    const audited = await entries(conflict);
    tick(4_000);
    const held = await hold(piaToken, conflict, choice, true);
    assert.deepEqual(held, {
      status: 200,
      body: { left_ms: 6_000, held: true },
    });
    for (let s = 0; s < 40; s += 5) {
      tick(5_000);
      assert.equal(
        (await hold(piaToken, conflict, choice, true)).status,
        200,
        "the browser renews its hold while hover or focus stays",
      );
    }
    assert.equal(await entries(conflict), audited, "holds are not audited");
    const undone = await undo(piaToken, conflict, choice);
    assert.equal(undone.outcome, "applied", "accepted after 44 s held");
    assert.equal((await location(id)).name, "Boiler House North");
    const open = await h.pool.query<{ status: string }>(
      "SELECT status FROM sync_conflict WHERE id = $1",
      [conflict],
    );
    assert.equal(open.rows[0]?.status, "open");
    assert.equal(await entries(conflict), audited + 1, "one Choice undone");
  });

  it("counts down again from what was left once the hold is released", async () => {
    const { id, conflict, choice } = await chosen();
    tick(3_000);
    await hold(piaToken, conflict, choice, true);
    tick(10_000);
    assert.deepEqual(await hold(piaToken, conflict, choice, false), {
      status: 200,
      body: { left_ms: 7_000, held: false },
    });
    tick(6_000);
    assert.deepEqual(
      (await hold(piaToken, conflict, choice, false)).body,
      { left_ms: 1_000, held: false },
      "a repeated release changes nothing",
    );
    tick(2_000);
    const late = await hold(piaToken, conflict, choice, true);
    assert.deepEqual(late, {
      status: 409,
      body: { error: "undo_unavailable" },
    });
    tick(25_000);
    const refused = await undo(piaToken, conflict, choice);
    assert.ok(refused.outcome === "refused");
    assert.equal(refused.detail, "undo_unavailable");
    assert.equal((await location(id)).name, "North Boiler House");
  });

  it("lets a hold the browser stopped renewing lapse, and a late hold never restarts the time", async () => {
    const { conflict, choice } = await chosen();
    await hold(piaToken, conflict, choice, true);
    tick(60_000);
    assert.equal(
      (await hold(piaToken, conflict, choice, true)).status,
      409,
      "a lapsed hold counted down; renewing it now is too late",
    );
    const refused = await undo(piaToken, conflict, choice);
    assert.ok(refused.outcome === "refused");
    assert.equal(refused.detail, "undo_unavailable");
  });

  it("holds only the chooser's current choice, from the browser that made it", async () => {
    const { conflict, choice } = await chosen();
    const otherBrowser = (await h.signIn(PIA)).token;
    assert.equal(
      (await hold(adaToken, conflict, choice, true)).status,
      409,
      "not Ada's choice",
    );
    assert.equal(
      (await hold(otherBrowser, conflict, choice, true)).status,
      409,
      "not this browser's choice",
    );
    assert.equal(
      (await hold(piaToken, conflict, randomUUID(), true)).status,
      409,
      "not the current choice",
    );
    assert.equal(
      (await hold(piaToken, randomUUID(), choice, true)).status,
      404,
    );
    const bad = await h.app.request(`/api/conflicts/${conflict}/undo-hold`, {
      method: "POST",
      headers: { ...h.bearer(piaToken), "content-type": "application/json" },
      body: JSON.stringify({ change_id: choice, hold: "yes" }),
    });
    assert.equal(bad.status, 400);
    tick(31_000);
    assert.ok(
      (await undo(piaToken, conflict, choice)).outcome === "refused",
      "nobody else's hold kept it open",
    );
  });

  it("keeps the phone's undo time when nothing holds it", async () => {
    const { id, conflict, choice } = await chosen();
    tick(25_000);
    assert.equal((await undo(piaToken, conflict, choice)).outcome, "applied");
    assert.equal((await location(id)).name, "Boiler House North");
  });
});
