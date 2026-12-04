import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createRecord, type RecordFields, type Site, withActor } from "@hum/db";
import type { Json, Receipt } from "@hum/sync";
import type { Transport } from "@hum/sync/device";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  conflictsBy,
  conflictsHeld,
  type Device,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const TREES_PER_PHONE = 6;
const RENAME_PASSES = 3;
const RENAMED_PER_PHONE = 20;
const SHARED = 10;
const CROSSING_PAIRS = 10;
const TECH_TREES = 10;

interface HostileDevice {
  name: string;
  device: Device;
  faults: FaultInjectingTransport;
  killNextPush(): void;
  kills: number;
  replayedReceipts: number;
}

/** One phone's offline tree: a root, 3 children, 2 grandchildren under each. */
interface Tree {
  root: string;
  children: [string, string, string];
  grandchildren: [string, string][];
}

describe("hostile offline sync on the location tree", () => {
  let h: SyncHarness;
  let PIA: string;
  let SAM: string;
  let TOM: string;
  let site: Site;
  const shared: string[] = [];
  const crossing: Array<[string, string]> = [];

  before(async () => {
    h = await startSyncHarness();
    PIA = await h.person("Pia Planner", "Planner");
    SAM = await h.person("Sam Supervisor", "Supervisor");
    TOM = await h.person("Tom Technician", "Technician");
    site = await h.createSite("Tree Plant", [PIA, SAM, TOM]);
    await withActor(h.pool, h.admin, async (tx) => {
      const add = async (name: string) =>
        (
          await createRecord<RecordFields>(tx, "location", {
            site_id: site.id,
            parent_id: null,
            name,
          })
        ).id;
      for (let i = 1; i <= SHARED; i++) shared.push(await add(`Shared ${i}`));
      for (let i = 1; i <= CROSSING_PAIRS; i++)
        crossing.push([await add(`Cross X${i}`), await add(`Cross Y${i}`)]);
    });
  });
  after(() => h.close());

  async function hostileDevice(person: string, name: string, seed: number) {
    let killsDue = 0;
    let faults: FaultInjectingTransport | undefined;
    const hd = { name, kills: 0, replayedReceipts: 0 } as HostileDevice;
    hd.device = await h.device(person, name, (http) => {
      faults = new FaultInjectingTransport(http, {}, seed);
      const inner = faults;
      const killAfterCommitBeforeReceipt: Transport = {
        async push(request) {
          const response = await inner.push(request);
          if (killsDue > 0) {
            killsDue -= 1;
            hd.kills += 1;
            hd.device.store.close();
            throw new Error("force-killed mid-sync");
          }
          hd.replayedReceipts += response.receipts.filter(
            (r) => r.replayed,
          ).length;
          return response;
        },
        pull: (request) => inner.pull(request),
      };
      return killAfterCommitBeforeReceipt;
    });
    assert.ok(faults);
    hd.faults = faults;
    hd.killNextPush = () => {
      killsDue += 1;
    };
    return hd;
  }

  it("500 offline location actions on four phones through 503s, dropped replies and force-kills lose nothing and form no cycle", async () => {
    const started = Date.now();
    const phones = [
      await hostileDevice(PIA, "phone-a", 101),
      await hostileDevice(PIA, "phone-b", 202),
      await hostileDevice(SAM, "phone-c", 303),
      await hostileDevice(TOM, "phone-tech", 404),
    ];
    const [a, b, c, tech] = phones as [
      HostileDevice,
      HostileDevice,
      HostileDevice,
      HostileDevice,
    ];
    const editors = [a, b, c];
    for (const p of phones) assert.equal(await p.device.engine.pull(), true);
    for (const p of phones) p.faults.setProfile({ offline: true });

    const made: Array<{ change_id: string; phone: HostileDevice }> = [];
    let offlineKills = 0;
    const record = (p: HostileDevice, changeId: string) => {
      made.push({ change_id: changeId, phone: p });
      if (made.length % 50 === 0) {
        p.device.restart();
        offlineKills += 1;
      }
    };
    const create = (p: HostileDevice, name: string, parent: string | null) => {
      const { change_id, record_id } = p.device.store.create(
        "location",
        site.id,
        { name, parent_id: parent },
      );
      record(p, change_id);
      return record_id;
    };
    const update = (
      p: HostileDevice,
      id: string,
      fields: Record<string, Json>,
    ) => record(p, p.device.store.update("location", id, fields));

    // Nested trees, children under parents made offline on the same phone.
    const trees = new Map<HostileDevice, Tree[]>();
    for (const p of editors) {
      const own: Tree[] = [];
      for (let t = 1; t <= TREES_PER_PHONE; t++) {
        const root = create(p, `${p.name} tree ${t}`, null);
        const children = [1, 2, 3].map((j) =>
          create(p, `${p.name} ${t}.${j}`, root),
        ) as Tree["children"];
        const grandchildren = children.map(
          (child, j) =>
            [1, 2].map((k) =>
              create(p, `${p.name} ${t}.${j + 1}.${k}`, child),
            ) as [string, string],
        );
        own.push({ root, children, grandchildren });
      }
      trees.set(p, own);
    }

    // A phone's own renames, several on the same location: never a conflict.
    for (let pass = 1; pass <= RENAME_PASSES; pass++)
      for (const p of editors) {
        const own = (trees.get(p) ?? []).flatMap((t) => [
          t.root,
          ...t.children,
        ]);
        own.slice(0, RENAMED_PER_PHONE).forEach((id, i) => {
          update(p, id, { name: `${p.name} renamed ${i} rev ${pass}` });
        });
      }

    // A phone's own moves: leaves across branches, to the site, a branch
    // to another tree, and a leaf back again.
    for (const p of editors) {
      const own = trees.get(p) ?? [];
      const tree = (t: number) => own[t] as Tree;
      const leaf = (t: number, j: number, k: number) =>
        tree(t).grandchildren[j]?.[k] as string;
      for (let t = 0; t < 5; t++)
        update(p, leaf(t, 0, 0), { parent_id: tree(t).children[1] });
      for (let t = 0; t < 5; t++) update(p, leaf(t, 2, 1), { parent_id: null });
      for (let t = 0; t < 5; t++)
        update(p, tree(t).children[2], { parent_id: tree(t + 1).root });
      for (let t = 0; t < 5; t++)
        update(p, leaf(t, 0, 0), { parent_id: tree(t).children[0] });
    }

    // Phone against phone: three renames of one location, one applies.
    for (const id of shared)
      for (const p of editors) update(p, id, { name: `Shared by ${p.name}` });

    // Crossing moves on two phones: X under Y and Y under X. One applies.
    crossing.forEach(([x, y], i) => {
      update(i < 5 ? a : b, x, { parent_id: y });
      update(c, y, { parent_id: x });
    });

    // A Technician may not add or edit locations (role table).
    for (let t = 1; t <= TECH_TREES; t++) {
      const root = create(tech, `Tech tree ${t}`, null);
      create(tech, `Tech ${t}.1`, root);
      update(tech, shared[t - 1] as string, { name: `Shared by ${tech.name}` });
    }

    assert.equal(
      made.length,
      500,
      "the workload makes exactly 500 offline actions",
    );
    assert.equal(
      phones.reduce((sum, p) => sum + p.device.store.pendingCount(), 0),
      500,
      "every action is saved on its phone before any signal",
    );

    for (const p of phones)
      p.faults.setProfile({
        offline: false,
        serverErrorRate: 0.15,
        dropReplyRate: 0.12,
      });
    let hostileRounds = 0;
    for (
      let round = 0;
      round < 100 && phones.some((p) => p.device.store.pendingCount() > 0);
      round++, hostileRounds++
    ) {
      if (round === 0 || round === 2 || round === 4)
        for (const p of phones) p.killNextPush();
      await Promise.all(
        phones.map(async (p) => {
          await p.device.engine.push().catch(() => p.device.restart());
          await p.device.engine.pull();
        }),
      );
    }
    for (const p of phones)
      p.faults.setProfile({ serverErrorRate: 0, dropReplyRate: 0 });
    for (const p of phones) await p.device.engine.syncUntilDrained();
    for (const p of phones) assert.equal(await p.device.engine.pull(), true);

    // Every action is stored once.
    const changes = await h.pool.query<{
      change_id: string;
      device_id: string;
      record_id: string;
      outcome: Receipt["outcome"];
      response: Receipt;
      payload: { fields: Record<string, Json> };
    }>(
      "SELECT change_id, device_id, record_id, outcome, response, payload FROM sync_change",
    );
    const byId = new Map(changes.rows.map((r) => [r.change_id, r]));
    assert.equal(changes.rows.length, 500);
    assert.deepEqual(
      [...byId.keys()].sort(),
      made.map((m) => m.change_id).sort(),
    );

    // No value is lost: written, kept in a conflict, or refused and kept.
    const conflicts = await h.pool.query<{
      change_id: string;
      record_id: string;
      field: string;
      client_value: Json;
      server_value: Json;
      status: string;
    }>(
      "SELECT change_id, record_id, field, client_value, server_value, status FROM sync_conflict",
    );
    const conflictOf = new Map(
      conflicts.rows.map((r) => [`${r.change_id}/${r.field}`, r]),
    );
    const audit = await h.pool.query<{
      record_id: string;
      version: number;
      after_value: Record<string, Json>;
    }>(
      `SELECT record_id, (after_value ->> 'version')::int AS version, after_value
       FROM audit_entry WHERE table_name = 'location'`,
    );
    const versionOf = new Map(
      audit.rows.map((r) => [`${r.record_id}/${r.version}`, r.after_value]),
    );
    let lost = 0;
    for (const { change_id, phone } of made) {
      const change = byId.get(change_id);
      if (!change) {
        lost += 1;
        continue;
      }
      const receipt = change.response;
      const refusedAndKept =
        receipt.outcome === "refused" &&
        phone.device.store
          .outbox()
          .some(
            (e) =>
              e.change.change_id === change_id &&
              e.receipt?.outcome === "refused",
          );
      for (const [field, value] of Object.entries(change.payload.fields)) {
        const conflict = conflictOf.get(`${change_id}/${field}`);
        const written =
          receipt.outcome !== "refused" &&
          versionOf.get(`${change.record_id}/${receipt.record_version}`)?.[
            field
          ];
        const kept =
          refusedAndKept ||
          (conflict && isDeepStrictEqual(conflict.client_value, value)) ||
          isDeepStrictEqual(written, value);
        if (!kept) lost += 1;
      }
    }
    assert.equal(lost, 0, "no change and no field value is lost");

    // Expected outcomes, exactly.
    const outcomes: Record<string, number> = {};
    for (const r of changes.rows)
      outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
    const refusals: Record<string, number> = {};
    for (const r of changes.rows)
      if (r.response.outcome === "refused") {
        const key = [r.response.reason, r.response.detail]
          .filter(Boolean)
          .join(":");
        refusals[key] = (refusals[key] ?? 0) + 1;
      }
    const creates = editors.length * TREES_PER_PHONE * 10;
    const ownRenames = editors.length * RENAME_PASSES * RENAMED_PER_PHONE;
    const ownMoves = editors.length * 20;
    const techActions = TECH_TREES * 3;
    assert.deepEqual(outcomes, {
      applied: creates + ownRenames + ownMoves + SHARED + CROSSING_PAIRS,
      conflict: SHARED * 2,
      refused: CROSSING_PAIRS + techActions,
    });
    assert.deepEqual(refusals, {
      "invalid:location_cycle": CROSSING_PAIRS,
      not_allowed: techActions,
    });
    assert.ok(
      changes.rows
        .filter((r) => r.device_id === tech.device.id)
        .every(
          (r) =>
            r.response.outcome === "refused" &&
            r.response.reason === "not_allowed",
        ),
      "every Technician write is refused not_allowed",
    );

    assert.equal(conflicts.rows.length, SHARED * 2);
    for (const id of shared)
      assert.equal(
        conflicts.rows.filter((r) => r.record_id === id && r.field === "name")
          .length,
        2,
      );
    for (const r of conflicts.rows) {
      assert.equal(r.status, "open");
      assert.notDeepEqual(r.server_value, r.client_value);
    }

    // The final tree: no cycle, and each crossing pair has one move applied.
    const rows = await h.pool.query<{ row: Record<string, Json> }>(
      "SELECT to_jsonb(l) - 'sync_txid' AS row FROM location l ORDER BY id",
    );
    const parentOf = new Map(
      rows.rows.map((r) => [
        r.row.id as string,
        r.row.parent_id as string | null,
      ]),
    );
    let cycles = 0;
    for (const start of parentOf.keys()) {
      let at = parentOf.get(start) ?? null;
      for (let steps = 0; at !== null; steps++) {
        if (steps > parentOf.size) {
          cycles += 1;
          break;
        }
        at = parentOf.get(at) ?? null;
      }
    }
    assert.equal(cycles, 0, "no cycle in the server's tree");
    for (const [x, y] of crossing)
      assert.deepEqual([parentOf.get(x) === y, parentOf.get(y) === x].sort(), [
        false,
        true,
      ]);
    // Codes: each site's run LOC-0001..LOC-n with none twice, and every
    // phone shows the server's code for each location it holds.
    const codesBySite = new Map<string, string[]>();
    for (const { row } of rows.rows) {
      const list = codesBySite.get(row.site_id as string) ?? [];
      list.push(row.code as string);
      codesBySite.set(row.site_id as string, list);
    }
    let duplicateCodes = 0;
    for (const codes of codesBySite.values()) {
      duplicateCodes += codes.length - new Set(codes).size;
      assert.deepEqual(
        [...codes].sort(),
        codes.map((_, i) => `LOC-${String(i + 1).padStart(4, "0")}`),
      );
    }
    assert.equal(duplicateCodes, 0);
    for (const p of phones)
      for (const { row } of rows.rows)
        assert.equal(
          p.device.store.record("location", row.id as string)?.data.code,
          row.code,
          `${p.name} shows ${row.id}'s code`,
        );

    const versions = await h.pool.query<{ updates: string }>(
      "SELECT sum(version - 1) AS updates FROM location",
    );
    assert.equal(
      Number(versions.rows[0]?.updates),
      ownRenames + ownMoves + SHARED + CROSSING_PAIRS,
    );

    // Phones converge with the server: each shows the server's copy, plus
    // its own refused changes as entered (WO rule 21).
    const sorted = (list: Record<string, Json>[]) =>
      [...list].sort((x, y) => String(x.id).localeCompare(String(y.id)));
    const viewOf = (p: HostileDevice) =>
      sorted(p.device.store.records("location").map((r) => r.data));
    const expectedOn = (p: HostileDevice) => {
      const expected = new Map(
        rows.rows.map((r) => [r.row.id as string, { ...r.row }]),
      );
      for (const e of p.device.store.outbox())
        if (e.receipt?.outcome === "refused")
          expected.set(e.change.record_id, {
            ...(expected.get(e.change.record_id) ?? {
              id: e.change.record_id,
              site_id: e.change.site_id,
            }),
            ...e.change.fields,
          });
      return sorted([...expected.values()]);
    };
    const conflictsOn = (p: HostileDevice) =>
      conflictsHeld(p.device.store).markers;
    let converged = true;
    for (const p of phones) {
      assert.deepEqual(viewOf(p), expectedOn(p), p.name);
      converged &&= conflictsOn(p) === conflictsOn(a);
      assert.equal(p.device.store.pendingCount(), 0);
      assert.deepEqual(
        p.device.store
          .outbox()
          .filter((e) => e.receipt?.outcome !== "refused")
          .map((e) => e.change.change_id),
        [],
        "only refused changes stay on a phone once the server's copy is pulled",
      );
    }
    assert.ok(converged, "every phone holds the same conflicts");
    const everyConflict = conflicts.rows.length;
    assert.equal(conflictsHeld(c.device.store).detailed.length, everyConflict);
    assert.deepEqual(
      conflictsHeld(a.device.store).detailed,
      await conflictsBy(h.pool, PIA),
    );
    assert.deepEqual(conflictsHeld(tech.device.store).detailed, []);
    assert.equal(tech.device.store.outbox().length, techActions);
    for (const e of tech.device.store.outbox())
      assert.equal(
        tech.device.store.recordSyncState("location", e.change.record_id),
        "needs_review",
      );

    const faults = phones.reduce(
      (sum, p) => ({
        injected_503s: sum.injected_503s + p.faults.stats.injected503s,
        dropped_replies_after_commit:
          sum.dropped_replies_after_commit + p.faults.stats.droppedReplies,
        replayed_receipts: sum.replayed_receipts + p.replayedReceipts,
        force_kills_mid_sync: sum.force_kills_mid_sync + p.kills,
      }),
      {
        injected_503s: 0,
        dropped_replies_after_commit: 0,
        replayed_receipts: 0,
        force_kills_mid_sync: 0,
      },
    );
    assert.ok(faults.injected_503s > 0, "503s were injected");
    assert.ok(faults.dropped_replies_after_commit > 0, "replies were dropped");
    for (const p of phones)
      assert.ok(p.kills > 0, `${p.name} was force-killed mid-sync`);
    assert.ok(
      faults.replayed_receipts >= faults.dropped_replies_after_commit,
      "every lost reply was answered from the stored receipt on retry",
    );

    console.log(
      JSON.stringify(
        {
          test: "#63 hostile offline sync (product layer, location tree)",
          offline_actions: made.length,
          stored_in_sync_change: changes.rows.length,
          lost,
          outcomes,
          conflicts: conflicts.rows.length,
          refusals,
          cycles_in_final_tree: cycles,
          duplicate_codes: duplicateCodes,
          locations_on_server: rows.rows.length,
          phones_converged: converged,
          outbox_after_sync: phones.map((p) => p.device.store.outbox().length),
          faults: { ...faults, force_kills_offline: offlineKills },
          hostile_rounds: hostileRounds,
          duration_ms: Date.now() - started,
        },
        null,
        2,
      ),
    );
  });
});
