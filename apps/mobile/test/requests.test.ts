import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { rejectStarters, titleFromRequest, triageFields } from "@hum/session";
import type { ServerRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  decisionText,
  notAppliedReason,
  notAppliedTitle,
} from "../src/inbox/copy.ts";
import { inboxOf } from "../src/inbox/model.ts";
import { requestsCopy } from "../src/requests/copy.ts";
import {
  decisionFields,
  maysTriage,
  mayTakeBack,
  mergeChoices,
  queuedState,
  raisedByLine,
  reportPhotoIds,
  requestsOf,
  type TriageOrder,
} from "../src/requests/model.ts";
import { reaches, tabLayout } from "../src/shell/tabs.ts";
import { workRowOf } from "../src/work-orders/list.ts";
import { workOrdersOf } from "../src/work-orders/store.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const HALL = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const MOTOR = "0a1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const OLD = "a0000000-0000-4000-8000-000000000001";
const NEW = "a0000000-0000-4000-8000-000000000002";
const DONE = "a0000000-0000-4000-8000-000000000003";
const PHOTO = "b0000000-0000-4000-8000-000000000001";
const WO = "c0000000-0000-4000-8000-000000000001";
const TZ = "Europe/London";
const NOW = new Date("2026-12-04T12:00:00Z");

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function request(id: string, over: Partial<ServerRow> = {}): ServerRow {
  return {
    id,
    site_id: SITE,
    asset_id: MOTOR,
    location_id: HALL,
    description: "Grinding noise from the drive end.",
    state: "sent",
    work_order_id: null,
    reject_reason: null,
    decided_at: null,
    decided_by: null,
    decided_by_name: null,
    created_at: "2026-12-04T07:38:00.000Z",
    created_by: "request:abc",
    deleted_at: null,
    version: 1,
    field_versions: {},
    ...over,
  };
}

function storeWith(rows: Array<[string, ServerRow]>): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-requests-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  pull(store, rows);
  return store;
}

let cursor = 0;
function pull(store: DeviceStore, rows: Array<[string, ServerRow]>) {
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: `c${++cursor}`,
        rows: rows.map(([table, row]) => ({ table, row })),
        more: false,
      },
    ],
  });
}

function seeded(): DeviceStore {
  return storeWith([
    ["request", request(NEW, { created_at: "2026-12-04T09:00:00.000Z" })],
    ["request", request(OLD, { created_at: "2026-12-03T07:38:00.000Z" })],
    [
      "request",
      request(DONE, {
        state: "rejected",
        reject_reason: "Already fixed",
        decided_at: "2026-12-04T08:00:00.000Z",
        decided_by: "p",
        decided_by_name: "Lena Okafor",
      }),
    ],
    [
      "media",
      {
        id: PHOTO,
        site_id: SITE,
        request_id: OLD,
        work_order_id: null,
        verified_at: "2026-12-03T07:39:00.000Z",
        deleted_at: null,
        purged_at: null,
        version: 1,
        field_versions: {},
      },
    ],
  ]);
}

describe("the phone's Requests section (#168)", () => {
  it("carries only verified fault photos from confirmed requests for this order and site", () => {
    const photo = {
      id: PHOTO,
      site_id: SITE,
      request_id: OLD,
      kind: "photo",
      verified_at: "2026-12-03T07:39:00.000Z",
      created_at: "2026-12-03T07:38:00.000Z",
      deleted_at: null,
      purged_at: null,
      version: 1,
      field_versions: {},
    };
    const store = storeWith([
      ["request", request(OLD, { state: "approved", work_order_id: WO })],
      ["request", request(NEW, { state: "sent" })],
      ["media", photo],
      ["media", { ...photo, id: PHOTO.replace(/1$/, "2"), verified_at: null }],
      [
        "media",
        {
          ...photo,
          id: PHOTO.replace(/1$/, "3"),
          deleted_at: photo.verified_at,
        },
      ],
      [
        "media",
        {
          ...photo,
          id: PHOTO.replace(/1$/, "4"),
          purged_at: photo.verified_at,
        },
      ],
      ["media", { ...photo, id: PHOTO.replace(/1$/, "5"), request_id: NEW }],
      ["media", { ...photo, id: PHOTO.replace(/1$/, "6"), comment_id: NEW }],
    ]);
    assert.deepEqual(reportPhotoIds(store, SITE, WO), [PHOTO]);
    assert.deepEqual(reportPhotoIds(store, SITE, NEW), []);
    assert.deepEqual(reportPhotoIds(store, HALL, WO), []);
    store.close();
  });

  it("shows only for a role that triages: hidden for everyone else", () => {
    const store = seeded();
    assert.equal(maysTriage(["Planner"]), true);
    for (const role of [
      "Supervisor",
      "Technician",
      "Viewer",
      "Manager",
      "Admin",
    ] as const) {
      assert.equal(maysTriage([role]), false, role);
      assert.equal(requestsOf(store, SITE, [role], NOW, TZ), null, role);
    }
    // PR #310: the Inbox tab stays; a Planner always has it.
    const inboxFor = (role: "Planner" | "Requester") =>
      reaches(tabLayout({ held: [role], guest: false }), "inbox");
    assert.ok(inboxFor("Planner"));
    assert.ok(!inboxFor("Requester"));
  });

  it("lists waiting requests oldest first, with their photos", () => {
    const store = seeded();
    const section = requestsOf(store, SITE, ["Planner"], NOW, TZ);
    assert.ok(section);
    assert.deepEqual(
      section.rows.map((r) => r.request.id),
      [OLD, NEW],
    );
    assert.equal(section.toDecide, 2);
    assert.deepEqual(section.rows[0]?.request.photos, [
      { id: PHOTO, verified_at: "2026-12-03T07:39:00.000Z" },
    ]);
  });

  it("queues a decision made offline, and it can be taken back until it goes", () => {
    const store = seeded();
    const id = store.command(
      "request",
      OLD,
      decisionFields({ kind: "reject", reason: "  Already fixed " }),
    );
    // The command carries the trimmed reason, as `triageFields` gives it.
    const [entry] = store.outbox();
    assert.deepEqual(entry?.change.fields, {
      kind: "reject",
      reason: "Already fixed",
    });
    const section = requestsOf(store, SITE, ["Planner"], NOW, TZ);
    const row = section?.rows.find((r) => r.request.id === OLD);
    assert.equal(row?.queued?.change_id, id);
    assert.equal(row?.queued?.decision.kind, "reject");
    assert.equal(section?.toDecide, 1);
    assert.ok(row?.queued && mayTakeBack(row.queued));
    assert.equal(queuedState("saved_on_device"), "saved_on_device");
    assert.equal(queuedState("sent"), "uploading");

    assert.equal(store.withdraw(id), true);
    const back = requestsOf(store, SITE, ["Planner"], NOW, TZ);
    assert.equal(back?.rows.find((r) => r.request.id === OLD)?.queued, null);
  });

  it("drops a request once Hum's copy shows it decided", () => {
    const store = seeded();
    const id = store.command(
      "request",
      NEW,
      decisionFields({ kind: "merge", work_order_id: WO }),
    );
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([
      {
        change_id: id,
        outcome: "applied",
        record_version: 2,
        field_versions: {},
        conflicts: [],
      },
    ]);
    pull(store, [
      [
        "request",
        request(NEW, {
          state: "merged",
          work_order_id: WO,
          decided_by: "me",
          decided_by_name: "Pia Planner",
          decided_at: "2026-12-04T11:00:00.000Z",
          version: 2,
        }),
      ],
    ]);
    const section = requestsOf(store, SITE, ["Planner"], NOW, TZ);
    assert.deepEqual(
      section?.rows.map((r) => r.request.id),
      [OLD],
    );
  });

  it("shows a decision someone made first as Needs review, with who decided (WO rule 21)", () => {
    const store = seeded();
    const id = store.command(
      "request",
      OLD,
      decisionFields({
        kind: "approve",
        work_order_id: WO,
        title: "Replace bearing",
        work_type: "corrective",
        urgency: "high",
      }),
    );
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([
      {
        change_id: id,
        outcome: "refused",
        reason: "invalid",
        detail: "request_decided",
      },
    ]);
    pull(store, [
      [
        "request",
        request(OLD, {
          state: "merged",
          work_order_id: WO,
          decided_by: "lena",
          decided_by_name: "Lena Okafor",
          decided_at: "2026-12-04T10:00:00.000Z",
          version: 2,
        }),
      ],
    ]);

    const inbox = inboxOf(store, SITE, ["Planner"]);
    assert.equal(inbox.needsReview, 1);
    const [item] = inbox.items;
    assert.ok(item?.kind === "not_applied");
    assert.equal(item.record?.name, "Grinding noise from the drive end.");
    assert.deepEqual(item.decided, { state: "merged", by: "Lena Okafor" });
    assert.equal(notAppliedTitle(item.refusal), "Your decision wasn’t applied");
    assert.equal(
      notAppliedReason(item.refusal, item.decided),
      "Lena Okafor merged it into a work order before your decision reached Hum. The first decision stands.",
    );
    assert.equal(
      decisionText(item.refusal.change.fields),
      "Approve into a new work order: Replace bearing",
    );
    // No longer waiting, and not queued: it leaves the Requests section.
    const section = requestsOf(store, SITE, ["Planner"], NOW, TZ);
    assert.deepEqual(
      section?.rows.map((r) => r.request.id),
      [NEW],
    );
  });

  it("names other refusals plainly", () => {
    const store = seeded();
    const id = store.command(
      "request",
      NEW,
      decisionFields({ kind: "merge", work_order_id: WO }),
    );
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([
      {
        change_id: id,
        outcome: "refused",
        reason: "invalid",
        detail: "request_work_order_locked",
      },
    ]);
    const [item] = inboxOf(store, SITE, ["Planner"]).items;
    assert.ok(item?.kind === "not_applied");
    assert.equal(item.decided, null);
    assert.match(
      notAppliedReason(item.refusal, item.decided),
      /Closed or Cancelled/,
    );
  });

  it("offers open work orders to merge into, the asset's first", () => {
    const order = (over: Partial<TriageOrder>): TriageOrder => ({
      id: crypto.randomUUID(),
      code: "WO-1",
      title: "Work",
      status: "approved",
      priority: 3,
      asset_id: null,
      ...over,
    });
    const elsewhere = order({ code: "WO-2" });
    const mine = order({ code: "WO-3", asset_id: MOTOR });
    const closed = order({ status: "closed", asset_id: MOTOR });
    assert.deepEqual(
      mergeChoices([elsewhere, mine, closed], { asset_id: MOTOR }),
      [mine, elsewhere],
    );
  });

  it("sends exactly the fields the server reads", () => {
    const decision = {
      kind: "approve" as const,
      work_order_id: WO,
      title: " Bearing ",
      work_type: "corrective" as const,
      urgency: "normal" as const,
    };
    assert.deepEqual(decisionFields(decision), triageFields(decision));
  });

  it("keeps banned words out of its copy", () => {
    const strings = (v: unknown): string[] =>
      typeof v === "string"
        ? [v]
        : v && typeof v === "object"
          ? Object.values(v).flatMap(strings)
          : [];
    assertNoBannedTerms([...strings(requestsCopy), ...rejectStarters]);
  });
});

describe("a program's request with no signal (#1475)", () => {
  const raised_by = {
    agent_id: "d0000000-0000-4000-8000-000000000001",
    agent_name: "Line Watch",
    kind: "integration",
    confirmed_by_name: "Lena Okafor",
    edited: false,
  };
  const WORDS = "Grinding noise from the drive end.";
  const order = (description: string): ServerRow => ({
    id: WO,
    site_id: SITE,
    code: "WO-1050",
    asset_id: MOTOR,
    location_id: HALL,
    title: "Check the drive end",
    description,
    work_type: "corrective",
    status: "approved",
    status_since: "2026-12-04T08:00:00.000Z",
    urgency: "normal",
    priority: 3,
    target_from: "2026-12-04T08:00:00.000Z",
    finish_by: "2026-12-05T08:00:00.000Z",
    readiness: [],
    created_by: "e0000000-0000-4000-8000-000000000001",
    created_at: "2026-12-04T08:00:00.000Z",
    version: 1,
    field_versions: {},
  });
  const me = {
    id: "e0000000-0000-4000-8000-000000000001",
    name: "Priya Nair",
    role: "Planner" as const,
  };
  const onOrder = (store: DeviceStore) =>
    workOrdersOf(store, SITE, me, []).orders[0]?.request_raised_by;

  it("keeps the program and who confirmed it in the phone's own rows", () => {
    const store = storeWith([
      ["request", request(NEW, { raised_by })],
      ["request", request(OLD)],
    ]);
    const rows = requestsOf(store, SITE, ["Planner"], NOW, TZ)?.rows ?? [];
    const by = (id: string) =>
      rows.find(({ request }) => request.id === id)?.request.raised_by;
    assert.deepEqual(by(NEW), raised_by);
    assert.equal(by(OLD), undefined, "a person's request says nothing new");
  });

  it("names it on the work order its words went into, until they change", () => {
    const approved = {
      state: "approved",
      work_order_id: WO,
      decided_at: "2026-12-04T08:00:00.000Z",
      raised_by,
    };
    const store = storeWith([
      ["request", request(DONE, approved)],
      ["work_order", order(WORDS)],
    ]);
    const by = onOrder(store);
    assert.equal(by?.raised_at, "2026-12-04T07:38:00.000Z");
    assert.equal(
      by && raisedByLine(by, "07:38"),
      "Raised by Integration Line Watch · 07:38 · confirmed by Lena Okafor",
    );
    pull(store, [["work_order", { ...order("Bearing is worn"), version: 2 }]]);
    assert.equal(onOrder(store), undefined);

    const merged = storeWith([
      ["request", request(DONE, { ...approved, state: "merged" })],
      ["work_order", order(WORDS)],
    ]);
    assert.equal(onOrder(merged), undefined, "a merge copies no words");
  });

  it("names it on the title while that quotes the request, with no signal", () => {
    const LINE = { agent_name: "Line Watch", kind: "integration" };
    const long = `${"Vibration on the outfeed drive ".repeat(5)}again`;
    const titled = (title: string, version = 1): [string, ServerRow] => [
      "work_order",
      { ...order("Bearing is worn"), title, version },
    ];
    const source = (over: Partial<ServerRow> = {}): [string, ServerRow] => [
      "request",
      request(DONE, {
        state: "approved",
        work_order_id: WO,
        decided_at: "2026-12-04T08:00:00.000Z",
        raised_by,
        ...over,
      }),
    ];
    const shown = (store: DeviceStore) => {
      const [found] = workOrdersOf(store, SITE, me, []).orders;
      assert.ok(found);
      return found;
    };
    const store = storeWith([source(), titled(WORDS)]);
    assert.deepEqual(shown(store).title_by, LINE);
    assert.equal(shown(store).request_raised_by, undefined, "judged apart");
    const row = workRowOf(
      shown(store),
      {
        orders: [],
        assets: [],
        places: [],
        holds: [],
        schedule: { people: [], crews: [], shifts: [] },
        timeZone: TZ,
        personId: me.id,
      },
      { now: NOW.getTime(), plan: false, large: false },
    );
    assert.deepEqual(row.title_by, LINE);
    assert.match(row.spoken, /drive end\. · by Integration Line Watch/);
    pull(store, [titled("Swap the bearing", 2)]);
    assert.ok(!("title_by" in shown(store)));
    pull(store, [titled(WORDS, 3)]);
    assert.deepEqual(shown(store).title_by, LINE, "typed back");

    const cut = titleFromRequest(long);
    assert.ok(cut.endsWith("…"));
    const lengthy = storeWith([source({ description: long }), titled(cut)]);
    assert.deepEqual(shown(lengthy).title_by, LINE);
    for (const none of [{ state: "merged" }, { raised_by: undefined }])
      assert.ok(
        !("title_by" in shown(storeWith([source(none), titled(WORDS)]))),
      );
    // A guest's phone holds no requests: its order comes with the mark.
    const guests = storeWith([
      ["work_order", { ...order(WORDS), title: WORDS, title_by: LINE }],
    ]);
    assert.deepEqual(shown(guests).title_by, LINE);
  });

  it("names it in the Inbox, on a clash and on the request itself", () => {
    const LINE = { agent_name: "Line Watch", kind: "integration" };
    const clash = (table_name: string, record_id: string): ServerRow => ({
      id: "f0000000-0000-4000-8000-000000000001",
      site_id: SITE,
      table_name,
      record_id,
      field: "description",
      status: "open",
      version: 1,
      field_versions: {},
      detail: true,
      base_value: "a",
      server_value: "b",
      client_value: "c",
      base_field_version: 0,
      server_field_version: 1,
      client_person_id: me.id,
      client_device_id: "phone-1",
      client_name: "Priya Sample",
      client_device: "phone",
      client_made_at: "2026-12-04T09:52:00.000Z",
      client_made_offline: true,
      client_received_at: "2026-12-04T10:20:00.000Z",
      created_at: "2026-12-04T10:20:00.000Z",
      server_steps: [],
      resolution: null,
      resolved_value: null,
      resolved_name: null,
    });
    const by = (table: string, id: string, title: string, raised = true) => {
      const store = storeWith([
        [
          "request",
          request(DONE, {
            state: "approved",
            work_order_id: WO,
            decided_at: "2026-12-04T08:00:00.000Z",
            ...(raised && { raised_by }),
          }),
        ],
        ["work_order", { ...order(WORDS), title }],
        ["sync_conflict", clash(table, id)],
      ]);
      const [item] = inboxOf(store, SITE, ["Planner"]).items;
      assert.ok(item?.kind === "clash" && item.record);
      return item.record.by;
    };
    assert.deepEqual(by("work_order", WO, WORDS), LINE);
    assert.equal(by("work_order", WO, "Swap the bearing"), undefined);
    assert.deepEqual(by("request", DONE, WORDS), LINE);
    assert.equal(by("request", DONE, WORDS, false), undefined);
  });

  it("says a grant's request without a person, and an edited one as edited", () => {
    const by = { ...raised_by, kind: "agent" as const };
    assert.equal(
      raisedByLine({ ...by, confirmed_by_name: null }),
      "Raised by Agent Line Watch",
    );
    assert.equal(
      raisedByLine({ ...by, edited: true }),
      "Raised by Agent Line Watch · edited and confirmed by Lena Okafor",
    );
  });
});
