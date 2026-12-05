import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createRecord, type RecordFields, type Site, withActor } from "@hum/db";
import {
  type AssetChanges,
  type NewAsset,
  parseAssetsView,
  parseLocationsView,
  parsePersonWithLink,
  parsePhoneSignIn,
} from "@hum/session";
import type { Json, Receipt } from "@hum/sync";
import {
  DeviceStore,
  SyncEngine,
  type Transport,
  TransportError,
} from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { assetsOf, editAssets } from "../../mobile/src/assets/store.ts";
import {
  addLocation,
  locationsOf,
  moveLocation,
  renameLocation,
} from "../../mobile/src/locations/store.ts";
import { liveStatus } from "../../mobile/src/shell/sync.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  conflictsHeld,
  count,
  type Device,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const TREES_PER_PHONE = 5;
const SECOND_EDITS = 21;
const SHARED = 10;
const RETIRED = 5;
const TECH_ROUNDS = 20;
const NEW_PASSWORD = "copper gasket ring nine";

interface HostileDevice {
  name: string;
  device: Device;
  faults: FaultInjectingTransport;
  killNextPush(): void;
  kills: number;
  replayedReceipts: number;
}

interface Tree {
  root: string;
  lines: [string, string];
  assets: string[];
}

const asset = (
  name: string,
  location: string,
  parent: string | null = null,
): Omit<NewAsset, "id"> => ({
  name,
  location_id: location,
  parent_id: parent,
  asset_type_id: null,
  make: null,
  model: null,
  serial_number: null,
  installed_on: null,
  field_values: {},
});

describe("phones work with no signal on locations and assets (#75)", () => {
  let h: SyncHarness;
  let PIA: string;
  let SAM: string;
  let TOM: string;
  let site: Site;
  let web: Record<string, string>;
  let yard: string;
  let gatehouse: string;
  const sharedLocations: string[] = [];
  const sharedAssets: string[] = [];
  const retiring: string[] = [];

  async function call(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: unknown,
  ) {
    return h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  // Hum's clock, moved past the late entry decisions' Undo time.
  let skew = 0;

  before(async () => {
    h = await startSyncHarness({ now: () => Date.now() + skew });
    PIA = await h.person("Pia Planner", "Planner");
    SAM = await h.person("Sam Supervisor", "Supervisor");
    TOM = await h.person("Tom Technician", "Technician");
    site = await h.createSite("Field Plant", [PIA, SAM, TOM]);
    await withActor(h.pool, h.admin, async (tx) => {
      const place = async (name: string) =>
        (
          await createRecord<RecordFields>(tx, "location", {
            site_id: site.id,
            parent_id: null,
            name,
          })
        ).id;
      const thing = async (name: string) =>
        (
          await createRecord<RecordFields>(tx, "asset", {
            site_id: site.id,
            location_id: yard,
            name,
          })
        ).id;
      yard = await place("Yard");
      gatehouse = await place("Gatehouse");
      for (let i = 1; i <= SHARED; i++) {
        sharedLocations.push(await place(`Shared bay ${i}`));
        sharedAssets.push(await thing(`Shared pump ${i}`));
      }
      for (let i = 1; i <= RETIRED; i++)
        retiring.push(await thing(`Old compressor ${i}`));
    });
    const signedIn = await call(
      "POST",
      "/api/auth/sign-in",
      {},
      {
        email: "ada@example.test",
        password: PASSWORD,
        client: "web",
        device_id: randomUUID(),
      },
    );
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    web = { cookie };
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

  it("500 offline actions on both trees from three phones and a Technician's lose nothing, show every clash and refusal, and meet the web's changes", async () => {
    const started = Date.now();
    const phones = [
      await hostileDevice(PIA, "pia-phone-1", 111),
      await hostileDevice(PIA, "pia-phone-2", 222),
      await hostileDevice(SAM, "sam-phone", 333),
      await hostileDevice(TOM, "tom-phone", 444),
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

    const renamed = await call("PATCH", `/api/locations/${gatehouse}`, web, {
      name: "Gatehouse North",
    });
    assert.equal(renamed.status, 200, await renamed.clone().text());
    const webAssetId = randomUUID();
    const added = await call("POST", `/api/sites/${site.id}/assets`, web, {
      id: webAssetId,
      ...asset("Web air dryer", yard),
    });
    assert.equal(added.status, 201, await added.clone().text());
    for (const id of retiring) {
      const retired = await call("POST", `/api/assets/${id}/retire`, web, {
        reason: "Worn out",
        children: "move_up",
        child_ids: [],
      });
      assert.equal(retired.status, 200, await retired.clone().text());
    }

    const made: Array<{ change_id: string; phone: HostileDevice }> = [];
    let offlineKills = 0;
    const act = <T>(p: HostileDevice, action: () => T): T => {
      const before = p.device.store.pendingCount();
      const result = action();
      assert.equal(p.device.store.pendingCount(), before + 1, p.name);
      const change = p.device.store.outbox().at(-1)?.change;
      assert.ok(change);
      made.push({ change_id: change.change_id, phone: p });
      if (made.length % 50 === 0) {
        p.device.restart();
        offlineKills += 1;
      }
      return result;
    };
    const ok = <R extends { ok: boolean }>(result: R) => {
      assert.equal(result.ok, true, JSON.stringify(result));
      return result as Extract<R, { ok: true }>;
    };
    const placeOn = (p: HostileDevice, name: string, parent: string | null) =>
      act(p, () => ok(addLocation(p.device.store, site.id, name, parent)).id);
    const assetOn = (p: HostileDevice, input: Omit<NewAsset, "id">) =>
      act(
        p,
        () =>
          ok(editAssets(p.device.store, site.id, { kind: "add", input })).id,
      );
    const editOn = (p: HostileDevice, id: string, changes: AssetChanges) =>
      act(p, () =>
        ok(editAssets(p.device.store, site.id, { kind: "edit", id, changes })),
      );

    const trees = new Map<HostileDevice, Tree[]>();
    for (const p of editors) {
      const own: Tree[] = [];
      for (let t = 0; t < TREES_PER_PHONE; t++) {
        const root = placeOn(p, `${p.name} hall ${t}`, null);
        const lines = [1, 2].map((j) =>
          placeOn(p, `${p.name} line ${t}.${j}`, root),
        ) as Tree["lines"];
        const assets: string[] = [];
        for (const line of lines) {
          const pump = assetOn(p, asset(`${p.name} pump ${line}`, line));
          assets.push(pump);
          assets.push(assetOn(p, asset(`${p.name} motor ${line}`, line)));
          assets.push(assetOn(p, asset(`${p.name} seal ${line}`, line, pump)));
        }
        own.push({ root, lines, assets });
      }
      trees.set(p, own);
    }
    for (const p of editors) {
      p.device.restart();
      const mine = (trees.get(p) ?? []).flatMap((t) => [
        t.root,
        ...t.lines,
        ...t.assets,
      ]);
      const states = new Set(
        [
          ...locationsOf(p.device.store, site.id),
          ...assetsOf(p.device.store, site.id),
        ]
          .filter((r) => mine.includes(r.id))
          .map((r) => r.sync),
      );
      assert.deepEqual([...states], ["saved_on_device"], p.name);
    }

    for (const p of editors) {
      const own = trees.get(p) ?? [];
      for (const t of own)
        for (const id of [t.root, ...t.lines])
          act(p, () =>
            ok(renameLocation(p.device.store, site.id, id, `${id} renamed`)),
          );
      const assets = own.flatMap((t) => t.assets);
      for (const id of assets)
        editOn(p, id, { name: `${id} edited`, model: "M-1" });
      for (const id of assets.slice(0, SECOND_EDITS))
        editOn(p, id, { serial_number: `SN-${id.slice(0, 8)}` });
      for (let t = 0; t + 1 < own.length; t++)
        act(p, () =>
          ok(
            moveLocation(
              p.device.store,
              site.id,
              (own[t] as Tree).lines[1],
              (own[t + 1] as Tree).root,
            ),
          ),
        );
      for (const id of sharedLocations)
        act(p, () =>
          ok(renameLocation(p.device.store, site.id, id, `Bay by ${p.name}`)),
        );
      for (const id of sharedAssets)
        editOn(p, id, { name: `Pump by ${p.name}` });
      for (const id of retiring) editOn(p, id, { make: `Make by ${p.name}` });
    }

    for (let r = 0; r < TECH_ROUNDS; r++) {
      placeOn(tech, `Tech room ${r}`, null);
      assetOn(tech, asset(`Tech fan ${r}`, yard));
      act(tech, () =>
        ok(
          renameLocation(
            tech.device.store,
            site.id,
            sharedLocations[r % SHARED] as string,
            `Bay by tech ${r}`,
          ),
        ),
      );
      editOn(tech, sharedAssets[r % SHARED] as string, {
        name: `Pump by tech ${r}`,
      });
    }

    assert.equal(made.length, 500, "the workload makes exactly 500 actions");
    assert.equal(
      phones.reduce((sum, p) => sum + p.device.store.pendingCount(), 0),
      500,
      "every action is kept on its phone with no signal",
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

    const changes = await h.pool.query<{
      change_id: string;
      device_id: string;
      person_id: string;
      table_name: string;
      record_id: string;
      outcome: Receipt["outcome"];
      response: Receipt;
      payload: { fields: Record<string, Json> };
    }>(
      "SELECT change_id, device_id, person_id, table_name, record_id, outcome, response, payload FROM sync_change",
    );
    const byId = new Map(changes.rows.map((r) => [r.change_id, r]));
    assert.equal(changes.rows.length, 500);
    assert.deepEqual(
      [...byId.keys()].sort(),
      made.map((m) => m.change_id).sort(),
    );
    const personOf = new Map([
      [a, PIA],
      [b, PIA],
      [c, SAM],
      [tech, TOM],
    ]);
    for (const { change_id, phone } of made) {
      const row = byId.get(change_id);
      assert.equal(row?.device_id, phone.device.id);
      assert.equal(row?.person_id, personOf.get(phone));
    }

    const conflicts = await h.pool.query<{
      id: string;
      change_id: string;
      table_name: string;
      record_id: string;
      field: string;
      client_value: Json;
      server_value: Json;
      status: string;
    }>(
      "SELECT id, change_id, table_name, record_id, field, client_value, server_value, status FROM sync_conflict WHERE route = 'conflict_inbox'",
    );
    const conflictOf = new Map(
      conflicts.rows.map((r) => [`${r.change_id}/${r.field}`, r]),
    );
    const late = await h.pool.query<{
      id: string;
      change_id: string;
      record_id: string;
      late_reason: string;
      client_person_id: string;
    }>(
      "SELECT id, change_id, record_id, late_reason, client_person_id FROM sync_conflict WHERE route = 'review_queue'",
    );
    const lateOf = new Map(late.rows.map((r) => [r.change_id, r]));
    const audit = await h.pool.query<{
      record_id: string;
      version: number;
      created_by: string;
      after_value: Record<string, Json>;
    }>(
      `SELECT record_id, (after_value ->> 'version')::int AS version, created_by, after_value
       FROM audit_entry WHERE table_name IN ('location', 'asset') AND site_id = $1`,
      [site.id],
    );
    const versionOf = new Map(
      audit.rows.map((r) => [`${r.record_id}/${r.version}`, r]),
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
      const entry =
        receipt.outcome === "refused"
          ? undefined
          : versionOf.get(`${change.record_id}/${receipt.record_version}`);
      if (
        (receipt.outcome === "applied" || receipt.outcome === "merged") &&
        entry?.created_by !== personOf.get(phone)
      )
        lost += 1;
      for (const [field, value] of Object.entries(change.payload.fields)) {
        const conflict = conflictOf.get(`${change_id}/${field}`);
        const kept =
          refusedAndKept ||
          (receipt.outcome === "late" &&
            lateOf.get(change_id)?.id === receipt.review_id) ||
          (conflict && isDeepStrictEqual(conflict.client_value, value)) ||
          isDeepStrictEqual(entry?.after_value[field], value);
        if (!kept) lost += 1;
      }
    }
    assert.equal(lost, 0, "no change and no field value is lost");

    const outcomes: Record<string, number> = {};
    const refusals: Record<string, number> = {};
    for (const r of changes.rows) {
      outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
      if (r.response.outcome === "refused") {
        const key = [r.response.reason, r.response.detail]
          .filter(Boolean)
          .join(":");
        refusals[key] = (refusals[key] ?? 0) + 1;
      }
    }
    const perTree = 3 + 6;
    const creates = editors.length * TREES_PER_PHONE * perTree;
    const ownEdits =
      editors.length *
      (TREES_PER_PHONE * 3 +
        TREES_PER_PHONE * 6 +
        SECOND_EDITS +
        (TREES_PER_PHONE - 1));
    const techActions = TECH_ROUNDS * 4;
    assert.deepEqual(outcomes, {
      applied: creates + ownEdits + SHARED * 2,
      conflict: SHARED * 2 * 2,
      late: editors.length * RETIRED,
      refused: techActions,
    });
    assert.deepEqual(refusals, { not_allowed: techActions });
    assert.equal(late.rows.length, editors.length * RETIRED);
    for (const r of late.rows) {
      assert.equal(r.late_reason, "retired");
      assert.ok(retiring.includes(r.record_id));
      assert.equal(r.client_person_id, byId.get(r.change_id)?.person_id);
    }

    const phoneAudit = audit.rows.filter((r) =>
      [PIA, SAM, TOM].includes(r.created_by),
    );
    assert.equal(phoneAudit.length, outcomes.applied);
    assert.equal(
      new Set(phoneAudit.map((r) => `${r.record_id}/${r.version}`)).size,
      phoneAudit.length,
    );

    assert.equal(conflicts.rows.length, SHARED * 2 * 2);
    const allClashes = conflicts.rows.map((row) => row.id).sort();
    assert.deepEqual(conflictsHeld(c.device.store).detailed, allClashes);
    const inbox = await call("GET", `/api/sites/${site.id}/conflicts`, web);
    assert.equal(inbox.status, 200);
    const { open } = (await inbox.json()) as {
      open: Array<{ row: { id: string; detail: boolean } }>;
    };
    assert.deepEqual(
      open
        .filter(({ row }) => row.detail)
        .map(({ row }) => row.id)
        .sort(),
      allClashes,
    );
    for (const id of [...sharedLocations, ...sharedAssets])
      assert.equal(
        conflicts.rows.filter((r) => r.record_id === id && r.field === "name")
          .length,
        2,
      );
    for (const r of conflicts.rows) {
      assert.equal(r.status, "open");
      assert.notDeepEqual(r.server_value, r.client_value);
    }

    const webPlaces = parseLocationsView(
      await (await call("GET", `/api/sites/${site.id}/locations`, web)).json(),
    ).locations;
    const webAssets = parseAssetsView(
      await (await call("GET", `/api/sites/${site.id}/assets`, web)).json(),
    ).assets;
    const shownOnWeb = new Map(
      [...webPlaces, ...webAssets].map((r) => [r.id, r]),
    );
    for (const p of editors)
      for (const t of trees.get(p) ?? [])
        for (const id of [t.root, ...t.lines, ...t.assets]) {
          const row = shownOnWeb.get(id);
          assert.ok(row, `${id} from ${p.name} shows on the web`);
          assert.match(row.code, /^(LOC|AST)-\d{4}$/);
        }
    for (const r of changes.rows)
      if (r.device_id === tech.device.id)
        assert.ok(
          !shownOnWeb.has(r.record_id) ||
            [...sharedLocations, ...sharedAssets].includes(r.record_id),
          "a refused record never reaches the web",
        );
    for (const p of editors) {
      const own = trees.get(p) ?? [];
      for (let t = 0; t + 1 < own.length; t++)
        assert.equal(
          webPlaces.find((l) => l.id === (own[t] as Tree).lines[1])?.parent_id,
          (own[t + 1] as Tree).root,
        );
    }

    for (const p of phones) {
      const places = locationsOf(p.device.store, site.id);
      const things = assetsOf(p.device.store, site.id);
      assert.equal(
        places.find((l) => l.id === gatehouse)?.name,
        "Gatehouse North",
      );
      assert.match(
        things.find((x) => x.id === webAssetId)?.code ?? "",
        /^AST-\d{4}$/,
      );
      for (const id of retiring)
        assert.equal(things.find((x) => x.id === id)?.state, "retired");
    }

    for (const p of phones) {
      const records = [
        ...locationsOf(p.device.store, site.id),
        ...assetsOf(p.device.store, site.id),
      ];
      const refused = new Set(
        p.device.store
          .outbox()
          .filter((e) => e.receipt?.outcome === "refused")
          .map((e) => e.change.record_id),
      );
      const clashed = new Set(
        conflicts.rows
          .filter((r) => byId.get(r.change_id)?.device_id === p.device.id)
          .map((r) => r.record_id),
      );
      const reviewed = records.filter((r) => r.sync === "needs_review");
      assert.ok(
        records.every((r) => r.sync === "synced" || r.sync === "needs_review"),
      );
      for (const r of reviewed)
        assert.ok(
          refused.has(r.id) ||
            clashed.has(r.id) ||
            sharedLocations.includes(r.id) ||
            sharedAssets.includes(r.id),
          `${p.name}: ${r.id} needs review for a reason it holds`,
        );
      for (const id of refused) {
        const r = records.find((x) => x.id === id);
        assert.equal(r?.sync, "needs_review", `${p.name} shows ${id}`);
        assert.ok(r?.refusal, "with the reason");
      }
      if (p !== tech) {
        const held = conflictsHeld(p.device.store);
        for (const id of retiring) {
          const r = records.find((x) => x.id === id);
          assert.equal(r?.sync, "synced", "a late edit isn't Needs review");
          assert.equal(r?.refusal, null);
          assert.equal(
            (r as { make?: string | null } | undefined)?.make,
            null,
            "the Retired asset shows what Hum holds, not the late edit",
          );
          const entries = late.rows.filter(
            (row) =>
              row.record_id === id &&
              byId.get(row.change_id)?.device_id === p.device.id,
          );
          assert.equal(entries.length, 1, `${p.name} sent one late edit`);
          assert.ok(
            held.late.includes((entries[0] as { id: string }).id),
            "and holds its late entry in full",
          );
        }
      }
      const header = liveStatus({
        pending: p.device.store.pendingCount(),
        saved: p.device.store.pendingCount("saved_on_device"),
        uploading: null,
        connection: "online",
        syncedAt: 0,
        failureId: null,
        needsReview: reviewed.length,
        now: 1,
      }).sync;
      assert.deepEqual(header, {
        kind: "needs-review",
        count: reviewed.length,
      });
      assert.equal(p.device.store.pendingCount(), 0);
    }
    const techReview = [
      ...locationsOf(tech.device.store, site.id),
      ...assetsOf(tech.device.store, site.id),
    ].filter((r) => r.sync === "needs_review");
    assert.equal(techReview.length, TECH_ROUNDS * 2 + SHARED * 2);
    const shared = new Set([...sharedLocations, ...sharedAssets]);
    for (const r of techReview)
      assert.deepEqual(r.refusal, {
        reason: "not_allowed",
        detail: null,
        ...(!shared.has(r.id) ? { neverAdded: true } : {}),
      });

    const rowsOf = async (table: "location" | "asset") =>
      (
        await h.pool.query<{ row: Record<string, Json> }>(
          `SELECT to_jsonb(t) - 'sync_txid' AS row FROM ${table} t WHERE site_id = $1 ORDER BY id`,
          [site.id],
        )
      ).rows.map((r) => r.row);
    const sorted = (list: Record<string, Json>[]) =>
      [...list].sort((x, y) => String(x.id).localeCompare(String(y.id)));
    for (const table of ["location", "asset"] as const) {
      const server = await rowsOf(table);
      for (const p of phones) {
        const expected = new Map(server.map((r) => [r.id as string, { ...r }]));
        for (const e of p.device.store.outbox())
          if (e.change.table === table && e.receipt?.outcome === "refused")
            expected.set(e.change.record_id, {
              ...(expected.get(e.change.record_id) ?? {
                id: e.change.record_id,
                site_id: e.change.site_id,
              }),
              ...e.change.fields,
            });
        assert.deepEqual(
          sorted(
            p.device.store
              .records(table)
              .filter((r) => r.site_id === site.id)
              .map((r) => r.data),
          ),
          sorted([...expected.values()]),
          `${p.name} ${table}`,
        );
      }
    }
    for (const p of phones)
      assert.deepEqual(
        p.device.store
          .outbox()
          .filter((e) => e.receipt?.outcome !== "refused")
          .map((e) => e.change.change_id),
        [],
        "only refused changes stay on a phone once the server's copy is pulled",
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
          test: "#75 offline locations and assets on phones",
          offline_actions: made.length,
          device_identities: phones.length,
          stored_in_sync_change: changes.rows.length,
          lost,
          outcomes,
          conflicts: conflicts.rows.length,
          refusals,
          audit_entries_by_phone_authors: phoneAudit.length,
          on_web: { locations: webPlaces.length, assets: webAssets.length },
          needs_review_on_tech_phone: techReview.length,
          faults: { ...faults, force_kills_offline: offlineKills },
          hostile_rounds: hostileRounds,
          duration_ms: Date.now() - started,
        },
        null,
        2,
      ),
    );
  });

  it("a change queued before access ended uploads nothing on the revoked session, survives sign-out and restarts, and arrives once under its author after a restore", async () => {
    const RHEA = await h.person("Rhea Planner");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: RHEA,
        roles: ["Planner"],
      }),
    );
    const pump = (
      await withActor(h.pool, h.admin, (tx) =>
        createRecord<RecordFields>(tx, "asset", {
          site_id: site.id,
          location_id: yard,
          name: "Rhea's vacuum pump",
        }),
      )
    ).id;
    const admin = h.bearer((await h.signIn(h.admin)).token);
    const phone = await h.device(RHEA, "rhea-phone");
    assert.equal(await phone.engine.pull(), true);

    const room = addLocation(phone.store, site.id, "Rhea's tool room", null);
    assert.ok(room.ok);
    assert.deepEqual(
      editAssets(phone.store, site.id, {
        kind: "edit",
        id: pump,
        changes: { model: "Rhea's model" },
      }),
      { ok: true, id: pump },
    );
    const queued = phone.store.outbox().map((e) => e.change);
    assert.equal(queued.length, 2);
    phone.restart();

    const ended = await call("POST", `/api/people/${RHEA}/end-access`, admin);
    assert.equal(ended.status, 200, await ended.clone().text());
    assert.equal(await phone.engine.push(), false);
    await assert.rejects(
      phone.transport.push({ changes: queued }),
      (err: unknown) =>
        err instanceof TransportError &&
        err.status === 401 &&
        err.error === "signed_out",
    );
    const fromRhea = () =>
      h.pool
        .query<{ n: string }>(
          "SELECT count(*) AS n FROM sync_change WHERE person_id = $1",
          [RHEA],
        )
        .then((r) => Number(r.rows[0]?.n));
    assert.equal(await fromRhea(), 0, "nothing reached the server");

    const signedOut = await call(
      "POST",
      "/api/auth/sign-out",
      h.bearer(phone.token),
    );
    assert.equal(signedOut.status, 204);
    phone.store.close();
    const reopened = DeviceStore.open(nodeSqliteDriver(phone.dbPath));
    assert.deepEqual(
      reopened.outbox().map((e) => [e.change.change_id, e.state]),
      queued.map((c) => [c.change_id, "saved_on_device"]),
    );
    assert.equal(
      reopened.recordSyncState("location", room.id),
      "saved_on_device",
    );
    const blocked = await call(
      "POST",
      "/api/auth/sign-in",
      {},
      {
        email: "rhea.planner@example.test",
        password: PASSWORD,
        client: "phone",
        device_id: phone.id,
      },
    );
    assert.equal(blocked.status, 401);

    const { link } = parsePersonWithLink(
      await (await call("POST", `/api/people/${RHEA}/restore`, admin)).json(),
    );
    const used = await call(
      "POST",
      `/api/links/${link.token}`,
      {},
      {
        password: NEW_PASSWORD,
        client: "phone",
        device_id: phone.id,
      },
    );
    assert.equal(used.status, 200, await used.clone().text());
    const { token } = parsePhoneSignIn(await used.json());
    assert.notEqual(token, phone.token);

    const faults = new FaultInjectingTransport(
      h.httpTransport(token),
      { dropReplyRate: 1 },
      75,
    );
    assert.equal(await new SyncEngine(reopened, faults).push(), false);
    reopened.close();
    const store = DeviceStore.open(nodeSqliteDriver(phone.dbPath));
    faults.setProfile({ dropReplyRate: 0 });
    const engine = new SyncEngine(store, faults);
    await engine.syncUntilDrained();
    assert.deepEqual(
      store.outbox(),
      [],
      "each late receipt clears once pulled",
    );
    assert.equal(
      store.record("location", room.id),
      undefined,
      "a late create isn't shown as added",
    );
    assert.equal(store.recordSyncState("asset", pump), "synced");
    assert.equal(store.record("asset", pump)?.data.model, null);

    const delivered = await h.pool.query<{
      change_id: string;
      person_id: string;
      outcome: string;
      payload: { made_at: string };
    }>(
      "SELECT change_id, person_id, outcome, payload FROM sync_change WHERE person_id = $1 ORDER BY sync_seq",
      [RHEA],
    );
    assert.deepEqual(
      delivered.rows.map((r) => [r.change_id, r.person_id, r.outcome]),
      queued.map((c) => [c.change_id, RHEA, "late"]),
      "each queued change arrived once, as Rhea's, late",
    );
    assert.deepEqual(
      delivered.rows.map((r) => r.payload.made_at),
      queued.map((c) => c.made_at),
      "with the time it was made on the phone",
    );
    const entries = await h.pool.query<{
      id: string;
      change_id: string;
      record_id: string;
      route: string;
      late_reason: string;
      late_was: Record<string, Json> | null;
    }>(
      "SELECT id, change_id, record_id, route, late_reason, late_was FROM sync_conflict WHERE client_person_id = $1 ORDER BY created_at",
      [RHEA],
    );
    assert.deepEqual(
      entries.rows.map((r) => [
        r.change_id,
        r.record_id,
        r.route,
        r.late_reason,
      ]),
      queued.map((c) => [
        c.change_id,
        c.record_id,
        "review_queue",
        "access_ended",
      ]),
      "one late entry per change, in the review queue only",
    );
    const [roomEntry, pumpEntry] = entries.rows;
    assert.ok(roomEntry && pumpEntry);
    assert.equal(roomEntry.late_was, null);
    assert.deepEqual(pumpEntry.late_was, { model: null });
    assert.deepEqual(
      conflictsHeld(store).late,
      [roomEntry.id, pumpEntry.id].sort(),
      "Rhea's phone holds her late entries in full",
    );
    const writtenBy = (person: string) =>
      h.pool.query<{ record_id: string; action: string; change_id: string }>(
        `SELECT record_id, action, change_id FROM audit_entry
         WHERE table_name IN ('location', 'asset') AND record_id IN ($1, $2)
           AND created_by = $3 ORDER BY id`,
        [room.id, pump, person],
      );
    assert.deepEqual((await writtenBy(RHEA)).rows, [], "nothing applied yet");

    assert.deepEqual(
      editAssets(store, site.id, {
        kind: "edit",
        id: pump,
        changes: { make: "Rhea's make" },
      }),
      { ok: true, id: pump },
    );
    await engine.syncUntilDrained();
    const fresh = await h.pool.query<{ outcome: string; change_id: string }>(
      "SELECT outcome, change_id FROM sync_change WHERE person_id = $1 ORDER BY sync_seq DESC LIMIT 1",
      [RHEA],
    );
    assert.equal(
      fresh.rows[0]?.outcome,
      "applied",
      "an edit made after the restore applies",
    );

    const SOL = await h.person("Sol Supervisor");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: SOL,
        roles: ["Supervisor"],
      }),
    );
    const sup = await h.device(SOL, "sol-phone");
    assert.equal(await sup.engine.pull(), true);
    const supHeld = conflictsHeld(sup.store).late;
    assert.ok(
      supHeld.includes(roomEntry.id) && supHeld.includes(pumpEntry.id),
      "a Supervisor holds every late entry at the site in full",
    );
    const seen = sup.store.record("asset", pump)?.version ?? 0;
    const stale = await sup.transport.push({
      changes: [
        {
          change_id: randomUUID(),
          table: "sync_conflict",
          record_id: pumpEntry.id,
          site_id: site.id,
          op: "command",
          fields: { kind: "accept", seen: seen - 1 },
          base: {},
          made_at: new Date().toISOString(),
        },
      ],
    });
    assert.deepEqual(stale.receipts[0], {
      change_id: stale.receipts[0]?.change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "review_changed",
    });
    sup.store.command("sync_conflict", pumpEntry.id, { kind: "accept", seen });
    sup.store.command("sync_conflict", roomEntry.id, {
      kind: "reject",
      reason: "  The tool room was never built.  ",
    });
    await sup.engine.syncUntilDrained();
    assert.deepEqual(sup.store.notApplied(), []);
    skew += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await sup.engine.pull(), true, "a pull makes them final");

    const model = await h.pool.query<{ model: string; make: string }>(
      "SELECT model, make FROM asset WHERE id = $1",
      [pump],
    );
    assert.deepEqual(model.rows[0], {
      model: "Rhea's model",
      make: "Rhea's make",
    });
    assert.deepEqual(
      (await writtenBy(RHEA)).rows.map((r) => [
        r.record_id,
        r.action,
        r.change_id,
      ]),
      [
        [pump, "update", fresh.rows[0]?.change_id],
        [pump, "update", queued[1]?.change_id],
      ],
      "the fresh edit, then the accepted late edit as Rhea's own change",
    );
    const decided = await h.pool.query<{
      id: string;
      status: string;
      resolution: string;
      resolved_by: string;
      reject_reason: string | null;
    }>(
      "SELECT id, status, resolution, resolved_by, reject_reason FROM sync_conflict WHERE client_person_id = $1 ORDER BY created_at",
      [RHEA],
    );
    assert.deepEqual(decided.rows, [
      {
        id: roomEntry.id,
        status: "resolved",
        resolution: "rejected",
        resolved_by: SOL,
        reject_reason: "The tool room was never built.",
      },
      {
        id: pumpEntry.id,
        status: "resolved",
        resolution: "accepted",
        resolved_by: SOL,
        reject_reason: null,
      },
    ]);
    assert.equal(
      await count(h.pool, "SELECT count(*) AS n FROM location WHERE id = $1", [
        room.id,
      ]),
      0,
      "a rejected create adds nothing",
    );
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM sync_conflict WHERE route = 'conflict_inbox' AND record_id IN ($1, $2)",
        [room.id, pump],
      ),
      0,
      "accepting over what the reviewer saw opens no clash",
    );

    await engine.syncUntilDrained();
    const rejected = store.record("sync_conflict", roomEntry.id)?.data;
    assert.equal(rejected?.resolution, "rejected");
    assert.equal(rejected?.reject_reason, "The tool room was never built.");
    assert.equal(store.record("asset", pump)?.data.model, "Rhea's model");

    await assert.rejects(
      phone.transport.push({ changes: queued }),
      (err: unknown) => err instanceof TransportError && err.status === 401,
    );
    await assert.rejects(
      phone.transport.pull({ cursors: {} }),
      (err: unknown) => err instanceof TransportError && err.status === 401,
    );
    assert.equal(await fromRhea(), 3);
    store.close();
  });
});
