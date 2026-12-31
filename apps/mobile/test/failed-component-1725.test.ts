import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  type FailedComponent,
  type Role,
  seenMatches,
  workOrderOf,
} from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  inboxCopy,
  notAppliedReason,
  valueInWords,
} from "../src/inbox/copy.ts";
import {
  type InboxItem,
  inboxOf,
  notAppliedChoices,
} from "../src/inbox/model.ts";
import { componentCorrectionOf } from "../src/work-orders/close-out-correction.ts";
import {
  closeOutPanelOf,
  componentOptionsOf,
  componentRowOf,
  draftChanges,
  draftOf,
  draftOnLatest,
  listOptionsOf,
  listsPartMovements,
  summaryRowsOf,
} from "../src/work-orders/close-out-model.ts";
import {
  closeOutSettingOf,
  closeOutShown,
  componentsKnownOf,
  confirmCloseOut,
  saveCloseOut,
} from "../src/work-orders/store.ts";
import { platforms, stage } from "./draw-part.ts";
import { files, phone as phoneParts, ZONE } from "./inbox-1352.ts";
import { screen } from "./inbox-screen.ts";

// The failed component and Cause unknown on the phone, with no signal
// (#1725). Sample: Flow Wrapper FW-02 with its seal jaw, Case Packer CP-04
// beside it; the site lists Casing.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const ORDER = "5a1e0000-0000-4000-8000-000000001725";
const WRAPPER = "5a1e0000-0000-4000-8000-0000000000a1";
const JAW = "5a1e0000-0000-4000-8000-0000000000a2";
const PACKER = "5a1e0000-0000-4000-8000-0000000000a3";
const DANA = "da0a0000-0000-4000-8000-000000000001";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: {
    version: 1,
    field_versions: {},
    deleted_at: null,
    site_id: SITE,
    ...data,
  },
});
const asset = (id: string, name: string, code: string, parent: string | null) =>
  row("asset", {
    id,
    name,
    code,
    parent_id: parent,
    location_id: LINE,
    state: "in_service",
  });

const setting = () => {
  const lists = closeOutSettingOf(
    DeviceStore.open(nodeSqliteDriver(":memory:")),
    SITE,
  );
  return row("site_closeout_setting", {
    id: "5a1e0000-0000-4000-8000-0000000000c1",
    rules: lists.rules as unknown as Json,
    lists: lists.lists as unknown as Json,
    components: [
      { key: "casing", name: "Casing", retired_at: null, retired_by: null },
    ],
  });
};

function open(file: string): DeviceStore {
  return DeviceStore.open(nodeSqliteDriver(file));
}
function phone(workType = "breakdown", extra: SyncedRow[] = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-component-"));
  dirs.push(dir);
  const file = path.join(dir, "phone.sqlite");
  const store = open(file);
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          asset(WRAPPER, "Flow Wrapper", "FW-02", null),
          asset(JAW, "Seal jaw", "FW-02-SJ", WRAPPER),
          asset(PACKER, "Case Packer", "CP-04", null),
          setting(),
          row("work_order", {
            id: ORDER,
            code: "WO-1725",
            asset_id: WRAPPER,
            location_id: LINE,
            title: "Seal not holding on the flow wrapper",
            work_type: workType,
            status: "in_progress",
            status_since: "2026-12-15T08:00:00.000Z",
            urgency: "high",
            priority: 1,
            target_from: "2026-12-15T07:00:00.000Z",
            finish_by: "2026-12-16T07:00:00.000Z",
            created_by: DANA,
            created_at: "2026-12-15T07:00:00.000Z",
          }),
          ...extra,
        ],
      },
    ],
  });
  return { store, file };
}
const WO = { id: ORDER, site_id: SITE, work_type: "breakdown" };
const jaw: FailedComponent = { kind: "asset", asset_id: JAW, text: "Seal jaw" };
const queued = (store: DeviceStore) =>
  store.outbox().filter((e) => e.change.table === "work_order_closeout");

describe("the failed component on the phone (#1725)", () => {
  it("offers what is inside the machine with its code, then the site's list", () => {
    const { store } = phone();
    assert.deepEqual(
      componentOptionsOf(componentsKnownOf(store, WO), null)?.map((o) => [
        o.name,
        o.hint,
      ]),
      [
        ["Seal jaw", "FW-02-SJ"],
        ["Casing", null],
      ],
    );
    assert.deepEqual(
      componentOptionsOf(componentsKnownOf(store, WO, true), null)?.map(
        (o) => o.name,
      ),
      ["Casing"],
      "a contractor names only the list",
    );
  });

  it("adds no row to routine work", () => {
    const { store } = phone("preventive");
    const routine = { ...WO, work_type: "preventive" };
    const known = componentsKnownOf(store, routine);
    assert.deepEqual(known.assets, []);
    assert.equal(componentOptionsOf(known, null), null);
  });

  it("saves offline, survives a restart, and queues one create", () => {
    const { store, file } = phone();
    const draft = { ...draftOf(null), component: jaw };
    assert.deepEqual(draftChanges(draft, null), { component: jaw });
    assert.equal(
      saveCloseOut(store, WO, {
        ...draftChanges(draft, null),
        cause: { key: "unknown", text: "" },
      }).ok,
      true,
    );
    store.close();
    const again = open(file);
    const shown = closeOutShown(again, ORDER);
    assert.deepEqual(shown?.component, jaw);
    assert.deepEqual(shown?.cause, { key: "unknown", text: "Cause unknown" });
    assert.deepEqual(
      queued(again).map((e) => e.change.op),
      ["create"],
    );
    assert.deepEqual(draftChanges(draftOf(shown), shown), {});
    assert.deepEqual(
      draftChanges({ ...draftOf(shown), component: null }, shown),
      {
        component: null,
      },
    );
  });

  it("refuses another machine and queues nothing", () => {
    const { store } = phone();
    const saved = saveCloseOut(store, WO, {
      component: { kind: "asset", asset_id: PACKER, text: "Case Packer" },
    });
    assert.deepEqual(saved, {
      ok: false,
      field: "component",
      problem: "entry_unknown",
    });
    assert.equal(queued(store).length, 0);
  });

  it("confirms the component it showed, and sends none when there is none", () => {
    const { store } = phone();
    saveCloseOut(store, WO, { note: "Seal glazed" });
    confirmCloseOut(store, ORDER, closeOutShown(store, ORDER));
    const seen = () =>
      queued(store).at(-1)?.change.fields.seen as Record<string, Json>;
    assert.equal("component" in seen(), false, "an older Hum reads it");
    saveCloseOut(store, WO, { component: jaw });
    confirmCloseOut(store, ORDER, closeOutShown(store, ORDER));
    assert.deepEqual(seen().component, jaw as unknown as Json);
    const shown = closeOutShown(store, ORDER);
    assert.ok(shown);
    assert.equal(seenMatches(shown, shown), true);
  });

  it("keeps what the person picked when another phone's answer arrives", () => {
    const base = null;
    const mine = { ...draftOf(base), component: jaw };
    const { store } = phone();
    saveCloseOut(store, WO, {
      component: { kind: "entry", key: "casing", text: "Casing" },
      note: "Casing cracked",
    });
    const latest = closeOutShown(store, ORDER);
    const merged = draftOnLatest(mine, base, latest);
    assert.deepEqual(merged.component, jaw);
    assert.equal(merged.note, "Casing cracked");
    assert.equal(
      draftOnLatest(draftOf(base), base, latest).component?.text,
      "Casing",
    );
  });

  it("reads its row and the saved close-out in words", () => {
    assert.deepEqual(
      componentRowOf(null).label.map((s) => s.text),
      ["Failed component", "Optional"],
    );
    assert.equal(componentRowOf(jaw).value, "Seal jaw");
    const { store } = phone();
    saveCloseOut(store, WO, { component: jaw });
    const shown = closeOutShown(store, ORDER);
    assert.ok(shown);
    assert.deepEqual(summaryRowsOf(shown), [
      { label: "Failed component", value: "Seal jaw" },
    ]);
    assert.equal(
      closeOutPanelOf({
        status: "in_progress",
        closeOut: shown,
        rule: { required: ["time"], close_automatically: false },
        role: { edit: true, confirmFor: null },
        sync: "saved_on_device",
        completedAt: null,
        late: false,
        timeZone: "UTC",
      }).kind,
      "draft",
    );
  });

  it("offers Cause unknown just before Other, on causes only", () => {
    const { store } = phone();
    const site = closeOutSettingOf(store, SITE);
    assert.deepEqual(
      listOptionsOf(site, "breakdown", "cause")
        .slice(-2)
        .map((o) => o.name),
      ["Cause unknown", "Other"],
    );
    assert.equal(
      listOptionsOf(site, "breakdown", "remedy").some(
        (o) => o.key === "unknown",
      ),
      false,
    );
  });

  it("reads a close-out from before the field as none given", () => {
    const { store } = phone("breakdown", [
      row("work_order_closeout", {
        id: ORDER,
        problem: { key: "leaking", text: "Leaking" },
        cause: null,
        remedy: null,
        parts_used: null,
        note: null,
        confirmed_at: null,
        confirmed_by: DANA,
      }),
    ]);
    const shown = closeOutShown(store, ORDER);
    assert.equal(shown?.component, null);
    assert.deepEqual(summaryRowsOf(shown as NonNullable<typeof shown>), [
      { label: "Problem", value: "Leaking" },
    ]);
  });
});

describe("a refused failed component on the phone (#1725)", () => {
  const LEO = "da0a0000-0000-4000-8000-000000000002";
  const order = (over: object = {}) =>
    workOrderOf({
      id: ORDER,
      site_id: SITE,
      version: 1,
      code: "WO-1725",
      asset_id: WRAPPER,
      location_id: LINE,
      title: "Seal not holding on the flow wrapper",
      work_type: "breakdown",
      status: "in_progress",
      status_since: "2026-12-22T12:00:00.000Z",
      urgency: "high",
      priority: 1,
      priority_overridden: false,
      target_from: "2026-12-22T12:00:00.000Z",
      finish_by: "2026-12-22T16:00:00.000Z",
      created_by: DANA,
      created_at: "2026-12-22T12:00:00.000Z",
      lead_id: DANA,
      assignee_ids: [],
      crew_id: null,
      ...over,
    });
  const ask = (
    store: DeviceStore,
    orders: ReturnType<typeof order>[],
    viewer: { id: string; roles: Role[]; guest?: boolean } = {
      id: DANA,
      roles: ["Technician"],
    },
  ) =>
    componentCorrectionOf(
      store,
      { table: "work_order_closeout", record_id: ORDER },
      {
        orders: orders.filter((o) => o !== null),
        crews: [],
        viewer,
        assetName: () => "Flow Wrapper",
        siteName: "Dallas Plant 02",
      },
    );

  it("can be corrected by whoever may type the close-out, from what they may name", () => {
    const { store } = phone();
    assert.deepEqual(
      ask(store, [order()])?.options.map((o) => o.name),
      ["Seal jaw", "Casing"],
    );
    assert.deepEqual(
      ask(store, [order()], { id: DANA, roles: [], guest: true })?.options.map(
        (o) => o.name,
      ),
      ["Casing"],
    );
  });

  it("can only be discarded without the role, the job, or an open work order", () => {
    const { store } = phone();
    assert.equal(ask(store, [order()], { id: DANA, roles: ["Viewer"] }), null);
    assert.equal(
      ask(store, [order()], { id: LEO, roles: ["Technician"] }),
      null,
      "it's assigned to someone else",
    );
    assert.equal(ask(store, []), null, "this phone no longer holds it");
    assert.equal(ask(store, [order({ status: "closed" })]), null);
    assert.equal(ask(store, [order({ status: "cancelled" })]), null);
  });

  it("reads a pick, component or part by name in any value", () => {
    const show = (value: unknown) => valueInWords(value, () => undefined);
    assert.equal(show(jaw), "Seal jaw");
    assert.equal(show({ key: "wear", text: "Wear" }), "Wear");
    assert.equal(show([{ name: "Seal strip", quantity: 2 }]), "Seal strip × 2");
  });

  it("lists no catalogue parts to a guest, whom Hum refuses them", () => {
    const given = {
      accessSiteId: SITE,
      siteId: SITE,
      guest: false,
      mayRead: true,
    };
    assert.equal(listsPartMovements(given), true);
    assert.equal(listsPartMovements({ ...given, guest: true }), false);
    assert.equal(listsPartMovements({ ...given, mayRead: false }), false);
  });

  for (const platform of platforms)
    it(`keeps its own words and fix beside a refused stop, on ${platform} (#1734)`, () => {
      const { store } = phone();
      const stop = store.create("asset_downtime", SITE, {
        asset_id: PACKER,
        work_order_id: null,
        stopped_at: "2026-12-15T14:00:00.000Z",
        restarted_at: null,
        planned: "unplanned",
        start_uncertain: false,
      });
      store.create(
        "work_order_closeout",
        SITE,
        { cause: { key: "wear", text: "Wear" }, component: { ...jaw } },
        undefined,
        ORDER,
      );
      store.applyReceipts(
        store.outbox().map(({ change }) => ({
          change_id: change.change_id,
          outcome: "refused" as const,
          reason: "invalid" as const,
          detail:
            change.record_id === stop.record_id
              ? "downtime_already_stopped"
              : "work_order_closeout_entry_invalid",
        })),
      );
      const sheet = (record: string) => {
        const item = inboxOf(
          store,
          SITE,
          ["Technician"],
          new Map(),
          DANA,
        ).items.find(
          (i): i is Extract<InboxItem, { kind: "not_applied" }> =>
            i.kind === "not_applied" && i.refusal.change.record_id === record,
        );
        assert.ok(item);
        const said = screen(
          stage("inbox/InboxTab.tsx", "NotAppliedSheet", {
            platform,
            extra: phoneParts,
            more: files,
          })({
            item,
            timeZone: ZONE,
            discardOnly: false,
            show: (value: unknown) => valueInWords(value, () => undefined),
            actions: {
              discard: () => {},
              move: () => {},
              jobsToChoose: () => [],
              componentCorrection: () => ask(store, [order()]),
            },
            onChanged: () => {},
            leave: (go: () => void) => go(),
            onDone: () => {},
          }),
        ).join("\n");
        return { said, why: notAppliedReason(item.refusal), item };
      };
      const ofStop = sheet(stop.record_id);
      const ofComponent = sheet(ORDER);
      const stopWords = t("mobile.stops.refused.already_stopped");
      const componentWords = t("mobile.inbox.copy.notAppliedReason.component", {
        name: "Seal jaw",
      });
      assert.equal(ofStop.why, stopWords);
      assert.equal(ofComponent.why, componentWords);
      assert.ok(ofStop.said.includes(stopWords), ofStop.said);
      assert.ok(!ofStop.said.includes(componentWords));
      assert.ok(ofComponent.said.includes(componentWords), ofComponent.said);
      assert.ok(!ofComponent.said.includes(stopWords));
      // Only the component is corrected here; both can be discarded.
      assert.ok(ofComponent.said.includes(inboxCopy.correctAndResend));
      assert.ok(!ofStop.said.includes(inboxCopy.correctAndResend), ofStop.said);
      assert.deepEqual(notAppliedChoices(ofStop.item.refusal), {
        correct: false,
      });
      for (const { said } of [ofStop, ofComponent]) {
        assert.equal(said.split(inboxCopy.whatYouEntered).length, 2, said);
        assert.doesNotMatch(said, /[0-9a-f]{8}-|T1[45]:/);
      }
      assert.ok(ofStop.said.includes("8:00"), ofStop.said);
      assert.ok(ofComponent.said.includes("Seal jaw"));

      // Fixing the component leaves the stop as it was.
      store.resendRefused("work_order_closeout", ORDER, { component: null });
      assert.deepEqual(
        store.notApplied().map((r) => r.change.record_id),
        [stop.record_id],
      );
    });
});
