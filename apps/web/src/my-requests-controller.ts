import {
  filterRequests,
  type MyRequest,
  type MyRequests,
  type RequestFilter,
  type RequestReadMarks,
} from "@hum/session";

export type MyRequestsLoss = "session" | "access";
export type MyRequestsFailure = "no_connection" | "failed";

export type MyRequestsRead =
  | { kind: "ok"; value: MyRequests }
  | { kind: "lost"; loss: MyRequestsLoss }
  | { kind: "failed"; reason: MyRequestsFailure };

/** Where the person was, to come back to. */
export interface MyRequestsPlace {
  filter: RequestFilter;
  selected: string | null;
}

export interface MyRequestsState {
  /** The session or the Requester role ended: nothing is kept. */
  lost: MyRequestsLoss | null;
  /** False until a read succeeds, so a failure never looks like an empty history. */
  loaded: boolean;
  /** Why the last read failed; the requests are then an earlier answer. */
  failure: MyRequestsFailure | null;
  refreshing: boolean;
  mayReport: boolean;
  /** What the filter shows, newest first. */
  requests: readonly MyRequest[];
  /** Every request with an unseen update, whatever the filter. */
  unread: ReadonlySet<string>;
  selected: MyRequest | null;
  place: MyRequestsPlace;
}

/** An earlier answer keeps the decision but not the work order's status, which access may no longer allow. */
function withoutLinkedStatus(request: MyRequest): MyRequest {
  const { decision } = request;
  return "work_order_status" in decision
    ? { ...request, decision: { ...decision, work_order_status: null } }
    : request;
}

/** One person's own requests at one site. Another site or person needs a new controller. */
export function createMyRequests({
  read,
  marks,
  place = { filter: "all", selected: null },
}: {
  read: (signal: AbortSignal) => Promise<MyRequestsRead>;
  marks: RequestReadMarks;
  place?: MyRequestsPlace;
}) {
  let { filter, selected } = place;
  let value: MyRequests | null = null;
  let failure: MyRequestsFailure | null = null;
  let lost: MyRequestsLoss | null = null;
  let inFlight: AbortController | null = null;
  let closed = false;
  const listeners = new Set<() => void>();
  let state = snapshot();

  function snapshot(): MyRequestsState {
    const fresh = value !== null && failure === null;
    const all = value?.requests ?? [];
    const shown = fresh ? all : all.map(withoutLinkedStatus);
    const unread = new Set(
      all.filter((r) => marks.unread(r.id, r.updates)).map((r) => r.id),
    );
    return {
      lost,
      loaded: value !== null,
      failure,
      refreshing: inFlight !== null,
      mayReport: fresh && value?.may_report === true,
      requests: filterRequests(shown, filter, unread, selected),
      unread,
      selected: shown.find((r) => r.id === selected) ?? null,
      place: { filter, selected },
    };
  }

  function changed() {
    state = snapshot();
    for (const listener of listeners) listener();
  }

  function clear() {
    inFlight?.abort();
    inFlight = null;
    value = null;
    failure = null;
    selected = null;
  }

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Reads again, checking access again. The newest read wins. */
    async refresh(): Promise<void> {
      if (closed || lost) return;
      inFlight?.abort();
      const request = new AbortController();
      inFlight = request;
      changed();
      const answer = await read(request.signal).catch(
        (): MyRequestsRead => ({ kind: "failed", reason: "failed" }),
      );
      if (inFlight !== request) return;
      inFlight = null;
      if (answer.kind === "lost") {
        clear();
        lost = answer.loss;
      } else if (answer.kind === "failed") {
        failure = answer.reason;
      } else {
        value = answer.value;
        failure = null;
        if (!value.requests.some((r) => r.id === selected)) selected = null;
      }
      changed();
    },
    setFilter(next: RequestFilter): void {
      filter = next;
      changed();
    },
    /** Opens one of the person's requests and marks its updates seen; false when it isn't theirs. */
    select(id: string | null): boolean {
      const request = value?.requests.find((r) => r.id === id);
      if (id !== null && !request) return false;
      selected = id;
      if (request) marks.markRead(request.id, request.updates);
      changed();
      return true;
    },
    close(): void {
      closed = true;
      listeners.clear();
      clear();
      state = snapshot();
    },
  };
}
