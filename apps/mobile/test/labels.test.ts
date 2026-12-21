import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { labelLink, type Session } from "@hum/session";
import { DeviceStore, type LocalRecord } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  openedLine,
  type SavedRecords,
  savedMatches,
  scanOnPhone,
  serverScan,
} from "../src/labels/lookup.ts";
import { mayHandOff, printOrder, printRecord } from "../src/labels/print.ts";
import { pillFor } from "../src/locations/view.ts";

const SERVER = "https://hum.example.test";
const HERE = "11111111-1111-4111-8111-111111111111";
const THERE = "22222222-2222-4222-8222-222222222222";
const GONE = "33333333-3333-4333-8333-333333333333";

const session: Session = {
  person: { name: "Example Technician", initials: "ET" },
  sites: [
    {
      id: HERE,
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      currency: "USD",
    },
    {
      id: THERE,
      code: "T01",
      name: "Tulsa Plant",
      time_zone: "America/Chicago",
      currency: "USD",
    },
  ],
  rolesAt: { D02: ["Technician"], T01: ["Viewer"] },
  currentSiteCode: "D02",
  companyRole: null,
};

const ids = {
  motor: "0f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
  sealer: "1f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
  bay: "2f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
  stale: "3f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
};

function row(
  table: string,
  id: string,
  site: string,
  data: Record<string, unknown>,
): LocalRecord {
  return {
    table,
    id,
    site_id: site,
    version: 1,
    field_versions: {},
    data: data as LocalRecord["data"],
  };
}

const rows = [
  row("asset", ids.motor, HERE, {
    name: "Drive Motor M-304",
    code: "AST-0304",
    deleted_at: null,
  }),
  // Made on this phone with no signal: no code yet.
  row("asset", ids.sealer, HERE, { name: "Case Sealer", deleted_at: null }),
  row("location", ids.bay, THERE, {
    name: "Dock bay",
    code: "LOC-0012",
    deleted_at: null,
  }),
  // Still saved from a site the person no longer belongs to.
  row("asset", ids.stale, GONE, {
    name: "Old press",
    code: "AST-0099",
    deleted_at: null,
  }),
];

const store: SavedRecords = {
  record: (table, id) => rows.find((r) => r.table === table && r.id === id),
  records: (table) => rows.filter((r) => r.table === table),
  refusedChanges: () => [],
};

const scan = (text: string, online = true) =>
  scanOnPhone({
    text,
    server: SERVER,
    session,
    store,
    openSiteId: HERE,
    online,
  });

describe("scanning a label on the phone", () => {
  it("opens a saved record at the open site, with no signal too", () => {
    const outcome = scan(
      labelLink(SERVER, { kind: "asset", id: ids.motor }),
      false,
    );
    assert.deepEqual(outcome, {
      outcome: "open",
      record: {
        kind: "asset",
        id: ids.motor,
        name: "Drive Motor M-304",
        code: "AST-0304",
      },
    });
  });

  it("opens a record this phone made before it uploaded (55-28)", () => {
    const outcome = scan(
      labelLink(SERVER, { kind: "asset", id: ids.sealer }),
      false,
    );
    assert.equal(outcome.outcome, "open");
    assert.equal(outcome.outcome === "open" && outcome.record.code, null);
  });

  it("sends a refused create to review on the creating phone (55-36)", () => {
    const device = DeviceStore.open(nodeSqliteDriver(":memory:"));
    try {
      const { record_id, change_id } = device.create("location", HERE, {
        name: "Fixture workshop",
      });
      const ref = { kind: "location" as const, id: record_id };
      const request = {
        text: labelLink(SERVER, ref),
        server: SERVER,
        session,
        store: device,
        openSiteId: HERE,
      };
      assert.equal(scanOnPhone({ ...request, online: false }).outcome, "open");
      device.applyReceipts([
        { change_id, outcome: "refused", reason: "not_allowed" },
      ]);
      for (const online of [false, true])
        assert.deepEqual(scanOnPhone({ ...request, online }), {
          outcome: "needs_review",
        });
      assert.deepEqual(savedMatches({ ...request, query: "workshop" }), []);
      assert.deepEqual(scanOnPhone({ ...request, store, online: true }), {
        outcome: "ask_server",
        ref,
      });
    } finally {
      device.close();
    }
  });

  it("offers to switch to another site the person reads", () => {
    const outcome = scan(labelLink(SERVER, { kind: "location", id: ids.bay }));
    assert.equal(outcome.outcome, "switch");
  });

  it("never shows a saved record from a site the session no longer allows", () => {
    const link = labelLink(SERVER, { kind: "asset", id: ids.stale });
    assert.deepEqual(scan(link, true), {
      outcome: "ask_server",
      ref: { kind: "asset", id: ids.stale },
    });
    assert.deepEqual(scan(link, false), { outcome: "offline_miss" });
  });

  it("asks Hum about a label not saved here, or says it can't offline", () => {
    const ref = {
      kind: "asset" as const,
      id: "4f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
    };
    assert.deepEqual(scan(labelLink(SERVER, ref)), {
      outcome: "ask_server",
      ref,
    });
    assert.deepEqual(scan(labelLink(SERVER, ref), false), {
      outcome: "offline_miss",
    });
  });

  it("treats anything that isn't this server's label as not recognised, and never opens it", () => {
    for (const text of [
      labelLink("https://other.example.test", { kind: "asset", id: ids.motor }),
      "https://evil.example.test/q/aD46XZBssTT6PkKGyw9Tl9g",
      "AST-0304",
    ])
      assert.deepEqual(scan(text), { outcome: "not_hum", text });
  });

  it("turns Hum's answer into open, switch, no access or unknown", () => {
    const record = {
      kind: "asset" as const,
      id: ids.motor,
      name: "Pump",
      code: "AST-1",
    };
    assert.equal(
      serverScan({ outcome: "found", site_id: THERE, record }, session, HERE)
        .outcome,
      "switch",
    );
    assert.deepEqual(
      serverScan({ outcome: "found", site_id: GONE, record }, session, HERE),
      {
        outcome: "no_access",
      },
    );
    assert.deepEqual(serverScan({ outcome: "no_access" }, session, HERE), {
      outcome: "no_access",
    });
    assert.deepEqual(serverScan({ outcome: "unknown" }, session, HERE), {
      outcome: "unknown",
    });
  });
});

describe("the strip on a record a label lookup opened", () => {
  const record = {
    kind: "asset" as const,
    id: ids.motor,
    name: "Pump",
    code: "AST-0001",
  };

  it("names a QR scan only when the camera read the label", () => {
    assert.equal(
      openedLine({ record, offline: false, via: "scan" }),
      "Opened from QR scan · AST-0001",
    );
    assert.equal(
      openedLine({ record, offline: false, via: "code" }),
      "Opened from saved record · AST-0001",
    );
  });

  it("says no connection whichever way the record was found", () => {
    for (const via of ["scan", "code"] as const)
      assert.equal(
        openedLine({ record, offline: true, via }),
        "No connection · Opened from saved record",
      );
  });
});

describe("Type code against saved records", () => {
  it("accepts an omitted separator or label number only for visible, saved records", () => {
    const find = (query: string) =>
      savedMatches({ query, session, store, openSiteId: HERE }).map(
        (f) => f.record.code,
      );
    for (const query of ["ast0304", "AST 0304", "0304", "m304", "Motor M304"])
      assert.deepEqual(find(query), ["AST-0304"]);
    for (const query of ["AST0099", "0099", "-"])
      assert.deepEqual(find(query), []);
  });
  it("finds a code typed in any case, open site first, never a site the person left", () => {
    const found = savedMatches({
      query: "ast-03",
      session,
      store,
      openSiteId: HERE,
    });
    assert.deepEqual(
      found.map((f) => f.record.code),
      ["AST-0304"],
    );
    assert.deepEqual(
      savedMatches({ query: "AST-0099", session, store, openSiteId: HERE }),
      [],
    );
    assert.deepEqual(
      savedMatches({ query: "dock", session, store, openSiteId: HERE }).map(
        (f) => f.record.name,
      ),
      ["Dock bay"],
    );
  });
});

describe("printing on the phone", () => {
  const records = [
    {
      kind: "asset" as const,
      id: ids.motor,
      name: "Drive Motor M-304",
      code: "AST-0304",
      copies: 2,
    },
    {
      kind: "asset" as const,
      id: ids.sealer,
      name: "Case Sealer",
      code: null,
      copies: 1,
    },
  ];

  it("lists records still queued first (55-44)", () => {
    assert.deepEqual(
      printOrder(records).map((r) => r.name),
      ["Case Sealer", "Drive Motor M-304"],
    );
  });

  it("records what left the phone, queued code-less labels included", () => {
    const fields = printRecord({
      records,
      options: { size: "small", stock: "avery_5163", cut_guides: false },
      handoff: "share",
    });
    assert.equal(fields.label_count, 3);
    assert.equal(fields.handoff, "share");
    assert.deepEqual(fields.entries, [
      {
        kind: "asset",
        id: ids.motor,
        code: "AST-0304",
        name: "Drive Motor M-304",
        copies: 2,
      },
      {
        kind: "asset",
        id: ids.sealer,
        code: null,
        name: "Case Sealer",
        copies: 1,
      },
    ]);
  });

  it("keeps Print off with nothing chosen", () => {
    assert.equal(mayHandOff([]), false);
    assert.equal(mayHandOff(records), true);
  });
});

describe("a refused record a label may have been printed for", () => {
  const node = (neverAdded: boolean) =>
    ({
      id: "l1",
      parent_id: null,
      name: "Case Sealer bay",
      code: null,
      sync: "needs_review",
      refusal: {
        reason: "not_allowed",
        detail: null,
        ...(neverAdded ? { neverAdded } : {}),
      },
    }) as const;

  it("adds the printed-label note only when the record never reached Hum", () => {
    assert.match(
      pillFor(node(true))?.reason ?? "",
      /A QR label may have been printed for it\. That label opens nothing\./,
    );
    assert.doesNotMatch(pillFor(node(false))?.reason ?? "", /QR label/);
  });
});

describe("QR actions on Assets and a location (#245)", () => {
  it("sit at the search field's screen inset, wrapped rows included", () => {
    const source = readFileSync(
      new URL("../src/labels/LabelActions.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      source,
      /<View style=\{\[styles\.row, scan && styles\.actions\]\}>/,
    );
    assert.match(source, /actions: \{ marginHorizontal: screenMargin \}/);
    assert.match(source, /maxWidth: "100%"/);
  });
});
