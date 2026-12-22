import type {
  CombinedReportField,
  ReportCombination,
  ReportCombinationAnswer,
} from "@hum/session";
import { useEffect, useMemo, useState } from "react";
import type { CombinedApi } from "./combined-api.ts";
import {
  combinationSettings,
  createLatest,
  type Loaded,
  opening,
} from "./combined-loader.ts";

const PAUSE_MS = 300;

interface Question {
  settings: string;
  refresh: string;
  attempt: number;
}

/** One combination's figures, asked for again when its settings or `refresh` change. */
export function useCombinedAnswer(
  site: string,
  asked: ReportCombination,
  api: CombinedApi,
  refresh: string,
): Loaded<ReportCombinationAnswer> & { retry: () => void } {
  const settings = combinationSettings(asked);
  const [shown, setShown] = useState<{
    settings: string;
    now: Loaded<ReportCombinationAnswer>;
  }>({ settings, now: opening });
  const [attempt, setAttempt] = useState(0);
  const loader = useMemo(
    () =>
      createLatest<Question, ReportCombinationAnswer>(
        (question, signal) => {
          const item: ReportCombination = JSON.parse(question.settings);
          return api.answer(site, item, signal);
        },
        (now, question) => setShown({ settings: question.settings, now }),
        (before, now) => before.settings === now.settings,
      ),
    [api, site],
  );
  useEffect(() => () => loader.stop(), [loader]);
  useEffect(() => {
    const timer = setTimeout(
      () => void loader.ask({ settings, refresh, attempt }),
      PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [loader, settings, refresh, attempt]);
  const now = shown.settings === settings ? shown.now : opening;
  return { ...now, retry: () => setAttempt((count) => count + 1) };
}

/** The fields the site's records can be filtered, grouped and calculated by. */
export function useCombinedFields(
  site: string,
  api: CombinedApi,
): Loaded<CombinedReportField[]> & { retry: () => void } {
  const [now, setNow] = useState<Loaded<CombinedReportField[]>>(opening);
  const [attempt, setAttempt] = useState(0);
  const loader = useMemo(
    () =>
      createLatest<{ attempt: number }, CombinedReportField[]>(
        (_, signal) => api.fields(site, signal),
        setNow,
      ),
    [api, site],
  );
  useEffect(() => () => loader.stop(), [loader]);
  useEffect(() => void loader.ask({ attempt }), [loader, attempt]);
  return { ...now, retry: () => setAttempt((count) => count + 1) };
}
