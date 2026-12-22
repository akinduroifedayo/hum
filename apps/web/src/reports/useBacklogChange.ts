import type {
  BacklogCauseAnswer,
  BacklogChangeView,
  BacklogInsight,
} from "@hum/session";
import { useCallback, useMemo, useState } from "react";
import { type BacklogRange, createBacklogApi } from "../backlog-api.ts";
import { pmComplianceRefused } from "../pm-compliance-model.ts";
import { usePmRead } from "../pms/usePms.ts";
import type { PmResult } from "../pms-api.ts";

export function useBacklogChange({
  may,
  siteId,
  active,
  online,
  onSignedOut,
}: {
  may: boolean;
  siteId: string;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createBacklogApi(), []);
  const [shown, setShown] = useState<{
    siteId: string;
    view: BacklogChangeView | null;
    range: BacklogRange | null;
  } | null>(null);
  const here = shown?.siteId === siteId ? shown : null;
  const range = here?.range ?? null;
  const load = useCallback(
    () => api.change(siteId, range),
    [api, siteId, range],
  );
  const read = usePmRead(
    range ? `${siteId}/${range.from}/${range.to}` : siteId,
    active && may,
    online,
    load,
    onSignedOut,
  );
  const compareNow = useCallback(
    () => setShown((was) => (was?.range ? { ...was, range: null } : was)),
    [],
  );
  const [work, setWork] = useState<{
    siteId: string;
    state: "busy" | "failed";
  } | null>(null);
  const [asked, setAsked] = useState<{
    key: string;
    answer: BacklogCauseAnswer;
  } | null>(null);

  const answer = read.saved?.value ?? null;
  const key = answer
    ? `${siteId}/${answer.before.as_of}/${answer.after.as_of}`
    : "";

  const run = async <T>(ask: () => Promise<PmResult<T>>) => {
    setWork({ siteId, state: "busy" });
    const result = await ask();
    setWork(result.ok ? null : { siteId, state: "failed" });
    if (result.ok) return result;
    if (result.error.error !== "no_connection") read.reload();
    return null;
  };
  const save = async (
    ask: () => Promise<PmResult<null>>,
    insight: Partial<BacklogInsight>,
  ) => {
    if (!answer || !(await run(ask))) return false;
    read.put({ ...answer, insight: { ...answer.insight, ...insight } });
    read.reload();
    return true;
  };

  return {
    online,
    answer,
    refused: !may || pmComplianceRefused(read.failed),
    loading: read.busy,
    failed: read.failed !== null,
    retry: read.reload,
    view: here?.view ?? null,
    /** The dates `compare` holds this to; null while it compares with today. */
    range,
    show: (view: BacklogChangeView | null) => setShown({ siteId, view, range }),
    /** Opens `view` on exactly these dates until `compareNow`. */
    compare: (dates: BacklogRange, view: BacklogChangeView) =>
      setShown({ siteId, view, range: dates }),
    /** Goes back to comparing with today. */
    compareNow,
    work: work?.siteId === siteId ? work.state : null,
    causes: asked?.key === key ? asked.answer : null,
    dismiss: async () =>
      answer !== null &&
      save(() => api.dismiss(siteId, answer.after.as_of), { offered: false }),
    setHidden: (hidden: boolean) =>
      save(() => api.setInsights(siteId, hidden), { hidden, offered: false }),
    findCauses: async () => {
      if (!answer) return;
      const result = await run(() =>
        api.causes(siteId, answer.before.as_of, answer.after.as_of),
      );
      if (result) setAsked({ key, answer: result.value });
    },
  };
}

export type BacklogChangeRead = ReturnType<typeof useBacklogChange>;
