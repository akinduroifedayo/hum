import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { buildTree } from "@hum/session";
import { parseConflictsView } from "../src/conflicts-api.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// The Inbox's list and its two values (#1352): a list with no item open marks
// no row, Back returns to the row it came from, and two values are drawn alike.
const { ConflictInboxPage } = await import(
  "../src/conflicts/ConflictInboxPage.tsx"
);
const { AgentProposalsInbox } = await import(
  "../src/conflicts/AgentProposalsInbox.tsx"
);

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ME = "11111111-2222-4333-8444-555555555555";
const noop = () => {};

const page = globalThis as { document?: unknown; CSS?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    addEventListener: noop,
    removeEventListener: noop,
  };
  page.CSS = { escape: (text: string) => text };
});
afterEach(unmountAll);
after(() => {
  delete page.document;
  delete page.CSS;
});

function clash(id: string, field: string, device: unknown, hum: unknown) {
  return {
    row: {
      id,
      site_id: SITE,
      table_name: "asset",
      record_id: `0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5${id}`,
      field,
      status: "open",
      version: 1,
      detail: true,
      base_value: null,
      server_value: hum,
      client_value: device,
      base_field_version: 0,
      server_field_version: 3,
      client_person_id: ME,
      client_device_id: "browser-1",
      client_name: "Pia Planner",
      client_device: "phone",
      client_made_at: "2026-12-04T09:52:00.000Z",
      client_made_offline: true,
      client_received_at: "2026-12-04T10:20:00.000Z",
      created_at: "2026-12-04T10:20:00.000Z",
      server_steps: [],
    },
    record: { code: "AST-0002", name: "Fan", value: hum, field_version: 3 },
  };
}

function inbox(
  open: unknown[],
  layout: string,
  send: () => Promise<unknown> = async () => null,
) {
  const view = parseConflictsView({
    open,
    settled_first: [],
    may_settle_own: true,
    sees_all: true,
  });
  assert.ok(view);
  return mount(ConflictInboxPage as Drawn["type"], {
    conflicts: {
      load: { kind: "loaded", view, at: 0 },
      view,
      reload: noop,
      send,
      holdUndo: () => new Promise(noop),
    },
    personId: ME,
    deviceId: "browser-2",
    layout,
    timeZone: "America/Chicago",
    locationTree: buildTree([]),
    siteName: "North plant",
    online: true,
    opening: null,
    onOpened: noop,
    nameOf: () => undefined,
    notify: noop,
    onOpenRecord: noop,
  });
}

const proposal = {
  id: "00000000-0000-4000-8000-0000000000a1",
  kind: "change",
  fields: ["scheduled_day"],
  agent: { id: "00000000-0000-4000-8000-00000000a601", name: "Plant Copilot" },
  record: { code: "WO-1042", title: "Replace seal" },
  created_at: "2026-12-09T08:12:00.000Z",
};

const two = [
  clash("c1", "name", "Fan one", "Fan two"),
  clash("c2", "name", "Pump one", "Pump two"),
];

describe("the selected row", () => {
  it("is the open item beside its sheet", () => {
    const rows = one(inbox(two, "wide").tree(), "InboxRows");
    assert.equal(rows.props.selected, rows.props.items[0].id);
  });

  it("is no row while the list is on its own, before and after an item", () => {
    const mounted = inbox(two, "compact");
    const focused: string[] = [];
    const list = {
      scrollTop: 0,
      querySelector: (selector: string) => ({
        focus: () => focused.push(selector),
        scrollIntoView: noop,
      }),
    };
    const tray = elements(mounted.tree()).find(
      ({ props }) => props.className === "inbox-tray",
    );
    assert.ok(tray);
    for (const { props } of [one(mounted.tree(), "main"), tray])
      props.ref.current = list;
    const rows = () => one(mounted.tree(), "InboxRows").props;
    assert.equal(rows().selected, null);
    const { id } = rows().items[1];
    rows().onSelect(id);
    const head = one(mounted.tree(), "SheetHead");
    head.props.back.onBack();
    assert.equal(rows().selected, null);
    assert.match(focused.at(-1) ?? "", new RegExp(`data-row-id="${id}"`));
  });
});

describe("the keyboard after a clash is settled (#1360)", () => {
  it("goes on to the clash that takes its place", async () => {
    const mounted = inbox(two, "wide", async () => ({
      outcome: "applied",
      change_id: "change-1",
    }));
    const focused: string[] = [];
    const tray = elements(mounted.tree()).find(
      ({ props }) => props.className === "inbox-tray",
    );
    assert.ok(tray);
    tray.props.ref.current = {
      querySelector: (selector: string) => ({
        focus: () => focused.push(selector),
        scrollIntoView: noop,
      }),
    };
    one(mounted.tree(), "InboxRows").props.onSelect("c1");
    one(mounted.tree(), "ClashSheet").props.onChoose("device");
    await new Promise(setImmediate);
    mounted.tree();
    assert.deepEqual(focused, ['[data-row-id="c2"]']);
  });
});

describe("a clash's row", () => {
  it("says Needs review first, in its words and its spoken title", () => {
    const list = one(inbox(two, "wide").tree(), "InboxRows");
    const rows = elements(
      (list.type as (props: Props) => unknown)(list.props),
    ).filter((element) => nameOf(element) === "RowSecond");
    assert.equal(rows.length, 2);
    for (const { props } of rows) {
      assert.equal(
        nameOf(elements(props.children)[0] as Drawn),
        "NeedsReviewPill",
      );
      assert.match(props.title, /^Needs review · /);
    }
  });
});

/** Each card's value: whether it is mono, and the part it underlines. */
function values(device: unknown, hum: unknown, field = "model") {
  const page = inbox([clash("c1", field, device, hum)], "wide");
  const sheet = one(page.tree(), "ClashSheet");
  const drawn = elements(mount(sheet.type, sheet.props).tree());
  return drawn
    .filter((element) => nameOf(element) === "ShownValue")
    .map(({ type, props }) => {
      const value = (type as (props: Props) => unknown)(props);
      const all = elements(value);
      return {
        mono: / is-mono/.test(all[0]?.props.className),
        marked: all.find((e) => e.type === "mark")?.props.children ?? null,
      };
    });
}

describe("two values that clash", () => {
  it("underline the differing part of two codes, in both cards", () => {
    assert.deepEqual(values("CA-150 S", "CA-150 L"), [
      { mono: true, marked: "S" },
      { mono: true, marked: "L" },
    ]);
  });
  it("mark neither card when only one has a part to mark", () => {
    assert.deepEqual(values("M-10", "M-1"), [
      { mono: true, marked: null },
      { mono: true, marked: null },
    ]);
  });
  it("are both Geist when one is written in words", () => {
    assert.deepEqual(values("CF-3040 with the long guard", "CF-3040B"), [
      { mono: false, marked: null },
      { mono: false, marked: null },
    ]);
  });
  it("keep a name and a missing value in Geist", () => {
    assert.deepEqual(values("PUMP 2", "PUMP 3", "name"), [
      { mono: false, marked: null },
      { mono: false, marked: null },
    ]);
    assert.deepEqual(values("CF-3040B", null), [
      { mono: true, marked: null },
      { mono: false, marked: null },
    ]);
  });
});

describe("an agent proposal's row", () => {
  const second = {
    ...proposal,
    id: "second",
    created_at: "2026-12-09T08:15:00.000Z",
  };
  const drawn = async (layout: string, opening: string | null = null) => {
    const opened: string[][] = [];
    const reads: string[] = [];
    const mounted = mount(AgentProposalsInbox as Drawn["type"], {
      api: {
        queue: async () => ({
          ok: true,
          value: { proposals: [proposal, second] },
        }),
        detail: async (id: string) => {
          reads.push(id);
          return {
            ok: true,
            value: { proposal: { ...proposal, id }, earlier: [] },
          };
        },
      },
      siteId: SITE,
      siteName: "North plant",
      timeZone: "America/Chicago",
      layout,
      opening,
      onOpened: noop,
      onOpenOrder: (orderId: string, id: string) => opened.push([orderId, id]),
      online: true,
      segments: null,
      notify: noop,
      onOpenRecord: noop,
      onCountsChanged: noop,
    });
    mounted.tree();
    await new Promise((done) => setImmediate(done));
    mounted.tree();
    await new Promise((done) => setImmediate(done));
    const tree = mounted.tree();
    const selected = elements(tree).find(
      (element) => element.props["aria-current"] === "true",
    )?.props["data-row-id"];
    return { tree, selected, reads, opened };
  };
  it("is selected beside its sheet, and not on a list on its own", async () => {
    assert.equal((await drawn("wide")).selected, proposal.id);
    assert.equal((await drawn("compact")).selected, undefined);
  });

  for (const layout of ["wide", "compact"]) {
    it(`opens the work order from the returned proposal on ${layout} web`, async () => {
      const { tree, reads, opened } = await drawn(layout, second.id);
      assert.deepEqual(reads, [second.id]);
      const header = one(tree, "RecordHeader").props;
      header.onOpen("work_order", "order");
      assert.deepEqual(opened, [["order", second.id]]);
    });
  }

  it("never reads a removed proposal on return", async () => {
    const wide = await drawn("wide", "gone");
    assert.deepEqual(wide.reads, [proposal.id]);
    assert.equal(wide.selected, proposal.id);
    const compact = await drawn("compact", "gone");
    assert.deepEqual(compact.reads, []);
    assert.match(one(compact.tree, "main").props.className, /is-list/);
  });
});
