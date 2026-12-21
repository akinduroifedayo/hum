import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t as sessionText } from "@hum/i18n/session";
import type { Json } from "@hum/sync";
import type { LocalRecord } from "@hum/sync/device";
import {
  linkedStatus,
  requestLabels,
  requestPlace,
  savedReportPlace,
} from "../src/requests/place.ts";

// Where Rosa Diaz's requests point, from what her phone pulled (#287).

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const OTHER = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a02";
const BUILDING = "10000000-0000-4000-8000-000000000001";
const LINE = "10000000-0000-4000-8000-000000000002";
const UNPLACED = "10000000-0000-4000-8000-000000000003";
const CONVEYOR = "20000000-0000-4000-8000-000000000001";
const PACKER = "20000000-0000-4000-8000-000000000002";
const DOCK = "10000000-0000-4000-8000-000000000009";
const WO = "30000000-0000-4000-8000-000000000001";

function record(
  table: string,
  id: string,
  data: Record<string, Json>,
  site = SITE,
): LocalRecord {
  return {
    table,
    id,
    site_id: site,
    version: 1,
    field_versions: {},
    data: { id, site_id: site, ...data },
  };
}

const label = (
  id: string,
  kind: "asset" | "location",
  name: string,
  over: Record<string, Json> = {},
  site = SITE,
) =>
  record(
    "request_label",
    id,
    {
      kind,
      name,
      name_message_key: null,
      code: `C-${id.slice(-2)}`,
      parent_id: null,
      location_id: null,
      requests_paused: false,
      deleted_at: null,
      ...over,
    },
    site,
  );

function storeOf(records: LocalRecord[]) {
  return {
    confirmedRecords: (table: string) =>
      records.filter((r) => r.table === table),
  };
}

const store = storeOf([
  label(BUILDING, "location", "Building A"),
  label(LINE, "location", "Line 3", { parent_id: BUILDING }),
  label(UNPLACED, "location", "", {
    name_message_key: "session.records.unplacedAssets",
  }),
  label(CONVEYOR, "asset", "Infeed Conveyor", { location_id: LINE }),
  label(PACKER, "asset", "Case Packer CP-04", {
    location_id: LINE,
    parent_id: CONVEYOR,
  }),
  label(DOCK, "location", "Dock 1", {}, OTHER),
  record("request_work_order", WO, { status: "planned", deleted_at: null }),
]);

describe("a request's place on a Requester's phone (#287)", () => {
  const labels = requestLabels(store, SITE);
  it("starts a new report at the same place without copying the old fault", () => {
    const ref = { kind: "asset", id: CONVEYOR } as const;
    const repeat = savedReportPlace(store, SITE, ref);
    assert.deepEqual(repeat?.place.path, ["Building A", "Line 3"]);
    assert.equal(repeat?.paused, false);
    assert.equal(savedReportPlace(store, OTHER, ref), null);
    assert.equal(
      savedReportPlace(store, SITE, { ...ref, kind: "location" }),
      null,
    );
    const old = (over: Record<string, Json>) =>
      storeOf([label(CONVEYOR, "asset", "Conveyor", over)]);
    assert.equal(
      savedReportPlace(old({ deleted_at: "2026-01-05" }), SITE, ref),
      null,
    );
    assert.equal(
      savedReportPlace(old({ requests_paused: true }), SITE, ref)?.paused,
      true,
    );
  });

  it("names an asset with its places, then the assets it sits in, outermost first", () => {
    assert.deepEqual(
      requestPlace(labels, { asset_id: PACKER, location_id: LINE }),
      {
        id: PACKER,
        kind: "asset",
        name: "Case Packer CP-04",
        code: "C-02",
        path: ["Building A", "Line 3", "Infeed Conveyor"],
      },
    );
  });

  it("names a location with the places above it", () => {
    assert.deepEqual(
      requestPlace(labels, { asset_id: null, location_id: LINE })?.path,
      ["Building A"],
    );
  });

  it("names the unplaced-assets location in the phone's language", () => {
    assert.equal(
      requestPlace(labels, { asset_id: null, location_id: UNPLACED })?.name,
      sessionText("session.records.unplacedAssets"),
    );
  });

  it("is null for a label this phone hasn't got, or another site's", () => {
    assert.equal(
      requestPlace(labels, {
        asset_id: "20000000-0000-4000-8000-0000000000ff",
        location_id: LINE,
      }),
      null,
    );
    assert.equal(
      requestPlace(labels, { asset_id: null, location_id: DOCK }),
      null,
    );
  });

  it("stops on a parent loop instead of hanging", () => {
    const looped = requestLabels(
      storeOf([
        label(BUILDING, "location", "Building A", { parent_id: LINE }),
        label(LINE, "location", "Line 3", { parent_id: BUILDING }),
      ]),
      SITE,
    );
    assert.deepEqual(
      requestPlace(looped, { asset_id: null, location_id: LINE })?.path,
      ["Building A"],
    );
  });
});

describe("a request's work order status on a Requester's phone (#287)", () => {
  it("reads the status Hum sent, and nothing for an unknown or unlinked one", () => {
    assert.equal(linkedStatus(store, WO), "planned");
    assert.equal(linkedStatus(store, null), null);
    assert.equal(
      linkedStatus(store, "30000000-0000-4000-8000-0000000000ff"),
      null,
    );
  });
});
