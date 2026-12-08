import type { CategoryCorrection } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { type TimeEntry, timeEntries } from "./time-entries.ts";

// Time worked's own read and its one write (#416 rule 8), apart from the
// cost readout. Nothing is stored: the labour answer is projected to hours
// and categories at once, and the write is online only, never queued.

export type TimeRefusal =
  | "signed_out"
  | "session_ended"
  | "not_found"
  | "role_refused"
  | "bad_request"
  | "invalid"
  | "time_category_changed"
  | "time_category_unchanged"
  | "time_category_not_correctable"
  | "time_category_role_refused"
  | "work_order_time_category_invalid";

const REFUSALS: readonly TimeRefusal[] = [
  "signed_out",
  "session_ended",
  "not_found",
  "role_refused",
  "bad_request",
  "invalid",
  "time_category_changed",
  "time_category_unchanged",
  "time_category_not_correctable",
  "time_category_role_refused",
  "work_order_time_category_invalid",
];

const refusalOf = (body: unknown): TimeRefusal | null => {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  return REFUSALS.find((r) => r === body.error) ?? null;
};

export type TimeRead =
  | { status: "ready"; entries: TimeEntry[] }
  | { status: "failed"; problem: "offline" | "denied" | "invalid" };

export type TimeCorrectionResult =
  | { kind: "saved" }
  | { kind: "offline" }
  | { kind: "refused"; problem: TimeRefusal };

export function timeApi(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, refusalOf, options);
  return {
    /** The work order's existing labour read, the reader's own access. */
    async read(workOrderId: string): Promise<TimeRead> {
      const answer = await call(
        `/api/work-orders/${encodeURIComponent(workOrderId)}/labour`,
        { method: "GET", secret: true, token },
        timeEntries,
      );
      if (answer.kind === "unreachable")
        return { status: "failed", problem: "offline" };
      if (answer.kind === "refused")
        return { status: "failed", problem: "denied" };
      return answer.value
        ? { status: "ready", entries: answer.value }
        : { status: "failed", problem: "invalid" };
    },

    /**
     * The server re-checks role, Close and that `replaces` is still the
     * entry's current cost row. Its answer carries labour as this reader may
     * see it, but only success is read: Time re-reads after.
     */
    async correct(
      timeId: string,
      body: CategoryCorrection,
    ): Promise<TimeCorrectionResult> {
      const answer = await call(
        `/api/work-order-time/${encodeURIComponent(timeId)}/category`,
        { method: "POST", secret: true, token, body },
        () => true,
      );
      if (answer.kind === "unreachable") return { kind: "offline" };
      if (answer.kind === "refused")
        return { kind: "refused", problem: answer.error };
      return { kind: "saved" };
    },
  };
}

export type TimeApi = ReturnType<typeof timeApi>;
