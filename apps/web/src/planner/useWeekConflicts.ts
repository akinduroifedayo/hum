import {
  WEEK_CONFLICTS_SLOW_MS,
  weekConflictsAnswered,
  weekConflictsCutOff,
  weekConflictsShown,
  weekConflictsSlow,
  weekConflictsStart,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import type { WeekApi } from "../week-api.ts";

/**
 * The shown week's conflicts (#1704). Read online only: they reload with the
 * week and its work orders (`refresh`) and on reconnect. A failed reload keeps
 * the last answer and says so.
 */
export function useWeekConflicts({
  api,
  siteId,
  weekStart,
  online,
  refresh,
}: {
  api: WeekApi;
  siteId: string;
  weekStart: string;
  online: boolean;
  refresh: unknown;
}) {
  const key = `${siteId}:${weekStart}`;
  const [held, setHeld] = useState(() => weekConflictsStart(key));
  const [attempt, setAttempt] = useState(0);
  const shown = useRef(key);
  shown.current = key;

  useEffect(() => {
    if (!online) return;
    let live = true;
    let answered = false;
    const slow = setTimeout(
      () => setHeld((prev) => weekConflictsSlow(prev, key)),
      WEEK_CONFLICTS_SLOW_MS,
    );
    void api.conflicts(siteId, weekStart).then((res) => {
      if (!live) return;
      answered = true;
      clearTimeout(slow);
      setHeld((prev) =>
        weekConflictsAnswered(
          prev,
          shown.current,
          key,
          res.ok ? res.value : null,
        ),
      );
    });
    return () => {
      live = false;
      clearTimeout(slow);
      if (!answered) setHeld((prev) => weekConflictsCutOff(prev, key));
    };
  }, [api, siteId, weekStart, key, online, refresh, attempt]);

  return {
    ...weekConflictsShown(held, key, online),
    retry: () => setAttempt((n) => n + 1),
  };
}
