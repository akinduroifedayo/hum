import { useCallback, useEffect, useState } from "react";
import type { WeekApi, WeekView } from "../week-api.ts";
import type { WeekLoad } from "../week-model.ts";

/**
 * The shown week's lock, baseline, changes and report, and whether Draft
 * week is offered. Read online only; offline the last answer stays.
 * `refresh` changes whenever the page reloads its work orders.
 */
export function useWeekLock({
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
  const [held, setHeld] = useState<{ key: string; load: WeekLoad }>({
    key,
    load: { kind: "loading" },
  });
  const [draft, setDraft] = useState<{ key: string; available: boolean }>({
    key,
    available: false,
  });
  const [attempt, setAttempt] = useState(0);
  const load: WeekLoad = held.key === key ? held.load : { kind: "loading" };

  useEffect(() => {
    if (!online) return;
    let live = true;
    void api.week(siteId, weekStart).then((res) => {
      if (!live) return;
      setHeld((prev) => {
        const last =
          prev.key === key && prev.load.kind !== "loading"
            ? prev.load.view
            : null;
        return {
          key,
          load: res.ok
            ? { kind: "loaded", view: res.value }
            : { kind: "failed", view: last },
        };
      });
    });
    return () => {
      live = false;
    };
  }, [api, siteId, weekStart, key, online, refresh, attempt]);

  useEffect(() => {
    if (!online) return;
    let live = true;
    void api.draftAvailable(siteId, weekStart).then((res) => {
      if (live) setDraft({ key, available: res.ok && res.value });
    });
    return () => {
      live = false;
    };
  }, [api, siteId, weekStart, key, online]);

  return {
    load,
    draftAvailable: draft.key === key && draft.available,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
    /** A lock or unlock answers with the week as it now stands. */
    show: useCallback(
      (view: WeekView) => setHeld({ key, load: { kind: "loaded", view } }),
      [key],
    ),
    hideDraft: useCallback(() => setDraft({ key, available: false }), [key]),
  };
}
