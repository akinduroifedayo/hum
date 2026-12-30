import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { AUDIT_SOURCES_HEADER } from "@hum/session";
import type { OutboxEntry } from "@hum/sync/device";
import { auditApi } from "../src/audit/api.ts";
import {
  activity,
  entry as entryCopy,
  exporting,
  filters,
  local,
  noMatchSentence,
  trail,
} from "../src/audit/copy.ts";
import { localEditsFor } from "../src/audit/local.ts";
import {
  AuditMemory,
  type AuditScope,
  accessKey,
} from "../src/audit/memory.ts";
import {
  auditFieldHasBefore,
  auditQuery,
  chipsActive,
  dateBounds,
  dayHeader,
  entryMeta,
  entryMoment,
  filterKey,
  kindChips,
  nearEnd,
  noFilters,
  recordActivityTotal,
  roleText,
  shouldLoadOlder,
  shownAt,
  shownFields,
  toAuditFilter,
  toggleSource,
  trailFooter,
  trailFrom,
  trailRows,
  validKind,
  withOlder,
} from "../src/audit/model.ts";
import {
  type AuditEntryView,
  type AuditPage,
  auditSources,
  parseAuditExport,
  parseAuditPage,
  parseLatestExport,
} from "../src/audit/types.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const ZONE = "America/Chicago";

it("omits the previous label for a first value and keeps it when comparing a clash", () => {
  const field = { name: "Make", before: null, after: "Acme" };
  assert.equal(auditFieldHasBefore(field, false), false);
  assert.equal(auditFieldHasBefore({ ...field, before: "" }, false), false);
  assert.equal(auditFieldHasBefore({ ...field, before: "0" }, false), true);
  assert.equal(auditFieldHasBefore(field, true), true);
});

function entry(over: Partial<AuditEntryView> = {}): AuditEntryView {
  return {
    id: "e1",
    table: "asset",
    recordId: "a1",
    code: "AST-0304",
    name: "Drive Motor M-304",
    kind: "Assets",
    activityKind: "Field edits",
    action: "Edited",
    fields: [{ name: "Serial number", before: null, after: "SG-BX4-1187" }],
    actorId: "p1",
    actorName: "Dana Reyes",
    actorRole: "Planner",
    companyRole: false,
    companyWide: false,
    madeAt: "2026-12-02T14:05:00.000Z",
    receivedAt: "2026-12-02T14:05:01.000Z",
    offline: false,
    clockAhead: false,
    source: "Person",
    reason: null,
    ...over,
  };
}

function page(over: Partial<AuditPage> = {}): AuditPage {
  return {
    entries: [entry()],
    total: 1,
    nextCursor: null,
    timeZone: ZONE,
    people: [{ id: "p1", name: "Dana Reyes" }],
    activityCounts: { "Field edits": 1 },
    ...over,
  };
}

describe("audit requests", () => {
  it("sends only the filters in use, search from 2 characters", () => {
    assert.equal(auditQuery({}), "");
    assert.equal(auditQuery({ q: "a" }), "");
    assert.equal(auditQuery({ q: " mo ", actor: "" }), "?q=mo");
    assert.equal(
      auditQuery({
        table: "asset",
        record: "a1",
        activity: "Field edits",
        cursor: "c:2",
      }),
      "?record=a1&table=asset&activity=Field+edits&cursor=c%3A2",
    );
  });

  it("keys a filter set without its page cursor", () => {
    assert.equal(
      filterKey({ record: "a1", cursor: "x" }),
      filterKey({ record: "a1" }),
    );
    assert.equal(filterKey({}), "all");
    assert.notEqual(filterKey({ record: "a1" }), filterKey({}));
  });

  it("turns date choices into inclusive site days", () => {
    // 03:00 UTC on 3 Dec is still 2 Dec in Chicago.
    const now = new Date("2026-12-03T03:00:00Z");
    assert.deepEqual(dateBounds("any", now, ZONE), {});
    assert.deepEqual(dateBounds("today", now, ZONE), {
      from: "2026-12-02",
      to: "2026-12-02",
    });
    assert.deepEqual(dateBounds("week", now, ZONE), {
      from: "2026-11-26",
      to: "2026-12-02",
    });
    assert.deepEqual(dateBounds("month", now, ZONE), {
      from: "2026-11-03",
      to: "2026-12-02",
    });
  });

  it("builds the request from the trail's chips and search", () => {
    const now = new Date("2026-12-02T18:00:00Z");
    assert.deepEqual(toAuditFilter(noFilters, now, ZONE), {});
    const f = {
      ...noFilters,
      q: "m",
      actor: "p1",
      record: { id: "a1", table: "asset" as const, label: "AST-0304" },
      kind: "Assets" as const,
      sources: ["Person" as const, "Import" as const],
      range: "today" as const,
    };
    assert.deepEqual(toAuditFilter(f, now, ZONE), {
      actor: "p1",
      record: "a1",
      table: "asset",
      kind: "Assets",
      source: "Person,Import",
      from: "2026-12-02",
      to: "2026-12-02",
    });
    assert.equal(chipsActive(f), 5);
    assert.equal(chipsActive(noFilters), 0);
  });

  it("keeps picked sources in the menu's order", () => {
    assert.deepEqual(toggleSource(["Agent"], "Person", auditSources), [
      "Person",
      "Agent",
    ]);
    assert.deepEqual(toggleSource(["Person"], "Person", auditSources), []);
  });
});

describe("audit pages", () => {
  it("puts older pages under the loaded ones, each entry once", () => {
    const first = trailFrom(
      "k",
      page({
        entries: [entry({ id: "e3" }), entry({ id: "e2" })],
        total: 3,
        nextCursor: "c1",
      }),
      1,
    );
    const next = withOlder(
      first,
      page({
        entries: [entry({ id: "e2" }), entry({ id: "e1" })],
        total: 3,
        nextCursor: null,
      }),
      2,
    );
    assert.deepEqual(
      next.entries.map((e) => e.id),
      ["e3", "e2", "e1"],
    );
    assert.equal(next.nextCursor, null);
    assert.equal(next.loadedAt, 2);
  });

  it("loads older by itself only with a next page, nothing running and a connection", () => {
    const more = { nextCursor: "c" };
    assert.equal(shouldLoadOlder(more, "idle", true), true);
    assert.equal(shouldLoadOlder(more, "loading", true), false);
    assert.equal(shouldLoadOlder(more, "failed", true), false);
    assert.equal(shouldLoadOlder(more, "idle", false), false);
    assert.equal(shouldLoadOlder({ nextCursor: null }, "idle", true), false);
    assert.equal(shouldLoadOlder(null, "idle", true), false);
    assert.equal(trailFooter({ nextCursor: null }, "idle", false), "end");
    assert.equal(trailFooter(more, "idle", false), "offline");
    assert.equal(trailFooter(more, "failed", true), "failed");
    assert.equal(trailFooter(more, "loading", true), "loading");
    assert.equal(trailFooter(more, "idle", true), "more");
  });

  it("asks for the next page 5 rows from the end", () => {
    const spot = (y: number) => ({
      layoutMeasurement: { height: 600 },
      contentOffset: { y },
      contentSize: { height: 2000 },
    });
    assert.equal(nearEnd(spot(1100)), true); // 1700 >= 2000 - 5 × 72
    assert.equal(nearEnd(spot(1000)), false);
  });
});

describe("audit entries", () => {
  it("includes the site date and full zone in the entry, even on the current day", () => {
    assert.equal(
      entryMoment("2026-12-04T03:29:00Z", "America/Chicago"),
      "3 Dec 2026 · 21:29 · Central Time (Chicago)",
    );
  });
  const now = new Date("2026-12-02T20:00:00Z");

  it("shows who with the role they held then, and when in the site's zone", () => {
    assert.equal(entryMeta(entry(), now, ZONE), "Dana Reyes, Planner · 08:05");
    const company = entry({ actorRole: "Manager", companyRole: true });
    assert.equal(roleText(company), "Manager (company)");
    assert.equal(
      entryMeta(company, new Date("2026-12-05T20:00:00Z"), ZONE),
      "Dana Reyes, Manager (company) · 2 Dec · 08:05",
    );
    assert.equal(
      entryMeta(entry({ actorRole: null }), now, ZONE),
      "Dana Reyes · 08:05",
    );
  });

  it("names an automatic source by what it is, never as a person", () => {
    assert.equal(
      entryMeta(
        entry({
          source: "Sensor feed",
          actorName: "Line 3 PLC",
          actorRole: null,
        }),
        now,
        ZONE,
      ),
      "Sensor feed · Line 3 PLC · 08:05",
    );
  });

  it("shows a made-offline entry by when it was made, unless the device clock ran ahead", () => {
    const offline = entry({
      offline: true,
      madeAt: "2026-12-02T13:00:00Z",
      receivedAt: "2026-12-02T15:00:00Z",
    });
    assert.equal(shownAt(offline), "2026-12-02T13:00:00Z");
    assert.equal(
      shownAt({ ...offline, madeAt: "2026-12-02T16:00:00Z", clockAhead: true }),
      "2026-12-02T15:00:00Z",
    );
  });

  it("groups entries under site-day headers", () => {
    assert.equal(
      dayHeader("2026-12-02T14:05:00Z", now, ZONE),
      "Today · Wed 2 Dec",
    );
    const rows = trailRows(
      [
        entry({ id: "a" }),
        entry({ id: "b" }),
        entry({ id: "c", madeAt: "2026-12-01T14:00:00Z" }),
      ],
      now,
      ZONE,
    );
    assert.deepEqual(
      rows.map((r) => (r.kind === "day" ? r.title : r.entry.id)),
      ["Today · Wed 2 Dec", "a", "b", "Tue 1 Dec", "c"],
    );
  });

  it("lists two fields, then names the hidden ones", () => {
    const f = (name: string) => ({ name, before: "a", after: "b" });
    const { shown, more } = shownFields([
      f("Make"),
      f("Model"),
      f("Serial number"),
    ]);
    assert.deepEqual(
      shown.map((x) => x.name),
      ["Make", "Model"],
    );
    assert.deepEqual(more, { count: 1, first: "Serial number" });
    assert.equal(
      entryCopy.moreFields(1, "Serial number"),
      "+1 more field · Serial number",
    );
  });

  it("keeps the latest record total while a kind is selected", () => {
    const oldAll = trailFrom("all", page(), 1);
    const state = trailFrom(
      "state-and-moves",
      page({
        total: 4,
        activityCounts: { "Field edits": 1, "State and moves": 4 },
      }),
      2,
    );
    const newAll = trailFrom("all", page({ total: 6 }), 3);
    assert.equal(recordActivityTotal(state, true, oldAll), 5);
    assert.equal(recordActivityTotal(state, true, newAll), 6);
    assert.equal(recordActivityTotal(newAll, false, oldAll), 6);
    const withoutCounts = { ...state, activityCounts: {} };
    assert.equal(recordActivityTotal(withoutCounts, true, oldAll), 1);
  });

  it("has no total until the history loads, however many comments it has", () => {
    assert.equal(recordActivityTotal(null, false, null, 0), null);
    assert.equal(recordActivityTotal(null, false, null, 2), null);
    const all = trailFrom("all", page({ total: 6 }), 1);
    assert.equal(recordActivityTotal(all, false, null, 2), 8);
    assert.equal(recordActivityTotal(null, false, all, 2), 8);
  });

  it("gives a kind no count until the history loads", () => {
    assert.deepEqual(
      kindChips("work_order", null, null, 2).map((c) => [c.label, c.count]),
      [
        ["All", null],
        ["Comments", 2],
        ["Work", null],
        ["Conflicts", null],
      ],
    );
  });

  it("offers every kind for the record type, 0 included, All first", () => {
    assert.deepEqual(
      kindChips("asset", { "Field edits": 4, Conflicts: 1 }, 6).map((c) => [
        c.label,
        c.count,
      ]),
      [
        ["All", 6],
        ["Comments", 0],
        ["Field edits", 4],
        ["State and moves", 0],
        ["Flags", 0],
        ["Work", 0],
        ["Readings", 0],
        ["Documents", 0],
        ["Conflicts", 1],
      ],
    );
    assert.deepEqual(
      kindChips("work_order", {}, 3).map((c) => c.label),
      ["All", "Comments", "Work", "Conflicts"],
    );
    assert.deepEqual(
      kindChips("person", {}, 2).map((c) => c.label),
      ["All", "Roles and access", "Details"],
    );
    assert.deepEqual(
      kindChips("asset_type", {}, 0).map((c) => c.label),
      ["All", "Fields", "Defaults and drawing", "Archive", "Documents"],
    );
    assert.deepEqual(
      kindChips("request", { Comments: 2 }, 3).map((c) => c.label),
      ["All", "Comments", "Work"],
    );
    assert.equal(validKind("person", "Flags"), null);
    assert.equal(validKind("asset", "Flags"), "Flags");
  });
});

describe("audit memory", () => {
  const scope: AuditScope = {
    server: "https://hum.example",
    personId: "p1",
    siteId: "s1",
    access: accessKey(null, ["Manager"]),
  };
  const t = (key: string) => trailFrom(key, page(), 1);

  it("keeps answers for one person, site and set of roles only", () => {
    const memory = new AuditMemory();
    memory.write(scope, t("all"));
    assert.equal(memory.read(scope, "all")?.key, "all");
    for (const other of [
      { ...scope, personId: "p2" },
      { ...scope, siteId: "s2" },
      { ...scope, server: "https://other.example" },
      // Losing Manager here: nothing seen with it survives.
      { ...scope, access: accessKey(null, ["Technician"]) },
    ]) {
      memory.write(scope, t("all"));
      assert.equal(memory.read(other, "all"), null);
      // Coming back doesn't bring it back either.
      assert.equal(memory.read(scope, "all"), null);
    }
  });

  it("reads roles in any order as the same access", () => {
    assert.equal(
      accessKey("Admin", ["Planner", "Manager"]),
      accessKey("Admin", ["Manager", "Planner"]),
    );
    assert.notEqual(
      accessKey("Admin", ["Manager"]),
      accessKey(null, ["Manager"]),
    );
  });

  it("forgets a refused filter set, clears on sign-out, and stays small", () => {
    const memory = new AuditMemory();
    memory.write(scope, t("a"));
    memory.forget(scope, "a");
    assert.equal(memory.read(scope, "a"), null);
    for (let i = 0; i < 40; i++) memory.write(scope, t(`k${i}`));
    assert.equal(memory.size, 24);
    assert.equal(memory.read(scope, "k0"), null);
    assert.ok(memory.read(scope, "k39"));
    memory.clear();
    assert.equal(memory.size, 0);
  });

  it("never touches the disk", () => {
    const source = readFileSync(
      new URL("../src/audit/memory.ts", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(source, /import .*(sqlite|secure-store|storage|fs)/);
  });
});

describe("this phone's own changes in Activity", () => {
  const record = { table: "asset", id: "a1", siteId: "s1" };
  const words = {
    nameOf: (id: string) =>
      ({ loc1: "Packaging Hall", t1: "Motor" })[id] ?? null,
    refusal: (reason: string, detail: string | null) =>
      `refused ${reason} ${detail ?? ""}`.trim(),
  };
  let seq = 0;
  const out = (
    over: Partial<OutboxEntry["change"]>,
    state: OutboxEntry["state"] = "queued",
    receipt: OutboxEntry["receipt"] = null,
    awaitingCopy = false,
  ): OutboxEntry => ({
    seq: ++seq,
    state,
    receipt,
    attempts: 0,
    awaitingCopy,
    change: {
      change_id: `c${seq}`,
      table: "asset",
      record_id: "a1",
      site_id: "s1",
      op: "update",
      fields: { name: "Drive Motor" },
      base: {},
      made_at: `2026-12-02T14:0${seq % 10}:00Z`,
      ...over,
    },
  });

  it("shows unsent, applied but not yet pulled, and refused changes for this record only, newest first", () => {
    const entries = [
      out({ fields: { name: "Drive Motor M-304" } }),
      out({ record_id: "a2" }),
      out({ table: "location" }),
      out({ site_id: "s2" }),
      out({ fields: { serial_number: "SG-1" } }, "sent", {
        change_id: "x",
        outcome: "applied",
        record_version: 2,
        field_versions: {},
        conflicts: [],
      }),
      out({ fields: { make: "Acme" } }, "sent", {
        change_id: "y",
        outcome: "refused",
        reason: "invalid",
        detail: "asset_retired",
      }),
      out(
        { fields: { model: "M-7" } },
        "sent",
        {
          change_id: "z",
          outcome: "applied",
          record_version: 3,
          field_versions: {},
          conflicts: [],
        },
        true,
      ),
    ];
    const edits = localEditsFor(entries, record, words);
    assert.deepEqual(
      edits.map((e) => [e.state, e.title, e.fields, e.refusal]),
      [
        ["uploading", local.edited, [{ label: "Model", now: "M-7" }], null],
        [
          "needs_review",
          local.edited,
          [{ label: "Make", now: "Acme" }],
          "refused invalid asset_retired",
        ],
        [
          "queued",
          local.edited,
          [{ label: "Name", now: "Drive Motor M-304" }],
          null,
        ],
      ],
    );
  });

  it("names places and types, never ids or field keys", () => {
    const [made] = localEditsFor(
      [
        out({
          op: "create",
          fields: {
            name: "Pump P-2",
            location_id: "loc1",
            asset_type_id: "t1",
            secret_key: "zzz",
            field_values: { f1: 3 },
          },
        }),
      ],
      record,
      words,
    );
    assert.deepEqual(made?.fields, [
      { label: "Name", now: "Pump P-2" },
      { label: "Location", now: "Packaging Hall" },
      { label: "Asset type", now: "Motor" },
      { label: "Type fields", now: "Changed" },
    ]);
  });

  it("describes queued commands in the words the record uses", () => {
    const edits = localEditsFor(
      [
        out({
          op: "command",
          fields: {
            kind: "state",
            from: "in_service",
            to: "in_storage",
            reason: null,
          },
        }),
        out({
          op: "command",
          fields: { kind: "restore", reason: "Back from repair" },
        }),
      ],
      record,
      words,
    );
    assert.deepEqual(
      edits.map((e) => [e.title, e.fields]),
      [
        [local.restored, [{ label: "Reason", now: "Back from repair" }]],
        [local.state, [{ label: "Asset state", now: "In storage" }]],
      ],
    );
  });

  it("shows a PM's queued skip with its reason (#518)", () => {
    const [skip] = localEditsFor(
      [
        out({
          table: "pm",
          record_id: "p1",
          op: "command",
          fields: { kind: "skip", cycle_index: 2, reason: "Line refit" },
        }),
      ],
      { table: "pm", id: "p1", siteId: "s1" },
      words,
    );
    assert.equal(skip?.title, local.skip);
    assert.deepEqual(skip?.fields, [{ label: "Reason", now: "Line refit" }]);
  });
});

describe("audit wire shapes", () => {
  it("keeps portable code styling for a translated field label", () => {
    const field = { name: "⟦Çôđé⟧", before: null, after: "EQ-101" };
    const parsed = parseAuditPage({
      ...page(),
      entries: [
        entry({
          fields: [field, { ...field, format: "code" }],
        }),
      ],
    });
    assert.deepEqual(parsed.entries[0]?.fields, [
      field,
      { ...field, format: "code" },
    ]);
  });

  it("reads a page and refuses one that isn't", () => {
    const parsed = parseAuditPage(
      JSON.parse(JSON.stringify(page({ nextCursor: "c" }))),
    );
    assert.equal(parsed.entries[0]?.actorRole, "Planner");
    assert.equal(parsed.nextCursor, "c");
    assert.throws(() => parseAuditPage({ entries: "no" }));
    assert.throws(() =>
      parseAuditPage({ ...page(), entries: [{ ...entry(), kind: "Nope" }] }),
    );
  });

  it("reads what a rule did, and leaves the rule's link to the web (#1494)", () => {
    const did: Partial<AuditEntryView> = {
      action: "Notice raised by rule “Line 3 breakdowns”",
      source: "Automation rule",
      actorName: "Line 3 breakdowns",
      actorRole: null,
      sourceBy: { name: "Priya Sample", role: "Planner", company: false },
      fields: [],
    };
    const [read] = parseAuditPage(
      JSON.parse(
        JSON.stringify(page({ entries: [entry({ ...did, ruleId: "r1" })] })),
      ),
    ).entries;
    assert.deepEqual(read, entry(did));
  });

  it("keeps a clash's two values as a clash, and nothing else as one (#238)", () => {
    const parsed = parseAuditPage(
      JSON.parse(
        JSON.stringify(
          page({
            entries: [
              entry({ action: "Two values clashed", clash: true }),
              entry(),
            ],
          }),
        ),
      ),
    );
    assert.equal(parsed.entries[0]?.clash, true);
    assert.equal(parsed.entries[1]?.clash, undefined);
  });

  it("reads an export job, and null as none", () => {
    const job = {
      state: "ready",
      id: "x1",
      count: 12480,
      startedAt: "2026-12-02T15:40:00Z",
      finishedAt: "2026-12-02T15:46:00Z",
    };
    assert.deepEqual(parseAuditExport(job), job);
    assert.equal(parseLatestExport(null), null);
    assert.throws(() => parseAuditExport({ ...job, state: "done" }));
  });
});

describe("audit API", () => {
  const server = "https://hum.example";
  function net(answer: () => Response) {
    const calls: { url: string; init: RequestInit }[] = [];
    return {
      calls,
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return answer();
      },
    };
  }
  const header = (init: RequestInit, name: string) =>
    (init.headers as Record<string, string>)[name];

  it("names the sources it reads on every call (#1464)", async () => {
    const n = net(() => Response.json(null));
    const api = auditApi(server, "tok", "s1", { fetch: n.fetch });
    await api.page({});
    await api.page({ record: "a1", table: "asset" });
    await api.startExport({});
    await api.latestExport();
    await api.download("j1");
    assert.equal(n.calls.length, 5);
    for (const { url, init } of n.calls) {
      assert.equal(
        header(init, AUDIT_SOURCES_HEADER),
        "Person,Import,Sensor feed,Agent,Integration,Automation rule,Hum",
        url,
      );
      assert.equal(header(init, "authorization"), "Bearer tok");
    }
  });

  it("reads a page from a server before Integration and Automation rule (#1464)", async () => {
    const sources = [
      "Person",
      "Import",
      "Sensor feed",
      "Agent",
      "Hum",
    ] as const;
    const sent = page({
      entries: sources.map((source, i) =>
        entry({ id: `e${i}`, source, proposedBy: "Plant Copilot" }),
      ),
      total: 5,
      activityCounts: Object.fromEntries(sources.map((s) => [s, 1])),
    });
    const n = net(() => Response.json(sent));
    assert.deepEqual(
      await auditApi(server, "tok", "s1", { fetch: n.fetch }).page({}),
      { kind: "ok", value: sent },
    );
  });

  it("asks for pages with the token in the header, never the address", async () => {
    const n = net(() => Response.json(page()));
    const api = auditApi(server, "tok-secret", "s 1", { fetch: n.fetch });
    const answer = await api.page({ record: "a1", table: "asset" });
    assert.equal(answer.kind, "ok");
    const [call] = n.calls;
    assert.equal(
      call?.url,
      "https://hum.example/api/sites/s%201/audit?record=a1&table=asset",
    );
    assert.equal(
      header(call?.init ?? {}, "authorization"),
      "Bearer tok-secret",
    );
    assert.doesNotMatch(call?.url ?? "", /tok-secret/);
  });

  it("takes a CSV at once, or a background job, without the page cursor", async () => {
    const csv = net(
      () =>
        new Response("When made,Who\n", {
          headers: { "content-type": "text/csv; charset=utf-8" },
        }),
    );
    const api = auditApi(server, "tok", "s1", { fetch: csv.fetch });
    assert.deepEqual(await api.startExport({ actor: "p1", cursor: "c9" }), {
      kind: "ok",
      value: { kind: "file", csv: "When made,Who\n" },
    });
    assert.equal(csv.calls[0]?.init.body, JSON.stringify({ actor: "p1" }));
    assert.equal(
      header(csv.calls[0]?.init ?? {}, "authorization"),
      "Bearer tok",
    );

    const job = {
      state: "preparing",
      id: "j1",
      count: 12480,
      startedAt: "2026-12-02T15:40:00Z",
      finishedAt: null,
    };
    const bg = net(() => Response.json(job));
    const answer = await auditApi(server, "tok", "s1", {
      fetch: bg.fetch,
    }).startExport({});
    assert.deepEqual(answer, { kind: "ok", value: { kind: "job", job } });
  });

  it("downloads a prepared file through the header too", async () => {
    const n = net(
      () => new Response("a,b\n", { headers: { "content-type": "text/csv" } }),
    );
    const api = auditApi(server, "tok-secret", "s1", { fetch: n.fetch });
    assert.deepEqual(await api.download("j1"), { kind: "ok", value: "a,b\n" });
    assert.equal(
      n.calls[0]?.url,
      "https://hum.example/api/sites/s1/audit/exports/j1",
    );
    assert.doesNotMatch(n.calls[0]?.url ?? "", /tok/);
  });

  it("passes the server's refusal on, and treats no answer as unreachable", async () => {
    const refused = net(() =>
      Response.json({ error: "session_ended" }, { status: 401 }),
    );
    assert.deepEqual(
      await auditApi(server, "t", "s1", { fetch: refused.fetch }).page({}),
      { kind: "refused", error: { error: "session_ended" } },
    );
    const down = auditApi(server, "t", "s1", {
      fetch: async () => {
        throw new TypeError("offline");
      },
    });
    assert.deepEqual(await down.download("j1"), { kind: "unreachable" });
  });

  it("hands back the export already running, one per person", async () => {
    const job = {
      state: "preparing",
      id: "j1",
      count: 9000,
      startedAt: "2026-12-02T15:40:00Z",
      finishedAt: null,
    };
    const n = net(() =>
      Response.json({ error: "export_running", export: job }, { status: 409 }),
    );
    assert.deepEqual(
      await auditApi(server, "t", "s1", { fetch: n.fetch }).startExport({}),
      { kind: "refused", error: { error: "export_running", export: job } },
    );
  });

  it("won't send the token to a plain http server in a release build", async () => {
    const n = net(() => Response.json(page()));
    const answer = await auditApi("http://hum.example", "t", "s1", {
      fetch: n.fetch,
    }).startExport({});
    assert.deepEqual(answer, { kind: "unreachable" });
    assert.equal(n.calls.length, 0);
  });
});

describe("audit words", () => {
  it("builds the plain no-match sentence from the filters", () => {
    const base = {
      site: "Dallas Plant 02",
      person: null,
      record: null,
      kind: null,
      sources: [],
      range: "any" as const,
    };
    assert.equal(
      noMatchSentence({
        ...base,
        person: "Kofi Asante",
        kind: "Flags",
        range: "week",
      }),
      "No changes by Kofi Asante to flags in the last 7 days.",
    );
    assert.equal(
      noMatchSentence({ ...base, sources: ["Sensor feed"], range: "month" }),
      "No sensor feed has made changes at Dallas Plant 02 in the last 30 days.",
    );
    for (const [source, word] of [
      ["Integration", "integration"],
      ["Automation rule", "automation rule"],
    ] as const)
      assert.equal(
        noMatchSentence({ ...base, sources: [source], range: "month" }),
        `No ${word} has changed anything at Dallas Plant 02 in the last 30 days.`,
      );
    assert.equal(
      filters.sources(["Import", "Sensor feed", "Agent"]),
      "3 sources",
    );
    assert.equal(filters.sources(["Import"]), "Import");
    assert.equal(trail.entries(12480), "12,480 entries");
    assert.equal(exporting.now(1284), "Export 1,284 entries");
    assert.equal(activity.chip("All", 86), "All 86");
  });

  it("keeps the product's words", () => {
    const texts: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") texts.push(v);
      else if (typeof v === "function") {
        // Call each phrase with numbers, names and lists, whatever it takes.
        for (const args of [[3, "x"], ["Flags", "Pump P-2"], [["Import"]]])
          try {
            const out = (v as (...a: unknown[]) => unknown)(...args);
            if (typeof out === "string") texts.push(out);
          } catch {}
      } else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    [trail, filters, entryCopy, activity, local, exporting].forEach(walk);
    assert.ok(texts.length > 60);
    assertNoBannedTerms(texts);
  });

  it("summarizes the site, active filters and entry count before export", () => {
    assert.equal(
      exporting.summary(
        "Cedar Park Plant",
        ["AST-0001 Drive Motor M-304"],
        5002,
      ),
      "Site: Cedar Park Plant\nFilters: AST-0001 Drive Motor M-304\nEntries: 5,002",
    );
    assert.match(exporting.rowFields(true), /\bEmail\b/);
    assert.doesNotMatch(exporting.rowFields(false), /\bEmail\b/);
  });
});
