import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import type { Fetch } from "../src/api-call.ts";
import {
  type AuditEntryView,
  auditKinds,
  createAuditApi,
} from "../src/audit-api.ts";
import { mount, type Props, unmountAll } from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// One record's Activity on answers a test chooses (#1701). Invented data.

const { AuditContext, useRecordActivity } = await import(
  "../src/audit/RecordActivity.tsx"
);

const page = globalThis as { document?: unknown; window?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  page.window ??= globalThis;
});
const realFetch = globalThis.fetch;
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
  (AuditContext as unknown as { _currentValue: unknown })._currentValue = null;
});
after(() => {
  delete page.document;
});

export const W1 = "00000000-0000-4000-8000-000000000001";
export const W2 = "00000000-0000-4000-8000-000000000002";
const COMMENT = "00000000-0000-4000-8000-0000000000c1";

export const entry = (id: string) =>
  ({
    id,
    table: "work_order",
    recordId: W1,
    code: "WO-0101",
    name: "Example job",
    kind: auditKinds[0],
    action: "Status changed",
    activityKind: "Status",
    source: "Person",
    actorId: "p-1",
    actorName: "Example Person",
    actorRole: null,
    actorEmail: null,
    madeAt: "2026-12-01T10:00:00.000Z",
    receivedAt: "2026-12-01T10:00:00.000Z",
    clockAhead: false,
    created: false,
    fields: [],
  }) as unknown as AuditEntryView;
export const audit = (ids: string[], nextCursor: string | null = null) => ({
  entries: ids.map(entry),
  total: ids.length,
  nextCursor,
  timeZone: "UTC",
  people: [],
  activityCounts: { Status: ids.length },
});
export const comments = (body: string) => ({
  comments: [
    {
      id: COMMENT,
      site_id: "s1",
      work_order_id: W1,
      asset_id: null,
      request_id: null,
      purchase_order_id: null,
      body,
      mentions: [],
      to_requester: false,
      created_by: "p-2",
      author_name: "Other Person",
      author_role: "Planner",
      made_at: "2026-12-01T11:00:00.000Z",
      reached_at: "2026-12-01T11:00:00.000Z",
    },
  ],
  versions: [],
  media: [],
  carried: [],
  viewer: {
    may_comment: true,
    may_message_requester: false,
    sees_history: true,
  },
  mentionable: [],
});
export const GONE = [404, { error: "not_found" }] as const;
export type Reply = readonly [number, unknown] | "no answer";
type Say = Reply | (() => Promise<Reply>);

/** What Hum says next to each read, and to a comment sent or a photo's part. */
export const hum: { audit: Say; comments: Say; post: Say; part: Say } = {
  audit: "no answer",
  comments: "no answer",
  post: "no answer",
  part: "no answer",
};
/** Every comment and photo part sent. */
export const sent: string[] = [];
export const LOADED_PAGE: Reply = [200, audit(["e1", "e2"])];
export const LOADED_COMMENTS: Reply = [200, comments("Bearing is noisy")];
beforeEach(() => {
  hum.audit = LOADED_PAGE;
  hum.comments = LOADED_COMMENTS;
  hum.post = LOADED_COMMENTS;
  hum.part = [200, {}];
  sent.length = 0;
});
/** Answers one read when the test lets it, in the order asked. */
export function held(read: keyof typeof hum) {
  const waiting: ((reply: Reply) => void)[] = [];
  hum[read] = () => new Promise((resolve) => waiting.push(resolve));
  return waiting;
}
const said = (say: Say) => (typeof say === "function" ? say() : say);
const answering = (
  say: (path: string, method: string) => Reply | Promise<Reply>,
): Fetch =>
  (async (input: unknown, init?: RequestInit) => {
    const reply = await say(String(input), init?.method ?? "GET");
    if (reply === "no answer") throw new TypeError("no connection");
    return Response.json(reply[1], { status: reply[0] });
  }) as Fetch;

let people = 0;
/** Someone new each time, unless told who: what Hum refused is kept by person. */
export function open(first: Props = {}, who = `org/p-1/s${++people}`) {
  globalThis.fetch = answering((path, method) => {
    if (method === "GET") return said(hum.comments);
    sent.push(`${method} ${path}`);
    return said(method === "PUT" ? hum.part : hum.post);
  }) as typeof fetch;
  const context = AuditContext as unknown as { _currentValue: unknown };
  const shell = {
    api: createAuditApi(answering(() => said(hum.audit))),
    session: withRole(sampleSession, "Manager"),
    siteId: "s1",
    timeZone: "UTC",
    onSignedOut() {},
  };
  let shown: ReturnType<typeof useRecordActivity> = null;
  /** What each render since the last `since()` would have shown. */
  const renders: ReturnType<typeof sees>[] = [];
  let props: Props = {
    table: "work_order",
    id: W1,
    online: true,
    scope: who,
    ...first,
  };
  const drawn = mount(({ table, id, online, scope }) => {
    context._currentValue = { ...shell, scope, online };
    shown = useRecordActivity(table, id, "Example job");
    renders.push(sees());
    return null;
  }, props);
  const turn = async (next: Props = {}) => {
    props = { ...props, ...next };
    // Drawn again each time: what Hum said is kept outside React's own state.
    for (let i = 0; i < 4; i++) {
      drawn.update(props);
      drawn.tree();
      await settle();
    }
    drawn.update(props);
    drawn.tree();
  };
  const now = () => shown ?? assert.fail("no Activity");
  const sees = () => ({
    entries: now().state.entries.map((e) => e.id),
    comments: now().thread?.comments.map((c) => c.body) ?? null,
    total: now().total,
    gone: Boolean((now() as { gone?: unknown }).gone),
  });
  return { turn, now, sees, who, since: () => renders.splice(0) };
}
export const LOADED = {
  entries: ["e1", "e2"],
  comments: ["Bearing is noisy"],
  total: 3,
  gone: false,
};
export const CLEARED = { entries: [], comments: [], total: null, gone: true };
