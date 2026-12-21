import {
  type CategoryCorrection,
  createCostClient,
  type TimeCategoryRefusal,
} from "@hum/session";
import type { ApiOptions } from "../auth/api.ts";
import { costProblem, costTransport } from "./api.ts";
import { type TimeEntry, timeEntries } from "./time-entries.ts";

// Time worked's own read and its one write (#416 rule 8), apart from the
// cost readout, through `@hum/session`'s cost client. Nothing is stored: the
// labour answer is projected to hours and categories at once, and the write
// is online only, never queued.

export type TimeRefusal = TimeCategoryRefusal;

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
  const client = createCostClient(costTransport(server, token, options));
  return {
    /** The work order's existing labour read, the reader's own access. */
    async read(workOrderId: string): Promise<TimeRead> {
      const read = await client.loadWorkOrderLabour(workOrderId);
      return read.ok
        ? { status: "ready", entries: timeEntries(read.value) }
        : { status: "failed", problem: costProblem(read.error) };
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
      const answer = await client.correctTimeCategory(timeId, body);
      if (answer.ok) return { kind: "saved" };
      const { error } = answer.error;
      return error === "no_connection" || error === "server_error"
        ? { kind: "offline" }
        : { kind: "refused", problem: error };
    },
  };
}

export type TimeApi = ReturnType<typeof timeApi>;
