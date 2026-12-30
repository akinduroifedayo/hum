import { t } from "@hum/i18n/web";
import type { ApprovalItem, PastWorkFix } from "@hum/session";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type BriefShown,
  briefFor,
  followBrief,
  heedRefusals,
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
  /** Hum refused this approval elsewhere: on the item, or an answer to it. */
  refuse: (approval: string) => void;
}

/**
 * The past work and the brief for the item on screen (#1492). Each time the
 * item is read again they are too, so neither outlasts the access, the AI
 * switch or the records it came from. Hum may take the access away on any
 * answer about the approval, so the page passes those on to `refuse`. Deciding
 * never waits for either.
 */
export function useApprovalPast(
  api: PastApi,
  item: ApprovalItem | null,
): ApprovalPast {
  const [found, setFound] = useState<{
    id: string;
    of: string;
    load: PastLoad;
  } | null>(null);
  const [written, setWritten] = useState<{
    of: string;
    from: PastLoad;
    shown: BriefShown;
  } | null>(null);
  const [tries, setTries] = useState(0);
  const [looks, setLooks] = useState(0);
  const id = item?.approval_id ?? null;
  const facts = item?.facts_version ?? null;
  const of = item && pastWorkOf(item);
  const load = found && found.of === of ? found.load : LOADING;
  const briefOf = `${id}/${facts}`;
  const brief =
    written?.of === briefOf && written.from === load ? written.shown : null;
  const now = useRef({ load, brief });
  now.current = { load, brief };
  const following = useRef(false);
  /**
   * What briefs were asked to be written from: once each, also after a refusal
   * or a reopening, unless the approval on screen saw the site's AI off since.
   */
  const asked = useRef(new Set<string>());
  const aiOff = () => asked.current.clear();

  // A refusal of either takes both, also for an approval that was closed
  // meanwhile. A brief goes with its list: it shows only from the one loaded.
  const heeding = useMemo(
    () =>
      heedRefusals(api, (refused) =>
        setFound((was) =>
          was?.id === refused ? { ...was, load: { kind: "failed" } } : was,
        ),
      ),
    [api],
  );

  // What was read belongs to one opening of the approval, and goes when it
  // leaves the screen, for whatever reason. The next opening reads its own.
  useEffect(() => {
    void id;
    return () => {
      setFound(null);
      setWritten(null);
    };
  }, [id]);

  useEffect(() => {
    if (!item) return;
    void tries;
    let live = true;
    const id = item.approval_id;
    const of = pastWorkOf(item);
    void heeding.pastWork(id).then((result) => {
      if (live)
        setFound((was) => ({
          id,
          of,
          load: pastAfter(was?.of === of ? was.load : LOADING, result),
        }));
    });
    return () => {
      live = false;
    };
  }, [heeding, item, tries]);

  useEffect(() => {
    if (!id || !facts || load.kind !== "loaded") return;
    void looks;
    const of = `${id}/${facts}`;
    const mayWrite = () => {
      const from = JSON.stringify([of, load.past]);
      if (asked.current.has(from)) return false;
      asked.current.add(from);
      return true;
    };
    following.current = true;
    const stop = followBrief(
      heeding,
      id,
      facts,
      load.past,
      (shown) => {
        following.current = shown === "writing";
        setWritten({ of, from: load, shown });
      },
      mayWrite,
      aiOff,
    );
    return () => {
      following.current = false;
      stop();
    };
  }, [heeding, id, facts, load, looks]);

  // With each read of the item, one that shows goes once Hum wouldn't show it
  // any more, and one that doesn't is looked for: its AI may be on again.
  useEffect(() => {
    const { load, brief } = now.current;
    if (!item || load.kind !== "loaded" || following.current) return;
    if (!brief || brief === "writing") {
      setLooks((n) => n + 1);
      return;
    }
    let live = true;
    void heeding.brief(item.approval_id).then((result) => {
      if (!live) return;
      if (result.ok && !result.value.ai_on) aiOff();
      const stays = result.ok
        ? briefFor(result.value, item.facts_version, load.past)
        : !accessGone(result.error);
      // A fresh list may already have its own brief by the time this
      // check of the previous list returns.
      if (!stays) setWritten((was) => (was?.from === load ? null : was));
    });
    return () => {
      live = false;
    };
  }, [heeding, item]);

  return {
    load,
    brief,
    retry: () => setTries((n) => n + 1),
    refuse: heeding.refuse,
  };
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
