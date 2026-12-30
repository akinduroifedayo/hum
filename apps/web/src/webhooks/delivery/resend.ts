import type { WebhookLogDetail, WebhookResent } from "@hum/session";
import type {
  WebhookLogApi,
  WebhookLogError,
  WebhookLogFailure,
} from "./api.ts";

/**
 * Sending deliveries again by hand. A lost reply says nothing about what was
 * sent, so the request keeps one intent until Hum settles it, across a closed
 * page and a reload, and no other send starts before then. The server answers
 * a repeated intent with the first outcome and sends nothing twice.
 */

/** The most one request takes. */
export const MAX_RESEND = 100;
const READS_AT_ONCE = 6;

export type ResendJournal = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type Refusal = WebhookLogError["error"];

export type ResendState =
  | { kind: "idle" }
  | { kind: "sending"; ids: readonly string[] }
  | {
      kind: "unknown";
      ids: readonly string[];
      /** `unfinished`: Hum has the request, but has no outcome for it. */
      why: "no_reply" | "unfinished";
    }
  | { kind: "refused"; ids: readonly string[]; error: Refusal }
  | {
      kind: "done";
      ids: readonly string[];
      answer: WebhookResent;
      /** Read back after the send. One that couldn't be read is missing. */
      details: readonly WebhookLogDetail[];
    };

interface Pending {
  intent: string;
  ids: string[];
}

/**
 * Hum checked these in the step that would have kept the intent, so it kept
 * nothing. A `not_found` counts only once `send` knows it's about a delivery.
 */
const SETTLES: readonly Refusal[] = [
  "bad_request",
  "not_found",
  "webhook_off",
  "workspace_read_only",
];
/** Refused before Hum looked the intent up: true of this request, not of an earlier one. */
const NOT_LOOKED_UP: readonly Refusal[] = [
  "delivery_unavailable",
  "signed_out",
  "session_ended",
  "forbidden",
];

export function createWebhookResend({
  api,
  siteId,
  personId,
  journal,
  onRefused = () => {},
  newId = () => crypto.randomUUID(),
}: {
  api: Pick<WebhookLogApi, "resend" | "detail" | "webhooks">;
  siteId: string;
  personId: string;
  journal: ResendJournal | undefined;
  onRefused?: (error: WebhookLogFailure, atSite?: boolean) => void;
  newId?: () => string;
}) {
  const key = `hum.webhook_resend:${personId}:${siteId}`;
  let pending = read();
  let state: ResendState = pending
    ? { kind: "unknown", ids: pending.ids, why: "no_reply" }
    : { kind: "idle" };
  const listeners = new Set<() => void>();

  function read(): Pending | null {
    try {
      const kept: unknown = JSON.parse(journal?.getItem(key) ?? "null");
      if (typeof kept !== "object" || kept === null) return null;
      const { intent, ids } = kept as Partial<Pending>;
      return typeof intent === "string" &&
        Array.isArray(ids) &&
        ids.length > 0 &&
        ids.every((id) => typeof id === "string")
        ? { intent, ids }
        : null;
    } catch {
      return null;
    }
  }

  function keep(next: Pending | null) {
    const previous = pending;
    pending = next;
    try {
      if (next) journal?.setItem(key, JSON.stringify(next));
      // A reopened log may have settled this intent and started another.
      else if (previous && read()?.intent === previous.intent)
        journal?.removeItem(key);
    } catch {
      // Without storage the intent still holds while this page is open.
    }
  }

  function show(next: ResendState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function readBack(ids: readonly string[]) {
    const found = new Map<string, WebhookLogDetail>();
    const left = [...ids];
    const reader = async () => {
      for (let id = left.shift(); id !== undefined; id = left.shift()) {
        const result = await api.detail(siteId, id);
        if (result.ok) found.set(id, result.value);
      }
    };
    await Promise.all(Array.from({ length: READS_AT_ONCE }, reader));
    return ids.flatMap((id) => found.get(id) ?? []);
  }

  async function send(request: Pending, first: boolean) {
    const { ids } = request;
    show({ kind: "sending", ids });
    const result = await api.resend(siteId, request);
    if (result.ok) {
      keep(null);
      const details = await readBack(result.value.sent);
      show({ kind: "done", ids, answer: result.value, details });
      return;
    }
    const { error } = result.error;
    if (error === "not_found") {
      // Hum also says this of a site the person can't see any more, which it
      // checks again after sending.
      const site = await api.webhooks(siteId);
      if (!site.ok) {
        show({ kind: "unknown", ids, why: "no_reply" });
        onRefused(site.error, true);
        return;
      }
    }
    if (error === "no_connection" || error === "server_error")
      show({ kind: "unknown", ids, why: "no_reply" });
    else if (error === "intent_conflict")
      show({ kind: "unknown", ids, why: "unfinished" });
    else if (
      SETTLES.includes(error) ||
      (first && NOT_LOOKED_UP.includes(error))
    ) {
      keep(null);
      show({ kind: "refused", ids, error });
    } else show({ kind: "unknown", ids, why: "no_reply" });
    onRefused(result.error);
  }

  return {
    current: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Does nothing while another send is on its way or not settled. */
    start(ids: readonly string[]) {
      if (pending || ids.length === 0 || ids.length > MAX_RESEND) return;
      keep({ intent: newId(), ids: [...ids] });
      if (pending) void send(pending, true);
    },
    /** Asks about the same request, under the same intent. */
    again() {
      if (pending && state.kind === "unknown") void send(pending, false);
    },
    /** Clears the notice of a settled send, on `Refresh` or another filter. Never lets go of an unsettled one. */
    dismiss() {
      if (state.kind === "done" || state.kind === "refused")
        show({ kind: "idle" });
    },
    /** The Admin looked at an unfinished send's tries themselves. */
    release() {
      if (state.kind !== "unknown" || state.why !== "unfinished") return;
      keep(null);
      show({ kind: "idle" });
    },
  };
}
