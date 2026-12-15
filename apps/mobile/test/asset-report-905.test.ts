import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t as sessionText } from "@hum/i18n/session";
import { DEFAULT_SITE_REQUESTS } from "@hum/session";
import type { Json } from "@hum/sync";
import type { LocalRecord } from "@hum/sync/device";
import {
  assetReportOf,
  requestSignInRequired,
} from "../src/requests/asset-report.ts";

// Report a problem from a staff phone's asset page (#905): the sheet's seed
// comes from the site's own asset and location records.

const SITE = { id: "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01", name: "Riverside" };
const OTHER = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a02";
const BUILDING = "10000000-0000-4000-8000-000000000001";
const LINE = "10000000-0000-4000-8000-000000000002";
const UNPLACED = "10000000-0000-4000-8000-000000000003";
const DOCK = "10000000-0000-4000-8000-000000000009";
const CONVEYOR = "20000000-0000-4000-8000-000000000001";
const PACKER = "20000000-0000-4000-8000-000000000002";
const STACKER = "20000000-0000-4000-8000-000000000003";
const OLD = "20000000-0000-4000-8000-000000000004";
const GONE = "20000000-0000-4000-8000-000000000005";
const FORKLIFT = "20000000-0000-4000-8000-000000000009";

function record(
  table: string,
  id: string,
  data: Record<string, Json>,
  site = SITE.id,
): LocalRecord {
  return {
    table,
    id,
    site_id: site,
    version: 1,
    field_versions: {},
    data: { id, site_id: site, deleted_at: null, ...data },
  };
}

const location = (
  id: string,
  name: string,
  over: Record<string, Json> = {},
  site = SITE.id,
) =>
  record(
    "location",
    id,
    { name, code: `L-${id.slice(-2)}`, parent_id: null, ...over },
    site,
  );

const asset = (
  id: string,
  name: string,
  over: Record<string, Json> = {},
  site = SITE.id,
) =>
  record(
    "asset",
    id,
    {
      name,
      code: `A-${id.slice(-2)}`,
      location_id: LINE,
      parent_id: null,
      state: "in_service",
      requests_paused: false,
      ...over,
    },
    site,
  );

function storeOf(records: LocalRecord[]) {
  return {
    confirmedRecords: (table: string) =>
      records.filter((r) => r.table === table),
    record: (table: string, id: string) =>
      records.find((r) => r.table === table && r.id === id),
  };
}

const places = [
  location(BUILDING, "Building A"),
  location(LINE, "Line 3", { parent_id: BUILDING }),
  location(UNPLACED, "", {
    name_message_key: "session.records.unplacedAssets",
  }),
  location(DOCK, "Dock 1", {}, OTHER),
  asset(CONVEYOR, "Infeed Conveyor"),
  asset(PACKER, "Case Packer CP-04", { parent_id: CONVEYOR }),
  asset(STACKER, "Pallet Stacker", {
    location_id: UNPLACED,
    requests_paused: true,
  }),
  asset(OLD, "Old Wrapper", { state: "retired" }),
  asset(GONE, "Removed Labeller", { deleted_at: "2026-12-01T10:00:00Z" }),
  asset(FORKLIFT, "Forklift 2", { location_id: DOCK }, OTHER),
];
const withSite = storeOf([
  ...places,
  record("site", SITE.id, { request_photo_limit: 3 }),
]);
const noSite = storeOf(places);

describe("the report sheet's seed for an asset on a staff phone (#905)", () => {
  it("names the asset, its site, and its places then parent assets, outermost first", () => {
    assert.deepEqual(assetReportOf(withSite, SITE, PACKER), {
      origin: "asset",
      ref: { kind: "asset", id: PACKER },
      siteId: SITE.id,
      siteName: "Riverside",
      place: {
        id: PACKER,
        kind: "asset",
        name: "Case Packer CP-04",
        code: "A-02",
        path: ["Building A", "Line 3", "Infeed Conveyor"],
      },
      photoLimit: 3,
      paused: false,
    });
  });

  it("names a starter location in the phone's language", () => {
    assert.deepEqual(assetReportOf(withSite, SITE, STACKER)?.place?.path, [
      sessionText("session.records.unplacedAssets"),
    ]);
  });

  it("takes the photo limit from the site record, else the default", () => {
    assert.equal(
      assetReportOf(noSite, SITE, CONVEYOR)?.photoLimit,
      DEFAULT_SITE_REQUESTS.request_photo_limit,
    );
  });

  it("carries the asset's paused flag", () => {
    assert.equal(assetReportOf(withSite, SITE, STACKER)?.paused, true);
    assert.equal(assetReportOf(withSite, SITE, CONVEYOR)?.paused, false);
  });

  it("is null for a retired, deleted, missing or other site's asset", () => {
    assert.equal(assetReportOf(withSite, SITE, OLD), null);
    assert.equal(assetReportOf(withSite, SITE, GONE), null);
    assert.equal(
      assetReportOf(withSite, SITE, "20000000-0000-4000-8000-0000000000ff"),
      null,
    );
    assert.equal(assetReportOf(withSite, SITE, FORKLIFT), null);
    assert.equal(assetReportOf(withSite, SITE, LINE), null);
  });
});

describe("a site's sign-in switch on the phone (#905)", () => {
  it("reads the site record; with none yet it counts as required", () => {
    assert.equal(
      requestSignInRequired(
        record("site", SITE.id, { request_sign_in_required: true }),
      ),
      true,
    );
    assert.equal(
      requestSignInRequired(
        record("site", SITE.id, { request_sign_in_required: false }),
      ),
      false,
    );
    assert.equal(requestSignInRequired(record("site", SITE.id, {})), false);
    assert.equal(requestSignInRequired(undefined), true);
  });
});

describe("SignedIn sends and scans under the shared rule (#905)", () => {
  const signedIn = readFileSync(
    new URL("../src/SignedIn.tsx", import.meta.url),
    "utf8",
  );
  const between = (from: string, to: string) =>
    signedIn.slice(signedIn.indexOf(from), signedIn.indexOf(to));

  it("senderAt is appRequestSender over the site's roles and sign-in switch", () => {
    assert.match(
      between("const senderAt = (", "const reportFromPhone"),
      /appRequestSender\(\s+who\.rolesAt\[site\.code\] \?\? \[\],\s+requestSignInRequired\(opened\?\.record\("site", site\.id\)\),\s+\)/,
    );
  });

  it("the Requester scan flows keep to sites where the rule says requester", () => {
    const scan = between("const reportFromPhone", "const requestPhotoLimit");
    assert.match(scan, /senderAt\(session, site\) === "requester"/);
    assert.doesNotMatch(scan, /"Requester"/);
  });

  it("sendReport refuses only where the rule gives no sender", () => {
    const send = between("const sendReport = async", "const prepared =");
    assert.match(
      send,
      /if \(!opened \|\| !site \|\| senderAt\(session, site\) === null\)\s+return \{ tone: "redline", body: t\("mobile\.requests\.mine\.labelRefused"\) \};/,
    );
    assert.doesNotMatch(send, /"Requester"/);
  });
});
