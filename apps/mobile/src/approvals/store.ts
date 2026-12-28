import {
  type ApprovalDecision,
  type ApprovalFactChange,
  type ApprovalItem,
  type ApprovalQueue,
  can,
  moveReasonProblem,
  type Role,
} from "@hum/session";
import type { ApprovalApi } from "./api.ts";

export type Action =
  | { kind: "approve" }
  | { kind: "reject"; reason: string }
  | { kind: "reassign"; person: string };
export interface ApprovalState {
  queue: ApprovalQueue | null;
  scope: ApprovalQueue["scope"];
  id: string | null;
  item: ApprovalItem | null;
  online: boolean;
  checking: boolean;
  pending: Action["kind"] | null;
  denied: boolean;
  failed: boolean;
  uncertain: boolean;
  changed: boolean;
  changes: ApprovalFactChange[];
  reason: string;
}
const initial: ApprovalState = {
  queue: null,
  scope: "me",
  id: null,
  item: null,
  online: false,
  checking: false,
  pending: null,
  denied: false,
  failed: false,
  uncertain: false,
  changed: false,
  changes: [],
  reason: "",
};
export function canAnswer(item: ApprovalItem) {
  return (
    item.state === "waiting" &&
    item.waits_for_me &&
    item.you.may_decide &&
    !item.you.barred_own_request
  );
}

export function approvalStore(
  api: ApprovalApi,
  site: string,
  personId: string,
  refreshOrders: () => void = () => {},
) {
  let roles: string | null = null;
  let admin = false;
  let enabled = false;
  function setRoles(held: readonly Role[]) {
    const key = [...held].sort().join();
    if (key === roles) return;
    admin = held.some((r) => can(r, "setUpApprovalRules"));
    enabled = held.some((r) => can(r, "decideWorkOrderApproval"));
    // A role change invalidates all server reads. Only this person's own words survive.
    if (roles !== null) deny();
    roles = key;
  }
  let state = initial;
  const listeners = new Set<() => void>();
  const cache = new Map<string, ApprovalItem>();
  // A read or a write may finish after another item opens, signal drops or the session ends.
  let active = false,
    // The person asked for this item and Hum hasn't answered yet. Later reads
    // of it are the phone's own.
    asked = false,
    queueRead = 0,
    itemRead = 0;
  function set(patch: Partial<ApprovalState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }
  function deny() {
    ++queueRead;
    ++itemRead;
    cache.clear();
    set({
      ...initial,
      online: state.online,
      id: state.id,
      reason: state.reason,
      denied: true,
      failed: true,
    });
  }
  function refusedCursors(sites: readonly string[]) {
    if (!active || !sites.includes(site)) return;
    ++queueRead;
    ++itemRead;
    cache.clear();
    set({
      ...initial,
      id: state.id,
      reason: state.reason,
      online: state.online,
    });
    void queue();
    void load();
  }
  function connect(online: boolean) {
    if (state.online === online) return;
    ++queueRead;
    ++itemRead;
    set({
      online,
      ...(!online &&
        state.item && { item: { ...state.item, history: [], reassign: null } }),
      checking: online && !!state.item,
      pending: null,
      uncertain: state.uncertain || state.pending !== null,
      failed: state.denied,
    });
  }
  async function queue(scope = state.scope) {
    if (
      !active ||
      !enabled ||
      !state.online ||
      state.pending ||
      (scope === "everyone" && !admin)
    )
      return;
    const read = ++queueRead;
    if (scope !== state.scope) set({ scope, queue: null, failed: false });
    const result = await api.queue(site, scope);
    if (read !== queueRead) return;
    if (result.kind === "unreachable") {
      if (!state.id) set({ failed: true });
      return;
    }
    if (
      result.kind === "refused" ||
      result.value.scope !== scope ||
      admin !== result.value.may_see_everyone
    ) {
      if (!state.denied) refreshOrders();
      deny();
      return;
    }
    const rows = result.value;
    if (!rows.available) {
      if (state.queue) refreshOrders();
      ++itemRead;
      cache.clear();
      set({
        queue: null,
        changes: [],
        item: state.item?.state === "waiting" ? null : state.item,
        failed: !state.item || state.item.state === "waiting",
        denied: !state.item || state.item.state === "waiting",
      });
      // An ended approval can still be read after the last rule is switched off.
      if (state.id && !state.item) void load();
      return;
    }
    const previous = state.queue;
    if (previous && previous.scope === rows.scope) {
      const byOrder = new Map(
        rows.items.map((row) => [row.work_order.id, row]),
      );
      if (
        previous.items.length !== rows.items.length ||
        previous.items.some((row) => {
          const current = byOrder.get(row.work_order.id);
          return (
            !current ||
            current.approval_id !== row.approval_id ||
            current.waits_for_me !== row.waits_for_me
          );
        })
      )
        refreshOrders();
    }
    const ids = new Set(rows.items.map((row) => row.approval_id));
    for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    const missing =
      state.item?.state === "waiting" &&
      !ids.has(state.item.approval_id) &&
      !state.uncertain;
    set({
      queue: rows,
      ...(!state.id && { failed: false, denied: false }),
    });
    if (missing) void load();
  }
  async function load(check = false) {
    const { id, item } = state;
    if (
      !active ||
      !enabled ||
      !state.online ||
      !id ||
      state.pending ||
      (state.uncertain && !check)
    )
      return;
    if (check) asked = true;
    const read = ++itemRead;
    const result = await api.item(id, !asked);
    if (read !== itemRead) return;
    if (result.kind === "unreachable") {
      if (!state.item || state.checking) set({ failed: true });
      return;
    }
    if (result.kind === "refused" || result.value.approval_id !== id) {
      if (!state.denied) refreshOrders();
      deny();
      return;
    }
    const row = state.queue?.items.find((row) => row.approval_id === id);
    if (row && row.work_order.id !== result.value.work_order.id) {
      deny();
      return;
    }
    asked = false;
    const next = {
      ...result.value,
      history: [],
      reassign: admin ? result.value.reassign : null,
    };
    const changed =
      !!item &&
      (item.facts_version !== next.facts_version ||
        item.version !== next.version ||
        item.started !== next.started ||
        canAnswer(item) !== canAnswer(next));
    if (changed || (next.state !== "waiting" && next.state !== item?.state))
      refreshOrders();
    if (next.state === "waiting") cache.set(id, { ...next, reassign: null });
    else cache.delete(id);
    set({
      item: next,
      reason: remainingDraft(next.decided),
      denied: false,
      checking: false,
      failed: false,
      uncertain: false,
      changed: state.changed || changed,
    });
  }
  function open(id: string | null) {
    if (!active || (!enabled && id)) return;
    asked = id !== null;
    ++itemRead;
    set({
      id,
      denied: false,
      checking: false,
      item: id && !state.online ? (cache.get(id) ?? null) : null,
      reason: "",
      pending: null,
      failed: false,
      uncertain: false,
      changed: false,
      changes: [],
    });
    if (id) void load();
  }
  function remainingDraft(decision: ApprovalDecision | null) {
    return decision?.by.id === personId &&
      decision.reason === state.reason.trim()
      ? ""
      : state.reason;
  }
  function record(item: ApprovalItem, decision: ApprovalDecision) {
    cache.delete(item.approval_id);
    const queue = state.queue;
    const row = queue?.items.find((r) => r.approval_id === item.approval_id);
    set({
      reason: remainingDraft(decision),
      queue:
        queue && row
          ? {
              ...queue,
              items: queue.items.filter((r) => r !== row),
              count: Math.max(
                0,
                queue.count -
                  Number(row.waits_for_me || row.waits_for.kind === "nobody"),
              ),
            }
          : queue,
      item: {
        ...item,
        state: decision.decision,
        decided: decision,
        waits_for_me: false,
        reassign: null,
        waits_for: null,
        backup: null,
      },
      pending: null,
    });
  }
  async function send(item: ApprovalItem, action: Action) {
    if (
      !active ||
      !enabled ||
      !state.online ||
      state.pending ||
      state.checking ||
      state.failed ||
      state.uncertain ||
      state.item !== item ||
      item.state !== "waiting"
    )
      return false;
    if (action.kind === "reassign") {
      if (!admin || !item.reassign?.people.some((p) => p.id === action.person))
        return false;
    } else if (
      !canAnswer(item) ||
      (action.kind === "reject" && moveReasonProblem(action.reason))
    )
      return false;
    const read = ++itemRead;
    ++queueRead;
    set({ pending: action.kind });
    const id = item.approval_id;
    const result =
      action.kind === "reassign"
        ? await api.reassign(id, {
            version: item.version,
            approver_person_id: action.person,
          })
        : await api.decide(
            id,
            action.kind === "approve"
              ? { facts_version: item.facts_version, decision: "approved" }
              : {
                  facts_version: item.facts_version,
                  decision: "rejected",
                  reason: action.reason.trim(),
                },
          );
    if (active && state.online) refreshOrders();
    if (read !== itemRead) {
      if (active && state.id !== id) void queue();
      return false;
    }
    if (
      result.kind === "unreachable" ||
      (result.kind === "ok" &&
        (result.value.approval_id !== id ||
          result.value.work_order_id !== item.work_order.id))
    ) {
      set({ pending: null, uncertain: true });
      return false;
    }
    if (result.kind === "refused") {
      const error = result.error;
      if (error.kind === "denied") {
        deny();
        return false;
      }
      if (
        error.kind === "decided" &&
        error.decision.approval_id === id &&
        error.decision.work_order_id === item.work_order.id
      )
        record(item, error.decision);
      else {
        cache.delete(id);
        set({
          pending: null,
          item: null,
          changed: true,
          changes: error.kind === "changed" ? error.changes : [],
        });
        void load();
      }
      void queue();
      return false;
    }
    if ("decision" in result.value) {
      record(item, result.value);
      set({ reason: "" });
    } else {
      cache.delete(id);
      set({ pending: null, item: null });
    }
    void queue();
    return true;
  }
  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    activate() {
      active = true;
      return () => {
        active = false;
        ++queueRead;
        ++itemRead;
        cache.clear();
        state = initial;
      };
    },
    personId,
    review(orderId: string, id: string): "review" | "reassign" | null {
      if (!active || !enabled || !state.queue?.available) return null;
      const row = state.queue.items.find(
        (row) => row.work_order.id === orderId,
      );
      if (row && row.approval_id !== id) return null;
      if (row?.waits_for_me) return "review";
      return admin &&
        state.queue.may_see_everyone &&
        (row || state.scope === "me")
        ? "reassign"
        : null;
    },
    refusedCursors,
    setRoles,
    connect,
    open,
    load,
    queue,
    send,
    draft(id: string, reason: string) {
      if (state.id === id && !state.pending) set({ reason });
    },
  };
}
