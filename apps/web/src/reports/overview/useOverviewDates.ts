import { useCallback, useEffect, useState } from "react";
import { pmComplianceRefused } from "../../pm-compliance-model.ts";
import type {
  OverviewChosenDates,
  OverviewLayoutSave,
} from "./useOverviewLayout.ts";

interface Chosen {
  siteId: string;
  dates: OverviewChosenDates;
  failed: boolean;
  /** Why it failed, when Hum said. */
  error?: string;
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
        return {
          ...pending,
          failed: true,
          ...(result.state === "failed" && { error: result.error }),
        };
      });
    });
  }, [pending, online, loaded, saveDates]);

  const retry = useCallback(
    () =>
      setChosen((was) =>
        was?.failed
          ? { siteId: was.siteId, dates: was.dates, failed: false }
          : was,
      ),
    [],
  );
  // Back online, or with the layout readable again, a kept choice tries again.
  useEffect(() => {
    if (online && loaded) retry();
  }, [online, loaded, retry]);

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
    /**
     * Call before saving the layout with these dates, and the result once it
     * was. A choice made since stays: that save never held it.
     */
    settling: useCallback(
      () => () => setChosen((was) => (was === pending ? null : was)),
      [pending],
    ),
    unsaved: pending
      ? pending.failed
        ? ("failed" as const)
        : online
          ? null
          : ("offline" as const)
      : null,
    /** Hum refused the save because the person can no longer read the site. */
    refused: pmComplianceRefused(pending?.error ?? null),
    retry,
  };
}
