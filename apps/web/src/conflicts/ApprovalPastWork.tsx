import { t } from "@hum/i18n/web";
import type { ApprovalItem, PastWorkFix } from "@hum/session";
import { useEffect, useRef, useState } from "react";
import {
  type BriefShown,
  briefFor,
  followBrief,
  type PastLoad,
  pastAfter,
  pastScope,
  pastWorkOf,
  tookText,
} from "../approval-past-work-model.ts";
import { type ApprovalsApi, accessGone } from "../approvals-api.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { writtenLine } from "../similar-fixes-model.ts";
import { fixLink, similarPanel } from "../work-orders/SimilarFixes.tsx";
import { codeOf } from "../work-orders-model.ts";

type PastApi = Pick<ApprovalsApi, "pastWork" | "brief" | "writeBrief">;
const LOADING: PastLoad = { kind: "loading" };

export interface ApprovalPast {
  load: PastLoad;
  brief: BriefShown;
  retry: () => void;
}

/**
 * The past work and the brief for the item on screen (#1492). Each time the
 * item is read again they are too, so neither outlasts the access, the AI
 * switch or the records it came from. Deciding never waits for either.
 */
export function useApprovalPast(
  api: PastApi,
  item: ApprovalItem | null,
): ApprovalPast {
  const [found, setFound] = useState<{ of: string; load: PastLoad } | null>(
    null,
  );
  const [written, setWritten] = useState<{
    of: string;
    from: PastLoad;
    shown: BriefShown;
  } | null>(null);
  const [tries, setTries] = useState(0);
  const id = item?.approval_id ?? null;
  const facts = item?.facts_version ?? null;
  const of = item && pastWorkOf(item);
  const load = found && found.of === of ? found.load : LOADING;
  const briefOf = `${id}/${facts}`;
  const brief =
    written?.of === briefOf && written.from === load ? written.shown : null;
  const now = useRef({ load, brief });
  now.current = { load, brief };

  useEffect(() => {
    if (!item) return;
    void tries;
    let live = true;
    const of = pastWorkOf(item);
    void api.pastWork(item.approval_id).then((result) => {
      if (live)
        setFound((was) => ({
          of,
          load: pastAfter(was?.of === of ? was.load : LOADING, result),
        }));
    });
    return () => {
      live = false;
    };
  }, [api, item, tries]);

  useEffect(() => {
    if (!id || !facts || load.kind !== "loaded") return;
    const show = (shown: BriefShown) =>
      setWritten({ of: `${id}/${facts}`, from: load, shown });
    return followBrief(api, id, facts, load.past, show);
  }, [api, id, facts, load]);

  // One that shows goes once Hum wouldn't show it any more.
  useEffect(() => {
    const { load, brief } = now.current;
    if (!item || !brief || brief === "writing" || load.kind !== "loaded")
      return;
    let live = true;
    void api.brief(item.approval_id).then((result) => {
      const stays = result.ok
        ? briefFor(result.value, item.facts_version, load.past)
        : !accessGone(result.error);
      // A fresh list may already have its own brief by the time this
      // check of the previous list returns.
      if (live && !stays)
        setWritten((was) => (was?.from === load ? null : was));
    });
    return () => {
      live = false;
    };
  }, [api, item]);

  return { load, brief, retry: () => setTries((n) => n + 1) };
}

type Open = (workOrderId: string) => void;

/** `Brief`, marked as AI, with links to its sources. Nothing while there is none. */
export function ApprovalBriefPanel({
  item,
  brief,
  siteId,
  timeZone,
  pushed,
  onOpen,
}: {
  item: ApprovalItem;
  brief: BriefShown;
  siteId: string;
  timeZone: string;
  pushed: boolean;
  onOpen: Open;
}) {
  if (!brief) return null;
  if (brief === "writing")
    return (
      <div className="apv-panel apv-brief" aria-hidden="true">
        <span className="hum-skeleton" />
        <span className="hum-skeleton" />
      </div>
    );
  const Section = pushed ? "h2" : "h3";
  const headingId = `apv-brief-${item.approval_id}`;
  const sources = [
    { id: item.work_order.id, code: codeOf(item.work_order) },
    ...brief.past.fixes.filter(
      (fix) => fix.worked_ms >= 60_000 || fix.cost !== null,
    ),
  ];
  return (
    <section className="apv-panel apv-brief" aria-labelledby={headingId}>
      <div className="apv-brief-head">
        <Section id={headingId} className="hum-type-title-section">
          {t("web.approvals.brief")}
        </Section>
        <AiMark>{t("web.similarFixes.ai")}</AiMark>
      </div>
      {brief.lines.map((line, index) => (
        <div key={`${line.source}/${index}`}>
          {line.source && line.source !== brief.lines[index - 1]?.source && (
            <p className="apv-quiet">
              {line.source === "title"
                ? t("web.work-orders-copy.workOrdersCopy.title")
                : t("web.approvals.why")}
            </p>
          )}
          <p className="apv-words">
            {line.source
              ? t("web.approvals.quoted", { reason: line.text })
              : line.text}{" "}
            <WordsBy by={line.by} />
          </p>
        </div>
      ))}
      <div className="nq-similar-from">
        <span>{t("web.similarFixes.from")}</span>
        {sources.map((source) => fixLink(source, siteId, onOpen))}
        <time dateTime={brief.written_at}>
          {writtenLine(brief.written_at, timeZone, new Date())}
        </time>
      </div>
    </section>
  );
}

/** `Similar past fixes`, with what each took and cost. The same with AI off. */
export function ApprovalSimilar({
  item,
  past: { load, retry },
  siteId,
  timeZone,
  online,
  pushed,
  onOpen,
}: {
  item: ApprovalItem;
  past: ApprovalPast;
  siteId: string;
  timeZone: string;
  online: boolean;
  pushed: boolean;
  onOpen: Open;
}) {
  const past = load.kind === "loaded" ? load.past : null;
  return similarPanel<PastWorkFix>({
    headingId: `apv-similar-${item.approval_id}`,
    load:
      load.kind === "loaded"
        ? { kind: "loaded", fixes: load.past.fixes }
        : load,
    scope: pastScope(item, past),
    siteId,
    timeZone,
    online,
    onOpen,
    onRetry: retry,
    ...(past && { took: (fix) => tookText(fix, past) }),
    className: "apv-panel nq-similar apv-similar",
    level: pushed ? 2 : 3,
  });
}
