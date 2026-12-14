import { useEffect, useRef, useState } from "react";
import type { WeekApi } from "../week-api.ts";
import {
  weekPmsAnswered,
  weekPmsKey,
  weekPmsShown,
  weekPmsStart,
} from "../week-pms-load.ts";

/**
 * The shown week's PM answer (#533). Read online only: it reloads with the
 * week and its work orders (`refresh`) and on reconnect, and keeps the last
 * good answer when a reload fails.
 */
export function useWeekPms({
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
  const key = weekPmsKey(siteId, weekStart);
  const [held, setHeld] = useState(() => weekPmsStart(key));
  const [attempt, setAttempt] = useState(0);
  const shown = useRef(key);
  shown.current = key;

  useEffect(() => {
    if (!online) return;
    let live = true;
    void api.pms(siteId, weekStart).then((res) => {
      if (!live) return;
      setHeld((prev) =>
        weekPmsAnswered(prev, shown.current, key, res.ok ? res : { ok: false }),
      );
    });
    return () => {
      live = false;
    };
  }, [api, siteId, weekStart, key, online, refresh, attempt]);

  return {
    ...weekPmsShown(held, key),
    retry: () => setAttempt((n) => n + 1),
  };
}
