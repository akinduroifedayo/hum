import { type RefObject, useLayoutEffect, useMemo, useState } from "react";
import type { ReportAuthor } from "./report-author.ts";
import { createReportLeave, saveBeforeLeaving } from "./report-leave.ts";

/** The Shell's page guard, as Request links fills it: moves away go through it. */
export type ReportLeaveGuard = RefObject<
  ((leave: () => void, stay?: () => void) => () => void) | null
>;

/**
 * Leaves an open report only once its latest change is saved, or the person
 * agrees to lose it. Show `DiscardDialog` about `leave` while `asking`.
 */
export function useReportLeave(
  author: ReportAuthor,
  leaveGuard?: ReportLeaveGuard,
) {
  const [asking, setAsking] = useState(false);
  const leaving = useMemo(
    () =>
      createReportLeave({
        save: () => saveBeforeLeaving(author),
        ask: setAsking,
      }),
    [author],
  );

  useLayoutEffect(() => {
    if (leaveGuard) leaveGuard.current = leaving.start;
    return () => {
      leaving.cancel();
      if (leaveGuard) leaveGuard.current = null;
    };
  }, [leaving, leaveGuard]);

  return {
    asking,
    leave: leaving.start,
    keep: leaving.keep,
    discard: () => {
      author.forgo();
      leaving.discard();
    },
  };
}
