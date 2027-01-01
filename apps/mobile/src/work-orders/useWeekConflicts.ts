import {
  WEEK_CONFLICTS_SLOW_MS,
  weekConflictsAnswered,
  weekConflictsCutOff,
  weekConflictsSaid,
  weekConflictsShown,
  weekConflictsSlow,
  weekConflictsStart,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState } from "react-native";
import type { WeekApi } from "./week-api.ts";

/**
 * The shown week's conflicts (#1704), asked again on a week change, on
 * reconnect, on coming back to the app and when the work orders change. They
 * aren't saved on the phone: an old answer could hide a new clash, so with no
 * answer the week says it wasn't checked.
 */
export function useWeekConflicts({
  api,
  weekStart,
  revision,
}: {
  /** Null offline. */
  api: WeekApi | null;
  weekStart: string;
  revision: number;
}) {
  const [held, setHeld] = useState(() => weekConflictsStart(weekStart));
  const [attempt, setAttempt] = useState(0);
  const [foreground, setForeground] = useState(0);
  const shown = useRef(weekStart);
  shown.current = weekStart;

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") setForeground((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  // revision, attempt and foreground are only reasons to ask again.
  useEffect(() => {
    if (!api) return;
    let live = true;
    let answered = false;
    const slow = setTimeout(
      () => setHeld((prev) => weekConflictsSlow(prev, weekStart)),
      WEEK_CONFLICTS_SLOW_MS,
    );
    void api.conflicts(weekStart).then((res) => {
      if (!live) return;
      answered = true;
      clearTimeout(slow);
      setHeld((prev) =>
        weekConflictsAnswered(
          prev,
          shown.current,
          weekStart,
          res.kind === "ok" ? res.value : null,
        ),
      );
    });
    return () => {
      live = false;
      clearTimeout(slow);
      if (!answered) setHeld((prev) => weekConflictsCutOff(prev, weekStart));
    };
  }, [api, weekStart, revision, attempt, foreground]);

  const week = weekConflictsShown(held, weekStart, api !== null);
  const said = weekConflictsSaid(week);
  useEffect(() => {
    if (said) AccessibilityInfo.announceForAccessibility(said);
  }, [said]);

  return {
    ...week,
    retry: () => setAttempt((n) => n + 1),
  };
}
