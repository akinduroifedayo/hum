import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildAssetTree,
  type LabelRecord,
  labelRecordsUnder,
  type Session,
  sampleSession,
} from "@hum/session";
import { createLabelsApi } from "../src/labels-api.ts";
import { labelsCopy } from "../src/labels-copy.ts";
import {
  batchSummary,
  chosenLabels,
  initialPrint,
  pickerRows,
  printProblem,
  printReducer,
  webLabelOutcome,
} from "../src/labels-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const options = {
  size: "sheet",
  stock: "avery_5163",
  cut_guides: false,
} as const;

const loc = (id: string, name: string, parent: string | null = null) => ({
  id,
  site_id: "s",
  parent_id: parent,
  name,
  code: `LOC-${id}`,
  version: 1,
  updated_at: "2026-12-04T08:00:00.000Z",
});
const asset = (
  id: string,
  name: string,
  location: string,
  parent: string | null = null,
) => ({
  id,
  site_id: "s",
  location_id: location,
  parent_id: parent,
  name,
  code: `AST-${id}`,
  state: "in_service" as const,
  asset_type_id: null,
  version: 1,
});

const tree = buildAssetTree(
  [loc("1", "Line 3"), loc("2", "Packaging", "1"), loc("3", "Utilities")],
  [
    asset("10", "Case Sealer", "2"),
    asset("11", "Sealer motor", "2", "10"),
    asset("12", "Boiler", "3"),
  ],
);
const records = labelRecordsUnder(tree, null);

describe("the QR card's public requests row (#302)", () => {
  it("says the code's real state and where to change it", () => {
    const line = labelsCopy.requestsLine;
    assert.equal(
      line({ kind: "loaded", paused: false, signInRequired: false }),
      "On for this code · Pause in Settings › Request links",
    );
    assert.equal(
      line({ kind: "loaded", paused: true, signInRequired: false }),
      "Paused for this code · Resume in Settings › Request links",
    );
    assert.equal(
      line({ kind: "loaded", paused: false, signInRequired: true }),
      "Sign-in required at this site · Change in Settings › Request links",
    );
    assert.doesNotMatch(line({ kind: "failed" }), /On for this code/);
    assert.doesNotMatch(line({ kind: "loading" }), /On for this code/);
  });
});

describe("choosing records to label", () => {
  it("lists the site in tree order: each location, its assets, then the locations inside", () => {
    assert.deepEqual(
      records.map((r) => r.name),
      [
        "Line 3",
        "Packaging",
        "Case Sealer",
        "Sealer motor",
        "Utilities",
        "Boiler",
      ],
    );
    assert.deepEqual(
      labelRecordsUnder(tree, "1").map((r) => r.code),
      ["LOC-1", "LOC-2", "AST-10", "AST-11"],
    );
  });

  it("filters by kind and by every word of name or code", () => {
    assert.deepEqual(
      pickerRows(records, "assets", "").map((r) => r.name),
      ["Case Sealer", "Sealer motor", "Boiler"],
    );
    assert.deepEqual(
      pickerRows(records, "all", "sealer ast-11").map((r) => r.name),
      ["Sealer motor"],
    );
    assert.deepEqual(pickerRows(records, "locations", "boiler"), []);
  });

  it("chooses a location and everything inside it at once, with copies from 1 to 99", () => {
    let state = initialPrint(options, []);
    state = printReducer(state, {
      type: "toggle",
      records: labelRecordsUnder(tree, "1"),
      on: true,
    });
    state = printReducer(state, { type: "copies", key: "asset:10", copies: 5 });
    state = printReducer(state, {
      type: "copies",
      key: "asset:11",
      copies: 500,
    });
    const chosen = chosenLabels(records, state.selected);
    assert.deepEqual(
      chosen.map((c) => c.copies),
      [1, 1, 5, 99],
    );
    const summary = batchSummary(chosen, options);
    assert.deepEqual(
      [
        summary.records,
        summary.locations,
        summary.assets,
        summary.labels,
        summary.pages,
      ],
      [4, 2, 2, 106, 11],
    );
    assert.equal(
      labelsCopy.selected(summary),
      "4 selected · 2 locations, 2 assets",
    );
  });

  it("omits empty kinds from the selection summary", () => {
    assert.equal(
      labelsCopy.selected({ records: 2, locations: 0, assets: 2 }),
      "2 selected · 2 assets",
    );
    assert.equal(
      labelsCopy.selected({ records: 1, locations: 1, assets: 0 }),
      "1 selected · 1 location",
    );
  });

  it("says the stress batch's totals with grouped digits", () => {
    assert.equal(labelsCopy.total(1248, 125), "1,248 labels · 125 pages");
    assert.equal(labelsCopy.print(1248), "Print 1,248 labels");
    assert.equal(labelsCopy.print(1), "Print 1 label");
  });

  it("keeps the selection when a print fails, and says why", () => {
    let state = initialPrint(options, records.slice(0, 2));
    state = printReducer(state, { type: "print_started", handoff: "print" });
    state = printReducer(state, {
      type: "print_failed",
      handoff: "print",
      problem: printProblem({ error: "no_connection" }),
    });
    assert.equal(state.selected.size, 2);
    assert.deepEqual(state.run, {
      kind: "failed",
      problem: "no_connection",
      handoff: "print",
    });
    assert.equal(printProblem({ error: "role_refused" }), "role_refused");
    assert.equal(
      printProblem({ error: "labels_missing", missing: [] }),
      "missing",
    );
  });
});

describe("opening /q/<token> signed in", () => {
  const session: Session = sampleSession;
  const [here, there] = session.sites;
  const record: LabelRecord & { code: string } = {
    kind: "asset",
    id: "a",
    name: "Drive Motor M-304",
    code: "AST-0304",
  };

  it("opens here, offers a switch to a site the person reads, refuses others with nothing named", () => {
    assert.equal(
      webLabelOutcome(
        { outcome: "found", site_id: here?.id ?? "", record },
        session,
        here?.id ?? "",
      ).outcome,
      "open",
    );
    assert.equal(
      webLabelOutcome(
        { outcome: "found", site_id: there?.id ?? "", record },
        session,
        here?.id ?? "",
      ).outcome,
      "switch",
    );
    assert.deepEqual(
      webLabelOutcome(
        { outcome: "found", site_id: "elsewhere", record },
        session,
        here?.id ?? "",
      ),
      { outcome: "no_access" },
    );
    assert.deepEqual(
      webLabelOutcome({ outcome: "unknown" }, session, here?.id ?? ""),
      {
        outcome: "unknown",
      },
    );
  });
});

describe("the labels API", () => {
  it("returns the server's PDF and counts, and maps refusals", async () => {
    const api = createLabelsApi(async (url, init) => {
      assert.equal(url, "/api/sites/s1/labels");
      assert.equal(init?.method, "POST");
      return new Response(new Uint8Array([37, 80, 68, 70]), {
        headers: {
          "content-type": "application/pdf",
          "x-hum-labels": "3",
          "x-hum-pages": "1",
        },
      });
    });
    const result = await api.print("s1", {
      entries: [{ kind: "asset", id: "a", copies: 3 }],
      options,
      handoff: "print",
    });
    assert.ok(result.ok);
    assert.equal(result.value.labels, 3);

    const refused = createLabelsApi(async () =>
      Response.json({ error: "role_refused" }, { status: 403 }),
    );
    const no = await refused.print("s1", {
      entries: [],
      options,
      handoff: "print",
    });
    assert.deepEqual(no, { ok: false, error: { error: "role_refused" } });

    const offline = createLabelsApi(async () => {
      throw new TypeError("network");
    });
    assert.deepEqual(await offline.lookup("x"), {
      ok: false,
      error: { error: "no_connection" },
    });
  });
});

describe("labels copy", () => {
  it("avoids banned terms and straight quotes", () => {
    const lines: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") lines.push(v);
      else if (v === labelsCopy.selected)
        lines.push(
          labelsCopy.selected({ records: 3, locations: 1, assets: 2 }),
        );
      else if (v === labelsCopy.requestsLine)
        lines.push(
          labelsCopy.requestsLine({ kind: "loading" }),
          labelsCopy.requestsLine({ kind: "failed" }),
          labelsCopy.requestsLine({
            kind: "loaded",
            paused: true,
            signInRequired: false,
          }),
          labelsCopy.requestsLine({
            kind: "loaded",
            paused: false,
            signInRequired: true,
          }),
          labelsCopy.requestsLine({
            kind: "loaded",
            paused: false,
            signInRequired: false,
          }),
        );
      else if (typeof v === "function")
        lines.push((v as (...a: unknown[]) => string)(2, 1));
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(labelsCopy);
    assertNoBannedTerms(lines);
    for (const line of lines) assert.doesNotMatch(line, /['"]/, line);
  });
});
