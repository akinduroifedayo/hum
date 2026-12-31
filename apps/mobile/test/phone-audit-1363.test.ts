import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { pseudo } from "@hum/i18n";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme, phoneSizes } from "@hum/tokens";
import { fieldForm, typePage } from "../src/asset-types/copy.ts";
import * as auditCopy from "../src/audit/copy.ts";
import * as model from "../src/audit/model.ts";
import type { AuditEntryView, AuditExport } from "../src/audit/types.ts";
import {
  auditKinds,
  auditSources,
  parseAuditEntry,
} from "../src/audit/types.ts";
import { timeZoneLabel } from "../src/auth/first-run.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import { largeTextScale } from "../src/shell/layout.ts";
import { offlineGlyph } from "../src/shell/states-model.ts";
import { type Look, type Part, stage, styleOf } from "./draw-part.ts";
import {
  around,
  button,
  device,
  filled,
  has,
  icons,
  inside,
  isTarget,
  looks,
  named,
  never,
  press,
  pressable,
  readable,
  right,
  said,
  screen,
  set,
  slot,
  tap,
  texts,
  typeName,
  words,
} from "./phone-screen.ts";
import {
  credited,
  LINE,
  markFile,
  markStands,
  uncredited,
} from "./program-mark.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The audit trail and one entry of #1363, drawn from their shipped source:
// DESIGN.md "Command menu, labels, scanning, documents and the audit trail",
// Phones.

const ZONE = "America/Chicago";
mock.timers.enable({
  apis: ["Date", "setTimeout", "setInterval"],
  now: new Date("2026-12-02T20:30:00Z"),
});

/** What the screens import that this file has no phone for. */
const phone = {
  ...session,
  ...model,
  ...device,
  trail: auditCopy.trail,
  words: auditCopy.trail,
  filterCopy: auditCopy.filters,
  noMatchSentence: auditCopy.noMatchSentence,
  exporting: auditCopy.exporting,
  entryCopy: auditCopy.entry,
  activityCopy: auditCopy.activity,
  auditKinds,
  auditSources,
  timeZoneLabel,
  t,
  filterOptions,
  legacyCodeFields: new Set(["Code", "Serial number"]),
  recordIcons: { asset: "assets-tile", person: "people" },
  activityIcons: {},
  requestIcons: { approved: "status-approved" },
  sourceIcons: {
    Import: "upload",
    "Sensor feed": "waveform",
    Agent: "layers",
    Integration: "source-integration",
    "Automation rule": "source-automation",
  },
  offlineGlyph,
  fieldForm,
  typePage,
  // A screen fills the phone from side to side, whatever scrolls in it.
  StyleSheet: { absoluteFill: { position: "absolute", left: 0, right: 0 } },
  SafeAreaProvider: slot(),
  SafeAreaView: slot(),
  JOB_POLL_MS: 10_000,
  BACKGROUND_EXPORT: 5_000,
  SEARCH_WAIT_MS: 250,
  Alert: { alert: press },
  shareAuditCsv: async () => {},
  useDelayed: (on: boolean) => on,
  HumMark: (p: { height: number }) =>
    h("View", { style: { width: p.height, height: p.height } }),
  TypeIconSvg: (p: { size: number }) =>
    h("View", { style: { width: p.size, height: p.size } }),
};
const more = [
  "audit/ui.tsx",
  "auth/ui.tsx",
  "asset-types/ui.tsx",
  "shell/LocalList.tsx",
  "shell/SiteSheet.tsx",
];

// Invented changes, people and records.
const entry = (over: Partial<AuditEntryView>): AuditEntryView => ({
  id: `e-${over.name}-${over.action}`,
  table: "asset",
  recordId: "a1",
  code: "AST-0304",
  name: "Main pump",
  kind: "Assets",
  activityKind: "Field edits",
  action: "Edited",
  fields: [],
  actorId: "p1",
  actorName: "Marta Reyes",
  actorRole: "Technician",
  companyRole: false,
  companyWide: false,
  madeAt: "2026-12-02T19:12:00Z",
  receivedAt: "2026-12-02T19:12:00Z",
  offline: false,
  clockAhead: false,
  source: "Person",
  reason: null,
  ...over,
});
const field = (name: string, before: string | null, after: string | null) => ({
  name,
  before,
  after,
});
const moved = entry({
  action: "Moved",
  activityKind: "State and moves",
  offline: true,
  fields: [field("Location", "Line 1", "Line 3")],
  receivedAt: "2026-12-02T19:40:00Z",
  reason: "Swapped for the spare",
});
const several = entry({
  name: "Roof fan",
  code: "AST-0311",
  recordId: "a2",
  actorId: "p2",
  actorName: "Ola Berg",
  actorRole: "Manager",
  madeAt: "2026-12-02T18:05:00Z",
  fields: [
    field("Model", "RF-10", "RF-12"),
    field("Serial number", null, "SN-551"),
    field("Installed on", "2024-03-02", "2024-03-09"),
  ],
});
const role = entry({
  table: "person",
  recordId: "p3",
  code: null,
  name: "Ana Lind",
  action: "Role changed",
  activityKind: "Roles and access",
  kind: "People and roles",
  actorName: "Ola Berg",
  actorRole: "Admin",
  companyRole: true,
  companyWide: true,
  fields: [field("Role", "Technician", "Planner")],
  madeAt: "2026-12-01T16:00:00Z",
});
const byAgent = entry({
  table: "work_order",
  recordId: "w1",
  code: "WO-0088",
  name: "Replace the belt",
  action: "Assigned",
  activityKind: "Work",
  source: "Agent",
  actorName: "Plant Copilot",
  actorRole: null,
  proposedBy: "Plant Copilot",
  underGrant: ["Create, assign and schedule work orders"],
  madeAt: "2026-12-01T15:00:00Z",
});
const byHum = entry({
  table: "work_order",
  recordId: "w2",
  code: "WO-0090",
  name: "Check the fan",
  action: "Created",
  activityKind: "Work",
  source: "Hum",
  actorName: "Hum",
  actorRole: null,
  created: true,
  fields: [field("Finish by", null, "Fri 4 Dec")],
  madeAt: "2026-12-01T14:00:00Z",
});
const clash = entry({
  action: "Two readings clashed",
  activityKind: "Conflicts",
  clash: true,
  fields: [field("Reading", "1,204", "1,240")],
  madeAt: "2026-12-01T13:00:00Z",
});
const fromPhoto = entry({
  name: "Spare pump",
  code: "AST-0320",
  recordId: "a4",
  action: "Added",
  created: true,
  ai: {
    line: "Hum read 2 fields. Marta confirmed 1.",
    summary: "Hum read 2 · confirmed 1",
  },
  fields: [
    { ...field("Model", null, "P-20"), nameplate: "confirmed" },
    { ...field("Make", "Nortn", "Norton"), nameplate: "edited" },
    { ...field("Location", null, "Line 2"), nameplate: "also" },
  ],
  madeAt: "2026-12-01T12:00:00Z",
});
const decided = entry({
  action: "Request approved",
  activityKind: "Work",
  request: { id: "r1", state: "approved", sentAt: "2026-12-01T10:00:00Z" },
  madeAt: "2026-12-01T11:00:00Z",
});
const all = [moved, several, role, byAgent, byHum, clash, fromPhoto, decided];

const trailOf = (
  entries: AuditEntryView[],
  over: Partial<model.Trail> = {},
): model.Trail =>
  ({
    key: "k",
    entries,
    total: entries.length,
    nextCursor: null,
    loadedAt: Date.parse("2026-12-02T20:15:00Z"),
    people: [
      { id: "p1", name: "Marta Reyes" },
      { id: "p2", name: "Ola Berg" },
    ],
    activityCounts: { Person: 6, Agent: 1, Assets: 5 },
    ...over,
  }) as unknown as model.Trail;

type Shown = {
  trail?: model.Trail | null;
  load?: string;
  older?: string;
  online?: boolean;
  mayExport?: boolean;
  job?: AuditExport | null;
  props?: Record<string, unknown>;
};
const audit = (shown: Shown = {}, look: Look = {}) => {
  const asked: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const draw = stage("audit/AuditTrailScreen.tsx", "AuditTrailScreen", {
    ...look,
    more,
    extra: {
      ...phone,
      useAuditPages: (_: unknown, filter: Record<string, unknown>) => {
        asked.push(filter);
        return {
          trail: shown.trail === undefined ? trailOf(all) : shown.trail,
          load: shown.load ?? "answered",
          older: shown.older ?? "idle",
          retry: () => calls.push("retry"),
          onScroll: press,
        };
      },
      ...look.extra,
    },
  });
  const job = shown.job;
  const access = {
    api: {
      latestExport: async () =>
        job === undefined ? never() : { kind: "ok", value: job },
      startExport: async () => {
        calls.push("start");
        return never();
      },
      download: async () => {
        calls.push("download");
        return never();
      },
    },
    scope: { siteId: "s1" },
    siteName: "North River",
    timeZone: ZONE,
    online: shown.online ?? true,
    onLost: press,
    openRecord: () => () => calls.push("open"),
  };
  const props = {
    access,
    mayExport: shown.mayExport ?? true,
    maySeeEmails: false,
    record: null,
    onAway: press,
    onClose: () => calls.push("close"),
    ...shown.props,
  };
  return { show: () => draw(props), asked, calls, access };
};
const settled = () => new Promise<void>((done) => setImmediate(done));

const intro =
  "Every change at North River: who, when, and the value before and after. Entries are kept for good and can’t be edited.";
const find = "<Find by code or name>";
const chips = ["[Date]", "[Person]", "[Record]", "[Change]", "[Source: All]"];
const today = "Today · Wed 2 Dec";
const movedDay = [
  today,
  "[Moved, Made offline, AST-0304 Main pump, Marta Reyes, Technician · 13:12, Location: Was Line 1, Now Line 3, “Swapped for the spare”]",
];
const listed = [
  ...movedDay,
  "[Edited 3 fields, AST-0311 Roof fan, Ola Berg, Manager · 12:05, Model: Was RF-10, Now RF-12, Serial number: Now SN-551, Installed on: Was 2 Mar 2024, Now 9 Mar 2024]",
  "Tue 1 Dec",
  "[Role changed, Company-wide, Ana Lind, Ola Berg, Admin (company) · 1 Dec · 10:00, Role: Was Technician, Now Planner]",
  "[Assigned, WO-0088 Replace the belt, Agent · Plant Copilot · 1 Dec · 09:00, Proposed by Plant Copilot, Under grant: Create, assign and schedule work orders]",
  "[Created, WO-0090 Check the fan, Hum · 1 Dec · 08:00, Finish by: Now Fri 4 Dec]",
  "[Two readings clashed, AST-0304 Main pump, Marta Reyes, Technician · 1 Dec · 07:00, Reading: Already in Hum 1,204, Entered 1,240]",
  "[Added, AST-0320 Spare pump, Marta Reyes, Technician · 1 Dec · 06:00, Hum read 2 fields. Marta confirmed 1., Model: Now P-20, Make: Was Nortn, Now Norton, Location: Now Line 2]",
  // A request someone decided opens nothing here, so it is words.
  "AST-0304 Main pump",
  "Request approved",
  "Marta Reyes, Technician",
  "1 Dec · 05:00",
];
const top = ["[Back to Manage]", "Audit trail", intro];
const topExport = ["[Back to Manage]", "[Export]", "Audit trail", intro];
const one = trailOf([moved]);
const end = "That’s all 1 entry for these filters.";

const jobOf = (state: string): AuditExport =>
  ({
    id: "x1",
    state,
    count: 6200,
    startedAt: "2026-12-02T20:00:00Z",
    finishedAt: "2026-12-02T20:10:00Z",
    filter: {},
  }) as unknown as AuditExport;
/** The trail once the person's latest export has been asked for. */
const exported = async (state: string, shown: Shown = {}, look: Look = {}) => {
  const at = audit({ trail: one, job: jobOf(state), ...shown }, look);
  at.show();
  await settled();
  return at;
};
const chip = (drawn: Drawn, label: string) => {
  const found = pressable(drawn).find((p) =>
    String(p.props.label).startsWith(label),
  );
  assert.ok(found, `no ${label} filter`);
  return found;
};
/** The row of the list that opens an entry. */
const row = (drawn: Drawn, shown: AuditEntryView) => {
  const title = session.auditEntryTitle(shown, true);
  const found = pressable(drawn).find((p) =>
    String(p.props.label).startsWith(`${title}, `),
  );
  assert.ok(found, `no entry ${title}`);
  return found;
};
/** What is drawn after the list, once something opens over it. */
const over = (drawn: Drawn) => {
  const lines = screen(drawn);
  return lines.slice(
    lines.findIndex((line) => line.startsWith("That’s all")) + 1,
  );
};
const bottom = (part: Part) => {
  const { y, height } = frame(part.node);
  return y + height;
};
/** The card round a part: the closest box with a line. */
const cardOf = (drawn: Drawn, inner: Part) =>
  around(drawn, inner, (p) => p.type === "View" && !!styleOf(p).borderWidth);
/** The words of an entry in the list, in order. */
const linesOf = (drawn: Drawn, outer: Part) =>
  texts(drawn).filter((p) => has(outer, p));
const within = (drawn: Drawn, outer: Part, text: string) => {
  const found = linesOf(drawn, outer).find((p) => said(p) === text);
  assert.ok(
    found,
    `no ${text} in ${linesOf(drawn, outer).map(said).join(" | ")}`,
  );
  return found;
};
const lastAsked = (at: { asked: Record<string, unknown>[] }) =>
  at.asked.at(-1) as Record<string, unknown>;

describe("the audit trail", () => {
  it("lists every change under its day, newest first, on both phones", () => {
    const rest = ["8 entries", find, ...chips, ...listed];
    const last = "That’s all 8 entries for these filters.";
    assert.deepEqual(screen(audit().show()), [...topExport, ...rest, last]);
    // Android's bar carries the title, so Export follows it.
    assert.deepEqual(screen(audit({}, { platform: "android" }).show()), [
      "[Back to Manage]",
      "Audit trail",
      "[Export]",
      intro,
      ...rest,
      last,
    ]);
  });

  it("says where it stands while there is nothing to list", () => {
    const none = (over: Shown) =>
      screen(audit({ trail: null, ...over }).show());
    const blank = [...top, find, ...chips];
    assert.deepEqual(none({ load: "asking" }), blank);
    assert.deepEqual(none({ load: "failed" }), [
      ...blank,
      "Couldn’t load the audit trail",
      "Hum didn’t hear back from the server. Nothing was lost; every entry is still kept.",
      "[Try again]",
    ]);
    assert.deepEqual(none({ load: "unreachable", online: false }), [
      ...blank,
      "No connection",
      "The audit trail loads when you’re back online. Nothing was lost; every entry is still kept.",
    ]);
    assert.deepEqual(screen(audit({ trail: trailOf([]) }).show()), [
      ...top,
      "0 entries",
      find,
      ...chips,
      "No changes yet",
      "When someone adds or changes an asset, location, person’s roles or a setting at North River, it shows here with the value before and after. Company-wide changes show here too.",
    ]);
  });

  it("keeps what it loaded with no signal, and says when that was", () => {
    const away = (trail: model.Trail) =>
      screen(audit({ trail, online: false }).show());
    const lines = [
      ...top,
      "1 entry",
      "· as of 14:15",
      "No connection",
      "Showing entries loaded before 14:15. New entries and Export come back when you’re online.",
      find,
      ...chips,
      ...movedDay,
    ];
    assert.deepEqual(away(one), [...lines, end]);
    assert.deepEqual(away(trailOf([moved], { nextCursor: "c2" })), [
      ...lines,
      "Older entries load when you’re back online.",
    ]);
  });

  it("offers to try again when a refresh or older entries don't come", () => {
    const stale = audit({ trail: one, load: "failed" });
    assert.deepEqual(screen(stale.show()), [
      ...topExport,
      "1 entry",
      "Couldn’t refresh activity.",
      "Showing what was loaded at 14:15.",
      "[Try again]",
      find,
      ...chips,
      ...movedDay,
      end,
    ]);
    tap(button(stale.show(), "Try again"));
    const more = trailOf([moved], { nextCursor: "c2" });
    const list = [...topExport, "1 entry", find, ...chips, ...movedDay];
    assert.deepEqual(
      screen(audit({ trail: more, older: "loading" }).show()),
      list,
    );
    const older = audit({ trail: more, older: "failed" });
    assert.deepEqual(screen(older.show()), [
      ...list,
      "Couldn’t load older entries.",
      "[Try again]",
    ]);
    tap(button(older.show(), "Try again"));
    assert.deepEqual([stale.calls, older.calls], [["retry"], ["retry"]]);
  });

  it("offers Export only to those who may, with signal and entries", () => {
    const offers = (shown: Shown) =>
      screen(audit(shown).show()).includes("[Export]");
    assert.equal(offers({}), true);
    assert.equal(offers({ mayExport: false }), false);
    assert.equal(offers({ online: false }), false);
    assert.equal(offers({ trail: trailOf([]) }), false);
  });

  it("follows an export from asking to downloading it", async () => {
    const strip = async (state: string, shown: Shown = {}) => {
      const lines = screen((await exported(state, shown)).show());
      return [
        lines.includes("[Export]"),
        ...lines.slice(lines.indexOf("1 entry") + 1, lines.indexOf(find)),
      ];
    };
    assert.deepEqual(await strip("preparing"), [
      false,
      "Preparing your export of 6,200 entries",
      "Started 14:00. You can keep working or leave this page; we’ll tell you when it’s ready.",
    ]);
    assert.deepEqual(await strip("ready"), [
      true,
      "Your export is ready",
      "6,200 entries · CSV · 14:10",
      "[Download CSV]",
    ]);
    assert.deepEqual(await strip("failed"), [
      true,
      "Couldn’t prepare the export",
      "Nothing was lost; every entry is still kept.",
      "[Try again]",
    ]);
    assert.deepEqual(await strip("expired"), [
      true,
      "This download has expired",
      "Prepare it again with the same filters.",
      "[Prepare again]",
    ]);
    // Only those who may export are shown one.
    assert.deepEqual(await strip("ready", { mayExport: false }), [false]);
    const ready = await exported("ready");
    tap(button(ready.show(), "Download CSV"));
    assert.deepEqual(ready.calls, ["download"]);
    const again = await exported("expired");
    tap(button(again.show(), "Prepare again"));
    assert.deepEqual(again.calls, ["start"]);
  });

  it("waits for signal to download, and says so", async () => {
    const at = await exported("ready");
    at.access.online = false;
    const lines = screen(at.show());
    assert.deepEqual(
      lines.slice(lines.indexOf("Your export is ready"), lines.indexOf(find)),
      ["Your export is ready", auditCopy.exporting.downloadOffline],
    );
  });

  it("asks before it exports, and says how many", () => {
    const asked: unknown[][] = [];
    const at = audit(
      { trail: trailOf([moved], { total: 6200 }) },
      { extra: { Alert: { alert: (...all: unknown[]) => asked.push(all) } } },
    );
    tap(button(at.show(), "Export"));
    const [title, body, buttons] = asked[0] as [
      string,
      string,
      { text: string; onPress?: () => void }[],
    ];
    assert.equal(title, auditCopy.exporting.title);
    assert.ok(body.includes("6,200"), body);
    assert.deepEqual(
      buttons.map((b) => b.text),
      [auditCopy.exporting.cancel, auditCopy.exporting.prepare(6200)],
    );
    buttons[1]?.onPress?.();
    assert.deepEqual(at.calls, ["start"]);
  });

  it("filters by date, person, record, change and source", () => {
    const opens = (label: string) => {
      const at = audit();
      tap(chip(at.show(), label));
      return over(at.show());
    };
    assert.deepEqual(opens("Date"), [
      "Date",
      "[Any time, on]",
      "[Today]",
      "[Last 7 days]",
      "[Last 30 days]",
      "[Cancel]",
    ]);
    assert.deepEqual(opens("Person"), [
      "Person",
      "[Anyone, on]",
      "[Marta Reyes]",
      "[Ola Berg]",
      "[Cancel]",
    ]);
    assert.deepEqual(opens("Record"), [
      "[Cancel]",
      "Record",
      "[All records, on]",
      "[AST-0304 Main pump]",
      "[AST-0311 Roof fan]",
      "[Ana Lind]",
      "[WO-0088 Replace the belt]",
      "[WO-0090 Check the fan]",
      "[AST-0320 Spare pump]",
    ]);
    assert.deepEqual(opens("Change"), [
      "[Cancel]",
      "Change",
      "<Search, Change>",
      "[All changes, on]",
      "[Assets, 5]",
      "[Locations]",
      "[Asset types]",
      "[Sites]",
      "[People and roles]",
      "[Flags]",
      "[Work orders]",
      "[Documents]",
      "[Comments]",
      "[Conflicts and review]",
      "[Readings]",
      "[Parts]",
      "[Settings]",
    ]);
    assert.deepEqual(opens("Source"), [
      "[Cancel]",
      "Source",
      "<Search, Source>",
      "[All sources]",
      "[Person, 6]",
      "[Import]",
      "[Sensor feed]",
      "[Agent, 1]",
      "[Integration]",
      "[Automation rule]",
      "[Hum]",
    ]);
  });

  it("asks the server for what was picked, and shows it on the filter", () => {
    const pick = (label: string, choice: string) => {
      const at = audit();
      tap(chip(at.show(), label));
      tap(button(at.show(), choice));
      const lines = screen(at.show());
      return {
        at,
        // The sheet has closed: the end of the list is the last thing there.
        lines,
        filters: lines.slice(lines.indexOf(find) + 1, lines.indexOf(today)),
        asked: lastAsked(at),
      };
    };
    const [date, person, record, change, source] = chips as [
      string,
      string,
      string,
      string,
      string,
    ];
    const week = pick("Date", "Last 7 days");
    assert.ok(week.asked.from, JSON.stringify(week.asked));
    assert.deepEqual(week.lines.slice(4, 5), ["8 matches"]);
    assert.deepEqual(week.filters, [
      "[Last 7 days, on]",
      "[Clear Last 7 days]",
      ...chips.slice(1),
    ]);
    // A narrow date can be opened up again from the end of the list.
    assert.deepEqual(week.lines.slice(-2), [
      "That’s all 8 entries for these filters.",
      "[Look further back]",
    ]);
    tap(button(week.at.show(), "Look further back"));
    week.at.show();
    assert.deepEqual(lastAsked(week.at), {});

    const by = pick("Person", "Ola Berg");
    assert.equal(by.asked.actor, "p2");
    assert.deepEqual(by.filters, [
      date,
      "[Ola Berg, on]",
      "[Clear Ola Berg]",
      record,
      change,
      source,
    ]);
    const on = pick("Record", "AST-0311 Roof fan");
    assert.equal(on.asked.record, "a2");
    assert.deepEqual(on.filters, [
      date,
      person,
      "[Record: AST-0311 Roof fan, on]",
      "[Clear Record: AST-0311 Roof fan]",
      change,
      source,
    ]);
    const kind = pick("Change", "Assets, 5");
    assert.equal(kind.asked.kind, "Assets");
    assert.deepEqual(kind.filters, [
      date,
      person,
      record,
      "[Assets, on]",
      "[Clear Assets]",
      source,
    ]);
    tap(button(kind.at.show(), "Clear Assets"));
    kind.at.show();
    assert.deepEqual(lastAsked(kind.at), {});
  });

  it("keeps the sources open while several are ticked", () => {
    const at = audit();
    const ticks = () =>
      at
        .show()
        .parts.filter((p) => typeName(p) === "Check" && p.props.on)
        .map((p) => p.props.label);
    tap(chip(at.show(), "Source"));
    assert.deepEqual(ticks(), ["all"]);
    tap(button(at.show(), "Agent, 1"));
    tap(button(at.show(), "Hum"));
    assert.deepEqual(ticks(), ["Agent", "Hum"]);
    assert.equal(lastAsked(at).source, "Agent,Hum");
    assert.ok(screen(at.show()).includes("[Source: Agent, Hum, on]"));
    tap(button(at.show(), "All sources"));
    at.show();
    assert.deepEqual(lastAsked(at), {});
  });

  it("finds by what is typed, once typing stops", () => {
    const at = audit({ trail: trailOf([]) });
    const type = named(at.show(), "TextInput").props.onChangeText as (
      text: string,
    ) => void;
    type("chiller");
    at.show();
    mock.timers.tick(249);
    at.show();
    assert.deepEqual(lastAsked(at), {});
    mock.timers.tick(1);
    at.show();
    assert.deepEqual(lastAsked(at), { q: "chiller" });
    assert.deepEqual(screen(at.show()), [
      ...top,
      "0 matches",
      "<Find by code or name: chiller>",
      "[Clear search]",
      ...chips,
      "No entries for “chiller”",
      "Search looks at record codes and names. To find a person, use the Person filter.",
      "[Clear search]",
    ]);
    // Both clear it: the cross in the field and the button under the words.
    for (const clear of pressable(at.show()).filter(
      (p) => p.props.label === "Clear search",
    ))
      tap(clear);
    assert.ok(screen(at.show()).includes(find));
  });

  it("says when nothing matches the filters, and clears them", () => {
    const at = audit({ trail: trailOf([]) });
    tap(chip(at.show(), "Date"));
    tap(button(at.show(), "Today"));
    const lines = screen(at.show());
    assert.deepEqual(lines.slice(3), [
      "0 matches",
      find,
      "[Today, on]",
      "[Clear Today]",
      ...chips.slice(1),
      "No changes match these filters",
      "No changes today.",
      "[Clear filters]",
    ]);
    tap(button(at.show(), "Clear filters"));
    at.show();
    assert.deepEqual(lastAsked(at), {});
  });

  it("opens on the record or agent it was opened from", () => {
    const record = audit({
      props: { record: { id: "a1", label: "AST-0304 Main pump" } },
    });
    assert.ok(
      screen(record.show()).includes("[Record: AST-0304 Main pump, on]"),
    );
    assert.equal(lastAsked(record).record, "a1");
    const agent = audit({ props: { actor: { id: "g1", name: "Copilot" } } });
    assert.ok(screen(agent.show()).includes("[Copilot, on]"));
    assert.equal(lastAsked(agent).actor, "g1");
  });
});

describe("how the audit trail looks", () => {
  const radii = (part: Part) => {
    const s = styleOf(part);
    return [
      s.borderTopLeftRadius ?? s.borderRadius,
      s.borderTopRightRadius ?? s.borderRadius,
      s.borderBottomRightRadius ?? s.borderRadius,
      s.borderBottomLeftRadius ?? s.borderRadius,
    ];
  };

  it("groups each day's entries in one card under the day", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = audit({}, look).show();
      const card = (shown: AuditEntryView) => cardOf(drawn, row(drawn, shown));
      const round = phoneSizes.card.radius;
      // Two entries on the first day, and six on the next, the last of which
      // opens nothing.
      const [first, last] = [card(moved), card(several)];
      assert.deepEqual(radii(first), [round, round, 0, 0]);
      assert.deepEqual(radii(last), [0, 0, round, round]);
      assert.deepEqual(radii(card(role)), [round, round, 0, 0]);
      for (const middle of [byAgent, byHum, clash, fromPhoto])
        assert.deepEqual(radii(card(middle)), [0, 0, 0, 0]);
      const end = cardOf(drawn, words(drawn, "Request approved"));
      assert.deepEqual(radii(end), [0, 0, round, round]);
      for (const part of [first, last]) {
        const s = styleOf(part);
        assert.equal(s.borderColor, colors.hairline);
        assert.equal(s.backgroundColor, colors.surface);
        const { x, width } = frame(part.node);
        assert.deepEqual([x, x + width], [16, 374]);
      }
      // One line between two entries, not one of each.
      assert.equal(styleOf(first).borderBottomWidth ?? 1, 1);
      assert.equal(styleOf(last).borderTopWidth, 0);
      assert.ok(Math.abs(frame(last.node).y - bottom(first)) < 0.34);
      const day = words(drawn, today);
      // A phone rounds each box to a device pixel, a third of a point here.
      const under = (lower: Part, upper: Part) =>
        frame(lower.node).y >= bottom(upper) - 0.34;
      assert.ok(under(first, day), "the card isn't under its day");
      assert.ok(under(words(drawn, "Tue 1 Dec"), last), "the days overlap");
      inside(drawn);
    }
    // A day with one entry is a card of its own.
    const drawn = audit({ trail: one }).show();
    const { radius } = phoneSizes.card;
    assert.deepEqual(radii(cardOf(drawn, row(drawn, moved))), [
      radius,
      radius,
      radius,
      radius,
    ]);
  });

  it("sets an entry's change over the rest, its marks in quiet words", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = audit({}, look).show();
      const entry = row(drawn, moved);
      isTarget(entry, look.platform);
      const change = within(drawn, entry, "Moved");
      set(change, "16/21", "600");
      assert.equal(change.props.color, colors.textPrimary);
      for (const line of ["Marta Reyes, Technician", "13:12"]) {
        const part = within(drawn, entry, line);
        set(part, "14/18", "400");
        assert.equal(part.props.color, colors.textSecondary);
        assert.ok(!part.props.mono, `${line} is set as a code`);
      }
      const marks: [AuditEntryView, string][] = [
        [moved, "Made offline"],
        [role, "Company-wide"],
      ];
      for (const [shown, mark] of marks) {
        const part = within(drawn, row(drawn, shown), mark);
        assert.equal(part.props.color, colors.textSecondary);
        const boxes = drawn.parts.filter(
          (p) =>
            has(row(drawn, shown), p) &&
            has(p, part) &&
            (filled(p) || styleOf(p).borderWidth),
        );
        assert.deepEqual(boxes.map(typeName), [], `${mark} has a box`);
      }
      // The icon has no tile either.
      const mark = icons(drawn).find((p) => has(entry, p));
      assert.ok(mark, "the entry has no icon");
      const tiles = drawn.parts.filter(
        (p) => has(entry, p) && has(p, mark) && filled(p),
      );
      assert.deepEqual(tiles.map(typeName), []);
      for (const ink of [colors.textPrimary, colors.textSecondary])
        readable(ink, [colors.surface, colors.surfaceElevated]);
    }
  });

  it("has its search field and filters at one height, and outlines one in use", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const least = phoneSizes.target[look.platform];
      const at = audit({}, look);
      const field = around(
        at.show(),
        named(at.show(), "TextInput"),
        (p) => p.type === "View" && !!styleOf(p).borderWidth,
      );
      const box = frame(field.node);
      assert.ok(box.height >= least - 0.01, `the field is ${box.height}`);
      assert.deepEqual([box.x, right(box)], [16, 374]);
      for (const label of ["Date", "Person", "Record", "Change", "Source"]) {
        const filter = cardOf(at.show(), chip(at.show(), label));
        assert.ok(frame(filter.node).height >= least - 0.01, label);
        const s = styleOf(filter);
        assert.deepEqual([s.borderWidth, s.borderRadius], [1, 12], label);
      }
      tap(chip(at.show(), "Date"));
      tap(button(at.show(), "Today"));
      const used = styleOf(cardOf(at.show(), chip(at.show(), "Today")));
      assert.deepEqual(
        [
          used.borderWidth,
          used.borderRadius,
          used.borderColor,
          used.backgroundColor,
        ],
        [2, 12, colors.link, colors.focusBg],
      );
      readable(colors.link, [colors.canvas, colors.focusBg]);
    }
  });

  it("keeps an export in a card, filled only when it can be downloaded", async () => {
    const buttons = {
      ready: ["Download CSV", true],
      failed: ["Try again", false],
      expired: ["Prepare again", false],
    } as const;
    for (const look of looks)
      for (const [state, [label, strong]] of Object.entries(buttons)) {
        const colors = humTheme[look.scheme];
        const drawn = (await exported(state, {}, look)).show();
        const act = button(drawn, label);
        isTarget(act, look.platform);
        assert.ok(frame(act.node).height >= 47.99);
        const face = styleOf(act);
        assert.equal(face.borderRadius, 12);
        assert.equal(
          face.backgroundColor,
          strong ? colors.ctaPrimaryBg : colors.surface,
          `${label} in ${look.scheme}`,
        );
        const card = cardOf(drawn, words(drawn, stripTitles[state] ?? ""));
        assert.ok(has(card, act), `${label} is outside the card`);
        const s = styleOf(card);
        assert.deepEqual(
          [s.backgroundColor, s.borderColor],
          [colors.surface, colors.hairline],
        );
        const { x, width } = frame(card.node);
        assert.deepEqual([x, x + width], [16, 374]);
        const mark = icons(drawn).find((p) => has(card, p));
        assert.equal(
          mark?.props.color,
          state === "failed" ? colors.redlineText : colors.textSecondary,
        );
        readable(mark?.props.color, [colors.surface]);
        inside(drawn);
      }
  });

  it("counts in words, not in the type a code has", () => {
    const drawn = audit({ online: false }).show();
    for (const line of ["8 entries", "· as of 14:15"]) {
      const part = words(drawn, line);
      assert.ok(!part.props.mono && part.props.tabular, line);
    }
    const kinds = stage("audit/ui.tsx", "KindFilter", { more, extra: phone })({
      chips: [
        { value: null, label: "All", count: 1086 },
        { value: "Edited", label: "Edited", count: 7 },
      ],
      value: null,
      onChange: press,
    });
    for (const [name, count] of [
      ["All ", "1,086"],
      ["Edited ", "7"],
    ] as const) {
      const whole = words(kinds, name + count);
      assert.ok(!whole.props.mono, count);
      const [, figure] = whole.props.children as {
        props: Record<string, unknown>;
      }[];
      assert.equal(figure?.props.children, count);
      assert.ok(!figure.props.mono && figure.props.tabular, count);
    }
  });

  it("can be tapped wherever it offers to go on", () => {
    for (const look of looks) {
      const failed = audit(
        { trail: trailOf([moved], { nextCursor: "c2" }), older: "failed" },
        look,
      ).show();
      isTarget(button(failed, "Try again"), look.platform);
      const at = audit({}, look);
      tap(chip(at.show(), "Date"));
      tap(button(at.show(), "Today"));
      isTarget(button(at.show(), "Look further back"), look.platform);
      const none = audit({ trail: null, load: "failed" }, look).show();
      isTarget(button(none, "Try again"), look.platform);
      inside(none);
    }
  });
});

const stripTitles: Record<string, string> = {
  ready: "Your export is ready",
  failed: "Couldn’t prepare the export",
  expired: "This download has expired",
};

const lock =
  "Entries can’t be edited or deleted. Every entry is in the export.";
/** An entry, opened from its row in the trail. */
const opened = (shown: AuditEntryView, look: Look = {}) => {
  const at = audit({ trail: trailOf([shown]) }, look);
  tap(row(at.show(), shown));
  return { ...at, lines: () => over(at.show()) };
};

describe("one entry", () => {
  const marta = [
    "Who",
    "Marta Reyes",
    "Technician at North River when this happened",
  ];
  const reads = (shown: AuditEntryView, lines: string[]) =>
    assert.deepEqual(opened(shown).lines(), [
      "[Back to Audit trail]",
      "Entry",
      ...lines,
      lock,
    ]);

  it("says who, when, what it was and is now, and why", () => {
    reads(moved, [
      "Moved",
      "Made offline",
      "AST-0304 Main pump",
      ...marta,
      "When",
      "2 Dec 2026 · 13:12 · Central Time (Chicago)",
      "Received by Hum 2 Dec 2026 · 13:40 · Central Time (Chicago)",
      "Location",
      "Was",
      "Line 1",
      "Now",
      "Line 3",
      "Reason",
      "“Swapped for the spare”",
      "[Open Main pump]",
    ]);
    reads(several, [
      "Edited 3 fields",
      "AST-0311 Roof fan",
      "Who",
      "Ola Berg",
      "Manager at North River when this happened",
      "When",
      "2 Dec 2026 · 12:05 · Central Time (Chicago)",
      "Model",
      "Was",
      "RF-10",
      "Now",
      "RF-12",
      "Serial number",
      "Now",
      "SN-551",
      "Installed on",
      "Was",
      "2 Mar 2024",
      "Now",
      "9 Mar 2024",
      "[Open Roof fan]",
    ]);
    reads(role, [
      "Role changed",
      "Company-wide",
      "Ana Lind",
      "Who",
      "Ola Berg",
      "Admin (company)",
      "When",
      "1 Dec 2026 · 10:00 · Central Time (Chicago)",
      "Role",
      "Was",
      "Technician",
      "Now",
      "Planner",
      "[Open Ana Lind]",
    ]);
  });

  it("says which part of Hum made it when no person did", () => {
    reads(byAgent, [
      "Assigned",
      "WO-0088 Replace the belt",
      "Source",
      "Agent · Plant Copilot",
      "When",
      "1 Dec 2026 · 09:00 · Central Time (Chicago)",
      "Proposed by Plant Copilot",
      "Under grant: Create, assign and schedule work orders",
      "[Open Replace the belt]",
    ]);
    reads(byHum, [
      "Created",
      "WO-0090 Check the fan",
      "Source",
      "Hum",
      "When",
      "1 Dec 2026 · 08:00 · Central Time (Chicago)",
      "Finish by",
      "Now",
      "Fri 4 Dec",
      "[Open Check the fan]",
    ]);
  });

  it("names the integration, the rule and its author, and the import (#1464)", () => {
    const source = (over: Partial<AuditEntryView>) => {
      const all = opened({
        ...byAgent,
        proposedBy: undefined,
        ...over,
      }).lines();
      return all.slice(all.indexOf("Source") + 1, all.indexOf("When"));
    };
    assert.deepEqual(
      source({ source: "Integration", actorName: "Line Watch" }),
      ["Integration · Line Watch"],
    );
    const by = { name: "Priya Nair", role: "Planner", company: false } as const;
    assert.deepEqual(
      source({
        source: "Automation rule",
        actorName: "Hot bearing on Line 3",
        sourceBy: by,
      }),
      [
        "Automation rule · Hot bearing on Line 3",
        "Rule by Priya Nair, Planner",
      ],
    );
    assert.deepEqual(
      source({
        source: "Import",
        actorName: "line-3-assets.csv",
        sourceBy: { ...by, role: null },
      }),
      ["Import · line-3-assets.csv", "Started by Priya Nair"],
    );
  });

  it("sets both readings side by side when two clashed", () => {
    reads(clash, [
      "Two readings clashed",
      "AST-0304 Main pump",
      ...marta,
      "When",
      "1 Dec 2026 · 07:00 · Central Time (Chicago)",
      "Reading",
      "Already in Hum",
      "1,204",
      "Entered",
      "1,240",
      "[Open Main pump]",
    ]);
  });

  it("says what Hum read from a nameplate and what the person did with it", () => {
    reads(fromPhoto, [
      "Added",
      "AST-0320 Spare pump",
      ...marta,
      "When",
      "1 Dec 2026 · 06:00 · Central Time (Chicago)",
      "Hum read 2 fields. Marta confirmed 1.",
      "Model · confirmed as read",
      "Now",
      "P-20",
      "Make · edited",
      "Hum",
      "Nortn",
      "Now",
      "Norton",
      "Also added",
      "Location",
      "Now",
      "Line 2",
      "[Open Spare pump]",
    ]);
  });

  it("gives the email it was sent, and says when a clock was ahead", () => {
    reads({ ...moved, clockAhead: true, actorEmail: "marta@example.com" }, [
      "Moved",
      "Made offline",
      "AST-0304 Main pump",
      ...marta,
      "marta@example.com",
      "When",
      "2 Dec 2026 · 13:40 · Central Time (Chicago)",
      "Received by Hum 2 Dec 2026 · 13:40 · Central Time (Chicago)",
      "Device clock was ahead; showing when Hum received it.",
      "Location",
      "Was",
      "Line 1",
      "Now",
      "Line 3",
      "Reason",
      "“Swapped for the spare”",
      "[Open Main pump]",
    ]);
  });

  it("shortens a long value until it is asked for, and says when one is empty", () => {
    const long = "Runs hot after an hour. ".repeat(8).trim();
    const at = opened({ ...several, fields: [field("Notes", long, null)] });
    const lines = at.lines();
    assert.deepEqual(lines.slice(lines.indexOf("Notes"), -2), [
      "Notes",
      "Was",
      long,
      "[Show full value]",
      "Now",
      "Empty",
    ]);
    // The list behind shortens it too, and stays as it is.
    const value = () =>
      texts(at.show())
        .filter((p) => said(p) === long)
        .at(-1)?.props.lines;
    assert.ok(value(), "the value isn't shortened");
    tap(button(at.show(), "Show full value"));
    assert.equal(value(), undefined);
    assert.ok(!at.lines().includes("[Show full value]"));
  });

  it("opens its record, and goes back to the trail", () => {
    const at = opened(moved);
    tap(button(at.show(), "Open Main pump"));
    assert.deepEqual([at.calls, at.lines()], [["open"], []]);
    const back = opened(moved);
    tap(button(back.show(), "Back to Audit trail"));
    assert.deepEqual([back.calls, back.lines()], [[], []]);
  });
});

describe("how one entry looks", () => {
  /** The rows of the card, as the words each holds. */
  const factsOf = (drawn: Drawn) => {
    const card = cardOf(
      drawn,
      texts(drawn)
        .filter((p) => said(p) === "When")
        .at(-1) as Part,
    );
    const rows = drawn.parts.filter(
      (p) => typeName(p) === "PanelRow" && has(card, p),
    );
    return { card, rows };
  };

  it("sets who, when, each change and why as facts in one card", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = opened(moved, look).show();
      const { card, rows } = factsOf(drawn);
      const s = styleOf(card);
      assert.deepEqual(
        [s.borderWidth, s.borderColor, s.borderRadius, s.backgroundColor],
        [1, colors.hairline, phoneSizes.card.radius, colors.surface],
      );
      assert.deepEqual(
        rows.map((r) => said(linesOf(drawn, r)[0] as Part)),
        ["Who", "When", "Location", "Reason"],
      );
      const line = (i: number, text: string) =>
        within(drawn, rows[i] as Part, text);
      for (const [i, head] of ["Who", "When", "Location", "Reason"].entries()) {
        set(line(i, head), "14/18");
        assert.equal(line(i, head).props.color, colors.textSecondary);
      }
      const facts: [number, string][] = [
        [0, "Marta Reyes"],
        [1, "2 Dec 2026 · 13:12 · Central Time (Chicago)"],
        [2, "Was"],
        [2, "Line 1"],
        [2, "Now"],
        [2, "Line 3"],
        [3, "“Swapped for the spare”"],
      ];
      for (const [i, fact] of facts) set(line(i, fact), "16/22", "400");
      // What it is now stands out by weight, and nothing is red or green.
      assert.equal(styleOf(line(2, "Line 3")).fontWeight, "600");
      assert.equal(styleOf(line(2, "Line 1")).fontWeight, undefined);
      for (const part of linesOf(drawn, card)) {
        assert.ok(
          [colors.textPrimary, colors.textSecondary, colors.textMuted].includes(
            part.props.color as string,
          ),
          `${said(part)} is ${part.props.color}`,
        );
        readable(part.props.color, [colors.surface]);
      }
      inside(drawn);
    }
  });
});

describe("A record's Activity before its history loads", () => {
  const { activity } = auditCopy;
  const shown = (look: Look, load: string, over: object = {}) =>
    stage("audit/ui.tsx", "ActivityPanel", {
      ...look,
      more,
      extra: {
        ...phone,
        usePhoneCommentControls: () => ({}),
        PhoneCommentComposer: () => h("View", {}),
      },
    })({
      activity: {
        trail: null,
        load,
        older: null,
        local: [],
        kind: null,
        thread: { ref: { table: "asset", id: "a1" }, views: [], zone: ZONE },
        table: "asset",
        recordId: "a1",
        all: null,
        counts: null,
        setKind: press,
        retry: press,
        ...over,
      },
      access: {
        online: load === "failed",
        timeZone: ZONE,
        maySee: true,
      },
      name: "Main pump",
    });

  it("counts nothing as 0 and says when it shows, beside the comments", () => {
    for (const look of looks) {
      const drawn = shown(look, "unreachable");
      const text = texts(drawn).map(said);
      assert.ok(text.includes(activity.noCache));
      const kinds = pressable(drawn).map((p) => String(p.props.label));
      if (look.fontScale < largeTextScale)
        assert.deepEqual(
          kinds.filter((kind) => /\d/.test(kind)),
          [activity.chip("Comments", 0)],
        );
    }
  });

  it("keeps what it knew when a kind isn't loaded, and says when that loads", () => {
    for (const load of ["asking", "unreachable"]) {
      const drawn = shown({}, load, {
        all: 9,
        counts: { "Field edits": 4, Readings: 5 },
        kind: "Readings",
      });
      const kinds = pressable(drawn).map((p) => String(p.props.label));
      for (const [kind, count] of [
        ["All", 9],
        ["Field edits", 4],
        ["Readings", 5],
      ] as const)
        assert.ok(kinds.includes(activity.chip(kind, count)), kind);
      const text = texts(drawn).map(said);
      assert.ok(!text.includes(activity.noCache));
      assert.equal(
        text.includes(auditCopy.trail.offlineNothing),
        load === "unreachable",
      );
    }
  });

  it("says a record is no longer available, with none of its history or comments (#1701)", () => {
    for (const look of looks) {
      const drawn = shown(look, "failed", {
        gone: true,
        thread: {
          ref: { table: "asset", id: "a1" },
          views: [],
          states: new Map(),
          zone: ZONE,
        },
      });
      const text = texts(drawn).map(said);
      assert.ok(
        text.includes("This record is no longer available at this site."),
      );
      assert.ok(!text.includes(auditCopy.trail.errorBody));
      assert.ok(!text.includes(activity.noKindTitle));
      const pressed = pressable(drawn).map((p) => String(p.props.label));
      assert.deepEqual(
        pressed.filter((label) => /All|Comments|Kind/.test(label)),
        [],
      );
    }
  });

  it("offers Try again when the history fails", () => {
    const drawn = shown({}, "failed");
    assert.ok(texts(drawn).map(said).includes(auditCopy.trail.errorBody));
    button(drawn, auditCopy.trail.tryAgain);
  });
});

describe("a program's words in the audit trail (#1475)", () => {
  const row = (over: Partial<AuditEntryView>, look: Look) =>
    stage("audit/ui.tsx", "EntryRow", {
      ...look,
      more: [...more, markFile],
      extra: { ...phone, ...markStands },
    })({
      entry: entry({
        code: "WO-0012",
        name: "Outfeed bearing is hot",
        ...over,
      }),
      timeZone: ZONE,
      now: new Date(),
      showRecord: true,
      onPress: press,
    });

  it("draws the name under the record, and beside a changed value", () => {
    const changed = field("Title", "Outfeed bearing is hot", "Swap it");
    for (const look of looks) {
      credited(row({ name_by: LINE }, look), "WO-0012 Outfeed bearing is hot");
      credited(
        row({ fields: [{ ...changed, before_by: LINE }] }, look),
        "Outfeed bearing is hot",
      );
      uncredited(row({ fields: [changed] }, look));
    }
  });

  it("says who confirmed a request a program raised, in whatever words the entry came with", () => {
    for (const label of ["Confirmed by", pseudo("Confirmed by")]) {
      const kept: unknown = JSON.parse(
        JSON.stringify(
          entry({
            table: "request",
            code: null,
            name: "Outfeed bearing is hot",
            action: "Request raised",
            created: false,
            source: "Integration",
            actorName: "Line Watch",
            actorRole: null,
            fields: [field(label, null, "Dana Reyes")],
          }),
        ),
      );
      const drawn = row(parseAuditEntry(kept, "entry"), {});
      const said = screen(drawn).join(" ");
      assert.ok(said.includes(`${label}: Now Dana Reyes`), said);
    }
  });
});

describe("a restore's entry (#1487)", () => {
  const was = "5 Dec 2026, 23:45";
  /** As Hum sends it: the organisation's entry, with one field and no `before`. */
  const restored = parseAuditEntry({
    ...entry({
      table: "organisation",
      recordId: "o1",
      code: null,
      name: "Example Foods Ltd",
      kind: "Settings",
      action: "Restored from an export",
      actorName: "Ada Admin",
      actorRole: "Admin",
      companyRole: true,
      companyWide: true,
      fields: [field("Went back to", null, was)],
    }),
    restored: true,
  });
  /** What a screen reader says for the block of a field. */
  const blocks = (drawn: Drawn) =>
    drawn.parts
      .filter((p) => typeName(p) === "View" && p.props.accessible)
      .map((p) => p.props.accessibilityLabel);
  const activityRow = (shown: AuditEntryView, look: Look) =>
    stage("audit/ui.tsx", "EntryRow", {
      ...look,
      more: [...more, "work-orders/Timeline.tsx"],
      extra: phone,
    })({
      entry: shown,
      timeZone: ZONE,
      now: new Date(),
      showRecord: false,
      onPress: press,
    });

  it("reads the point Hum went back to under its own name, never as Now", () => {
    for (const look of looks) {
      const list = audit({ trail: trailOf([restored]) }, look).show();
      const detail = stage("audit/ui.tsx", "EntryScreen", {
        ...look,
        more,
        extra: phone,
      })({
        entry: restored,
        siteName: "North River",
        timeZone: ZONE,
        backLabel: "Back to Audit trail",
        onBack: press,
      });
      for (const drawn of [list, activityRow(restored, look), detail]) {
        const lines = texts(drawn).map(said);
        assert.deepEqual(
          lines.filter((line) => line === "Went back to" || line === "Now"),
          ["Went back to"],
        );
        const name = words(drawn, "Went back to");
        const date = words(drawn, was);
        // The name stands above its date, both at the same edge and whole.
        assert.ok(frame(name.node).y < frame(date.node).y);
        assert.equal(frame(name.node).x, frame(date.node).x);
        assert.equal(styleOf(name).width, undefined);
        assert.ok(blocks(drawn).includes(`Went back to ${was}`));
        inside(drawn);
      }
      const spoken = String(row(list, restored).props.label);
      assert.ok(spoken.endsWith(`, Went back to ${was}`), spoken);
      assert.doesNotMatch(spoken, /Now/);
    }
  });

  it("leaves a first value and an edit as Was and Now", () => {
    const first = entry({
      action: "Edited",
      fields: [field("Model", null, "RF-12")],
    });
    assert.deepEqual(blocks(activityRow(first, {})), ["Now RF-12"]);
    assert.deepEqual(blocks(activityRow(moved, {})), [
      "Was Line 1, Now Line 3",
    ]);
    const list = audit({ trail: trailOf([first, moved]) }).show();
    assert.match(String(row(list, first).props.label), /, Model: Now RF-12$/);
    assert.match(
      String(row(list, moved).props.label),
      /, Location: Was Line 1, Now Line 3, /,
    );
    assert.equal(styleOf(words(list, "Was")).width, 32);
  });
});

describe("an inspection finding's answer (#1701)", () => {
  const answered = (reason: string | null, linked: string | null) =>
    parseAuditEntry(
      entry({
        table: "checklist_finding_response",
        code: "WO-0008",
        name: "Line 3 weekly round",
        kind: "Work orders",
        activityKind: "Work",
        action: linked
          ? "Work order linked to finding"
          : "Finding needs no action",
        created: true,
        fields: [
          field("Why no action is needed", null, reason),
          field("Step", null, "Guard in place"),
          field("Decided", null, "Wed 2 Dec, 13:12"),
          field("Linked work order", null, linked),
        ],
      }),
    );
  const cases = [
    [
      answered("Cleaned and refitted", null),
      "Why no action is needed",
      "Cleaned and refitted",
      "Linked work order",
    ],
    [
      answered(null, "WO-0012 Repack pump gland"),
      "Linked work order",
      "WO-0012 Repack pump gland",
      "Why no action is needed",
    ],
  ] as const;

  it("shows its step and what was decided, in the list, in Activity and in the entry", () => {
    for (const [shown, label, value, absent] of cases)
      for (const look of looks) {
        const row = (showRecord: boolean) =>
          stage("audit/ui.tsx", "EntryRow", {
            ...look,
            more: [...more, "work-orders/Timeline.tsx"],
            extra: phone,
          })({
            entry: shown,
            timeZone: ZONE,
            now: new Date(),
            showRecord,
            onPress: press,
          });
        const detail = stage("audit/ui.tsx", "EntryScreen", {
          ...look,
          more,
          extra: phone,
        })({
          entry: shown,
          siteName: "North River",
          timeZone: ZONE,
          backLabel: "Back to Audit trail",
          onBack: press,
        });
        for (const drawn of [row(true), row(false), detail]) {
          const lines = texts(drawn).map(said);
          for (const line of ["Step", "Guard in place", label, value])
            assert.ok(lines.includes(line), `${line} in ${lines.join(" | ")}`);
          for (const line of [absent, "Decided"])
            assert.ok(!lines.includes(line), line);
          inside(drawn);
        }
      }
  });
});
