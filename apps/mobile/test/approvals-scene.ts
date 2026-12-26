import assert from "node:assert/strict";
import {
  type ApprovalBrief,
  type ApprovalDecision,
  type ApprovalEvidence,
  type ApprovalItem,
  type ApprovalQueue,
  type EvidenceCost,
  parseApprovalItem,
  parseApprovalQueue,
  type SimilarWork,
} from "@hum/session";
import { approvalApi } from "../src/approvals/api.ts";
import * as approvalWords from "../src/approvals/copy.ts";
import {
  type ApprovalState,
  approvalStore,
  canAnswer,
} from "../src/approvals/store.ts";
import { fixText } from "../src/work-orders/similar-fixes.ts";
import { stage } from "./draw-part.ts";
import { NOW, ZONE } from "./inbox-1352.ts";
import { slot } from "./inbox-screen.ts";
import { device } from "./phone-screen.ts";
import { files, stands } from "./proposals-1352.ts";

// An approver's phone: invented approvals, and a Hum that answers for them.

export const at = new Date(NOW - 3600000).toISOString();
export const backup = { id: "b", name: "Sky Reed" };
export const rule = { id: "rule", name: "Large repairs" };
export const role = { kind: "role" as const, role: "Supervisor" as const };
export function item(
  id = "a",
  over: Record<string, unknown> = {},
): ApprovalItem {
  return parseApprovalItem({
    approval_id: id,
    work_order: { id: `job-${id}`, title: `Repair pump ${id}`, code: "WO-30" },
    asset: { id: "pump", code: "P-1", name: "Cooling pump" },
    location: { id: "west", name: "West room" },
    asked_at: at,
    asked_by: { kind: "person", id: "p", name: "Rio Bell" },
    estimated_cost: 0,
    currency: "USD",
    started: null,
    emergency: false,
    ...asks(role, true, true),
    waits_for_me: true,
    version: 7,
    facts_version: `facts-${id}`,
    matched: null,
    readiness: [],
    state: "waiting",
    facts: {
      description: "The seal drips.",
      work_type: "corrective",
      priority: 2,
      urgency: "normal",
      finish_by: at,
      labour_hours: {
        estimated_hours: 2,
        planned_headcount: 1,
        labour_hours_override: null,
      },
      estimated_cost: 0,
      reserved_parts: { lines: [], amount: null, unpriced: 0 },
    },
    rule,
    you: {
      may_decide: true,
      as: "approver",
      own_request: false,
      barred_own_request: false,
    },
    reassign: null,
    decided: null,
    ended: null,
    history: [],
    ...over,
  });
}
type Approver = typeof role | { kind: "person"; id: string; name: string };
/** `asked`, and the `waits_for` and `backup` the server sends with it. */
export function asks(approver: Approver, able: boolean, backupAble: boolean) {
  return {
    asked: {
      approver: { ...approver, can_decide: able },
      backup: { ...backup, can_decide: backupAble },
    },
    waits_for: able
      ? approver
      : backupAble
        ? { kind: "person", ...backup }
        : { kind: "nobody" },
    backup: able && backupAble ? backup : null,
  };
}
export const decided: ApprovalDecision = {
  approval_id: "a",
  work_order_id: "job-a",
  decision: "rejected",
  reason: "Check seal size",
  by: backup,
  decided_as: "backup",
  at,
  rule,
  estimated_cost: 0,
  own_request: false,
  started_before: false,
};
export const queue: ApprovalQueue = parseApprovalQueue({
  scope: "me",
  available: true,
  may_see_everyone: false,
  count: 2,
  oldest_asked_at: at,
  items: ["a", "b"].map((id) => item(id)),
});
/** An earlier work order, priced as someone who may see labour cost reads it. */
export const work = (
  n: number,
  cost: Partial<EvidenceCost> = {},
  over: Partial<SimilarWork> = {},
): SimilarWork => {
  const id = `00000000-0000-4000-8000-00000000000${n}`;
  const code = `WO-${n}`;
  return {
    id,
    code,
    problem: `Seal leak ${n}`,
    cause: "Worn seal",
    remedy: "Seal replaced",
    parts: [{ name: "Shaft seal", quantity: 1 }],
    worked_ms: 200 * 60_000,
    completed_at: "2026-08-12T15:00:00.000Z",
    other_asset: null,
    cost: {
      currency: "USD",
      total: "412.00",
      excludes_labour: false,
      labour: "226.00",
      parts: "186.00",
      services: null,
      other: null,
      unpriced: [],
      ...cost,
    },
    source: { kind: "work_order", id, code },
    ...over,
  };
};
/**
 * The amounts with labour in them, as Hum sends or says them. Never bare
 * digits: `fetched_at` is in the same text, and `12:30:32.226Z` isn't a price.
 */
export const priced = /["$](412|226)\b/;
/** The same work for someone who may not. */
export const unlaboured = (n: number): SimilarWork => {
  const { labour: _, ...cost } = work(n).cost;
  return {
    ...work(n),
    cost: { ...cost, total: "186.00", excludes_labour: true },
  };
};
export const evidence = (
  id: string,
  over: Partial<ApprovalEvidence> = {},
): ApprovalEvidence => ({
  approval_id: id,
  facts_version: `facts-${id}`,
  similar: [],
  ai_on: true,
  ...over,
});
export const off: ApprovalBrief = { ai_on: false, ready: false, brief: null };
export const PM = "00000000-0000-4000-8000-0000000000aa";
export const brief = (
  id: string,
  facts_version = `facts-${id}`,
): ApprovalBrief => ({
  ai_on: true,
  ready: true,
  brief: {
    facts_version,
    written_at: at,
    lines: [
      {
        part: "what",
        fact: "work_type",
        text: "The work type is Corrective.",
        sources: [{ kind: "work_order", id: `job-${id}`, code: "WO-30" }],
      },
      {
        part: "why",
        fact: "from_pm",
        text: "It came from a PM.",
        sources: [
          { kind: "approval", id, code: null },
          { kind: "request", id: "request", code: null },
          { kind: "pm", id: PM, code: "PM-7" },
        ],
      },
      {
        part: "similar",
        fact: "similar_cost",
        text: "The similar work order cost $412.",
        sources: [work(1).source],
      },
    ],
  },
});
export const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
export function setup(admin = false, refresh?: () => void) {
  const calls: { path: string; body: unknown }[] = [];
  const server = {
    get: (id: string): unknown => item(id),
    post: async () => Response.json({ decided }),
    list: (): unknown => ({ ...queue, may_see_everyone: admin }),
    refuse: false,
    /** Beside the item as it is now, with its AI off. */
    evidence: (id: string): unknown => {
      const now = server.get(id);
      return now instanceof Response
        ? now
        : evidence(id, {
            facts_version: (now as ApprovalItem).facts_version,
            ai_on: false,
          });
    },
    brief: (_id: string, _facts: string): unknown => off,
  };
  /** The evidence and brief requests, which `calls` leaves out. */
  const asked: string[] = [];
  const api = approvalApi("https://plant.invalid", "key", {
    fetch: async (url, init) => {
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer key",
      );
      const path = url.slice("https://plant.invalid".length);
      const [, id = "", beside] =
        /approvals\/(\w+)\/(evidence|brief)$/.exec(path) ?? [];
      if (beside) {
        asked.push(`${init.method} ${beside} ${id}`);
        const answer = await (beside === "evidence"
          ? server.evidence(id)
          : server.brief(id, JSON.parse(String(init.body)).facts_version));
        return answer instanceof Response ? answer : Response.json(answer);
      }
      calls.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      if (init.method === "POST") return server.post();
      if (path.includes("?"))
        return server.refuse
          ? Response.json({ error: "role_refused" }, { status: 403 })
          : Response.json(server.list());
      const result = server.get(path.split("/").at(-1) ?? "");
      return result instanceof Response ? result : Response.json(result);
    },
  });
  const store = approvalStore(api, "site", "me", refresh);
  store.setRoles([admin ? "Admin" : "Supervisor"]);
  const close = store.activate();
  store.connect(true);
  return { store, close, calls, asked, server, api };
}
export const later = () => Promise.withResolvers<unknown>();
export const settle = async () => {
  for (let i = 0; i < 6; i += 1) await tick();
};
/** An approver whose Hum has one similar work order and AI on. */
export function phone(admin = false) {
  const scene = setup(admin);
  scene.server.evidence = (id) => evidence(id, { similar: [work(1)] });
  scene.server.brief = (id, facts) => brief(id, facts);
  return scene;
}
export const listed = (state: ApprovalState) => {
  const similar = state.evidence?.similar;
  return typeof similar === "object" ? similar.map((w) => w.code) : similar;
};
export const lines = (state: ApprovalState) => {
  const shown = state.evidence?.brief;
  return shown && shown !== "awaited" ? shown.lines.length : (shown ?? null);
};
export function screen(
  store: ReturnType<typeof approvalStore>,
  platform: "ios" | "android" = "ios",
  copied: string[] = [],
  done: string[] = [],
  over: Record<string, unknown> = {},
  fontScale = 2,
) {
  const titles: string[] = [];
  const draw = stage("approvals/ApprovalScreen.tsx", "ApprovalScreen", {
    platform,
    fontScale,
    more: files,
    extra: {
      ...stands,
      ...approvalWords,
      fixText,
      LargeTitle: ({ text }: { text: string }) => {
        titles.push(text);
        return null;
      },
      FlatList: device.FlatList,
      useTapGuard: () => false,
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
      canAnswer,
      Clipboard: { setString: (text: string) => copied.push(text) },
      PinnedActionBar: slot(),
    },
  });
  return () => {
    titles.length = 0;
    const view = draw({
      phone: { store, queue: store.state().queue },
      id: store.state().id,
      zone: ZONE,
      onOpen: () => {},
      onChanged: () => {},
      leave: (move: () => void) => move(),
      siteName: "Maple Works",
      onDone: (message: string) => done.push(message),
      onOrder: () => {},
      ...over,
    });
    if (!store.state().id)
      assert.deepEqual(titles, platform === "ios" ? ["Approvals"] : []);
    return view;
  };
}
