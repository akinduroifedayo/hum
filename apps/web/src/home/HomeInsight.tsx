import { t } from "@hum/i18n/web";
import {
  type Backlog,
  type BacklogChange,
  backlogAssetText,
  backlogChangeText,
  backlogJudgement,
  backlogTargetLines,
  type Monitor,
  type MonitorContext,
  monitorContext,
} from "@hum/session";
import { useState } from "react";
import { createBacklogApi } from "../backlog-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { HomeCard, type HomeContext, Quiet, SlotBody } from "./HomeParts.tsx";
import { WorkRow } from "./HomeRow.tsx";
import {
  type HomeInsightShown,
  type InsightChoice,
  type KeepInsightChoice,
  settleHomeInsight,
} from "./home-insight.ts";

/** The site's own limits, past which Home always says so. No layout or filter hides them. */
export function HomeWarnings({ backlog }: { backlog: Backlog | null }) {
  if (!backlog) return null;
  const lines = backlogTargetLines(
    backlogJudgement(backlog.orders, backlog.limits, "whole_site"),
  ).filter(({ tone }) => tone === "amber");
  if (lines.length === 0) return null;
  return (
    <ul className="home-warnings" aria-label={t("web.home.warnings")}>
      {lines.map((line) => (
        <li key={line.measure}>
          <Icon id="warning" size={16} />
          {[line.label, line.target, line.state].filter(Boolean).join(" · ")}
        </li>
      ))}
    </ul>
  );
}

/** A recorded change worth a look, with the jobs behind it. */
export function HomeInsight({
  insight,
  monitor,
  offset,
  context,
  onJobs,
  onRefresh,
  onSettled,
  onReport,
  onAsk,
}: {
  insight: Extract<HomeInsightShown, { kind: "closed" | "open" }>;
  monitor: Pick<Monitor, "current" | "reread">;
  /** Where the person is on Home, to come back to. */
  offset: () => number;
  context: HomeContext;
  /** Opens the jobs behind a change, or closes them. */
  onJobs: (change: BacklogChange | null) => void;
  /** Reads the open jobs again. */
  onRefresh: () => void;
  onSettled: KeepInsightChoice;
  onReport: ((from: MonitorContext) => void) | undefined;
  onAsk: ((from: MonitorContext) => void) | undefined;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { siteId, timeZone, online, openOrder } = context;
  const { change } = insight;
  const open = insight.kind === "open";
  const from = (shown: BacklogChange, view: "jobs" | "ask") =>
    monitorContext(shown, view, { section: "insight", offset: offset() });
  const settle = async (
    choice: InsightChoice,
    write: () => Promise<{ ok: boolean }>,
  ) => {
    setBusy(true);
    const saved = await settleHomeInsight({
      monitor,
      write,
      choice,
      keep: onSettled,
    });
    setFailed(!saved);
    setBusy(false);
  };
  const joined = change?.joined ?? [];
  const name = t("web.home.insight.title");
  return (
    <HomeCard title={name} span="full">
      {change ? <p>{backlogChangeText(change, timeZone)}</p> : null}
      <div className="home-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-expanded={open}
          onClick={() => onJobs(open ? null : change)}
        >
          {open ? t("web.home.insight.hideJobs") : t("web.home.insight.jobs")}
        </button>
        {change && onReport ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => onReport(from(change, "jobs"))}
          >
            {t("web.home.insight.report")}
          </button>
        ) : null}
        {change && onAsk ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => onAsk(from(change, "ask"))}
          >
            {t("web.home.insight.ask")}
          </button>
        ) : null}
        {change ? (
          <button
            type="button"
            className="home-link"
            disabled={!online || busy}
            onClick={() => {
              const { as_of } = change.after;
              void settle({ kind: "dismissed", as_of }, () =>
                createBacklogApi().dismiss(siteId, as_of),
              );
            }}
          >
            {t("web.home.insight.dismiss")}
          </button>
        ) : null}
        <button
          type="button"
          className="home-link"
          disabled={!online || busy}
          onClick={() =>
            void settle({ kind: "hidden" }, () =>
              createBacklogApi().setInsights(siteId, true),
            )
          }
        >
          {t("web.home.insight.hide")}
        </button>
      </div>
      {failed ? (
        <p className="home-problem" role="alert">
          {t("web.home.insight.failed")}
        </p>
      ) : null}
      {insight.kind === "open" ? (
        <SlotBody
          slot={insight.jobs}
          name={name}
          context={context}
          onRefresh={onRefresh}
        >
          {() => (
            <div className="home-list">
              <h3>{t("web.home.insight.added", { count: joined.length })}</h3>
              {joined.length === 0 ? (
                <Quiet>{t("web.home.insight.noneAdded")}</Quiet>
              ) : (
                <ul className="home-rows">
                  {joined.map((order) => (
                    <WorkRow
                      key={order.id}
                      order={order}
                      facts={[order.asset && backlogAssetText(order.asset)]}
                      onOpen={openOrder && (() => openOrder(order.id))}
                    />
                  ))}
                </ul>
              )}
            </div>
          )}
        </SlotBody>
      ) : null}
    </HomeCard>
  );
}
