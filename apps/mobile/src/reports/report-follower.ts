import type { ReportRun, ReportRunSource } from "@hum/session";
import type { CustomReportApi } from "./custom-report-api.ts";

export type Wait = (ms: number) => Promise<void>;

export type Followed =
  | { kind: "ended"; run: ReportRun }
  | { kind: "cancelled" }
  | { kind: "refused"; error: string }
  /** Something newer took its place, so nothing may be shown from it. */
  | { kind: "dropped" };

const pollMs = (polls: number) => (polls < 3 ? 300 : polls < 30 ? 1000 : 3000);

/** Follows one report run at a time, through lost connections, until it ends. */
export function runFollower(api: CustomReportApi, wait: Wait) {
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
    async follow(
      mine: number,
      id: string,
      source: ReportRunSource,
      seen: (progress: ReportRun["progress"] | null) => void,
    ): Promise<Followed> {
      let next = () => api.start({ id, source });
      for (let polls = 0; ; polls += 1) {
        const stopping = cancelAsked;
        const answer = await (stopping ? api.cancel(id) : next());
        if (mine !== turn) return { kind: "dropped" };
        if (answer.kind === "ok") {
          if (answer.value.state !== "running")
            return { kind: "ended", run: answer.value };
          next = () => api.run(id);
          seen(answer.value.progress);
        } else if (answer.kind === "unreachable") seen(null);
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
