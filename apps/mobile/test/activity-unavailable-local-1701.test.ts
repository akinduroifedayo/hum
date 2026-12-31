import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, it, mock } from "node:test";
import * as session from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import * as auditCopy from "../src/audit/copy.ts";
import { auditMemory } from "../src/audit/memory.ts";
import * as model from "../src/audit/model.ts";
import type { RecordActivity } from "../src/audit/ui.tsx";
import type { PhoneCommentAccess } from "../src/comments/Thread.tsx";
import { sheetDrafts } from "../src/shell/detent-sheet.ts";
import { offlineGlyph } from "../src/shell/states-model.ts";
import { storeFileName } from "../src/sync/person-store.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { initialsOf } from "../src/work-orders/step-model.ts";
import { running, shipped } from "./activity-unavailable-rig.ts";
import { type Look, stage } from "./draw-part.ts";
import { files as inboxFiles, phone } from "./inbox-1352.ts";
import {
  all,
  button,
  fieldNamed,
  press,
  said,
  screen,
  slot,
  tap,
  texts,
  write,
} from "./inbox-screen.ts";
import { type Drawn, h } from "./render-bar.ts";

// What a phone still shows of a record that isn't available (#1701): only
// what is waiting on it, never what Hum had confirmed. Nothing in the store
// changes, so it all sends if the record comes back. Invented data.

mock.timers.enable({
  apis: ["Date", "setInterval"],
  now: new Date("2026-12-02T20:30:00Z"),
});
const id = (n: string) => `00000000-0000-4000-8000-${n.padStart(12, "0")}`;
const SITE = id("a1");
const ME = id("b1");
const W1 = id("c1");
const REQUEST = id("c2");
const PLACE = id("c3");
const MINE = id("d1");
const THEIRS = id("d2");
const CARRIED = id("d3");
const PHOTO = id("e1");
const OLD_WORDS = "Bearing hums";
const CONFIRMED = "Bearing is noisy";
const AT = "2026-12-02T20:20:00.000Z";

const files = ["comments/Thread.tsx"] as const;
const ui = shipped("audit/ui.tsx", files) as {
  useRecordActivity: (
    access: unknown,
    table: string,
    id: string,
  ) => RecordActivity;
};
const { PhoneComments } = shipped("comments/Thread.tsx", files) as {
  PhoneComments: { _currentValue: unknown };
};

const base = {
  version: 1,
  field_versions: {},
  deleted_at: null,
  site_id: SITE,
  created_at: AT,
};
const comment = (key: string, over: object = {}) => ({
  table: "comment",
  row: {
    ...base,
    id: key,
    work_order_id: W1,
    asset_id: null,
    request_id: null,
    purchase_order_id: null,
    body: null,
    mentions: [],
    to_requester: false,
    created_by: ME,
    author_name: "Mina Park",
    author_role: "Manager",
    made_at: AT,
    made_offline: false,
    ...over,
  },
});
let versions = 0;
const version = (of: string, number: number, body: string, by = ME) => ({
  table: "comment_version",
  row: {
    ...base,
    id: id(`f${++versions}`),
    comment_id: of,
    number,
    kind: number === 1 ? "post" : "edit",
    body,
    mentions: [],
    created_by: by,
    author_name: "Mina Park",
    made_at: AT,
    made_offline: false,
  },
});
const rows = () => [
  {
    table: "work_order",
    row: { ...base, id: W1, title: "Example job", assignee_ids: [] },
  },
  {
    table: "location",
    row: { ...base, id: PLACE, name: "Confirmed Bay", parent_id: null },
  },
  {
    table: "request",
    row: {
      ...base,
      id: REQUEST,
      location_id: PLACE,
      asset_id: null,
      work_order_id: W1,
      state: "approved",
      description: "Noise",
      created_by: ME,
    },
  },
  comment(MINE),
  version(MINE, 1, OLD_WORDS),
  version(MINE, 2, CONFIRMED),
  comment(THEIRS, { created_by: id("b2"), author_name: "Other Person" }),
  version(THEIRS, 1, "Spare is on the shelf", id("b2")),
  comment(CARRIED, { work_order_id: null, request_id: REQUEST }),
  version(CARRIED, 1, "Heard it again"),
  {
    table: "media",
    row: {
      ...base,
      id: PHOTO,
      comment_id: MINE,
      work_order_id: W1,
      kind: "photo",
      verified_at: AT,
      purged_at: null,
      created_by: ME,
    },
  },
];

const OTHER_SITE = id("c9");
type Says = "ok" | "gone" | "unreachable";
/** The record's Activity over a real store, on answers the test chooses. */
function open(
  store: DeviceStore,
  localEdits: unknown[] = [],
  attach: PhoneCommentAccess["attach"] = async (_, of) => {
    photoOn(store, of);
    return { ok: true, media_id: "" };
  },
) {
  let says: Says = "ok";
  const access = {
    api: {
      page: async () =>
        says === "ok"
          ? {
              kind: "ok",
              value: {
                entries: [],
                total: 2,
                nextCursor: null,
                timeZone: "UTC",
                people: [],
                activityCounts: { Status: 2 },
              },
            }
          : says === "gone"
            ? { kind: "refused", error: { error: "not_found" } }
            : { kind: "unreachable" },
    },
    maySee: true,
    scope: { server: "s", personId: ME, siteId: SITE, access: "-|Manager" },
    timeZone: "UTC",
    siteName: "Example site",
    onLost() {},
    unsent: () => false,
  };
  const localsOf = () => localEdits;
  const phoneComments = {
    store,
    viewer: { id: ME, name: "Mina Park", roles: ["Manager"] },
    siteId: SITE,
    zone: "UTC",
    write() {},
    attach,
    content: (key: string) => ({ uri: `hum:${key}`, headers: {} }),
  } as unknown as PhoneCommentAccess;
  let shown!: RecordActivity;
  let given = { online: true, writes: 0, siteId: SITE };
  const turn = running(({ online, writes, siteId }: typeof given) => {
    PhoneComments._currentValue = { ...phoneComments, siteId };
    shown = ui.useRecordActivity(
      {
        ...access,
        scope: { ...access.scope, siteId },
        online,
        writes,
        localEdits: localsOf,
      },
      "work_order",
      W1,
    );
  });
  const at = async (next: Partial<typeof given> = {}) => {
    given = { ...given, ...next };
    await turn(given);
  };
  return {
    turn: at,
    /** Hum answers again, and has the record. */
    async back() {
      says = "ok";
      await at({ writes: given.writes + 1 });
      assert.equal(shown.gone, false);
    },
    close: () => turn.close(),
    now: () => shown,
    say: (next: Says) => {
      says = next;
    },
    async refuse() {
      says = "gone";
      await at({ writes: given.writes + 1 });
      assert.equal(shown.gone, true);
    },
    view: (key: string) => shown.thread?.views.find((v) => v.id === key),
    /** What the panel draws of it, as shipped. */
    draw: (look: Look = {}): Drawn =>
      stage("audit/ui.tsx", "ActivityPanel", {
        ...look,
        extra: {
          ...phone,
          ...session,
          ...model,
          trail: auditCopy.trail,
          activityCopy: auditCopy.activity,
          workOrderCopy,
          initialsOf,
          offlineGlyph,
          toneLook: () => ({ color: "#000", icon: "alert" }),
          AgentMark: () => h("View", {}),
          Avatar: slot({ width: 34, height: 34 }),
          Image: function Image(props: Record<string, unknown>) {
            return h("View", props);
          },
          PhoneCommentComposer: () => h("View", {}),
          LocalEditCard: () => h("View", {}),
        },
        more: [
          "audit/ui.tsx",
          ...inboxFiles,
          "shell/LocalList.tsx",
          "comments/Thread.tsx",
          "work-orders/Timeline.tsx",
          "work-orders/step-blocks.tsx",
        ],
      })({
        activity: shown,
        access: { ...access, online: given.online, onOpenTrail: press },
        name: "Example job",
        code: "WO-0101",
      }),
  };
}
function openStore(file = ":memory:") {
  const store = DeviceStore.open(nodeSqliteDriver(file));
  store.applyPull({
    sites: [SITE],
    pages: [{ site_id: SITE, cursor: "c", more: false, rows: rows() as never }],
  });
  return store;
}
const post = (store: DeviceStore, body: string, over: object = {}) =>
  store.create("comment", SITE, {
    work_order_id: W1,
    body,
    mentions: [],
    to_requester: false,
    ...over,
  }).record_id;
const change = (store: DeviceStore, of: string, body: string | null) =>
  store.create("comment_version", SITE, {
    comment_id: of,
    kind: body === null ? "withdraw" : "edit",
    ...(body === null ? {} : { body, mentions: [] }),
  });
const photoOn = (store: DeviceStore, of: string) =>
  store.attachMedia({
    siteId: SITE,
    recordTable: "comment",
    recordId: of,
    workOrderId: W1,
    path: `/phone/${of}.jpg`,
    fields: {
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: 4,
      part_size: 4,
      part_count: 1,
      duration_ms: null,
      digest: "0".repeat(64),
    },
  } as never).media_id;
const refuse = (store: DeviceStore, detail = "comment_edit_window") => {
  const entry = store.outbox().at(-1);
  assert.ok(entry);
  store.applyReceipts([
    {
      change_id: entry.change.change_id,
      outcome: "refused",
      reason: "invalid",
      detail,
    } as never,
  ]);
};
/** Everything a view of one record could hold of what Hum confirmed. */
const confirmedWords = [
  OLD_WORDS,
  CONFIRMED,
  "Spare is on the shelf",
  "Heard it again",
  "Confirmed Bay",
  "Other Person",
  PHOTO,
  "Comment history",
];
const noneConfirmed = (a: ReturnType<typeof open>, why = "") => {
  const { thread } = a.now();
  const held = JSON.stringify({
    views: thread?.views,
    photos: [...(thread?.photos.keys() ?? [])],
    states: [...(thread?.states ?? [])],
  });
  const drawn = JSON.stringify([
    screen(a.draw()),
    all(a.draw(), "Image").map((image) => image.props.source),
  ]);
  for (const word of confirmedWords) {
    assert.ok(!held.includes(word), `${why} holds ${word}`);
    assert.ok(!drawn.includes(word), `${why} draws ${word}`);
  }
  assert.equal(
    thread?.views.some((v) => v.history || v.edited),
    false,
    why,
  );
  assert.equal(a.now().all, null, why);
  assert.equal(a.now().counts, null, why);
  const text = texts(a.draw()).map(said);
  assert.ok(text.includes(auditCopy.trail.gone), `${why}: ${text}`);
  assert.ok(!text.includes(auditCopy.activity.noCache), why);
  assert.ok(!text.includes(auditCopy.trail.offlineNothing), why);
};
beforeEach(() => auditMemory.clear());

const turns = async () => {
  for (let i = 0; i < 6; i++) await new Promise(setImmediate);
};
const isOff = ({ props }: { props: Record<string, unknown> }) =>
  (props.state as { disabled?: boolean } | undefined)?.disabled === true;

/** The comment sheet over this Activity, as shipped, with a camera to press. */
function composer(
  a: ReturnType<typeof open>,
  comment: unknown = null,
  extra: Record<string, unknown> = {},
) {
  let closed = 0;
  const presses = new Map<string, () => void>();
  const sheet = {
    ...phone,
    ...session,
    commentDrafts: sheetDrafts<object>(),
    PhotoCamera: ({ onTaken }: { onTaken: (uri: string) => void }) =>
      h("View", { onTaken }),
    Attachments: slot(),
    Image: function Image(props: Record<string, unknown>) {
      return h("View", props);
    },
    DetentSheet: ({ children }: { children: unknown }) =>
      h("View", { children }),
    SheetScrollView: slot(),
    ...extra,
  };
  const show = stage("comments/Thread.tsx", "PhoneCommentComposer", {
    extra: sheet,
    more: [...inboxFiles, "work-orders/step-blocks.tsx"],
  });
  const draw = () =>
    show({
      thread: a.now().thread,
      label: "WO-0101",
      controls: {
        editing: { comment },
        start: press,
        close: () => {
          closed++;
        },
      },
    });
  return {
    draw,
    drafts: sheet.commentDrafts as ReturnType<typeof sheetDrafts<object>>,
    closed: () => closed,
    field: () => fieldNamed(draw(), "Write a comment…"),
    photograph(uri: string) {
      tap(button(draw(), "Attach a photo"));
      const camera = all(draw(), "View").find((v) => v.props.onTaken);
      assert.ok(camera);
      (camera.props.onTaken as (uri: string) => void)(uri);
    },
    pictures: () =>
      all(draw(), "Image").map((i) => (i.props.source as { uri: string }).uri),
    /** Presses it: with the last press it had, once it has none. */
    submit: async (label: string) => {
      const now = button(draw(), label).props.onPress as () => void;
      if (now) presses.set(label, now);
      presses.get(label)?.();
      await turns();
    },
    off: (label: string) => {
      const { props } = button(draw(), label);
      if (props.onPress) presses.set(label, props.onPress as () => void);
      return isOff({ props });
    },
  };
}

describe("a phone's own comments while their record isn't available", () => {
  it("shows a queued edit's new words alone, of a comment with history and a photo", async () => {
    const store = openStore();
    change(store, MINE, "Bearing is quiet now");
    const a = open(store);
    await a.turn();
    assert.equal(a.view(MINE)?.history?.length, 3, "all of it, as before");
    assert.equal(a.view(MINE)?.photos.length, 1);
    const before = store.outbox();
    await a.refuse();
    noneConfirmed(a);
    const view = a.view(MINE);
    assert.equal(view?.body, "Bearing is quiet now");
    assert.deepEqual(view?.photos, []);
    assert.equal(view?.mayEdit || view?.mayWithdraw, false);
    assert.equal(a.now().thread?.states.get(MINE), "Saved on device");
    assert.equal(a.now().thread?.views.length, 1);
    assert.deepEqual(store.outbox(), before, "still there to send");
  });

  it("keeps a comment made here, with its own waiting photo", async () => {
    const store = openStore();
    const made = post(store, "On my way");
    const photo = photoOn(store, made);
    const a = open(store);
    await a.turn();
    await a.refuse();
    noneConfirmed(a);
    assert.equal(a.view(made)?.body, "On my way");
    assert.deepEqual(
      a.view(made)?.photos.map((p) => p.id),
      [photo],
    );
    assert.equal(a.now().thread?.photos.get(photo)?.path, `/phone/${made}.jpg`);
    assert.deepEqual(
      all(a.draw(), "Image").map((i) => i.props.source),
      [{ uri: `/phone/${made}.jpg` }],
    );
  });

  it("shows a queued withdrawal without what it withdraws", async () => {
    const store = openStore();
    change(store, MINE, null);
    const a = open(store);
    await a.turn();
    await a.refuse();
    noneConfirmed(a);
    assert.equal(a.view(MINE)?.withdrawn?.name, "Mina Park");
    assert.equal(a.view(MINE)?.body, null);
  });

  it("shows a photo waiting on a confirmed comment, not the comment", async () => {
    const store = openStore();
    const photo = photoOn(store, MINE);
    const a = open(store);
    await a.turn();
    await a.refuse();
    noneConfirmed(a);
    assert.deepEqual(
      a.view(MINE)?.photos.map((p) => p.id),
      [photo],
    );
    assert.equal(a.view(MINE)?.body, null);
  });

  it("keeps a refused edit's words for review, and Discard", async () => {
    const store = openStore();
    change(store, MINE, "Bearing is quiet now");
    refuse(store);
    const a = open(store);
    await a.turn();
    await a.refuse();
    noneConfirmed(a);
    assert.equal(a.view(MINE)?.body, null);
    const lines = screen(a.draw());
    assert.ok(lines.includes("Bearing is quiet now"), `${lines}`);
    assert.ok(lines.includes("[Discard]"));
  });

  it("keeps a refused new comment, and what waits on a request's comment", async () => {
    const store = openStore();
    const made = post(store, "Never sent");
    refuse(store, "invalid");
    change(store, CARRIED, "Heard it twice");
    const onRequest = post(store, "For the request", {
      work_order_id: null,
      request_id: REQUEST,
    });
    const a = open(store);
    await a.turn();
    assert.ok(a.view(CARRIED)?.carriedFrom);
    await a.refuse();
    noneConfirmed(a);
    assert.equal(a.view(made)?.body, "Never sent");
    assert.equal(a.now().thread?.states.get(made), "Needs review");
    assert.equal(a.view(CARRIED)?.body, "Heard it twice");
    assert.equal(a.view(onRequest)?.body, "For the request");
    assert.equal(a.now().thread?.views.length, 3);
  });

  it("holds through a timeout, no connection, another Kind and reopening", async () => {
    const store = openStore();
    change(store, MINE, "Bearing is quiet now");
    const first = open(store);
    await first.turn();
    await first.refuse();
    first.say("unreachable");
    first.now().retry();
    await first.turn();
    noneConfirmed(first, "timeout");
    await first.turn({ online: false });
    noneConfirmed(first, "no connection");
    first.now().setKind("Status");
    await first.turn();
    noneConfirmed(first, "another Kind");
    assert.ok(
      screen(first.draw()).includes("Bearing is quiet now"),
      "no Kind to choose, so nothing waiting hides behind one",
    );
    first.close();
    const again = open(store);
    again.say("unreachable");
    await again.turn();
    noneConfirmed(again, "reopened");
  });

  it("holds through another site and back, until Hum confirms it", async () => {
    const store = openStore();
    change(store, MINE, "Bearing is quiet now");
    const a = open(store);
    await a.turn();
    const before = a.now().thread?.views;
    await a.refuse();
    noneConfirmed(a);
    a.say("ok");
    await a.turn({ siteId: OTHER_SITE });
    assert.equal(a.now().gone, false);
    for (const says of ["unreachable", "gone"] as const) {
      a.say(says);
      await a.turn({ siteId: SITE });
      noneConfirmed(a, `back, ${says}`);
      assert.equal(a.view(MINE)?.body, "Bearing is quiet now");
      await a.turn({ siteId: OTHER_SITE });
    }
    await a.turn({ siteId: SITE, online: false });
    noneConfirmed(a, "back with no connection");
    a.say("ok");
    await a.turn({ online: true });
    assert.equal(a.now().gone, false);
    assert.deepEqual(a.now().thread?.views, before);
  });

  it("holds after signing out and in, and after a restart, on the same file", async () => {
    const file = join(
      mkdtempSync(join(tmpdir(), "hum-account-")),
      storeFileName("s", ME),
    );
    const store = openStore(file);
    const a = open(store);
    await a.turn();
    const all = a.now().thread?.views;
    await a.refuse();
    noneConfirmed(a);
    a.close();
    auditMemory.clear();
    store.close();
    const reopened = DeviceStore.open(nodeSqliteDriver(file));
    const again = open(reopened);
    await again.turn({ online: false });
    assert.equal(again.now().gone, true);
    assert.equal(again.view(MINE), undefined);
    assert.equal(again.now().thread?.photos.size, 0);
    noneConfirmed(again, "no connection");
    again.say("unreachable");
    await again.turn({ online: true });
    noneConfirmed(again, "timeout");
    again.say("ok");
    again.now().retry();
    await again.turn();
    assert.deepEqual(again.now().thread?.views, all);
    again.close();
    auditMemory.clear();
    reopened.close();
    const last = DeviceStore.open(nodeSqliteDriver(file));
    const later = open(last);
    await later.turn({ online: false });
    assert.deepEqual(later.now().thread?.views, all, "nothing left behind");
    last.close();
  });

  /** One page of a new download that isn't all here yet. */
  const partly = (store: DeviceStore, title = "New copy") => {
    store.startRedownload(SITE);
    store.applyPull(
      {
        sites: [SITE],
        pages: [
          {
            site_id: SITE,
            cursor: "partial",
            more: true,
            rows: [
              {
                table: "work_order",
                row: { ...base, id: W1, title, version: 2 },
              },
            ] as never,
          },
        ],
      },
      [],
      store.refusedRecordsNow(),
    );
    assert.equal(store.record("work_order", W1)?.data.title, "Example job");
  };
  /** The rest of it: the job isn't in it, and one new comment is. */
  const rest = (store: DeviceStore) => {
    const fresh = id("d9");
    store.applyPull(
      {
        sites: [SITE],
        pages: [
          {
            site_id: SITE,
            cursor: "whole",
            more: false,
            rows: [
              comment(fresh),
              version(fresh, 1, "Bearing replaced"),
            ] as never,
          },
        ],
      },
      [],
      store.refusedRecordsNow(),
    );
  };

  it("keeps the old copy hidden while a new download is only partly here", async () => {
    const store = openStore();
    const a = open(store);
    await a.turn();
    await a.refuse();
    noneConfirmed(a, "immediately after 404");
    await a.turn({ online: false });
    partly(store);
    await a.turn();
    noneConfirmed(a, "partial replacement while old copy is still visible");
    assert.equal(a.now().thread?.queue("comment", { work_order_id: W1 }), null);
    rest(store);
    await a.turn();
    assert.equal(a.now().thread?.gone, false);
    assert.deepEqual(
      a.now().thread?.views.map((view) => view.body),
      ["Bearing replaced"],
      "the new copy alone",
    );
  });

  it("keeps it hidden after a restart partway, then shows the new copy first", async () => {
    const at = join(
      mkdtempSync(join(tmpdir(), "hum-refused-partial-")),
      "p.db",
    );
    const store = openStore(at);
    const a = open(store);
    await a.turn();
    await a.refuse();
    a.close();
    partly(store);
    store.close();
    auditMemory.clear();

    const reopened = DeviceStore.open(nodeSqliteDriver(at));
    assert.equal(reopened.record("work_order", W1)?.data.title, "Example job");
    const again = open(reopened);
    await again.turn({ online: false });
    const { gone, thread } = again.now();
    assert.deepEqual(
      {
        gone,
        comments: thread?.views.map((view) => view.body),
        photos: thread?.photos.size,
      },
      { gone: true, comments: [], photos: 0 },
    );
    rest(reopened);
    await again.turn();
    assert.equal(again.now().gone, false);
    assert.deepEqual(
      again.now().thread?.views.map((view) => view.body),
      ["Bearing replaced"],
    );
  });

  it("shows no comment Hum has since removed, between two pages of a sync", async () => {
    const store = openStore();
    const a = open(store);
    await a.turn();
    await a.refuse();
    await a.turn({ online: false });
    const page = (more: boolean, rows: unknown[]) =>
      store.applyPull(
        {
          sites: [SITE],
          pages: [
            { site_id: SITE, cursor: `${more}`, more, rows: rows as never },
          ],
        },
        [],
        store.refusedRecordsNow(),
      );
    page(true, [
      {
        table: "work_order",
        row: { ...base, id: W1, title: "Example job 2", version: 2 },
      },
    ]);
    await a.turn();
    noneConfirmed(a, "after page one");
    const removed = comment(THEIRS, { version: 2, deleted_at: AT });
    page(false, [removed]);
    await a.turn();
    const shown = a.now().thread?.views.map((view) => view.body) ?? [];
    assert.ok(shown.includes(CONFIRMED));
    assert.ok(!shown.includes("Spare is on the shelf"));
  });

  it("holds for the session when the mark can't be saved", async () => {
    const store = openStore();
    const db = (store as unknown as { db: { run: (...a: never[]) => unknown } })
      .db;
    const run = db.run;
    const said = mock.method(console, "error", () => {});
    const a = open(store);
    await a.turn();
    db.run = () => {
      throw new Error("disk full");
    };
    await a.refuse();
    db.run = run;
    noneConfirmed(a);
    assert.equal(said.mock.callCount(), 1);
    said.mock.restore();
    a.say("unreachable");
    a.now().retry();
    await a.turn();
    noneConfirmed(a, "timeout");
  });

  it("gives everything back once Hum has it again", async () => {
    const store = openStore();
    change(store, MINE, "Bearing is quiet now");
    const a = open(store);
    await a.turn();
    const { views } = a.now().thread ?? {};
    await a.refuse();
    a.say("ok");
    a.now().retry();
    await a.turn();
    assert.deepEqual(a.now().thread?.views, views);
    assert.equal(a.now().gone, false);
    assert.equal(a.now().all, 5);
  });

  it("closes an edit nobody typed in, and keeps one somebody did", async () => {
    for (const typed of [false, true]) {
      const a = open(openStore());
      await a.turn();
      const comment = a.view(MINE);
      const sheet = composer(a, comment);
      const { draw } = sheet;
      const field = () => fieldNamed(draw(), "Write a comment…");
      assert.equal(field().props.value, CONFIRMED);
      if (typed) write(field(), "Bearing is quiet now");
      draw();
      await a.refuse();
      if (typed) {
        assert.equal(field().props.value, "Bearing is quiet now");
        assert.equal(sheet.closed(), 0);
      } else {
        assert.ok(!screen(draw()).join().includes("[Cancel]"));
        assert.ok(sheet.closed() > 0);
      }
      auditMemory.clear();
    }
  });

  it("changes nothing for a phone that only lost its connection", async () => {
    const store = openStore();
    change(store, MINE, "Bearing is quiet now");
    const a = open(store);
    await a.turn();
    const { views, photos } = a.now().thread ?? {};
    a.say("unreachable");
    for (const next of [{ writes: 1 }, { online: false }]) {
      await a.turn(next);
      assert.deepEqual(a.now().thread?.views, views);
      assert.deepEqual(a.now().thread?.photos, photos);
      assert.equal(a.now().all, 5);
      assert.ok(
        texts(a.draw()).map(said).includes(auditCopy.trail.offlineLead),
      );
    }
  });
});

describe("what a phone queues on a record that isn't available", () => {
  const queued = (store: DeviceStore) => store.outbox().map((e) => e.change);
  const JO = { kind: "person", id: id("b3"), label: "Jo", at: 0 };

  it("keeps an open new comment whole, and sends it once after", async () => {
    const store = openStore();
    const a = open(store);
    await a.turn();
    const sheet = composer(a);
    sheet.drafts.keep(`work_order ${W1} new`, {
      body: "@Jo see this",
      mentions: [JO],
    });
    sheet.draw();
    sheet.photograph("file:///one.jpg");
    sheet.photograph("file:///two.jpg");
    assert.equal(sheet.off("Comment"), false);
    await a.refuse();
    assert.equal(sheet.off("Comment"), true);
    await sheet.submit("Comment");
    assert.deepEqual(queued(store), []);
    assert.equal(sheet.closed(), 0);
    assert.equal(sheet.field().props.value, "@Jo see this");
    assert.deepEqual(sheet.pictures(), ["file:///one.jpg", "file:///two.jpg"]);
    await a.back();
    assert.equal(sheet.off("Comment"), false);
    await sheet.submit("Comment");
    const [comment, ...photos] = queued(store);
    assert.equal(comment?.table, "comment");
    assert.equal(comment?.fields.body, "@Jo see this");
    assert.deepEqual(comment?.fields.mentions, [JO]);
    assert.deepEqual(
      photos.map((p) => [p.table, p.fields.comment_id]),
      [
        ["media", comment?.record_id],
        ["media", comment?.record_id],
      ],
    );
    assert.equal(sheet.closed(), 1);
  });

  it("stops between a comment and its photos, and adds only those after", async () => {
    for (const lands of ["before the photo is queued", "after it"]) {
      const store = openStore();
      const waiting: (() => void)[] = [];
      const a = open(store, [], async (_, of, _uri, mayQueue) => {
        await new Promise<void>((done) => waiting.push(done));
        if (!mayQueue()) return { ok: false, problem: "Not saved" };
        photoOn(store, of);
        if (lands === "after it") store.refuseRecord(SITE, "work_order", W1);
        return { ok: true, media_id: "" };
      });
      await a.turn();
      const sheet = composer(a);
      write(sheet.field(), "Look");
      sheet.photograph("file:///one.jpg");
      sheet.photograph("file:///two.jpg");
      await sheet.submit("Comment");
      assert.equal(queued(store).length, 1, "its words, with no photo yet");
      if (lands !== "after it") await a.refuse();
      waiting.shift()?.();
      await turns();
      await a.turn();
      const left =
        lands === "after it"
          ? ["file:///two.jpg"]
          : ["file:///one.jpg", "file:///two.jpg"];
      assert.deepEqual(sheet.pictures(), left, lands);
      assert.ok(!screen(sheet.draw()).includes("Not saved"));
      assert.equal(sheet.off("Try again"), true);
      await sheet.submit("Try again");
      assert.equal(queued(store).length, 3 - left.length, "nothing new");
      assert.equal(sheet.closed(), 0);
      if (lands === "after it") {
        // The refusal came straight to the store here, so only it lifts it.
        store.confirmRecord(SITE, "work_order", W1);
        await a.turn();
      } else await a.back();
      await sheet.submit("Try again");
      for (let i = 0; i < 2; i++) {
        waiting.shift()?.();
        await turns();
        store.confirmRecord(SITE, "work_order", W1);
        await a.turn();
        if (sheet.closed() === 0 && waiting.length === 0)
          await sheet.submit("Try again");
      }
      assert.deepEqual(
        queued(store).map((c) => c.table),
        ["comment", "media", "media"],
        lands,
      );
      auditMemory.clear();
    }
  });

  it("queues nothing from a sheet opened after, and after a restart", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "hum-sheet-")), "hum.db");
    const store = openStore(file);
    const a = open(store);
    await a.turn();
    await a.refuse();
    const sheet = composer(a);
    write(sheet.field(), "On my way");
    assert.equal(sheet.off("Comment"), true);
    await sheet.submit("Comment");
    assert.deepEqual(queued(store), []);
    a.close();
    auditMemory.clear();
    store.close();
    const reopened = DeviceStore.open(nodeSqliteDriver(file));
    const again = open(reopened);
    again.say("unreachable");
    await again.turn({ online: false });
    const later = composer(again);
    write(later.field(), "On my way");
    assert.equal(later.off("Comment"), true);
    await later.submit("Comment");
    assert.deepEqual(queued(reopened), []);
    await again.turn({ online: true });
    await again.back();
    await later.submit("Comment");
    assert.equal(queued(reopened).length, 1);
    reopened.close();
  });

  it("keeps a typed edit, of Hum's comment or one made here, and saves it after", async () => {
    for (const mine of [false, true]) {
      const store = openStore();
      const of = mine ? post(store, "Made here") : MINE;
      const a = open(store);
      await a.turn();
      const before = store.outbox();
      const sheet = composer(a, a.view(of));
      write(sheet.field(), "Bearing is quiet now");
      sheet.draw();
      await a.refuse();
      assert.equal(sheet.off("Save edit"), true);
      await sheet.submit("Save edit");
      assert.deepEqual(store.outbox(), before);
      assert.equal(sheet.closed(), 0);
      assert.equal(sheet.field().props.value, "Bearing is quiet now");
      assert.equal(a.view(of)?.mayEdit ?? false, false);
      await a.back();
      await sheet.submit("Save edit");
      const added = queued(store).slice(before.length);
      assert.deepEqual(
        added.map((c) => [c.table, c.fields.comment_id, c.fields.body]),
        [["comment_version", of, "Bearing is quiet now"]],
      );
      assert.equal(sheet.closed(), 1);
      auditMemory.clear();
    }
  });

  it("queues no withdrawal or retry someone was already choosing", async () => {
    const store = openStore();
    change(store, MINE, "Too late");
    refuse(store);
    const a = open(store);
    await a.turn();
    type Choice = { text: string; onPress?: () => void };
    let choices: Choice[] = [];
    const show = stage("comments/Thread.tsx", "PhoneCommentRow", {
      extra: {
        ...phone,
        ...session,
        initialsOf,
        Avatar: slot(),
        AgentMark: slot(),
        Image: slot(),
        Alert: {
          alert: (_: string, __: unknown, given: Choice[]) => {
            choices = given;
          },
        },
      },
      more: [
        ...inboxFiles,
        "comments/Thread.tsx",
        "work-orders/Timeline.tsx",
        "work-orders/step-blocks.tsx",
      ],
    });
    const row = () =>
      show({
        thread: a.now().thread,
        comment: a.view(MINE),
        controls: { edit: press },
      });
    tap(button(row(), "Comment actions"));
    const retry = button(row(), "Post as new comment");
    const before = store.outbox();
    await a.refuse();
    choices.find((c) => c.text === "Withdraw")?.onPress?.();
    assert.ok(choices.some((c) => c.text === "Withdraw"));
    tap(retry);
    assert.deepEqual(store.outbox(), before);
    assert.equal(isOff(button(row(), "Post as new comment")), true);
    tap(button(row(), "Discard"));
    assert.equal(store.notApplied().length, 0, "Discard still works");
  });

  it("asks a purchase order's photo path the same thing", async () => {
    const store = openStore();
    const a = open(store);
    await a.turn();
    let allowed: (() => boolean) | undefined;
    let answer: ((problem: string) => void) | undefined;
    const thread = {
      ...a.now().thread,
      ref: { table: "purchase_order", id: W1 },
      queuePurchasePhoto: (...given: unknown[]) => {
        allowed = given[3] as () => boolean;
        return new Promise<string>((done, stop) => {
          answer = (problem) => (problem ? stop(new Error(problem)) : done(""));
        });
      },
    };
    const sheet = composer({ ...a, now: () => ({ thread }) } as never);
    write(sheet.field(), "Two arrived bent");
    sheet.photograph("file:///one.jpg");
    await sheet.submit("Comment");
    assert.equal(allowed?.(), true);
    store.refuseRecord(SITE, "work_order", W1);
    assert.equal(allowed?.(), false);
    answer?.("not_found");
    await new Promise(setImmediate);
    assert.equal(sheet.closed(), 0);
    assert.deepEqual(sheet.pictures(), ["file:///one.jpg"]);
    assert.equal(sheet.field().props.value, "Two arrived bent");
  });

  it("leaves what was queued before as it was, to send when it is back", async () => {
    const store = openStore();
    const made = post(store, "On my way");
    photoOn(store, made);
    change(store, MINE, "Bearing is quiet now");
    const a = open(store);
    await a.turn();
    const before = JSON.stringify([store.outbox(), store.mediaToUpload()]);
    await a.refuse();
    assert.equal(
      JSON.stringify([store.outbox(), store.mediaToUpload()]),
      before,
    );
    assert.equal(store.oldestQueuedPerRecord(50).length, 3, "the queue's own");
    await a.back();
    assert.equal(
      JSON.stringify([store.outbox(), store.mediaToUpload()]),
      before,
    );
  });

  it("queues everything as today with no refusal, whatever else fails", async () => {
    for (const says of ["unreachable", "offline"] as const) {
      const store = openStore();
      const a = open(store);
      await a.turn();
      if (says === "offline") await a.turn({ online: false });
      else {
        a.say("unreachable");
        await a.turn({ writes: 1 });
      }
      const fresh = composer(a);
      write(fresh.field(), "On my way");
      fresh.photograph("file:///one.jpg");
      await fresh.submit("Comment");
      const edit = composer(a, a.view(MINE));
      write(edit.field(), "Bearing is quiet now");
      await edit.submit("Save edit");
      assert.ok(
        a.now().thread?.queue("comment_version", {
          comment_id: MINE,
          kind: "withdraw",
        }),
      );
      assert.deepEqual(
        queued(store).map((c) => c.table),
        ["comment", "media", "comment_version", "comment_version"],
      );
      auditMemory.clear();
    }
  });
});
