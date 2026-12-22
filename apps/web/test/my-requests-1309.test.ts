import assert from "node:assert/strict";
import { it } from "node:test";
import type { MyRequest, MyRequests } from "@hum/session";
import { memoryStore, webRequestReadMarks } from "../src/device.ts";
import { createMyRequestsApi } from "../src/my-requests-api.ts";
import {
  createMyRequests,
  type MyRequestsPlace,
  type MyRequestsRead,
} from "../src/my-requests-controller.ts";

const SITE = "10000000-0000-4000-8000-000000000001";
const AT = "2026-12-22T15:00:00.000Z";

function request(id: string, over: Partial<MyRequest> = {}): MyRequest {
  return {
    id,
    place: { kind: "asset", name: "Case Packer", code: "AST-0004" },
    label: "aAAAAAAAAAAAAAAAAAAAAAA",
    description: `Report ${id}`,
    sent_at: AT,
    photos: [],
    messages: [],
    decision: { state: "sent" },
    updates: [],
    ...over,
  };
}

const approved = request("newest", {
  decision: {
    state: "approved",
    decided_at: AT,
    work_order_status: "in_progress",
  },
  updates: ["approved"],
});
const quiet = request("middle");
const rejected = request("oldest", {
  decision: { state: "rejected", decided_at: AT, reason: "On a dimmer." },
  updates: ["rejected"],
});
const history = (requests = [approved, quiet, rejected]): MyRequests => ({
  site_id: SITE,
  may_report: true,
  requests,
});
const ok = (value = history()): MyRequestsRead => ({ kind: "ok", value });

function open(
  first: MyRequestsRead,
  {
    place,
    store = memoryStore(),
    person = "person",
  }: {
    place?: MyRequestsPlace;
    store?: ReturnType<typeof memoryStore>;
    person?: string;
  } = {},
) {
  let answer: MyRequestsRead | Promise<MyRequestsRead> = first;
  const controller = createMyRequests({
    read: async () => answer,
    marks: webRequestReadMarks(store, "https://hum.test", person),
    place,
  });
  return {
    controller,
    store,
    now: () => controller.current(),
    ids: () => controller.current().requests.map((r) => r.id),
    async answers(next: MyRequestsRead | Promise<MyRequestsRead>) {
      answer = next;
      await controller.refresh();
    },
  };
}

it("counts unread updates and filters to them in date order", async () => {
  const m = open(ok());
  assert.equal(m.now().loaded, false);
  await m.controller.refresh();
  assert.deepEqual(m.ids(), ["newest", "middle", "oldest"]);
  assert.deepEqual([...m.now().unread], ["newest", "oldest"]);
  m.controller.setFilter("unread");
  assert.deepEqual(m.ids(), ["newest", "oldest"]);
  m.controller.setFilter("all");
  assert.deepEqual(m.ids(), ["newest", "middle", "oldest"]);
});

it("keeps the conversation being read beside the filtered history", async () => {
  const m = open(ok());
  await m.controller.refresh();
  m.controller.setFilter("unread");
  assert.equal(m.controller.select("newest"), true);
  assert.equal(m.now().selected?.description, "Report newest");
  assert.deepEqual([...m.now().unread], ["oldest"]);
  assert.deepEqual(m.ids(), ["newest", "oldest"]);
  m.controller.select("oldest");
  assert.deepEqual(m.ids(), ["oldest"]);
  m.controller.select(null);
  assert.deepEqual(m.ids(), []);
  assert.equal(m.controller.select("someone-elses"), false);
  assert.equal(m.now().selected, null);
});

it("marks a later update unread again, and keeps marks to one account", async () => {
  const m = open(ok());
  await m.controller.refresh();
  m.controller.select("newest");
  const again = open(ok(), { store: m.store });
  await again.controller.refresh();
  assert.deepEqual([...again.now().unread], ["oldest"]);
  const other = open(ok(), { store: m.store, person: "another" });
  await other.controller.refresh();
  assert.deepEqual([...other.now().unread], ["newest", "oldest"]);
  await m.answers(
    ok(history([{ ...approved, updates: ["approved", "message"] }])),
  );
  assert.deepEqual([...m.now().unread], ["newest"]);
});

it("returns to the same filter and conversation, unless it is gone", async () => {
  const m = open(ok());
  await m.controller.refresh();
  m.controller.setFilter("unread");
  m.controller.select("oldest");
  const { place } = m.now();
  assert.deepEqual(place, { filter: "unread", selected: "oldest" });

  const back = open(ok(), { store: m.store, place });
  assert.deepEqual(back.now().place, place);
  await back.controller.refresh();
  assert.equal(back.now().selected?.id, "oldest");
  assert.deepEqual(back.ids(), ["newest", "oldest"]);

  await back.answers(ok(history([approved])));
  assert.equal(back.now().selected, null);
  assert.deepEqual(back.now().place, { filter: "unread", selected: null });
});

it("tells a failed read from an empty history", async () => {
  const failed = open({ kind: "failed", reason: "failed" });
  await failed.controller.refresh();
  assert.deepEqual(
    [failed.now().loaded, failed.now().failure, failed.ids()],
    [false, "failed", []],
  );
  await failed.answers(ok(history([])));
  assert.deepEqual(
    [failed.now().loaded, failed.now().failure, failed.ids()],
    [true, null, []],
  );
  await failed.answers(Promise.reject(new Error("broken read")));
  assert.deepEqual(
    [failed.now().failure, failed.now().refreshing],
    ["failed", false],
  );
});

it("withholds the linked status and reporting while access is unconfirmed", async () => {
  const m = open(ok());
  await m.controller.refresh();
  m.controller.select("newest");
  assert.equal(m.now().mayReport, true);
  await m.answers({ kind: "failed", reason: "no_connection" });
  assert.deepEqual(m.ids(), ["newest", "middle", "oldest"]);
  assert.equal(m.now().failure, "no_connection");
  assert.equal(m.now().mayReport, false);
  assert.deepEqual(m.now().selected?.decision, {
    state: "approved",
    decided_at: AT,
    work_order_status: null,
  });
  await m.answers(ok());
  assert.deepEqual(m.now().selected?.decision, approved.decision);
});

it("clears everything on lost access and reads no more", async () => {
  const m = open(ok());
  await m.controller.refresh();
  m.controller.select("newest");
  await m.answers({ kind: "lost", loss: "access" });
  const gone = m.now();
  assert.equal(gone.lost, "access");
  assert.deepEqual([gone.requests, gone.unread.size], [[], 0]);
  assert.deepEqual([gone.selected, gone.mayReport], [null, false]);
  assert.equal(gone.place.selected, null);
  await m.answers(ok());
  assert.deepEqual(m.ids(), []);
});

it("ignores an answer that arrives after a newer read or after closing", async () => {
  const m = open(ok());
  let release = (_: MyRequestsRead) => {};
  const slow = m.answers(
    new Promise<MyRequestsRead>((resolve) => {
      release = resolve;
    }),
  );
  await m.answers(ok(history([quiet])));
  release(ok());
  await slow;
  assert.deepEqual(m.ids(), ["middle"]);

  let heard = 0;
  m.controller.subscribe(() => heard++);
  m.controller.close();
  await m.controller.refresh();
  assert.equal(heard, 0);
  assert.deepEqual(m.ids(), []);
});

it("reads the site's own requests and places, and names each refusal", async () => {
  const paths: string[] = [];
  const api = (status: number, body: unknown) =>
    createMyRequestsApi(SITE, async (path) => {
      paths.push(String(path));
      return new Response(JSON.stringify(body), { status });
    });
  const { signal } = new AbortController();
  assert.deepEqual(await api(200, history()).read(signal), ok());
  assert.deepEqual(await api(200, { codes: [] }).labels(), {
    ok: true,
    value: [],
  });
  assert.deepEqual(paths, [
    `/api/sites/${SITE}/my-requests`,
    `/api/sites/${SITE}/my-requests/labels`,
  ]);
  for (const [status, error, loss] of [
    [404, "not_found", "access"],
    [403, "not_allowed", "access"],
    [403, "role_refused", "access"],
    [401, "signed_out", "session"],
    [401, "session_ended", "session"],
    [401, "guest_access_ended", "session"],
  ] as const)
    assert.deepEqual(await api(status, { error }).read(signal), {
      kind: "lost",
      loss,
    });
  assert.deepEqual(await api(500, null).read(signal), {
    kind: "failed",
    reason: "failed",
  });
  const otherSite = { ...history(), site_id: "another-site" };
  assert.deepEqual(await api(200, otherSite).read(signal), {
    kind: "failed",
    reason: "failed",
  });
  const offline = createMyRequestsApi(SITE, () =>
    Promise.reject(new TypeError("offline")),
  );
  assert.deepEqual(await offline.read(signal), {
    kind: "failed",
    reason: "no_connection",
  });
});
