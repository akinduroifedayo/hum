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
import { HomeCard, type HomeContext, JobRow, Quiet } from "./HomeParts.tsx";
import { type SettledInsight, settleHomeInsight } from "./home-insight.ts";
import type { HomeVisit } from "./useHome.ts";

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
  change,
  monitor,
  visit,
  offset,
  context,
  onSettled,
  onReport,
  onAsk,
}: {
  change: BacklogChange;
  monitor: Monitor;
  visit: Pick<HomeVisit, "insightOpen">;
  /** Where the person is on Home, to come back to. */
  offset: () => number;
  context: HomeContext;
  onSettled: (settled: SettledInsight | null) => void;
  onReport: ((from: MonitorContext) => void) | undefined;
  onAsk: ((from: MonitorContext) => void) | undefined;
}) {
  const [open, setOpen] = useState(visit.insightOpen);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { siteId, timeZone, online, openOrder } = context;
  const from = (view: "jobs" | "ask") =>
    monitorContext(change, view, { section: "insight", offset: offset() });
  const settle = async (
    hidden: SettledInsight["hidden"],
    write: () => Promise<{ ok: boolean }>,
  ) => {
    setBusy(true);
    const saved = await settleHomeInsight({
      monitor,
      write,
      hidden,
      keep: onSettled,
    });
    setFailed(!saved);
    setBusy(false);
  };
  const { joined } = change;
  return (
    <HomeCard title={t("web.home.insight.title")} span="full">
      <p>{backlogChangeText(change, timeZone)}</p>
      <div className="home-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-expanded={open}
          onClick={() => {
            visit.insightOpen = !open;
            setOpen(!open);
          }}
        >
          {open ? t("web.home.insight.hideJobs") : t("web.home.insight.jobs")}
        </button>
        {onReport ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => onReport(from("jobs"))}
          >
            {t("web.home.insight.report")}
          </button>
        ) : null}
        {onAsk ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => onAsk(from("ask"))}
          >
            {t("web.home.insight.ask")}
          </button>
        ) : null}
        <button
          type="button"
          className="home-link"
          disabled={!online || busy}
          onClick={() =>
            void settle(null, () =>
              createBacklogApi().dismiss(siteId, change.after.as_of),
            )
          }
        >
          {t("web.home.insight.dismiss")}
        </button>
        <button
          type="button"
          className="home-link"
          disabled={!online || busy}
          onClick={() =>
            void settle(true, () =>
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
      {open ? (
        <div className="home-list">
          <h3>{t("web.home.insight.added", { count: joined.length })}</h3>
          {joined.length === 0 ? (
            <Quiet>{t("web.home.insight.noneAdded")}</Quiet>
          ) : (
            <ul className="home-rows">
              {joined.map((order) => (
                <JobRow
                  key={order.id}
                  order={order}
                  facts={[order.asset && backlogAssetText(order.asset)]}
                  onOpen={openOrder && (() => openOrder(order.id))}
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </HomeCard>
  );
}
