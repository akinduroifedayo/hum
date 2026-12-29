import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Role, sampleSession, withRole } from "@hum/session";
import type { AuditEntryView, AuditPage } from "../src/audit-api.ts";
import {
  activityFilter,
  activityKinds,
  activityTotal,
  auditFieldRows,
  auditFocusScroll,
  briefChange,
  countText,
  dayGroups,
  EMPTY_TRAIL,
  emptyState,
  exportStrip,
  exportsInBackground,
  failureEffect,
  filterSummary,
  footer,
  groupBySiteDay,
  mayOpenTrail,
  maySeeActivity,
  NO_FILTERS,
  readSavedTrail,
  requestKey,
  roleText,
  savedFrom,
  searchTerm,
  serverFilter,
  shownTime,
  showsEmails,
  type TrailState,
  toggleSource,
  trailReducer,
  trailReturnStep,
  trailScope,
  whoLine,
  writeSavedTrail,
} from "../src/audit-model.ts";
import { memoryStore } from "../src/device.ts";

const TZ = "America/Chicago";

function entry(
  id: string,
  patch: Partial<AuditEntryView> = {},
): AuditEntryView {
  return {
    id,
    table: "asset",
    recordId: "a1",
    code: "AST-0301",
    name: "Drive Motor M-304",
    kind: "Assets",
    activityKind: "Field edits",
    action: "Serial number changed",
    fields: [{ name: "Serial number", before: null, after: "SG-BX4-1187" }],
    actorId: "p1",
    actorName: "Lena Okafor",
    actorRole: "Planner",
    companyRole: false,
    companyWide: false,
    madeAt: "2026-12-02T15:40:00.000Z",
    receivedAt: "2026-12-02T15:40:01.000Z",
    offline: false,
    clockAhead: false,
    source: "Person",
    reason: null,
    ...patch,
  };
}

function page(entries: AuditEntryView[], patch: Partial<AuditPage> = {}) {
  return {
    entries,
    total: entries.length,
    nextCursor: null,
    timeZone: TZ,
    people: [{ id: "p1", name: "Lena Okafor" }],
    activityCounts: {},
    ...patch,
  } satisfies AuditPage;
}

const as = (role: Role) => withRole(sampleSession, role);

describe("who may see the audit trail", () => {
  it("opens Manage › Audit trail and Export for Manager and Admin only", () => {
    assert.equal(mayOpenTrail(as("Manager")), true);
    assert.equal(mayOpenTrail(as("Admin")), true);
    for (const role of [
      "Supervisor",
      "Planner",
      "Viewer",
      "Requester",
    ] as const)
      assert.equal(mayOpenTrail(as(role)), false, role);
  });

  it("shows record Activity to every role but Requester", () => {
    assert.equal(maySeeActivity(as("Viewer")), true);
    assert.equal(maySeeActivity(as("Technician")), true);
    assert.equal(maySeeActivity(as("Requester")), false);
  });

  it("shows emails to an Admin only; a Manager sees names", () => {
    assert.equal(showsEmails(as("Admin")), true);
    assert.equal(showsEmails(as("Manager")), false);
  });

  it("follows the open site, not another site's roles", () => {
    const session = {
      ...sampleSession,
      rolesAt: { D02: ["Planner"], T01: ["Admin"] } as const,
    };
    assert.equal(mayOpenTrail(session), false);
    assert.equal(mayOpenTrail({ ...session, currentSiteCode: "T01" }), true);
  });
});

describe("site trail filters", () => {
  const now = new Date("2026-12-03T03:30:00.000Z"); // 2 Dec, 21:30 in Chicago

  it("searches the server from 2 characters", () => {
    assert.equal(searchTerm(" m "), null);
    assert.equal(searchTerm(" mo "), "mo");
    assert.deepEqual(serverFilter({ ...NO_FILTERS, query: "m" }, now, TZ), {});
  });

  it("dates days in the site's time zone, inclusive", () => {
    assert.deepEqual(serverFilter({ ...NO_FILTERS, date: "today" }, now, TZ), {
      from: "2026-12-02",
      to: "2026-12-02",
    });
    assert.deepEqual(serverFilter({ ...NO_FILTERS, date: "week" }, now, TZ), {
      from: "2026-11-26",
      to: "2026-12-02",
    });
  });

  it("filters a record without its table on the site trail", () => {
    const filter = serverFilter(
      {
        ...NO_FILTERS,
        record: { id: "a1", table: "asset", label: "AST-0301 Drive Motor" },
        sources: ["Sensor feed", "Person"],
        kind: "Assets",
        actor: "p1",
      },
      now,
      TZ,
    );
    assert.deepEqual(filter, {
      record: "a1",
      source: "Person,Sensor feed",
      kind: "Assets",
      actor: "p1",
    });
  });

  it("keeps picked sources in the listed order", () => {
    assert.deepEqual(toggleSource(["Agent"], "Import"), ["Import", "Agent"]);
    assert.deepEqual(toggleSource(["Import", "Agent"], "Import"), ["Agent"]);
  });

  it("keys answers by organisation, person, site and filters", () => {
    const a = trailScope({ organisationId: "o", personId: "p" }, "s1", false);
    const b = trailScope({ organisationId: "o", personId: "p" }, "s2", false);
    const admin = trailScope(
      { organisationId: "o", personId: "p" },
      "s1",
      true,
    );
    assert.notEqual(requestKey(a, {}), requestKey(admin, {}));
    assert.notEqual(requestKey(a, {}), requestKey(b, {}));
    assert.equal(
      requestKey(a, { kind: "Assets", cursor: "c1" }),
      requestKey(a, { kind: "Assets", cursor: "c9" }),
    );
  });
});

describe("trail pages", () => {
  const keyA = "o/p/site-a?{}";
  const keyB = "o/p/site-b?{}";

  it("never shows an answer asked for another site or filter", () => {
    let state = trailReducer(EMPTY_TRAIL, { type: "open", key: keyA });
    state = trailReducer(state, { type: "open", key: keyB });
    const late = trailReducer(state, {
      type: "loaded",
      key: keyA,
      page: page([entry("from-a")]),
      append: false,
    });
    assert.equal(late, state);
    assert.deepEqual(late.entries, []);
  });

  it("drops the old site's rows the moment the key changes", () => {
    let state = trailReducer(EMPTY_TRAIL, { type: "open", key: keyA });
    state = trailReducer(state, {
      type: "loaded",
      key: keyA,
      page: page([entry("a")]),
      append: false,
    });
    state = trailReducer(state, { type: "open", key: keyB });
    assert.equal(state.status, "loading");
    assert.deepEqual(state.entries, []);
  });

  const original = Array.from({ length: 80 }, (_, i) => entry(String(i + 1)));
  const hydrated = () =>
    trailReducer(EMPTY_TRAIL, {
      type: "open",
      key: keyA,
      saved: { ...page(original), savedAt: "2026-12-02T17:52:00.000Z" },
    });

  const place = { id: "63", loaded: 80, offset: 360 };
  const first = () =>
    trailReducer(hydrated(), {
      type: "loaded",
      key: keyA,
      append: false,
      page: page(original.slice(0, 50), { total: 80, nextCursor: "older" }),
    });

  it("waits through hydration and follows the entry ID even when the older page shifts", () => {
    assert.equal(trailReturnStep(hydrated(), place), "wait");
    const current = first();
    assert.equal(trailReturnStep(current, place), "more");
    const loading = trailReducer(current, { type: "more", key: keyA });
    assert.equal(trailReturnStep(loading, place), "wait");
    const moved = trailReducer(loading, {
      type: "loaded",
      key: keyA,
      append: true,
      page: page([entry("new"), ...original.slice(50)]),
    });
    assert.equal(trailReturnStep(moved, place), 63);
    assert.equal(moved.entries[63]?.id, place.id);
    assert.equal(trailReturnStep(current, { ...place, id: "12" }), 11);
  });

  it("stops at the original page depth even on duplicates, a missing ID or a failed append", () => {
    const loading = trailReducer(first(), { type: "more", key: keyA });
    for (const entries of [original.slice(0, 50), original.slice(50, 60)]) {
      const changed = trailReducer(loading, {
        type: "loaded",
        key: keyA,
        append: true,
        page: page(entries, { nextCursor: "older" }),
      });
      assert.equal(trailReturnStep(changed, place), "stop");
    }
    const failed = trailReducer(loading, {
      type: "failed",
      key: keyA,
      append: true,
    });
    assert.equal(trailReturnStep(failed, place), "stop");
    assert.equal(failed.entries.length, 50);
  });

  it("does not count saved rows as a completed read on Back", () => {
    const cached = hydrated();
    assert.equal(cached.entries[62]?.id, "63");
    assert.equal(cached.freshPages, null);
    const failed = trailReducer(cached, {
      type: "failed",
      key: keyA,
      append: false,
    });
    assert.equal(trailReturnStep(failed, place), 62);
    assert.equal(failed.entries[62]?.id, "63");
  });

  it("drops saved rows on loss of access even during an older-page return", () => {
    const denied = trailReducer(hydrated(), { type: "denied", key: keyA });
    assert.equal(denied.status, "failed");
    assert.equal(trailReturnStep(denied, place), "stop");
    assert.deepEqual(denied.entries, []);
    assert.equal(denied.nextCursor, null);
  });

  it("adds older pages under the loaded rows, once each", () => {
    let state = trailReducer(EMPTY_TRAIL, { type: "open", key: keyA });
    state = trailReducer(state, {
      type: "loaded",
      key: keyA,
      page: page([entry("1"), entry("2")], { total: 3, nextCursor: "c" }),
      append: false,
    });
    state = trailReducer(state, { type: "more", key: keyA });
    assert.equal(state.more, "loading");
    state = trailReducer(state, {
      type: "loaded",
      key: keyA,
      page: page([entry("2"), entry("3")], { total: 3 }),
      append: true,
    });
    assert.deepEqual(
      state.entries.map((e) => e.id),
      ["1", "2", "3"],
    );
    assert.equal(state.nextCursor, null);
  });

  it("keeps loaded rows when an older page fails", () => {
    let state = trailReducer(EMPTY_TRAIL, { type: "open", key: keyA });
    state = trailReducer(state, {
      type: "loaded",
      key: keyA,
      page: page([entry("1")], { total: 60, nextCursor: "c" }),
      append: false,
    });
    state = trailReducer(state, { type: "more", key: keyA });
    state = trailReducer(state, { type: "failed", key: keyA, append: true });
    assert.equal(state.more, "failed");
    assert.equal(state.entries.length, 1);
  });

  it("shows a saved copy, keeps it when a refresh fails, replaces it when one answers", () => {
    const saved = {
      entries: [entry("old")],
      total: 1284,
      timeZone: TZ,
      people: [],
      savedAt: "2026-12-02T17:52:00.000Z",
    };
    let state = trailReducer(EMPTY_TRAIL, { type: "open", key: keyA, saved });
    assert.equal(state.status, "loaded");
    assert.equal(state.savedAt, saved.savedAt);
    const failed = trailReducer(state, {
      type: "failed",
      key: keyA,
      append: false,
    });
    assert.equal(failed.status, "loaded");
    state = trailReducer(failed, {
      type: "loaded",
      key: keyA,
      page: page([entry("new")]),
      append: false,
    });
    assert.equal(state.savedAt, null);
    assert.deepEqual(
      state.entries.map((e) => e.id),
      ["new"],
    );
  });
});

describe("saved copy", () => {
  const loaded: TrailState = {
    ...EMPTY_TRAIL,
    key: "k",
    status: "loaded",
    entries: [entry("1", { actorEmail: "lena@northfield.example" })],
    total: 1,
    timeZone: TZ,
  };

  it("keeps an Admin's copy apart from the same person as Manager", () => {
    const store = memoryStore();
    const who = { organisationId: "o", personId: "p" };
    const admin = trailScope(who, "s1", true);
    const manager = trailScope(who, "s1", false);
    assert.notEqual(admin, manager);
    writeSavedTrail(store, admin, savedFrom(loaded, new Date()));
    assert.ok(readSavedTrail(store, admin));
    assert.equal(readSavedTrail(store, manager), null);
  });

  it("never reads a copy saved before the role was in the scope", () => {
    const store = memoryStore();
    const saved = savedFrom(loaded, new Date());
    store.setItem("hum.audit.o/p/s1/regular", JSON.stringify(saved));
    assert.equal(readSavedTrail(store, "o/p/s1/regular"), null);
    assert.equal(store.getItem("hum.audit.o/p/s1/regular"), "");
  });

  it("drops email fields as well as the actor's email", () => {
    const store = memoryStore();
    const withEmails: TrailState = {
      ...loaded,
      entries: [
        {
          ...entry("1", { actorEmail: "lena@northfield.example" }),
          fields: [
            { name: "Email", before: "a@x.example", after: "b@x.example" },
            { name: "Name", before: "Lena", after: "Lena Ortiz" },
          ],
          personEmail: "p@x.example",
        } as TrailState["entries"][number],
      ],
    };
    const saved = savedFrom(withEmails, new Date());
    assert.ok(saved);
    writeSavedTrail(store, "o/p/s", saved);
    const raw = store.getItem("hum.audit.v2.o/p/s") ?? "";
    assert.doesNotMatch(raw, /@/);
    const read = readSavedTrail(store, "o/p/s");
    assert.deepEqual(
      read?.entries[0]?.fields.map((f) => f.name),
      ["Name"],
    );
  });

  it("never keeps an email, and stays per person and site", () => {
    const store = memoryStore();
    const saved = savedFrom(loaded, new Date("2026-12-02T17:52:00.000Z"));
    assert.ok(saved);
    writeSavedTrail(store, "o/p1/s1", saved);
    const read = readSavedTrail(store, "o/p1/s1");
    assert.equal(read?.entries[0]?.actorEmail, undefined);
    assert.equal(read?.total, 1);
    assert.equal(readSavedTrail(store, "o/p2/s1"), null);
    assert.equal(readSavedTrail(store, "o/p1/s2"), null);
  });

  it("forgets the copy when the role loses the trail", () => {
    const store = memoryStore();
    writeSavedTrail(store, "o/p/s", savedFrom(loaded, new Date()));
    writeSavedTrail(store, "o/p/s", null);
    assert.equal(readSavedTrail(store, "o/p/s"), null);
  });

  it("reads nothing from a damaged copy", () => {
    const store = memoryStore();
    store.setItem("hum.audit.v2.o/p/s", "{not json");
    assert.equal(readSavedTrail(store, "o/p/s"), null);
  });

  it("never saves a copy that came from the saved copy", () => {
    assert.equal(savedFrom({ ...loaded, savedAt: "x" }, new Date()), null);
  });
});

describe("entry words", () => {
  it("keeps mixed activity in reading order across site midnight", () => {
    const lines = [
      { kind: "comment", time: "2026-12-02T06:02:00Z" },
      { kind: "entry", time: "2026-12-02T06:00:00Z" },
      { kind: "carried", time: "2026-12-02T05:59:00Z" },
    ];
    const days = groupBySiteDay(
      lines,
      TZ,
      new Date("2026-12-02T18:00:00Z"),
      (line) => line.time,
    );
    assert.deepEqual(
      days.map((day) => day.entries),
      [lines.slice(0, 2), lines.slice(2)],
    );
    assert.deepEqual(
      days.map((day) => day.key),
      ["2026-12-02", "2026-12-01"],
    );
  });
  it("groups by site day with a Today header", () => {
    const now = new Date("2026-12-02T20:00:00.000Z");
    const groups = dayGroups(
      [
        entry("1", { madeAt: "2026-12-02T15:40:00.000Z" }),
        entry("2", { madeAt: "2026-12-02T05:00:00.000Z" }), // 1 Dec, 23:00 Chicago
      ],
      TZ,
      now,
    );
    assert.deepEqual(
      groups.map((g) => g.label),
      ["Today · Wed 2 Dec", "Tue 1 Dec"],
    );
  });

  it("uses the received time when the device clock was ahead", () => {
    const e = entry("1", {
      madeAt: "2026-12-02T18:00:00.000Z",
      receivedAt: "2026-12-02T16:00:00.000Z",
      clockAhead: true,
    });
    assert.equal(shownTime(e), "2026-12-02T16:00:00.000Z");
  });

  it("names the role held then, company-level marked", () => {
    assert.equal(whoLine(entry("1")), "Lena Okafor, Planner");
    assert.equal(
      roleText(entry("1", { actorRole: "Manager", companyRole: true })),
      "Manager (company)",
    );
    assert.equal(whoLine(entry("1", { actorRole: null })), "Lena Okafor");
  });
});

describe("counts, footer and empty states", () => {
  const loaded = (patch: Partial<TrailState>): TrailState => ({
    ...EMPTY_TRAIL,
    key: "k",
    status: "loaded",
    entries: [entry("1")],
    total: 12480,
    timeZone: TZ,
    ...patch,
  });

  it("counts entries, or matches while filtered, with as-of offline", () => {
    assert.equal(countText(loaded({}), NO_FILTERS, null), "12,480 entries");
    assert.equal(
      countText(loaded({ total: 38 }), { ...NO_FILTERS, query: "AST" }, null),
      "38 matches",
    );
    assert.equal(
      countText(loaded({ total: 1284 }), NO_FILTERS, "11:52"),
      "1,284 entries · as of 11:52",
    );
  });

  it("offers older entries, waits offline, and ends with the total", () => {
    assert.deepEqual(footer(loaded({ nextCursor: "c" }), NO_FILTERS, true), {
      kind: "more",
      text: "Showing 1 of 12,480 · newest first",
    });
    assert.equal(
      footer(loaded({ nextCursor: "c" }), NO_FILTERS, false).kind,
      "offline",
    );
    assert.deepEqual(
      footer(loaded({ total: 1 }), { ...NO_FILTERS, date: "week" }, true),
      {
        kind: "end",
        text: "That’s all 1 entry for these filters.",
        further: true,
      },
    );
  });

  it("uses the program, site and period as the single filtered message", () => {
    for (const source of ["Integration", "Automation rule"] as const) {
      const empty = emptyState(
        { ...NO_FILTERS, sources: [source], date: "month" },
        "Dallas Plant 02",
        () => null,
      );
      assert.equal(
        empty.title,
        `No ${source.toLowerCase()} has changed anything at Dallas Plant 02 in the last 30 days.`,
      );
    }
  });

  it("explains each empty state", () => {
    const names = (id: string) => (id === "p9" ? "Kofi Asante" : null);
    assert.deepEqual(
      emptyState({ ...NO_FILTERS, query: "zz9" }, "D02", names),
      {
        kind: "search",
        title: "No entries for “zz9”",
        body: "Search looks at record codes and names. To find a person, use the Person filter.",
      },
    );
    assert.equal(emptyState(NO_FILTERS, "Dallas Plant 02", names).kind, "new");
    assert.equal(
      emptyState(
        { ...NO_FILTERS, actor: "p9", kind: "Flags", date: "week" },
        "Dallas Plant 02",
        names,
      ).body,
      "Kofi Asante hasn’t made changes to flags in the last 7 days.",
    );
    assert.equal(
      emptyState(
        { ...NO_FILTERS, sources: ["Sensor feed"], date: "month" },
        "Dallas Plant 02",
        names,
      ).body,
      "No sensor feed has made changes at Dallas Plant 02 in the last 30 days.",
    );
  });

  it("summarises the export's filters", () => {
    assert.equal(
      filterSummary(NO_FILTERS, () => null),
      "None",
    );
    assert.equal(
      filterSummary(
        { ...NO_FILTERS, date: "today", kind: "Assets", query: "mo" },
        () => null,
      ),
      "“mo” · Today · Assets",
    );
  });
});

describe("export", () => {
  it("prepares over 5,000 entries in the background", () => {
    assert.equal(exportsInBackground(5000), false);
    assert.equal(exportsInBackground(5001), true);
  });

  const job = {
    id: "x1",
    count: 12480,
    startedAt: "2026-12-02T15:40:00.000Z",
    finishedAt: "2026-12-02T15:46:00.000Z",
  };

  it("walks the strip through preparing, ready, failed and expired", () => {
    assert.equal(exportStrip(null, TZ, true, false).kind, "none");
    assert.deepEqual(
      exportStrip({ ...job, state: "preparing" }, TZ, true, false),
      {
        kind: "preparing",
        title: "Preparing your export of 12,480 entries",
        body: "Started 09:40. You can keep working or leave this page; we’ll tell you when it’s ready.",
      },
    );
    const ready = exportStrip({ ...job, state: "ready" }, TZ, true, false);
    assert.ok(ready.kind === "ready");
    assert.equal(ready.body, "12,480 entries · CSV · 09:46");
    assert.equal(ready.button, "Download CSV");
    const again = exportStrip({ ...job, state: "ready" }, TZ, true, true);
    assert.ok(again.kind === "ready" && again.button === "Download again");
    const offline = exportStrip({ ...job, state: "ready" }, TZ, false, false);
    assert.ok(offline.kind === "ready" && offline.offline);
    assert.equal(offline.button, "Download when you’re back online");
    assert.equal(
      exportStrip({ ...job, state: "failed" }, TZ, true, false).kind,
      "failed",
    );
    assert.equal(
      exportStrip({ ...job, state: "expired" }, TZ, true, false).kind,
      "expired",
    );
  });
});

describe("record Activity", () => {
  it("lists every kind for the record type", () => {
    assert.deepEqual(activityKinds("work_order"), [
      "Comments",
      "Work",
      "Conflicts",
    ]);
    assert.deepEqual(activityKinds("request"), ["Comments", "Work"]);
    assert.deepEqual(activityKinds("asset"), [
      "Comments",
      "Field edits",
      "State and moves",
      "Flags",
      "Work",
      "Readings",
      "Documents",
      "Conflicts",
    ]);
    assert.deepEqual(activityKinds("location"), [
      "Field edits",
      "State and moves",
      "Flags",
      "Documents",
      "Conflicts",
    ]);
    assert.deepEqual(activityKinds("asset_type"), [
      "Fields",
      "Defaults and drawing",
      "Archive",
      "Documents",
    ]);
    assert.deepEqual(activityKinds("person"), ["Roles and access", "Details"]);
    assert.deepEqual(activityKinds("site"), []);
  });

  it("asks with table and record together, and the kind when picked", () => {
    assert.deepEqual(activityFilter("asset", "a1", null), {
      table: "asset",
      record: "a1",
    });
    assert.deepEqual(activityFilter("asset", "a1", "Flags"), {
      table: "asset",
      record: "a1",
      activity: "Flags",
    });
  });

  it("counts the record's whole Activity", () => {
    assert.equal(
      activityTotal(
        { "Field edits": 80, Flags: 6 },
        activityKinds("asset"),
        50,
      ),
      86,
    );
    assert.equal(activityTotal({}, [], 7), 7);
  });
});

describe("failures", () => {
  it("maps each failure to what the screen does", () => {
    assert.equal(failureEffect({ error: "session_ended" }), "signed_out");
    assert.equal(failureEffect({ error: "role_refused" }), "refused");
    assert.equal(failureEffect({ error: "no_connection" }), "offline");
    assert.equal(failureEffect({ error: "server_error" }), "failed");
  });
});

describe("nameplate audit field rows (#178)", () => {
  it("formats confirmed, edited, cleared, typed, and also-added fields", () => {
    const rows = auditFieldRows([
      {
        name: "Make",
        before: null,
        after: "Northwind",
        nameplate: "confirmed",
      },
      {
        name: "Speed",
        before: "1785 RPM",
        after: "1765 RPM",
        nameplate: "edited",
      },
      {
        name: "Model",
        before: "NW-200",
        after: "NW-300",
        nameplate: "cleared",
      },
      {
        name: "Serial number",
        before: null,
        after: "SN-1",
        nameplate: "typed",
      },
      { name: "Name", before: null, after: "Pump 1", nameplate: "also" },
    ]);
    assert.deepEqual(
      rows.map((r) => ({
        label: r.label,
        beforeLabel: r.beforeLabel,
        afterLabel: r.afterLabel,
        also: r.also,
      })),
      [
        {
          label: "Make · confirmed as read",
          beforeLabel: null,
          afterLabel: "Now",
          also: false,
        },
        {
          label: "Speed · edited",
          beforeLabel: "Hum",
          afterLabel: "Now",
          also: false,
        },
        {
          label: "Model · cleared",
          beforeLabel: "Hum",
          afterLabel: "Now",
          also: false,
        },
        {
          label: "Serial number · typed, not read",
          beforeLabel: null,
          afterLabel: "Now",
          also: false,
        },
        {
          label: "Name",
          beforeLabel: null,
          afterLabel: "Now",
          also: true,
        },
      ],
    );
  });

  it("keeps regular Was/Now and clash labels unchanged", () => {
    const regular = auditFieldRows([
      { name: "Make", before: "Old", after: "New" },
    ]);
    assert.equal(regular[0]?.label, "Make");
    assert.equal(regular[0]?.beforeLabel, "Was");
    assert.equal(regular[0]?.afterLabel, "Now");
    const clash = auditFieldRows(
      [{ name: "Make", before: "Hum val", after: "Device val" }],
      true,
    );
    assert.equal(clash[0]?.beforeLabel, "Already in Hum");
    assert.equal(clash[0]?.afterLabel, "Entered");
  });

  it("shows a first value as Now only, never Was Empty (#257)", () => {
    const [first, cleared, clash] = [
      ...auditFieldRows([
        { name: "Serial number", before: null, after: "96500712" },
        { name: "Note", before: "Leaks", after: null },
      ]),
      ...auditFieldRows([{ name: "Make", before: "", after: "Acme" }], true),
    ];
    assert.equal(first?.beforeLabel, null);
    assert.equal(first?.afterLabel, "Now");
    assert.equal(cleared?.beforeLabel, "Was");
    assert.equal(clash?.beforeLabel, "Already in Hum");
  });
});

describe("What a work order's short entry names", () => {
  const change = (patch: Partial<AuditEntryView>) =>
    briefChange(entry("e1", { table: "work_order", ...patch }));
  const field = (
    name: string,
    before: string | null,
    after: string | null,
  ) => ({
    name,
    before,
    after,
  });

  it("names the new status", () => {
    assert.equal(
      change({
        action: "Status changed",
        fields: [field("Status", "Planned", "Scheduled")],
      }),
      "Scheduled",
    );
  });

  it("adds nothing when the title already gives the status", () => {
    assert.equal(
      change({
        action: "Put on hold",
        fields: [field("Status", "In progress", "On hold")],
      }),
      null,
    );
  });

  it("names each check that changed, and leaves its note out", () => {
    assert.equal(
      change({
        action: "Readiness checks changed",
        fields: [
          field("Permit or lockout", "Not met", "Met"),
          field("Note", null, "Lock 14 on the feeder"),
          field("Parts kitted", "Met", "Not met"),
        ],
      }),
      "Permit or lockout: Met · Parts kitted: Not met",
    );
  });

  it("names a marked check alone when the title gives its state", () => {
    for (const [action, after] of [
      ["Readiness check marked met", "Met"],
      ["Readiness check set back to not met", "Not met"],
    ] as const)
      assert.equal(
        change({ action, fields: [field("Parts kitted", null, after)] }),
        "Parts kitted",
      );
  });

  it("names two changes, then how many more", () => {
    assert.equal(
      change({
        action: "Readiness checks changed",
        fields: [
          field("Permit or lockout", "Not met", "Met"),
          field("Parts kitted", "Not met", "Met"),
          field("Machine available", "Not met", "Met"),
          field("Tools or contractor booked", "Not met", "Met"),
        ],
      }),
      "Permit or lockout: Met · Parts kitted: Met · 2 more",
    );
  });

  it("names the step and its answer", () => {
    assert.equal(
      change({
        table: "checklist_result",
        action: "Checklist result recorded",
        created: true,
        fields: [
          field("Result", null, "Pass"),
          field("Recorded", null, "Sun 6 Dec, 20:04"),
          field("Step", null, "Check guard"),
          field("Note", null, "Wiped the lens"),
        ],
      }),
      "Check guard · Pass",
    );
  });

  it("keeps the integration a decided proposal came from, and an agent's as before", () => {
    const decided = (name: string, program?: "integration") =>
      change({
        action: "Proposal rejected",
        fields: [
          { ...field("Proposed by", null, name), program },
          field("Reason", null, "The seal was changed last week"),
        ],
      });
    assert.equal(
      decided("Integration Line Watch", "integration"),
      "Proposed by Integration Line Watch",
    );
    for (const agent of ["Plant Copilot", "Integration Helper"])
      assert.equal(decided(agent), null);
  });

  it("adds nothing to other changes", () => {
    assert.equal(
      change({
        action: "Kit staging spot updated",
        fields: [field("Staging spot", null, "Cage 2")],
      }),
      null,
    );
    assert.equal(briefChange(entry("e2")), null);
  });
});

describe("audit keyboard focus in the compact sheet", () => {
  it("clears the wrapped sticky header, including a control entirely behind it", () => {
    const visible = { top: 135, bottom: 773 };
    assert.equal(auditFocusScroll(visible, { top: 52, bottom: 86 }), -91);
    assert.equal(auditFocusScroll(visible, { top: 93, bottom: 124 }), -50);
    assert.equal(auditFocusScroll(visible, { top: 360, bottom: 394 }), 0);
    const button = { top: 741, bottom: 773 };
    assert.equal(
      auditFocusScroll(visible, button, { top: 731, bottom: 873 }),
      108,
    );
    assert.equal(
      auditFocusScroll(visible, button, { top: 731, bottom: 1500 }),
      8,
    );
  });
});
