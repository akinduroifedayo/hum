import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { AuditPage } from "@hum/session";
import type { PushRequest, PushResponse } from "@hum/sync";
import { DeviceStore, httpTransport } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { commandAsset } from "../../mobile/src/assets/store.ts";
import { type LaneStatus, syncLane } from "../../mobile/src/sync/lane.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("a phone score queued when the API cannot be reached is audited as made offline", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const person = await h.person("Mina Manager");
  const site = await h.createSite("Example Parts Plant", [person], ["Manager"]);
  const { token } = await h.signIn(person);
  const pump = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM asset_type WHERE name = 'Pump'",
    )
  ).rows[0];
  assert.ok(pump);
  const location = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site.id, name: "Line 3" }),
  );
  const from = { safety: 3, production: 4, quality: 3, repairCost: 3 };
  const to = { safety: 5, production: 2, quality: 1, repairCost: 2 };

  for (const failure of [
    "online",
    "unreachable",
    "application",
    "lost reply",
  ] as const) {
    await t.test(failure, async (sub) => {
      const asset = await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "asset", {
          site_id: site.id,
          location_id: location.id,
          asset_type_id: pump.id,
          name: "Cooling Pump",
        }),
      );
      const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => false);
      const pushes: PushRequest["changes"][number][] = [];
      const answered: PushResponse["receipts"][number][] = [];
      let notify: (status: LaneStatus) => void;
      let requests = 0;
      const lane = syncLane({
        store,
        linkUp: true,
        active: true,
        onStatus: (status) => notify(status),
        onSynced: () => {},
        onLost: () => assert.fail("the test session is signed in"),
        transport: httpTransport({
          baseUrl: "http://hum.test",
          token: () => token,
          fetch: async (url, init) => {
            requests++;
            if (!url.endsWith("/sync/push")) return h.app.request(url, init);
            const change = (JSON.parse(String(init.body)) as PushRequest)
              .changes[0];
            assert.ok(change);
            pushes.push(change);
            const first = pushes.length === 1;
            if (first && failure === "unreachable")
              throw new TypeError("Network request failed");
            if (first && failure === "application")
              return Response.json(
                { error: "sync_unavailable" },
                { status: 503 },
              );
            const response = await h.app.request(url, init);
            const { receipts } = (await response
              .clone()
              .json()) as PushResponse;
            answered.push(...receipts);
            if (first && failure === "lost reply")
              throw new TypeError("Network request failed");
            return response;
          },
        }),
      });
      sub.after(() => {
        lane.retire();
        store.close();
      });
      const sync = () =>
        new Promise<LaneStatus>((resolve) => {
          const before = requests;
          notify = (status) => {
            if (status.uploading === null && requests > before) resolve(status);
          };
          lane.sync();
        });
      assert.equal((await sync()).connection, "online");

      const madeAt = new Date(Date.now() - 2_000).toISOString();
      sub.mock.timers.enable({ apis: ["Date"], now: Date.parse(madeAt) });
      try {
        assert.deepEqual(
          commandAsset(store, site.id, asset.id, { kind: "score", from, to }),
          { ok: true },
        );
      } finally {
        sub.mock.timers.reset();
      }

      const result = await sync();
      if (failure !== "online") {
        assert.equal(
          result.connection,
          failure === "application" ? "online" : "offline",
        );
        assert.equal(
          store.recordSyncState("asset", asset.id),
          "saved_on_device",
        );
        assert.equal((await sync()).pending, 0);
        assert.equal(pushes.length, 2);
        assert.equal(pushes[1]?.change_id, pushes[0]?.change_id);
      }
      assert.equal(result.pending, failure === "online" ? 0 : 1);
      assert.equal(pushes[0]?.made_offline, false);
      assert.deepEqual(store.record("asset", asset.id)?.data.criticality, to);

      const response = await h.app.request(
        `http://hum.test/api/sites/${site.id}/audit?record=${asset.id}&table=asset`,
        { headers: h.bearer(token) },
      );
      assert.equal(response.status, 200);
      const { entries } = (await response.json()) as AuditPage;
      const scores = entries.filter((entry) =>
        entry.fields.some(
          (field) => field.name === "Criticality" && field.before !== null,
        ),
      );
      assert.equal(scores.length, 1);
      const score = scores[0];
      assert.ok(score);
      assert.equal(score.offline, failure === "unreachable");
      assert.equal(score.madeAt, madeAt);
      assert.ok(Date.parse(score.receivedAt) > Date.parse(score.madeAt));
      assert.equal(
        answered.at(-1)?.replayed === true,
        failure === "lost reply",
      );
    });
  }
});
