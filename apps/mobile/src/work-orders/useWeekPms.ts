import {
  type WeekPm,
  weekPmsFromSaved,
  weekPmsKey,
  weekPmsStart,
} from "@hum/session";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import type { WeekApi } from "./week-api.ts";
import {
  type WeekPmsView,
  weekPmsTake,
  weekPmsViewOf,
} from "./week-pm-phone.ts";
import type { WeekPmsCache } from "./week-pms-saved.ts";

/**
 * The shown week's PM answer (#533). It starts from the answer the phone
 * saved, then asks Hum whenever it can: on a week change, on reconnect, on
 * coming back to the app and when the work orders change. A good answer is
 * saved and shown; a failed one keeps the last answer.
 */
export function useWeekPms({
  api,
  saved,
  weekStart,
  revision,
}: {
  /** Null offline. */
  api: WeekApi | null;
  saved: { cache: WeekPmsCache; siteId: string } | null;
  weekStart: string;
  revision: number;
}): {
  /** The shown week's PMs, or null while none is held. */
  pms: WeekPm[] | null;
  /** `hasWork`: the phone holds work orders for this week or its backlog. */
  viewOf: (hasWork: boolean) => WeekPmsView;
  retry: () => void;
} {
  const key = weekPmsKey(saved?.siteId ?? "", weekStart);
  const cache = saved?.cache ?? null;
  const [held, setHeld] = useState(() => weekPmsStart(key));
  const [attempt, setAttempt] = useState(0);
  const [foreground, setForeground] = useState(0);
  const shown = useRef(key);
  shown.current = key;

  const fromDisk = useMemo(
    () => cache?.read(weekStart) ?? null,
    [cache, weekStart],
  );
  const current = weekPmsFromSaved(held, key, fromDisk);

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
    void api.pms(weekStart).then((res) => {
      if (!live) return;
      const at = Date.now();
      if (res.kind === "ok") cache?.save(weekStart, res.value, at);
      setHeld((prev) =>
        weekPmsTake(prev, shown.current, key, fromDisk, res, at),
      );
    });
    return () => {
      live = false;
    };
  }, [api, cache, key, weekStart, fromDisk, revision, attempt, foreground]);

  return {
    pms: current.key === key ? current.pms : null,
    viewOf: (hasWork) =>
      weekPmsViewOf({
        held: current,
        shownKey: key,
        online: api !== null,
        hasWork,
      }),
    retry: () => setAttempt((n) => n + 1),
  };
}
