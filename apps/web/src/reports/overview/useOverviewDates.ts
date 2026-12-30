import { useCallback, useEffect, useState } from "react";
import type {
  OverviewChosenDates,
  OverviewLayoutSave,
} from "./useOverviewLayout.ts";

interface Chosen {
  siteId: string;
  dates: OverviewChosenDates;
  failed: boolean;
}

/**
 * The dates the report shows: what the person just chose, or what their layout
 * kept. A choice saves itself, and stays in view until it has.
 */
export function useOverviewDates({
  siteId,
  online,
  layout,
}: {
  siteId: string;
  online: boolean;
  layout: {
    settings: OverviewChosenDates;
    loaded: boolean;
    saveDates: (dates: OverviewChosenDates) => Promise<OverviewLayoutSave>;
  };
}) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const pending = chosen?.siteId === siteId ? chosen : null;
  const { loaded, saveDates, settings } = layout;

  useEffect(() => {
    if (!pending || pending.failed || !online || !loaded) return;
    void saveDates(pending.dates).then((result) => {
      setChosen((was) => {
        if (was !== pending) return was;
        if (result.state === "saved") return null;
        // The report was left before its turn to save came.
        if (result.state === "failed" && result.error === "not_loaded")
          return was;
        return { ...pending, failed: true };
      });
    });
  }, [pending, online, loaded, saveDates]);

  const retry = useCallback(
    () => setChosen((was) => (was?.failed ? { ...was, failed: false } : was)),
    [],
  );
  useEffect(() => {
    if (online) retry();
  }, [online, retry]);

  return {
    ...(pending?.dates ?? {
      period: settings.period,
      compare: settings.compare,
    }),
    choose: useCallback(
      (dates: OverviewChosenDates) =>
        setChosen({ siteId, dates, failed: false }),
      [siteId],
    ),
    /** Once the layout itself was saved with them. */
    settle: useCallback(() => setChosen(null), []),
    unsaved: pending
      ? pending.failed
        ? ("failed" as const)
        : online
          ? null
          : ("offline" as const)
      : null,
    retry,
  };
}
