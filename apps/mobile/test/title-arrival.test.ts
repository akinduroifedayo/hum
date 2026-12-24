import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { assetPicture } from "@hum/tokens";
import * as typesCopy from "../src/asset-types/copy.ts";
import * as defaultPms from "../src/asset-types/default-pms.ts";
import * as typesPage from "../src/asset-types/page.ts";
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

// #754: TalkBack's focus moves to a pushed screen's page title once per
// route visit, when that visit's heading is ready, and on nothing else. A
// visit is ready at arrival when its heading is already final, or when the
// load for its record settles after arrival: with the record's title, or
// with the state's title `Couldn’t load document`. Nothing that settled
// before arrival counts, and nothing that settles after about 2 s moves
// focus (premise note: #754 issuecomment-7573556857; Ink's rules: #754).
// The arrival paths are #717 round 11's (issuecomment-7562671203). Each
// screen renders as shipped (render-bar.ts), with its forms, rows and
// viewers as stand-ins that hand the test their callbacks, and its API
// answering when the test lets it. Every focus request is counted.

const flush = () => new Promise((done) => setImmediate(done));

/** Answers that wait until the test lets them go. */
function gate() {
  const waiting: (() => void)[] = [];
  return {
    closed: false,
    async pass() {
      if (this.closed) await new Promise<void>((go) => waiting.push(go));
    },
    open() {
      this.closed = false;
      for (const go of waiting.splice(0)) go();
    },
  };
}

/** Moves the clock `ms` on for `run`, as a slow network would. */
async function later<T>(ms: number, run: () => Promise<T>) {
  const now = Date.now;
  const at = now() + ms;
  Date.now = () => at;
  try {
    return await run();
  } finally {
    Date.now = now;
  }
}

/** A stand-in component: draws its children in a View, keeps its props. A
 * Modal draws nothing while it isn't visible. */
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

/** Native alerts as React Native shows them: open until a button closes it. */
function alerts() {
  const open: {
    title: string;
    buttons: { text?: string; style?: string; onPress?: () => unknown }[];
  }[] = [];
  return {
    open,
    Alert: {
      alert: (
        title: string,
        _message?: string,
        buttons?: { text?: string; style?: string; onPress?: () => unknown }[],
      ) => {
        open.push({ title, buttons: buttons ?? [{ text: "OK" }] });
      },
    },
    /** Presses `which` on the top alert, closing it. */
    press(which: (b: { text?: string; style?: string }) => boolean) {
      const top = open.pop();
      assert.ok(top, "no alert open");
      return top.buttons.find(which)?.onPress?.();
    },
  };
}

const android = (): World & { focus: unknown[] } => ({
  platform: "android",
  fontScale: 1,
  width: 412,
  sync: { kind: "synced", ago: "just-now" } as SyncState,
  focus: [],
});

/** A screen mounted with stand-ins, and what TalkBack's focus did. */
function screen(
  file: string,
  name: string,
  extra: Record<string, unknown>,
  props: () => Record<string, unknown>,
) {
  const world = android();
  const mounted = mount(world, file, name, extra);
  let frames: Drawn[] = mounted.show(props);
  let frame: Drawn = frames.at(-1) as Drawn;
  const s = {
    world,
    get frame() {
      return frame;
    },
    /** The first commit of the last draw, before its effects ran. */
    get first(): Drawn {
      return frames[0] as Drawn;
    },
    /** Draws again, as after a state change, until it settles. */
    show() {
      frames = mounted.show(props);
      frame = frames.at(-1) as Drawn;
    },
    /** Lets every pending answer arrive, drawing after each. */
    async settle() {
      for (let i = 0; i < 4; i++) {
        await flush();
        s.show();
      }
    },
    parts(type: string) {
      return frame.parts.filter((p) => nameOf(p.type) === type);
    },
    part(
      type: string,
      match: (p: Record<string, unknown>) => boolean = () => true,
    ) {
      const found = s.parts(type).find((p) => match(p.props));
      assert.ok(found, `no ${type} drawn`);
      return found.props;
    },
    /** The page title's words, or null with none drawn. */
    title() {
      const found = s.parts("PageTitle");
      return found.length ? said(found[0]?.props.children) : null;
    },
    /** Focus requests counted so far. */
    focused: 0,
    /** Focus requests since the last call. */
    since() {
      const n = world.focus.length - s.focused;
      s.focused = world.focus.length;
      return n;
    },
    /** Where the last focus request went: a host inside a PageTitle. */
    last() {
      return String((world.focus.at(-1) as { host?: string })?.host ?? "");
    },
  };
  return s;
}

// --- Documents (RecordDocuments) --------------------------------------------

const owner = { kind: "asset", id: "p101", name: "Pump P-101" };
const row = (id: string, title: string) => ({
  id,
  title,
  newest: { mime_type: "application/pdf", file_name: `${id}.pdf` },
  open_notes: 0,
  owner: { kind: "asset" },
});
const version = (id: string, number: number) => ({
  id,
  number,
  file_name: `manual-v${number}.pdf`,
  created_by_name: "Avery Planner",
  mime_type: "application/pdf",
});
const detail = (id: string, title: string, versions = [version("v1", 1)]) => ({
  id,
  title,
  archived_at: null,
  powers: { edit: true, note: true },
  owner: { kind: "asset" },
  versions,
  notes: [],
});

function documents({ online = true } = {}) {
  const a = alerts();
  const slow = gate();
  const listSlow = gate();
  let listFails = false;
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
    online,
    session: { person: { name: "Avery Planner" } },
    api: {
      asset: async () => {
        // A tick first, so a test can hold the load the mount starts.
        await Promise.resolve();
        await listSlow.pass();
        return listFails
          ? { kind: "failed" }
          : {
              kind: "ok",
              value: {
                count: rows.length,
                groups: [{ source: "asset", documents: rows }],
                powers: { edit: true },
                max_file_bytes: 100,
              },
            };
      },
      owner: async () => ({ kind: "ok", value: null }),
      detail: async (id: string) => {
        await slow.pass();
        const value = details.get(id);
        return value ? { kind: "ok", value } : { kind: "failed" };
      },
      archive: async () => ({ kind: "ok", value: null }),
    },
  };
  const s = screen(
    "documents/DocumentsEntry.tsx",
    "RecordDocuments",
    {
      t,
      Alert: a.Alert,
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
      // Stand-ins: the bar is drawn in bar-title-fit; here it hands over
      // Back. The forms, rows and viewer hand over their callbacks.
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
        "Notice",
        "SkeletonBars",
        "SkeletonRows",
        "StatusLine",
      ),
    },
    () => ({ owner, access }),
  );
  return Object.assign(s, {
    a,
    slow,
    listSlow,
    failList: (next: boolean) => {
      listFails = next;
    },
    access,
    rows,
    details,
    back: () =>
      (s.part("DocumentsBar").back as { onPress: () => void }).onPress(),
    tap: (type: string, label: string) =>
      (
        s.part(type, (p) => p.title === label || p.label === label)
          .onPress as () => unknown
      )(),
  });
}

/** Documents open on the list, settled; counting starts after. */
async function documentsList() {
  const d = documents();
  await d.settle();
  d.tap("DocumentRow", model.documentCopy.documents);
  await d.settle();
  assert.equal(d.title(), model.documentCopy.documents);
  d.since();
  return d;
}

/** Documents open on the manual's detail, settled; counting starts after. */
async function documentsDetail() {
  const d = await documentsList();
  d.tap("DocumentRow", "Pump manual");
  await d.settle();
  assert.equal(d.title(), "Pump manual");
  d.since();
  return d;
}

describe("Documents: one focus per arrival, none otherwise (#754)", () => {
  it("A failed, then B with its answer held: B's first commit shows B's skeleton, not A's error (round 1 blocker)", async () => {
    const d = await documentsList();
    d.tap("DocumentRow", "Seal kit");
    await d.settle();
    assert.equal(d.title(), model.documentCopy.loadFailed);
    d.back();
    await d.settle();
    d.since();
    d.slow.closed = true;
    d.tap("DocumentRow", "Wiring diagram");
    d.show();
    const drawn = (frame: Drawn, type: string) =>
      frame.parts.filter((p) => nameOf(p.type) === type).length;
    assert.equal(
      drawn(d.first, "DocumentProblem"),
      0,
      "no A error at B's arrival",
    );
    assert.equal(drawn(d.first, "SkeletonBars"), 1, "B's skeleton");
    assert.equal(d.since(), 0);
    d.slow.open();
    await d.settle();
    assert.equal(d.title(), "Wiring diagram");
    assert.equal(d.since(), 1);
  });

  it("cold list: no focus while its skeleton shows; one request once it answers (round 1 blocker)", async () => {
    const d = documents();
    d.listSlow.closed = true;
    await d.settle();
    d.tap("DocumentRow", model.documentCopy.documents);
    await d.settle();
    assert.equal(d.since(), 0, "the skeleton is not the heading's moment");
    d.listSlow.open();
    await d.settle();
    assert.equal(d.title(), model.documentCopy.documents);
    assert.equal(d.since(), 1);
  });

  it("cold list fails: one request, on `Couldn’t load documents` (round 1 blocker)", async () => {
    const d = documents();
    d.failList(true);
    await d.settle();
    d.tap("DocumentRow", model.documentCopy.documents);
    await d.settle();
    assert.equal(d.title(), model.documentCopy.listFailed);
    assert.equal(d.since(), 1);
  });

  it("offline with no list: one request at once, on `Couldn’t load documents` (round 1 blocker)", async () => {
    const d = documents({ online: false });
    await d.settle();
    d.tap("DocumentRow", model.documentCopy.documents);
    d.show();
    assert.equal(d.title(), model.documentCopy.listFailed);
    assert.equal(d.since(), 1);
  });

  it("arrival, push list: one request, on the list's title", async () => {
    const d = documents();
    await d.settle();
    assert.equal(d.since(), 0, "the entry row is not a pushed screen");
    d.tap("DocumentRow", model.documentCopy.documents);
    await d.settle();
    assert.equal(d.since(), 1);
    assert.match(d.last(), /PageTitle/);
  });

  it("arrival, push detail with an async title: one request, once the real title is in", async () => {
    const d = await documentsList();
    d.tap("DocumentRow", "Pump manual");
    d.show();
    assert.equal(
      d.title(),
      model.documentCopy.technical,
      "the fallback, loading",
    );
    assert.equal(d.since(), 0, "no focus on the fallback");
    await d.settle();
    assert.equal(d.title(), "Pump manual");
    assert.equal(d.since(), 1);
  });

  it("arrival, push history and back-to detail: one request each", async () => {
    const d = await documentsDetail();
    d.tap("ActionButton", model.documentCopy.history);
    await d.settle();
    assert.equal(d.title(), model.documentCopy.history);
    assert.equal(d.since(), 1);
    d.back();
    await d.settle();
    assert.equal(d.title(), "Pump manual");
    assert.equal(d.since(), 1);
  });

  it("arrival, add saved: one request, on the new document's real title", async () => {
    const d = await documentsList();
    d.tap("ActionButton", model.documentCopy.add);
    await d.settle();
    assert.equal(d.since(), 1);
    d.rows.push(row("wiring", "Wiring diagram"));
    d.details.set("wiring", detail("wiring", "Wiring diagram"));
    (d.part("UploadDocumentForm").onSaved as (id: string) => void)("wiring");
    await d.settle();
    assert.equal(d.title(), "Wiring diagram");
    assert.equal(d.since(), 1);
  });

  it("arrival, archive confirmed: one request on the list, after the alert closed", async () => {
    const d = await documentsDetail();
    d.tap("ActionButton", model.documentCopy.archive);
    assert.equal(d.a.open.length, 1);
    d.show();
    assert.equal(d.since(), 0);
    await d.a.press((b) => b.style === "destructive");
    await d.settle();
    assert.equal(d.title(), model.documentCopy.documents);
    assert.equal(d.since(), 1);
  });

  it("iPhone: no request on any arrival; VoiceOver reads the pushed screen itself", async () => {
    const d = documents();
    d.world.platform = "ios";
    await d.settle();
    d.tap("DocumentRow", model.documentCopy.documents);
    await d.settle();
    d.tap("DocumentRow", "Pump manual");
    await d.settle();
    d.back();
    await d.settle();
    assert.equal(d.title(), model.documentCopy.documents);
    assert.equal(d.since(), 0);
  });

  it("not arrival, version replace: the new file remounts the scroll view, no request", async () => {
    const d = await documentsDetail();
    d.tap("ActionButton", model.documentCopy.replace);
    await d.settle();
    assert.equal(d.since(), 1, "the replace form is an arrival");
    d.details.set(
      "manual",
      detail("manual", "Pump manual", [version("v2", 2), version("v1", 1)]),
    );
    (d.part("UploadDocumentForm").onSaved as (id: string) => void)("manual");
    d.show();
    // Back to the detail: one arrival, with the old version still in hand.
    assert.equal(d.title(), "Pump manual");
    assert.equal(d.since(), 1, "back-to the detail is one arrival");
    const before = d.parts("ScrollView")[0]?.props.key;
    await d.settle();
    assert.notEqual(d.parts("ScrollView")[0]?.props.key, before, "remounted");
    assert.equal(d.since(), 0);
  });

  it("not arrival, note saved: the route pops under the open alert, no request, then or after", async () => {
    const d = await documentsDetail();
    d.tap("ActionButton", model.documentCopy.needsUpdate);
    await d.settle();
    assert.equal(d.since(), 1, "the note form is an arrival");
    (d.part("DocumentNoteForm").onSaved as (answer: unknown) => void)(
      detail("manual", "Pump manual"),
    );
    await d.settle();
    assert.equal(d.a.open.length, 1, "Note sent is open");
    assert.equal(d.title(), "Pump manual");
    assert.equal(d.since(), 0, "nothing behind the alert");
    d.a.press(() => true);
    await d.settle();
    assert.equal(d.since(), 0);
  });

  it("not arrival, refresh, signal loss and resize on a settled screen: no request", async () => {
    const d = await documentsDetail();
    d.show();
    await d.settle();
    d.access.online = false;
    await d.settle();
    d.access.online = true;
    await d.settle();
    d.world.width = 360;
    d.world.fontScale = 1.5;
    await d.settle();
    assert.equal(d.since(), 0);
  });

  it("cached record: one request at arrival, on its title, and none for the reload it starts", async () => {
    const d = await documentsDetail();
    d.back();
    await d.settle();
    d.since();
    d.tap("DocumentRow", "Pump manual");
    d.show();
    assert.equal(d.title(), "Pump manual", "in hand at arrival");
    assert.equal(d.since(), 1);
    await d.settle();
    assert.equal(d.since(), 0);
  });

  it("an error: one request, on `Couldn’t load document`, once this record's load has failed", async () => {
    const d = await documentsList();
    d.slow.closed = true;
    d.tap("DocumentRow", "Seal kit");
    await d.settle();
    assert.equal(d.title(), model.documentCopy.technical, "loading");
    assert.equal(d.since(), 0, "no focus on the skeleton's fallback");
    d.slow.open();
    await d.settle();
    assert.equal(d.title(), model.documentCopy.loadFailed);
    assert.equal(d.since(), 1);
    assert.match(d.last(), /PageTitle/);
  });

  it("A to B: A's error never counts for B; one request, once B's own title is in", async () => {
    const d = await documentsList();
    d.tap("DocumentRow", "Seal kit");
    await d.settle();
    assert.equal(d.title(), model.documentCopy.loadFailed);
    d.back();
    await d.settle();
    d.since();
    d.slow.closed = true;
    d.tap("DocumentRow", "Wiring diagram");
    d.show();
    await d.settle();
    assert.equal(d.title(), model.documentCopy.technical, "B, loading");
    assert.equal(d.since(), 0, "A's error is not B's");
    d.slow.open();
    await d.settle();
    assert.equal(d.title(), "Wiring diagram");
    assert.equal(d.since(), 1);
  });

  it("offline with nothing loaded: one request at once, on `Couldn’t load document`; none when the signal comes back", async () => {
    const d = await documentsList();
    d.access.online = false;
    await d.settle();
    d.since();
    d.tap("DocumentRow", "Wiring diagram");
    d.show();
    assert.equal(d.title(), model.documentCopy.loadFailed);
    assert.equal(d.since(), 1);
    d.access.online = true;
    await d.settle();
    assert.equal(d.title(), "Wiring diagram");
    assert.equal(d.since(), 0, "the title arriving later is not a visit");
  });

  it("loading when the signal drops: one request, on `Couldn’t load document`", async () => {
    const d = await documentsList();
    d.slow.closed = true;
    d.tap("DocumentRow", "Wiring diagram");
    await d.settle();
    assert.equal(d.since(), 0);
    d.access.online = false;
    await d.settle();
    assert.equal(d.title(), model.documentCopy.loadFailed);
    assert.equal(d.since(), 1);
    d.slow.open();
    await d.settle();
    assert.equal(d.since(), 0);
  });

  it("a load that answers after 2 s: no request, then or after", async () => {
    const d = await documentsList();
    d.slow.closed = true;
    d.tap("DocumentRow", "Wiring diagram");
    await d.settle();
    assert.equal(d.since(), 0);
    await later(2500, async () => {
      d.slow.open();
      await d.settle();
    });
    assert.equal(d.title(), "Wiring diagram");
    assert.equal(d.since(), 0, "focus never jumps late");
  });

  it("a load that answers within 2 s: one request", async () => {
    const d = await documentsList();
    d.slow.closed = true;
    d.tap("DocumentRow", "Wiring diagram");
    await d.settle();
    await later(1500, async () => {
      d.slow.open();
      await d.settle();
    });
    assert.equal(d.since(), 1);
  });
});

// --- Work order documents (WorkOrderDocumentsEntry) --------------------------

const reading = (id: string, title: string) => ({
  id,
  title,
  open: { id: `${id}-v1` },
  owner: null,
});

function workOrderDocuments({ online = true } = {}) {
  const a = alerts();
  const rows = [reading("lockout", "Lockout steps")];
  const answer = () => ({
    count: rows.length,
    instructions: [],
    groups: [{ source: "work_order", rows: rows.map((r) => ({ ...r })) }],
  });
  type List = ReturnType<typeof answer>;
  type Answer = { kind: "ok"; value: List } | { kind: "failed" };
  const access = {
    online,
    session: {},
    api: {
      workOrder: async (): Promise<Answer> => ({ kind: "ok", value: answer() }),
    },
  };
  const slow = gate();
  let fails = false;
  access.api.workOrder = async () => {
    // A tick first, so a test can hold the load the mount starts.
    await Promise.resolve();
    await slow.pass();
    return fails ? { kind: "failed" } : { kind: "ok", value: answer() };
  };
  const s = screen(
    "documents/WorkOrderDocuments.tsx",
    "WorkOrderDocumentsEntry",
    {
      t,
      Alert: a.Alert,
      documentCopy: model.documentCopy,
      copy: workOrderDocumentsCopy,
      documentStyles: {},
      technicalFileMatches: session.technicalFileMatches,
      documentPowersIn: () => ({ keep_on_phones: true }),
      useDocumentsAccess: () => access,
      useSavedDocuments: () => null,
      // The list as Hum last answered it, kept offline and after a failed
      // refresh as listToRead keeps it; its rows are what the screen reads.
      listToRead: (source: { answer: List | null }) => source.answer,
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
  );
  return Object.assign(s, {
    a,
    slow,
    access,
    rows,
    fail: (next: boolean) => {
      fails = next;
    },
    back: () =>
      (s.part("DocumentsBar").back as { onPress: () => void }).onPress(),
    call: (type: string, prop: string, ...args: unknown[]) =>
      (s.part(type)[prop] as (...a: unknown[]) => unknown)(...args),
  });
}

/** The work order's documents open on the list; counting starts after. */
async function workOrderList() {
  const w = workOrderDocuments();
  await w.settle();
  w.call("PanelRow", "onPress");
  await w.settle();
  assert.equal(w.title(), workOrderDocumentsCopy.entry);
  w.since();
  return w;
}

/** Open on the lockout steps; counting starts after. */
async function workOrderRow() {
  const w = await workOrderList();
  w.call("ReadingListScreen", "onOpen", "lockout");
  await w.settle();
  assert.equal(w.title(), "Lockout steps");
  w.since();
  return w;
}

describe("Work order documents: one focus per arrival, none otherwise (#754)", () => {
  it("cold list: no focus while it loads; one request once it answers (round 1 blocker)", async () => {
    const w = workOrderDocuments();
    w.slow.closed = true;
    await w.settle();
    w.call("PanelRow", "onPress");
    await w.settle();
    assert.equal(w.since(), 0);
    w.slow.open();
    await w.settle();
    assert.equal(w.title(), workOrderDocumentsCopy.entry);
    assert.equal(w.since(), 1);
  });

  it("cold list fails: one request, on `Couldn’t load documents` (round 1 blocker)", async () => {
    const w = workOrderDocuments();
    w.fail(true);
    await w.settle();
    w.call("PanelRow", "onPress");
    await w.settle();
    assert.equal(w.title(), model.documentCopy.listFailed);
    assert.equal(w.since(), 1);
  });

  it("offline with nothing saved: one request at once, on `Couldn’t load documents` (round 1 blocker)", async () => {
    const w = workOrderDocuments({ online: false });
    await w.settle();
    w.call("PanelRow", "onPress");
    w.show();
    assert.equal(w.title(), model.documentCopy.listFailed);
    assert.equal(w.since(), 1);
  });

  it("add saved online, the list held then failing: a skeleton, then `Couldn’t load document` with Try again, never the offline state (round 1 blocker)", async () => {
    const w = await workOrderList();
    w.call("ReadingListScreen", "onAdd");
    await w.settle();
    w.since();
    w.slow.closed = true;
    w.fail(true);
    w.call("UploadDocumentForm", "onSaved", "wiring");
    await w.settle();
    assert.equal(
      w.parts("DocumentProblem").length,
      0,
      "not `Connection needed`",
    );
    assert.equal(w.parts("SkeletonBars").length, 1);
    assert.equal(w.since(), 0);
    w.slow.open();
    await w.settle();
    assert.equal(w.title(), model.documentCopy.loadFailed);
    const problem = w.part("DocumentProblem");
    assert.ok(!problem.offline, "online: not the offline state");
    assert.equal(typeof problem.retry, "function", "Try again");
    assert.equal(w.since(), 1);
    w.fail(false);
    w.rows.push(reading("wiring", "Wiring diagram"));
    (problem.retry as () => void)();
    await w.settle();
    assert.equal(w.title(), "Wiring diagram");
    assert.equal(w.since(), 0, "a retry is not a visit");
  });

  it("arrival, push list: one request", async () => {
    const w = workOrderDocuments();
    await w.settle();
    assert.equal(w.since(), 0);
    w.call("PanelRow", "onPress");
    await w.settle();
    assert.equal(w.since(), 1);
    assert.match(w.last(), /PageTitle/);
  });

  it("arrival, push a document and back to the list: one request each", async () => {
    const w = await workOrderList();
    w.call("ReadingListScreen", "onOpen", "lockout");
    await w.settle();
    assert.equal(w.since(), 1);
    w.back();
    await w.settle();
    assert.equal(w.title(), workOrderDocumentsCopy.entry);
    assert.equal(w.since(), 1);
  });

  it("arrival, add saved with an async title: one request, once the row is in", async () => {
    const w = await workOrderList();
    w.call("ReadingListScreen", "onAdd");
    await w.settle();
    assert.equal(w.since(), 1, "the add form is an arrival");
    w.rows.push(reading("wiring", "Wiring diagram"));
    w.call("UploadDocumentForm", "onSaved", "wiring");
    w.show();
    assert.equal(
      w.title(),
      workOrderDocumentsCopy.entry,
      "the fallback, loading",
    );
    assert.equal(w.since(), 0, "no focus on the fallback");
    await w.settle();
    assert.equal(w.title(), "Wiring diagram");
    assert.equal(w.since(), 1);
  });

  it("arrival, archived: one request on the list", async () => {
    const w = await workOrderRow();
    w.call("RowScreen", "onArchived");
    await w.settle();
    assert.equal(w.title(), workOrderDocumentsCopy.entry);
    assert.equal(w.since(), 1);
  });

  it("arrival, approved from an older version: back to the document, one request", async () => {
    const w = await workOrderRow();
    w.call("RowScreen", "onOpenVersion", "lockout-v0");
    await w.settle();
    assert.equal(w.since(), 1, "the version is an arrival");
    w.call("RowScreen", "onApproved");
    await w.settle();
    assert.equal(w.title(), "Lockout steps");
    assert.equal(w.since(), 1);
  });

  it("not arrival, archive's alert open and the signal lost: no request", async () => {
    const w = await workOrderRow();
    w.a.Alert.alert("Archive?", "", [{ text: "Cancel", style: "cancel" }]);
    w.access.online = false;
    await w.settle();
    assert.equal(w.title(), "Lockout steps", "the saved list keeps it");
    assert.equal(w.since(), 0, "nothing behind the alert");
    w.a.press(() => true);
    w.access.online = true;
    await w.settle();
    assert.equal(w.title(), "Lockout steps");
    assert.equal(w.since(), 0, "nor once it closes and the title comes back");
  });

  it("not arrival, a refresh renames the open document: no request", async () => {
    const w = await workOrderRow();
    (w.rows[0] as { title: string }).title = "Lockout steps, rev B";
    await w.call("RowScreen", "onRefresh");
    await w.settle();
    assert.equal(w.title(), "Lockout steps, rev B");
    assert.equal(w.since(), 0);
  });

  it("not arrival, a refusal and a resize on a settled screen: no request", async () => {
    const w = await workOrderRow();
    w.call("RowScreen", "onRefusal", {
      text: "Refused",
      versionId: "x",
      uri: "u",
    });
    await w.settle();
    w.world.width = 360;
    w.world.fontScale = 2;
    await w.settle();
    assert.equal(w.since(), 0);
  });

  it("add saved and the list fails: one request, on `Couldn’t load document`", async () => {
    const w = await workOrderList();
    w.call("ReadingListScreen", "onAdd");
    await w.settle();
    w.since();
    w.fail(true);
    w.call("UploadDocumentForm", "onSaved", "wiring");
    await w.settle();
    assert.equal(w.title(), model.documentCopy.loadFailed);
    assert.equal(w.since(), 1);
  });

  it("add saved: the first commit's `Connection needed` is not the visit's state; no request until the row is in", async () => {
    const w = await workOrderList();
    w.call("ReadingListScreen", "onAdd");
    await w.settle();
    w.since();
    w.slow.closed = true;
    w.rows.push(reading("wiring", "Wiring diagram"));
    w.call("UploadDocumentForm", "onSaved", "wiring");
    await w.settle();
    assert.equal(w.title(), workOrderDocumentsCopy.entry, "loading");
    assert.equal(w.since(), 0);
    w.slow.open();
    await w.settle();
    assert.equal(w.title(), "Wiring diagram");
    assert.equal(w.since(), 1);
  });

  it("a refresh cut off by the signal leaves nothing behind: the next visits still get one request each", async () => {
    const w = await workOrderRow();
    w.slow.closed = true;
    void w.call("RowScreen", "onRefresh");
    w.access.online = false;
    await w.settle();
    w.access.online = true;
    w.slow.open();
    await w.settle();
    w.since();
    w.back();
    await w.settle();
    assert.equal(w.since(), 1, "back to the list");
    w.call("ReadingListScreen", "onOpen", "lockout");
    await w.settle();
    assert.equal(w.since(), 1, "the document again");
  });

  it("offline, the row saved: one request at once, on its title", async () => {
    const w = await workOrderList();
    w.access.online = false;
    await w.settle();
    w.since();
    w.call("ReadingListScreen", "onOpen", "lockout");
    w.show();
    assert.equal(w.title(), "Lockout steps");
    assert.equal(w.since(), 1);
  });

  it("add saved and the signal lost before the list answers: one request, on `Couldn’t load document`", async () => {
    const w = await workOrderList();
    w.call("ReadingListScreen", "onAdd");
    await w.settle();
    w.since();
    w.slow.closed = true;
    w.rows.push(reading("wiring", "Wiring diagram"));
    w.call("UploadDocumentForm", "onSaved", "wiring");
    await w.settle();
    assert.equal(w.since(), 0, "waiting for the row");
    w.access.online = false;
    await w.settle();
    assert.equal(w.title(), model.documentCopy.loadFailed);
    assert.equal(w.since(), 1);
    w.slow.open();
    w.access.online = true;
    await w.settle();
    assert.equal(w.title(), "Wiring diagram");
    assert.equal(w.since(), 0, "the title arriving later is not a visit");
  });
});

// --- Planner week (PlannerWeekScreen) ----------------------------------------

function plannerWeek() {
  // The week's lock, draft and options state, as useWeekControls keeps it.
  const controls = {
    api: null,
    lock: { view: { breakIn: new Set() }, rows: [] } as unknown,
    band: null,
    reportFailed: false,
    lockKind: "never" as string,
    dialog: null as string | null,
    dialogBusy: false,
    dialogFailed: false,
    changesOpen: false,
    optionsOpen: false,
    draft: { kind: "idle" },
    draftCtx: null,
    toast: null as string | null,
    options: [],
    optionsNote: null,
  };
  let back: (() => void) | null = null;
  const set =
    <K extends keyof typeof controls>(key: K) =>
    (next: (typeof controls)[K]) => {
      controls[key] = next;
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
  const s = screen(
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
      useBack: (onBack: () => void) => {
        back = onBack;
      },
      useWeekControls: () => ({
        ...controls,
        setDialog: set("dialog"),
        setDialogFailed: set("dialogFailed"),
        setChangesOpen: set("changesOpen"),
        setOptionsOpen: set("optionsOpen"),
        setToast: set("toast"),
        weekCall: () => {},
        dispatch: () => {},
        startDraft: async () => {},
        stopDraft: () => {},
        confirmDraft: () => {},
        pickOption: () => {},
        openOptions: () => set("optionsOpen")(true),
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
    () => ({
      data,
      onClose: () => {},
      onOpenOrder: () => {},
      onMessage: () => {},
    }),
  );
  return Object.assign(s, {
    controls,
    back: () => back?.(),
    /** Presses the button whose spoken label starts with `label`. */
    press: (label: string) =>
      (
        s.part("Press", (p) => String(p.label).startsWith(label))
          .onPress as () => void
      )(),
  });
}

const plannerTitle = t(
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen",
);

describe("Planner week: one focus per arrival, none otherwise (#754)", () => {
  it("arrival, push: one request, on the week's title", async () => {
    const p = plannerWeek();
    await p.settle();
    assert.equal(p.title(), plannerTitle);
    assert.equal(p.since(), 1);
    assert.match(p.last(), /PageTitle/);
  });

  it("arrival, back from Schedule changes: one request", async () => {
    const p = plannerWeek();
    await p.settle();
    p.since();
    p.controls.lockKind = "locked";
    p.controls.changesOpen = true;
    await p.settle();
    assert.equal(p.title(), null, "Schedule changes is up");
    assert.equal(p.since(), 0);
    p.back();
    await p.settle();
    assert.equal(p.title(), plannerTitle);
    assert.equal(p.since(), 1);
  });

  it("not arrival, week steps, the backlog sheet, lock and draft, a snackbar and resize: no request", async () => {
    const p = plannerWeek();
    await p.settle();
    p.since();
    p.press("Next week");
    await p.settle();
    p.press("Previous week");
    await p.settle();
    p.press("Backlog");
    await p.settle();
    p.back();
    await p.settle();
    p.controls.lockKind = "locked";
    p.controls.draft = { kind: "preparing" };
    p.controls.toast = "Moved";
    await p.settle();
    p.controls.dialog = "lock";
    await p.settle();
    p.controls.dialog = null;
    await p.settle();
    p.world.width = 360;
    p.world.fontScale = 2;
    await p.settle();
    assert.equal(p.since(), 0);
  });
});

// --- Schedule changes (ScheduleChangesScreen) --------------------------------

function scheduleChanges({ failed = false, baseline = true as boolean } = {}) {
  const props = {
    view: {
      state: {
        kind: "locked",
        week: {},
        baseline: baseline ? {} : null,
        number: 1,
      },
      report: null,
      breakIn: new Set(),
      baselines: [],
      changes: [],
      earlier: [{ number: 0, rows: [] }],
      changeCount: 0,
    } as Record<string, unknown>,
    weekStart: "2026-12-07",
    siteName: "Dallas Plant 02",
    timeZone: "America/Chicago",
    onBack: () => {},
    failed,
    onRetry: () => {},
  };
  const s = screen(
    "work-orders/ScheduleChangesScreen.tsx",
    "ScheduleChangesScreen",
    {
      t,
      ...weekLock,
      isoWeekNumber: () => 50,
      useBottomInset: () => 0,
      ...stubs(
        "ScrollView",
        "DialogFailure",
        "BreakInTag",
        "Panel",
        "SectionTitle",
        "SkeletonBars",
        "StatusLine",
        "Tag",
      ),
    },
    () => props,
  );
  return Object.assign(s, { props });
}

describe("Schedule changes: one focus per opening, none otherwise (#754)", () => {
  it("keeps the week in the bar and the complete count on the page", async () => {
    const c = scheduleChanges();
    await c.settle();
    assert.equal(c.part("ScreenBar").title, "Week 50");
    const heading = c.part("HumText", (p) => p.accessibilityRole === "header");
    assert.equal(said(heading.children), "Schedule changes · 0");
  });

  it("arrival with the baselines on the phone: one request, on the heading", async () => {
    const c = scheduleChanges();
    await c.settle();
    assert.equal(c.since(), 1);
    assert.match(c.last(), /HumText/);
  });

  it("arrival while the baselines load: none until they land, then one", async () => {
    const c = scheduleChanges({ baseline: false });
    await c.settle();
    assert.equal(c.since(), 0, "the skeleton is not the arrival");
    (c.props.view.state as { baseline: unknown }).baseline = {};
    await c.settle();
    assert.equal(c.since(), 1);
  });

  it("arrival on a failed load: one request, on the heading", async () => {
    const c = scheduleChanges({ failed: true, baseline: false });
    await c.settle();
    assert.equal(c.since(), 1);
  });

  it("baselines landing after about 2 s: no request", async () => {
    const c = scheduleChanges({ baseline: false });
    await c.settle();
    (c.props.view.state as { baseline: unknown }).baseline = {};
    await later(2500, () => c.settle());
    assert.equal(c.since(), 0);
  });

  it("not arrival, folding an earlier baseline and resize: no request", async () => {
    const c = scheduleChanges();
    await c.settle();
    c.since();
    (c.part("Press").onPress as () => void)();
    await c.settle();
    c.world.width = 360;
    c.world.fontScale = 2;
    await c.settle();
    assert.equal(c.since(), 0);
  });
});

// --- Asset type (TypeScreen) --------------------------------------------------

const assetType = (name: string) => ({
  id: "t1",
  version: 1,
  name,
  starter: false,
  drawing: null,
  archivedAt: null,
  updatedAt: "2026-12-01T00:00:00Z",
  siteCount: 0,
  totalCount: 0,
  fields: [],
  removedFields: [],
  defaults: null,
  defaultPms: [],
  frequentCheck: false,
});

function typeScreen({
  from = assetType("Pump") as ReturnType<typeof assetType> | null,
  saved = null as ReturnType<typeof assetType> | null,
} = {}) {
  const page = gate();
  page.closed = true;
  let answer: unknown = { kind: "unreachable" };
  const props = {
    id: "t1",
    from,
    all: [],
    api: {
      detail: async () => {
        await page.pass();
        return answer;
      },
      change: async () => ({ kind: "unreachable" }),
    },
    cache: {
      detail: () =>
        saved
          ? { value: { type: saved, mayEdit: false, activity: [] }, savedAt: 0 }
          : null,
      saveDetail: () => {},
    },
    view: { organisation: { name: "Hum" } },
    site: { name: "Dallas Plant 02", time_zone: "America/Chicago" },
    mayEdit: false,
    connected: true,
    onChanged: () => {},
    onGone: () => {},
    onUnreachable: () => {},
    onLost: () => {},
    onBack: () => {},
    audit: null,
  };
  const s = screen(
    "asset-types/TypeScreen.tsx",
    "TypeScreen",
    {
      t,
      ...session,
      // The sizes, not the session's function of the same name.
      assetPicture,
      ...typesCopy,
      ...typesPage,
      ...defaultPms,
      Alert: { alert: () => {} },
      useBack: () => {},
      useBottomInset: () => 0,
      useRecordActivity: () => null,
      activityTabLabel: () => "Activity",
      showMenu: () => true,
      PinnedBarScope: (p: { children: (n: number) => unknown }) =>
        h("View", { children: p.children(0) }),
      ...stubs(
        "ScrollView",
        "Note",
        "SkeletonRows",
        "Banner",
        "MoreControl",
        "ActivityPanel",
        "DocumentsEntry",
        "PinnedActionBar",
        "CriticalitySheet",
        "DefaultPmSheet",
        "DefaultPmsSection",
        "FieldSheet",
        "NewTypeSheet",
        "RemoveDefaultPmSheet",
        "RemoveFieldSheet",
        "SecondaryAction",
        "AssetTypeSparePartsSection",
        "SparePartsRow",
        "TypeRows",
        "CritChip",
        "Fab",
        "InfoRow",
        "OptionSheet",
        "Section",
        "Segments",
        "Tag",
        "TextAction",
        "TypeIconSvg",
        "ActionButton",
      ),
    },
    () => props,
  );
  return Object.assign(s, {
    props,
    /** The page answers: `kind` ok with `type`, or unreachable. */
    answer(type: ReturnType<typeof assetType> | null) {
      answer = type
        ? {
            kind: "ok",
            value: { type, mayEdit: false, activity: [] },
          }
        : { kind: "unreachable" };
      page.open();
    },
  });
}

describe("Asset type: one focus per opening, none otherwise (#754)", () => {
  it("arrival from the list, type in hand: one request on its name, before the page answers", async () => {
    const s = typeScreen();
    await s.settle();
    assert.equal(s.since(), 1);
    assert.match(s.last(), /HumText/);
    s.answer(assetType("Pump (renamed)"));
    await s.settle();
    assert.equal(s.since(), 0, "the answer is not a second arrival");
  });

  it("arrival with no type in hand: none for the skeleton, one when the page answers", async () => {
    const s = typeScreen({ from: null });
    await s.settle();
    assert.equal(s.since(), 0);
    s.answer(assetType("Pump"));
    await s.settle();
    assert.equal(s.since(), 1);
    assert.match(s.last(), /HumText/);
  });

  it("arrival with the type saved on the phone: one request at once", async () => {
    const s = typeScreen({ from: null, saved: assetType("Pump") });
    await s.settle();
    assert.equal(s.since(), 1);
  });

  it("no type in hand, the page answering after about 2 s: no request", async () => {
    const s = typeScreen({ from: null });
    await s.settle();
    s.answer(assetType("Pump"));
    await later(2500, () => s.settle());
    assert.equal(s.since(), 0);
  });

  it("no type in hand and offline: no request for the offline note", async () => {
    const s = typeScreen({ from: null });
    await s.settle();
    s.answer(null);
    await s.settle();
    assert.equal(s.since(), 0);
  });

  it("not arrival, resize and text size: no request", async () => {
    const s = typeScreen();
    await s.settle();
    s.since();
    s.world.width = 360;
    s.world.fontScale = 2;
    await s.settle();
    assert.equal(s.since(), 0);
  });
});

// --- Asset and location records (AssetsTab), work order record --------------
// The screens' own arrival hooks, drawn with one heading each
// (arrival-probe.tsx).

function probe(
  name: "LevelProbe" | "RecordProbe",
  props: Record<string, unknown>,
) {
  const world = android();
  const mounted = mount(world, "../test/arrival-probe.tsx", name, {}, [
    "work-orders/WorkOrdersScreen.tsx",
  ]);
  const p = {
    world,
    props,
    async show() {
      mounted.show(() => props);
      await flush();
      mounted.show(() => props);
    },
    focused: 0,
    since() {
      const n = world.focus.length - p.focused;
      p.focused = world.focus.length;
      return n;
    },
  };
  return p;
}

describe("Asset and location records: one focus per push, none otherwise (#754)", () => {
  it("the tab opened straight onto an asset (Inbox, Audit): one request (round 2 blocker)", async () => {
    const p = probe("LevelProbe", { placeRef: { kind: "asset", id: "p101" } });
    await p.show();
    assert.equal(p.since(), 1);
  });

  it("an asset or location pushed from the tree: one request each", async () => {
    const p = probe("LevelProbe", { placeRef: null });
    await p.show();
    assert.equal(p.since(), 0, "the site level has no record title");
    p.props.placeRef = { kind: "location", id: "hall-a" };
    await p.show();
    assert.equal(p.since(), 1);
    p.props.placeRef = { kind: "asset", id: "p101" };
    await p.show();
    assert.equal(p.since(), 1);
  });

  it("back to a level shown before: a new visit, one request", async () => {
    const p = probe("LevelProbe", { placeRef: { kind: "asset", id: "p101" } });
    await p.show();
    p.props.placeRef = { kind: "location", id: "hall-a" };
    await p.show();
    p.since();
    p.props.placeRef = { kind: "asset", id: "p101" };
    await p.show();
    assert.equal(p.since(), 1);
  });

  it("not arrival, the same record drawn again and resized: no request", async () => {
    const p = probe("LevelProbe", { placeRef: null });
    await p.show();
    p.props.placeRef = { kind: "asset", id: "p101" };
    await p.show();
    p.since();
    p.props.placeRef = { kind: "asset", id: "p101" };
    p.world.width = 360;
    p.world.fontScale = 2;
    await p.show();
    assert.equal(p.since(), 0);
  });
});

describe("Work order record: one focus per opening, none otherwise (#754)", () => {
  it("arrival: one request", async () => {
    const p = probe("RecordProbe", { orderId: "wo1", step: { kind: "page" } });
    await p.show();
    assert.equal(p.since(), 1);
  });

  it("not arrival, sheets, edits and status changes: no request", async () => {
    const p = probe("RecordProbe", { orderId: "wo1", step: { kind: "page" } });
    await p.show();
    p.since();
    for (const kind of ["sheet", "edit", "more", "hold", "page", "reason"]) {
      p.props.step = { kind };
      await p.show();
    }
    assert.equal(p.since(), 0);
  });

  it("back from Activity: a new visit, one request", async () => {
    const p = probe("RecordProbe", { orderId: "wo1", step: { kind: "page" } });
    await p.show();
    p.since();
    p.props.step = { kind: "activity" };
    await p.show();
    p.props.step = { kind: "page" };
    await p.show();
    assert.equal(p.since(), 1);
  });

  it("another order opened in its place: one request", async () => {
    const p = probe("RecordProbe", { orderId: "wo1", step: { kind: "page" } });
    await p.show();
    p.since();
    p.props.orderId = "wo2";
    await p.show();
    assert.equal(p.since(), 1);
  });
});

// --- Round 2 blockers (#786 issuecomment-7574523938) -------------------------

const scheduleFailed = "Couldn’t load schedule changes";

describe("Round 2 blockers: every exit settles its visit, never late, a sheet on top waits (#754)", () => {
  it("Documents: cold list, answer held, connection drops within 2 s: one request, on the offline heading", async () => {
    const d = documents();
    d.listSlow.closed = true;
    await d.settle();
    d.tap("DocumentRow", model.documentCopy.documents);
    await d.settle();
    assert.equal(d.since(), 0);
    d.access.online = false;
    await d.settle();
    assert.equal(d.title(), model.documentCopy.listFailed);
    assert.equal(d.since(), 1);
  });

  it("Schedule changes: no baseline, the load fails within 2 s: the heading names the failure, one request", async () => {
    const c = scheduleChanges({ baseline: false });
    await c.settle();
    assert.equal(c.since(), 0);
    c.props.failed = true;
    await c.settle();
    // The page's heading, under the bar's.
    const heading = c
      .parts("HumText")
      .filter((p) => p.props.accessibilityRole === "header")
      .at(-1)?.props;
    assert.equal(said(heading?.children), scheduleFailed);
    assert.equal(c.since(), 1);
  });

  it("Asset type: no type, unreachable, then the list's row after 2 s: no request", async () => {
    const s = typeScreen({ from: null });
    await s.settle();
    s.answer(null);
    await s.settle();
    assert.equal(s.since(), 0);
    s.props.from = assetType("Pump");
    await later(2500, () => s.settle());
    assert.equal(s.since(), 0, "a heading drawn after 2 s never takes focus");
  });

  it("Work order opened straight into Put on hold: no request behind the sheet", async () => {
    const p = probe("RecordProbe", { orderId: "wo1", step: { kind: "hold" } });
    await p.show();
    assert.equal(p.since(), 0);
  });

  it("Work order opened into Put on hold, the sheet closed within 2 s: one request", async () => {
    const p = probe("RecordProbe", { orderId: "wo1", step: { kind: "hold" } });
    await p.show();
    p.props.step = { kind: "page" };
    await p.show();
    assert.equal(p.since(), 1);
  });

  it("Work order opened into Put on hold, the sheet closed after 2 s: no request", async () => {
    const p = probe("RecordProbe", { orderId: "wo1", step: { kind: "hold" } });
    await p.show();
    p.props.step = { kind: "page" };
    await later(2500, () => p.show());
    assert.equal(p.since(), 0);
  });
});
