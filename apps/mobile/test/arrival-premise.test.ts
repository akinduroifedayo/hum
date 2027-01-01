import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import * as model from "../src/documents/model.ts";
import { workOrderDocumentsCopy } from "../src/documents/work-order-documents.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { draftCopy } from "../src/work-orders/draft-week.ts";
import * as workOrderModel from "../src/work-orders/model.ts";
import * as weekHours from "../src/work-orders/week-hours.ts";
import * as weekLock from "../src/work-orders/week-lock.ts";
import * as weekPmPhone from "../src/work-orders/week-pm-phone.ts";
import { emptyDocumentCache } from "./document-cache-fixture.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

// #754 premise test (Attack the Premise, before any fix).
//
// Rounds 6 to 12 of #717 all read "is this visit ready for focus?" off the
// screen's state at render time: first the title text, then screen-wide
// flags (documentError, loading). Both outlive a visit. The premise this
// file tests instead:
//
//   P754. A visit decides its own readiness. At arrival it knows what it
//   waits for: nothing, when its heading is already final (a constant
//   title, a form, the record in hand, offline with nothing loaded); else
//   the latest request started for it in the arrival's own effects. It is
//   ready when that request settles (record title, or the failed state's
//   title), and never when nothing settles (the 2 s timeout). Nothing
//   screen-wide is read.
//
// For P754 to be implementable on these screens, every visit on Ink's list
// (#754: cold load, cached record, offline with nothing loaded, an error,
// A to B) must fall in one of those cases on main as it is, and the old
// screen-wide signals must be shown wrong where round 11 failed. Each
// screen renders as shipped (render-bar.ts); its API answers when the test
// lets it, and every request is logged with the frame it started in.
//
// Run first on main 807ec0dd with no fix (da2cf0c3: 11 of 11 held, #754
// issuecomment-7573556857). Three claims there read "the heading is the
// fallback in a state"; the fix heads those states with their title, so
// they now say so.

const flush = () => new Promise((done) => setImmediate(done));

function stub(name: string) {
  const drawn = (props: { children?: unknown; visible?: boolean }) =>
    h("View", {
      children:
        name === "Modal" && props.visible === false
          ? []
          : (props.children ?? []),
    });
  Object.defineProperty(drawn, "name", { value: name });
  return drawn;
}
const stubs = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, stub(name)]));
const nameOf = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);
const said = (children: unknown): string =>
  [children]
    .flat(6)
    .filter((c) => typeof c === "string")
    .join("");

const android = (): World => ({
  platform: "android",
  fontScale: 1,
  width: 412,
  sync: { kind: "synced", ago: "just-now" } as SyncState,
});

/** A request the screen made: what for, in which show, and how it ended. */
interface Call {
  what: string;
  show: number;
  settled?: string;
}

/** A logged API: each call answers now, or waits while `hold` says so. */
function requests() {
  const calls: Call[] = [];
  const held: (() => void)[] = [];
  const log = {
    calls,
    hold: false,
    show: 0,
    /** Wraps an answer so its call is logged and can be held. */
    wrap<T extends { kind: string }>(
      what: (...a: unknown[]) => string,
      answer: (...a: unknown[]) => T,
    ): (...a: unknown[]) => Promise<T> {
      return (...a: unknown[]): Promise<T> => {
        const call: Call = { what: what(...a), show: log.show };
        calls.push(call);
        const out = () => {
          const value = answer(...a);
          call.settled = value.kind;
          return value;
        };
        if (!log.hold) return Promise.resolve().then(out);
        return new Promise<T>((done) => held.push(() => done(out())));
      };
    },
    release() {
      for (const go of held.splice(0)) go();
    },
    /** Calls started in show `n`: the arrival's own effects. */
    during(n: number): Call[] {
      return calls.filter((c) => c.show === n);
    },
  };
  return log;
}

function screen(
  file: string,
  name: string,
  extra: Record<string, unknown>,
  props: () => Record<string, unknown>,
  log: ReturnType<typeof requests>,
) {
  const world = android();
  const mounted = mount(world, file, name, extra);
  let frames: Drawn[] = mounted.show(props);
  const s = {
    world,
    /** The first commit of the last show, before its effects ran. */
    get first(): Drawn {
      return frames[0] as Drawn;
    },
    get frame(): Drawn {
      return frames.at(-1) as Drawn;
    },
    show(): number {
      log.show++;
      frames = mounted.show(props);
      return log.show;
    },
    async settle(): Promise<void> {
      for (let i = 0; i < 4; i++) {
        await flush();
        s.show();
      }
    },
    parts(type: string, frame: Drawn = frames.at(-1) as Drawn): Drawn["parts"] {
      return frame.parts.filter((p) => nameOf(p.type) === type);
    },
    part(
      type: string,
      match: (p: Record<string, unknown>) => boolean,
    ): Record<string, unknown> {
      const found = s.parts(type).find((p) => match(p.props));
      assert.ok(found, `no ${type} drawn`);
      return found.props;
    },
    title(frame: Drawn = frames.at(-1) as Drawn): string | null {
      const found = s.parts("PageTitle", frame);
      return found.length ? said(found[0]?.props.children) : null;
    },
    /** What the content says without a record: an error, offline or nothing. */
    problem(frame: Drawn = frames.at(-1) as Drawn): string | null {
      const p = s.parts("DocumentProblem", frame)[0]?.props;
      if (!p) return null;
      return p.offline ? "offline" : p.retry ? "error" : "problem";
    },
  };
  return s;
}

// --- Documents --------------------------------------------------------------

const owner = { kind: "asset", id: "p101", name: "Pump P-101" };
const row = (id: string, title: string) => ({
  id,
  title,
  newest: { mime_type: "application/pdf", file_name: `${id}.pdf` },
  open_notes: 0,
  owner: { kind: "asset" },
});
const detail = (id: string, title: string) => ({
  id,
  title,
  archived_at: null,
  powers: { edit: true, note: true },
  owner: { kind: "asset" },
  versions: [
    {
      id: `${id}-v1`,
      number: 1,
      file_name: `${id}.pdf`,
      created_by_name: "Avery Planner",
      mime_type: "application/pdf",
    },
  ],
  notes: [],
});

function documents() {
  const log = requests();
  const rows = [
    row("manual", "Pump manual"),
    row("wiring", "Wiring diagram"),
    row("broken", "Seal kit"),
  ];
  const details = new Map([
    ["manual", detail("manual", "Pump manual")],
    ["wiring", detail("wiring", "Wiring diagram")],
  ]);
  const access = {
    online: true,
    session: {},
    api: {
      asset: log.wrap(
        () => "list",
        () => ({
          kind: "ok",
          value: {
            count: rows.length,
            groups: [{ source: "asset", documents: rows }],
            powers: { edit: true },
            max_file_bytes: 100,
          },
        }),
      ),
      owner: async () => ({ kind: "ok", value: null }),
      detail: log.wrap(
        (id) => `detail:${id}`,
        (id) =>
          details.has(id as string)
            ? { kind: "ok", value: details.get(id as string) }
            : { kind: "failed" },
      ),
    },
  };
  const s = screen(
    "documents/DocumentsEntry.tsx",
    "RecordDocuments",
    {
      t,
      Alert: { alert: () => {} },
      copy: model.documentCopy,
      documentEditActions: model.documentEditActions,
      groupTitles: model.groupTitles,
      sizeOnOneLine: model.sizeOnOneLine,
      ...emptyDocumentCache,
      documentList: (answer: unknown) => answer,
      technicalFileMatches: session.technicalFileMatches,
      documentPowersIn: () => ({ open: true, edit: true, note: true }),
      documentProvenance: () => "PDF",
      documentViewOf: () => "pdf",
      documentFileLine: () => "PDF · v1",
      fileIcon: () => "file",
      mayHere: () => true,
      documentStyles: {},
      ...stubs(
        "ActivityIndicator",
        "Modal",
        "RefreshControl",
        "ScrollView",
        "SafeAreaView",
        "Section",
        "DocumentsBar",
        "DocumentNoteForm",
        "UploadDocumentForm",
        "DocumentViewer",
        "ActionButton",
        "DocumentMeta",
        "DocumentSearch",
        "DocumentProblem",
        "DocumentRow",
        "SkeletonBars",
      ),
    },
    () => ({ owner, access }),
    log,
  );
  const d = Object.assign(s, {
    log,
    access,
    back: () =>
      (
        s.part("DocumentsBar", () => true).back as { onPress: () => void }
      ).onPress(),
    tap: (type: string, label: string) =>
      (
        s.part(type, (p) => p.title === label || p.label === label)
          .onPress as () => unknown
      )(),
    /** Opens a row and draws once: the visit's arrival. Returns its show. */
    open(label: string) {
      d.tap("DocumentRow", label);
      return s.show();
    },
  });
  return d;
}

async function documentsList() {
  const d = documents();
  await d.settle();
  d.tap("DocumentRow", model.documentCopy.documents);
  await d.settle();
  assert.equal(d.title(), model.documentCopy.documents);
  return d;
}

/** One visit, as P754 would see it. */
interface Visit {
  /** The heading in the visit's first commit. */
  atArrival: string | null;
  /** What the first commit's content says, before the visit's effects. */
  contentAtArrival: string | null;
  /** Requests the arrival's own effects started. */
  own: Call[];
  /** The heading once everything settled. */
  settled: string | null;
  contentSettled: string | null;
}

async function visit(
  d: ReturnType<typeof documents>,
  label: string,
): Promise<Visit> {
  const show = d.open(label);
  const v: Visit = {
    atArrival: d.title(d.first),
    contentAtArrival: d.problem(d.first),
    own: d.log.during(show),
    settled: null,
    contentSettled: null,
  };
  await d.settle();
  v.settled = d.title();
  v.contentSettled = d.problem();
  return v;
}

describe("#754 premise on main: Documents", () => {
  it("cold load: heading not final at arrival; the arrival starts one request for this record, which settles with its title", async () => {
    const d = await documentsList();
    const v = await visit(d, "Pump manual");
    assert.equal(v.atArrival, model.documentCopy.technical, "a fallback");
    assert.deepEqual(
      v.own.map((c) => c.what),
      ["detail:manual"],
    );
    assert.equal(v.own[0]?.settled, "ok");
    assert.equal(v.settled, "Pump manual");
  });

  it("cached record: heading final at arrival (the record is in hand); the reload it starts must not count again", async () => {
    const d = await documentsList();
    await visit(d, "Pump manual");
    d.back();
    await d.settle();
    const v = await visit(d, "Pump manual");
    assert.equal(v.atArrival, "Pump manual", "final at the first commit");
    assert.deepEqual(
      v.own.map((c) => c.what),
      ["detail:manual"],
      "a reload P754 must ignore: the visit was ready at arrival",
    );
  });

  it("offline with nothing loaded: no request is made, but offline is known at arrival, so the visit settles at once in a state", async () => {
    const d = await documentsList();
    d.access.online = false;
    await d.settle();
    const v = await visit(d, "Wiring diagram");
    assert.deepEqual(v.own, [], "load() leaves early offline");
    assert.equal(v.contentAtArrival, "offline");
    assert.equal(
      v.atArrival,
      model.documentCopy.loadFailed,
      "the state's title heads it (main had the fallback here)",
    );
  });

  it("an error: the arrival's own request settles failed, and the state's title heads it", async () => {
    const d = await documentsList();
    const v = await visit(d, "Seal kit");
    assert.deepEqual(
      v.own.map((c) => [c.what, c.settled]),
      [["detail:broken", "failed"]],
    );
    assert.equal(v.contentSettled, "error");
    assert.equal(
      v.settled,
      model.documentCopy.loadFailed,
      "main had the fallback here",
    );
  });

  it("A to B: B's first commit shows A's error (the screen-wide flag lies); B's own request then settles with B's title", async () => {
    const d = await documentsList();
    await visit(d, "Seal kit");
    d.back();
    await d.settle();
    const v = await visit(d, "Wiring diagram");
    // On main (807ec0dd) this was "error": round 11's FAIL, documentError
    // from A read at B's arrival. The fix tags the error with A's visit.
    assert.equal(v.contentAtArrival, null, "B's skeleton, not A's error");
    assert.deepEqual(
      v.own.map((c) => [c.what, c.settled]),
      [["detail:wiring", "ok"]],
    );
    assert.equal(v.settled, "Wiring diagram");
  });

  it("a request that never answers: nothing settles, nothing else marks the visit; only a timeout ends the wait", async () => {
    const d = await documentsList();
    d.log.hold = true;
    const v = await visit(d, "Pump manual");
    assert.deepEqual(
      v.own.map((c) => [c.what, c.settled]),
      [["detail:manual", undefined]],
    );
    assert.equal(v.settled, model.documentCopy.technical);
    assert.equal(v.contentSettled, null, "a skeleton: focus stays put");
    d.log.release();
    await d.settle();
    assert.equal(d.title(), "Pump manual", "a late answer, after 2 s");
  });
});

// --- Work order documents ----------------------------------------------------

const reading = (id: string, title: string) => ({
  id,
  title,
  open: { id: `${id}-v1` },
  owner: null,
});

function workOrderDocuments() {
  const log = requests();
  const rows = [reading("lockout", "Lockout steps")];
  const answer = () => ({
    count: rows.length,
    instructions: [],
    groups: [{ source: "work_order", rows: rows.map((r) => ({ ...r })) }],
  });
  const access = {
    online: true,
    session: {},
    api: {
      workOrder: log.wrap(
        () => "list",
        () => ({ kind: "ok", value: answer() }),
      ),
    },
  };
  type List = ReturnType<typeof answer>;
  const s = screen(
    "documents/WorkOrderDocuments.tsx",
    "WorkOrderDocumentsEntry",
    {
      t,
      Alert: { alert: () => {} },
      documentCopy: model.documentCopy,
      copy: workOrderDocumentsCopy,
      documentStyles: {},
      technicalFileMatches: session.technicalFileMatches,
      documentPowersIn: () => ({ keep_on_phones: true }),
      useDocumentsAccess: () => access,
      useSavedDocuments: () => null,
      listToRead: (source: {
        online: boolean;
        failed: boolean;
        answer: List | null;
      }) => (source.online && !source.failed ? source.answer : null),
      findRow: (list: List, id: string) =>
        list.groups.flatMap((g) => g.rows).find((r) => r.id === id) ?? null,
      mayAddInstruction: () => true,
      formOpening: () => ({ maxBytes: 100 }),
      ...stubs(
        "ActivityIndicator",
        "Modal",
        "RefreshControl",
        "ScrollView",
        "SafeAreaView",
        "DocumentsBar",
        "Panel",
        "PanelRow",
        "Lane",
        "DocumentRow",
        "DocumentSearch",
        "DocumentProblem",
        "UploadDocumentForm",
        "ReadingListScreen",
        "RowScreen",
        "SkeletonBars",
      ),
    },
    () => ({ workOrderId: "wo-2", code: "WO-0002", status: "in_progress" }),
    log,
  );
  return Object.assign(s, {
    log,
    access,
    rows,
    call: (type: string, prop: string, ...args: unknown[]) =>
      (s.part(type, () => true)[prop] as (...a: unknown[]) => unknown)(...args),
  });
}

describe("#754 premise on main: Work order documents", () => {
  it("push the list: constant heading, final at arrival", async () => {
    const w = workOrderDocuments();
    await w.settle();
    w.call("PanelRow", "onPress");
    w.show();
    assert.equal(w.title(w.first), workOrderDocumentsCopy.entry);
  });

  it("cached record: the row is in the list, so the heading is final at arrival with no request", async () => {
    const w = workOrderDocuments();
    await w.settle();
    w.call("PanelRow", "onPress");
    await w.settle();
    w.call("ReadingListScreen", "onOpen", "lockout");
    const show = w.show();
    assert.equal(w.title(w.first), "Lockout steps");
    assert.deepEqual(w.log.during(show), []);
  });

  it("add saved (async title): the arrival starts the list request; the first commit says `Connection needed` while online", async () => {
    const w = workOrderDocuments();
    await w.settle();
    w.call("PanelRow", "onPress");
    await w.settle();
    w.call("ReadingListScreen", "onAdd");
    await w.settle();
    w.rows.push(reading("wiring", "Wiring diagram"));
    w.call("UploadDocumentForm", "onSaved", "wiring");
    const show = w.show();
    assert.equal(w.title(w.first), workOrderDocumentsCopy.entry, "fallback");
    // On main this was "offline": the content claimed offline while online,
    // so content can't stand in for the visit's state either. The fix shows
    // the skeleton while the visit's own list load runs.
    assert.equal(w.problem(w.first), null, "a skeleton while online");
    assert.deepEqual(
      w.log.during(show).map((c) => c.what),
      [],
      "onSaved calls refresh() in the handler, before the arrival's show",
    );
    const own = w.log.calls.at(-1);
    assert.equal(own?.what, "list");
    assert.equal(
      own?.show,
      show - 1,
      "started with the arrival, by its handler",
    );
    await w.settle();
    assert.equal(w.title(), "Wiring diagram");
  });

  it("offline with nothing loaded: a document visit has no row and no request; offline is known at arrival", async () => {
    const w = workOrderDocuments();
    await w.settle();
    w.call("PanelRow", "onPress");
    await w.settle();
    w.access.online = false;
    await w.settle();
    w.rows.push(reading("wiring", "Wiring diagram"));
    w.call("ReadingListScreen", "onOpen", "wiring");
    const show = w.show();
    assert.deepEqual(w.log.during(show), []);
    assert.equal(w.problem(w.first), "offline");
    assert.equal(
      w.title(w.first),
      model.documentCopy.loadFailed,
      "the state's title heads it (main had the fallback here)",
    );
  });
});

// --- Planner week -------------------------------------------------------------

describe("#754 premise on main: Planner week", () => {
  it("push: a constant heading, final at the first commit", () => {
    const controls = {
      api: null,
      lock: { view: { breakIn: new Set() }, rows: [] } as unknown,
      band: null,
      reportFailed: false,
      lockKind: "never",
      dialog: null,
      dialogBusy: false,
      dialogFailed: false,
      changesOpen: false,
      optionsOpen: false,
      draft: { kind: "idle" },
      draftCtx: null,
      toast: null,
      options: [],
      optionsNote: null,
    };
    const data = {
      siteName: "Dallas Plant 02",
      timeZone: "America/Chicago",
      may: () => true,
      orders: [],
      assets: [],
      places: [],
      schedule: { shifts: [], crews: [], people: [] },
      week: { refresh: () => {} },
    };
    const frames = mount(
      android(),
      "work-orders/PlannerWeekScreen.tsx",
      "PlannerWeekScreen",
      {
        t,
        ...session,
        ...workOrderModel,
        ...weekLock,
        ...weekHours,
        draftCopy,
        ...weekPmPhone,
        // The Backlog foot (#533): the pinned bar, then the scrolling week.
        PinnedBarScope: (p: {
          bar: unknown;
          children: (clearance: null) => unknown;
        }) => h("View", { children: [p.bar, p.children(null)] }),
        useWeekConflicts: () => ({ answer: null, note: null, retry: () => {} }),
        useWeekPms: () => ({
          pms: null,
          viewOf: () => ({
            kind: "ready",
            pms: null,
            asLoaded: null,
            retry: false,
          }),
          retry: () => {},
        }),
        useBottomInset: () => 0,
        useBack: () => {},
        useWeekControls: () => ({
          ...controls,
          setDialog: () => {},
          setDialogFailed: () => {},
          setChangesOpen: () => {},
          setOptionsOpen: () => {},
          setToast: () => {},
          weekCall: () => {},
          dispatch: () => {},
          startDraft: async () => {},
          stopDraft: () => {},
          confirmDraft: () => {},
          pickOption: () => {},
          openOptions: () => {},
        }),
        ...stubs(
          "ScrollView",
          "Modal",
          "WeekBar",
          "ScheduleChangesScreen",
          "TextButton",
          "PrimaryButton",
          "ReasonField",
          "ProposalRow",
          "DialogFailure",
          "WeekBandGroup",
          "BreakInMarker",
          "DraftWeekSheet",
          "LockWeekSheet",
          "UnlockWeekSheet",
          "WeekOptionsSheet",
          "WeekTaskModal",
          "Snackbar",
          "AgendaRow",
          "AgendaGroupRow",
          "WeekGroupSheet",
          "WeekBacklogList",
          "WeekLoadFailed",
          "Panel",
          "StatusLine",
          "StepNote",
          "Tag",
          "KeyboardRoom",
          "CrewCard",
          "PlacedHours",
          "WeekChoices",
          "WeekSheetHead",
          "PmReading",
          "NotReadyLine",
          "SkeletonBars",
          "LoadFailedNote",
          "NoConnectionBanner",
          "PinnedActionBar",
        ),
      },
    ).show(() => ({
      data,
      onClose: () => {},
      onOpenOrder: () => {},
      onMessage: () => {},
    }));
    const first = frames[0] as Drawn;
    const title = first.parts.find((p) => nameOf(p.type) === "PageTitle");
    assert.equal(
      said(title?.props.children),
      t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen"),
    );
  });
});
