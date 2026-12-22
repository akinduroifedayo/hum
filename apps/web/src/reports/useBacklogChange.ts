import {
  type BacklogCauseAnswer,
  type BacklogChangeView,
  type BacklogFollowUp,
  type BacklogInsight,
  compareBacklog,
  hasSameBacklogOrderRecords,
} from "@hum/session";
import { useCallback, useMemo, useState } from "react";
import { createBacklogApi } from "../backlog-api.ts";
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
  const load = useCallback(() => api.change(siteId), [api, siteId]);
  const read = usePmRead(siteId, active && may, online, load, onSignedOut);
  const [shown, setShown] = useState<{
    siteId: string;
    view: BacklogChangeView | null;
  } | null>(null);
  const [work, setWork] = useState<{
    siteId: string;
    state: "busy" | "failed";
  } | null>(null);
  const [asked, setAsked] = useState<{
    key: string;
    answer: BacklogCauseAnswer;
  } | null>(null);
  const [followed, setFollowed] = useState<BacklogFollowUp | null>(null);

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
    view: shown?.siteId === siteId ? shown.view : null,
    show: (view: BacklogChangeView | null) => setShown({ siteId, view }),
    work: work?.siteId === siteId ? work.state : null,
    causes: asked?.key === key ? asked.answer : null,
    followUp:
      followed && answer && hasSameBacklogOrderRecords(followed.about, answer)
        ? followed
        : null,
    askFollowUp: async (question: string) => {
      if (answer?.before.state !== "available") return;
      const about = compareBacklog(answer.before, answer.after);
      setFollowed(null);
      const result = await run(() => api.followUp(siteId, question));
      if (result) setFollowed({ about, answer: result.value });
    },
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
