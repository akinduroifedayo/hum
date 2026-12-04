import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { startSyncHarness } from "./sync-harness.ts";

test("assets reach only people who can read the site's records", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const requester = await h.person("Example Requester", "Requester");
  const viewer = await h.person("Example Viewer");
  const site = await h.createSite("Example Plant", [viewer]);
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    const location = await createRecord(tx, "location", {
      name: "Pump room",
      site_id: site.id,
    });
    return createRecord(tx, "asset", {
      name: "Transfer pump",
      site_id: site.id,
      location_id: location.id,
    });
  });

  const api = async (path: string, person: string) => {
    const { token } = await h.signIn(person);
    return h.app.request(`http://hum.test${path}`, {
      headers: h.bearer(token),
    });
  };
  const requesterPhone = await h.device(requester, "requester");
  const viewerPhone = await h.device(viewer, "viewer");
  await requesterPhone.engine.pull();
  await viewerPhone.engine.pull();
  assert.deepEqual(
    [
      (await api(`/api/sites/${site.id}/assets`, requester)).status,
      (await api(`/api/assets/${asset.id}`, requester)).status,
      requesterPhone.store.record("asset", asset.id),
    ],
    [404, 404, undefined],
  );
  assert.deepEqual(
    [
      (await api(`/api/sites/${site.id}/assets`, viewer)).status,
      (await api(`/api/assets/${asset.id}`, viewer)).status,
      viewerPhone.store.record("asset", asset.id)?.data.name,
    ],
    [200, 200, "Transfer pump"],
  );
});
