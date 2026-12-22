import { t } from "@hum/i18n/web";
import type {
  ConnectedReportChart,
  ReportBlock,
  ReportDraftDefinition,
  ReportPages,
} from "@hum/session";
import type { CSSProperties, ReactNode } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { onChoice } from "../../segments.ts";
import { blockId } from "../builder/builder-edits.ts";
import { chartName } from "../builder/builder-words.ts";
import { ChartPreview } from "../builder/ChartPreview.tsx";
import { tabName } from "../builder/ReportCanvas.tsx";
import "../../pm-compliance.css";
import "../builder/report-builder.css";
import "./report-viewer.css";

/** One page of a report as its readers see it. */
export function ReportBody({
  definition,
  pages,
  charts,
  tab: tabId,
  timeZone,
  waiting,
  selected,
  onTab,
  actions,
}: {
  definition: ReportDraftDefinition;
  pages: ReportPages;
  charts: readonly ConnectedReportChart[];
  tab: string | null;
  timeZone: string;
  /** Figures are on the way. */
  waiting: boolean;
  /** The chart the inspector is changing. */
  selected?: string | null;
  onTab: (tab: string) => void;
  /** What a reader can do with one chart, under its figure. */
  actions: (chart: ConnectedReportChart, name: string) => ReactNode;
}) {
  const tab = pages.tabs.find(({ id }) => id === tabId) ?? pages.tabs[0];

  const chartBlock = (id: string) => {
    const given = definition.charts.find((chart) => chart.id === id);
    const shown = charts.find(({ result }) => result.chart.id === id);
    const name = shown
      ? chartName(shown.result.chart)
      : given && "measure" in given
        ? chartName(given)
        : (given?.title ?? "");
    return (
      <>
        <h3 className="hum-type-row-title">{name}</h3>
        {shown ? (
          <>
            <ChartPreview
              result={shown.result}
              name={name}
              timeZone={timeZone}
            />
            {shown.effect === "filter" ? (
              <p className="pmc-note">{t("web.report-viewer.filtered")}</p>
            ) : shown.effect === "incomplete" ? (
              <p className="pmc-note">{t("web.report-viewer.incomplete")}</p>
            ) : shown.effect === "highlight" ? (
              <>
                {shown.share ? (
                  <p className="pmc-note">
                    {t("web.report-viewer.share", {
                      percent: shown.share.percent,
                    })}
                  </p>
                ) : null}
                <p className="pmc-note">{t("web.report-viewer.wholeChart")}</p>
              </>
            ) : null}
            {actions(shown, name)}
          </>
        ) : waiting ? (
          <span className="hum-skeleton rvw-wait" aria-hidden="true" />
        ) : (
          <p className="pmc-note">{t("web.report-viewer.noFigures")}</p>
        )}
      </>
    );
  };

  const blockView = (block: ReportBlock) => {
    const id = blockId(block);
    const style: CSSProperties & Record<`--${string}`, number> = {
      "--rvw-columns": block.size.columns,
    };
    if (block.kind === "chart")
      return (
        <article
          key={id}
          className={`rvw-block is-chart wash-card${selected === id ? " is-selected" : ""}`}
          style={style}
        >
          {chartBlock(id)}
        </article>
      );
    return block.kind === "heading" ? (
      <h2 key={id} className="rvw-block hum-type-title-section" style={style}>
        {block.text}
      </h2>
    ) : (
      <p key={id} className="rvw-block rvw-words" style={style}>
        {block.text}
      </p>
    );
  };

  return (
    <>
      {pages.tabs.length > 1 && tab ? (
        <SegmentedControl
          aria-label={t("web.report-viewer.pages")}
          selectedKeys={[tab.id]}
          onSelectionChange={onChoice<string>(onTab)}
        >
          {pages.tabs.map((each, at) => (
            <SegmentedControlItem key={each.id} id={each.id} fitLabel>
              {tabName(each, at)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      ) : null}
      {tab?.groups.map((group) =>
        group.blocks.length === 0 ? null : (
          <section key={group.id} className="rvw-group">
            {group.title ? (
              <h2 className="hum-type-title-section">{group.title}</h2>
            ) : null}
            <div className="rvw-grid">{group.blocks.map(blockView)}</div>
          </section>
        ),
      )}
    </>
  );
}
