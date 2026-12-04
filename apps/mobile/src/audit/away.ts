import type { AuditApi } from "./api.ts";
import type { AuditExport } from "./types.ts";

/** How often a preparing export asks Hum where it stands, on the trail or away from it. */
export const JOB_POLL_MS = 5_000;

/** A background export the person left the Audit trail on, and the site it was started at. */
export interface AwayExport {
  job: AuditExport;
  siteId: string;
}

/** What the person is told wherever they are in Hum (DESIGN.md #56, `56-23` C and D). */
export interface AwayNotice {
  kind: "ready" | "failed";
  job: AuditExport;
  siteId: string;
}

/**
 * Follows an export after the person leaves the Audit trail (#74). It asks
 * at the trail's cadence until the same job is ready or couldn't be
 * prepared, then tells `notice` once. Another job, an expired one, or a
 * refusal ends the watch quietly; a signed-out session goes to `lost`.
 * Returns the stop function.
 */
export function watchAwayExport(
  api: Pick<AuditApi, "latestExport">,
  away: AwayExport,
  on: {
    notice: (notice: AwayNotice) => void;
    lost: (error: "signed_out" | "session_ended") => void;
    done: () => void;
  },
  every = JOB_POLL_MS,
): () => void {
  let stopped = false;
  let asking = false;
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  const timer = setInterval(() => {
    if (asking) return;
    asking = true;
    void api.latestExport().then((answer) => {
      asking = false;
      if (stopped || answer.kind === "unreachable") return;
      if (answer.kind === "refused") {
        stop();
        const { error } = answer.error;
        if (error === "signed_out" || error === "session_ended") on.lost(error);
        else on.done();
        return;
      }
      const job = answer.value;
      if (job?.id === away.job.id && job.state === "preparing") return;
      stop();
      if (
        job?.id === away.job.id &&
        (job.state === "ready" || job.state === "failed")
      )
        on.notice({ kind: job.state, job, siteId: away.siteId });
      else on.done();
    });
  }, every);
  return stop;
}
