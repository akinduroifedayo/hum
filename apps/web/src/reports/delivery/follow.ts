import type { ReportRun, ReportRunSource } from "@hum/session";
import type { Result } from "../../api-call.ts";
import type { PmError } from "../../pms-api.ts";
import type { createReportBuilderApi } from "../../report-builder-api.ts";

export type Answer<T> = Promise<Result<T, PmError>>;
export type Wait = (ms: number) => Promise<void>;

export type RunApi = Pick<
  ReturnType<typeof createReportBuilderApi>,
  "start" | "run" | "cancel"
>;

export type Followed<T> =
  | { kind: "ended"; value: T }
  | { kind: "cancelled" }
  | { kind: "refused"; error: string }
  /** Something newer took its place, so nothing may be shown from it. */
  | { kind: "dropped" };

interface Job<T> {
  /** Safe to repeat: it carries an id Hum makes only one record for. */
  start: () => Answer<T>;
  read: () => Answer<T>;
  cancel: () => Answer<T>;
  going: (value: T) => boolean;
  /** Null when Hum couldn't be reached; the job is still followed. */
  seen: (value: T | null) => void;
}

const pollMs = (polls: number) => (polls < 3 ? 300 : polls < 30 ? 1000 : 3000);

export const isSignedOut = (error: string) =>
  error === "signed_out" || error === "session_ended";

export const sourceKey = (source: ReportRunSource) => JSON.stringify(source);

/** Follows one server job at a time, through lost connections, until it ends. */
export function createFollower(
  wait: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  let turn = 0;
  let cancelAsked = false;
  let wake = () => {};

  function stop() {
    turn += 1;
    cancelAsked = false;
    wake();
  }

  return {
    begin(): number {
      stop();
      return turn;
    },
    current: () => turn,
    live: (mine: number) => mine === turn,
    stop,
    cancel() {
      cancelAsked = true;
      wake();
    },
    cancelling: () => cancelAsked,

    async follow<T>(mine: number, job: Job<T>): Promise<Followed<T>> {
      let next = job.start;
      for (let polls = 0; ; polls += 1) {
        const stopping = cancelAsked;
        const answer = await (stopping ? job.cancel() : next());
        if (mine !== turn) return { kind: "dropped" };
        if (answer.ok) {
          if (!job.going(answer.value))
            return { kind: "ended", value: answer.value };
          next = job.read;
          job.seen(answer.value);
        } else if (answer.error.error === "no_connection") job.seen(null);
        else if (stopping && answer.error.error === "not_found")
          return { kind: "cancelled" };
        else return { kind: "refused", error: answer.error.error };
        if (cancelAsked && !stopping) continue;
        await Promise.race([
          wait(pollMs(polls)),
          new Promise<void>((resolve) => {
            wake = resolve;
          }),
        ]);
        if (mine !== turn) return { kind: "dropped" };
      }
    },
  };
}

export type Follower = ReturnType<typeof createFollower>;
export type RunProgress = ReportRun["progress"];

export const followRun = (
  follower: Follower,
  mine: number,
  {
    api,
    site,
    id,
    source,
    seen,
  }: {
    api: RunApi;
    site: string;
    id: string;
    source: ReportRunSource;
    seen: (progress: RunProgress | null, offline: boolean) => void;
  },
) =>
  follower.follow<ReportRun>(mine, {
    start: () => api.start(site, id, source),
    read: () => api.run(site, id),
    cancel: () => api.cancel(site, id),
    going: ({ state }) => state === "running",
    seen: (run) => seen(run?.progress ?? null, run === null),
  });
