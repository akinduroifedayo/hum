import { t } from "@hum/i18n/session";
import { isBacklogOrder } from "@hum/session";
import {
  type WorkMovementKind,
  workMovementKinds,
} from "@hum/session/work-movement";
import type { WorkMoveRead } from "@hum/session/work-report";
import {
  workJobsCounts,
  workKindText,
  workMoreText,
  workMoveTime,
  workPath,
  workStatusText,
} from "@hum/session/work-report-words";
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { WordsBy } from "../../people/WordsBy.tsx";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "../../shell/States.tsx";
import type { IconId } from "../../shell-model.ts";
import { workOrderStatusIcon } from "../../work-order-status-icon.ts";
import type { WorkReportControl } from "./useWorkReport.ts";
import { jobsThatFit } from "./work-place.ts";

const statusIcon = (row: WorkMoveRead): IconId =>
  isBacklogOrder(row)
    ? "status-approved"
    : row.status === "complete"
      ? "clock"
      : workOrderStatusIcon[row.status];

const rowKey = (row: WorkMoveRead) => `${row.id}:${row.index}`;

/** The jobs behind the figures: what moved leads, and today's status says Now. */
export function WorkJobs({
  report,
  title,
  now,
  timeZone,
  room,
  close,
  onOpenOrder,
}: {
  report: WorkReportControl;
  title: string;
  /** The dates run to now. */
  now: boolean;
  timeZone: string;
  /** The height its rows have beside the report. */
  room: number;
  /** The drawer's own way out. */
  close?: ReactNode;
  onOpenOrder: ((record: string, id: string) => void) | undefined;
}) {
  const heading = useId();
  const { moves, place, show, today, online } = report;
  const { list, current, notice } = moves;
  const [open, setOpen] = useState<string | null>(null);
  const listed = list?.key ?? null;
  const expanded = open !== null && open === listed;
  // Back from a job further down: its row is among those shown.
  const { recordPlace } = report;
  const [returned] = useState(() => recordPlace.current?.record ?? null);
  useEffect(() => {
    const at = list?.rows.findIndex((row) => rowKey(row) === returned) ?? -1;
    if (returned && at >= jobsThatFit(room)) setOpen(listed);
  }, [returned, list, listed, room]);

  const rows = list?.rows ?? [];
  const shown = expanded ? rows : rows.slice(0, jobsThatFit(room));
  const held = rows.length - shown.length;
  const left = list
    ? held || Math.min(moves.pageSize, list.total - rows.length)
    : 0;
  const kind = place.kind;
  return (
    <section
      className="wkr-jobs"
      aria-labelledby={heading}
      aria-busy={moves.busy || !current}
    >
      <header className="wkr-jobs-head">
        <div className="wkr-jobs-top">
          <div>
            <h2 id={heading}>{title}</h2>
            <p role="status">
              {list && current ? (
                workJobsCounts(
                  { ...list, moves: list.rows, next_cursor: list.cursor },
                  kind,
                  now,
                ).map((line) => <span key={line}>{line}</span>)
              ) : (
                <span>&nbsp;</span>
              )}
            </p>
          </div>
          {place.row ? (
            <button
              type="button"
              className="wkr-plain"
              onClick={() => show({ ...place, row: null })}
            >
              {t("session.work-report.allDates")}
            </button>
          ) : null}
          {close}
        </div>
        <SegmentedControl
          className="wkr-kinds"
          aria-label={t("session.work-report.kindOfMove")}
          selectedKeys={[kind ?? "all"]}
          onSelectionChange={onChoice((to: WorkMovementKind | "all") =>
            show({ ...place, kind: to === "all" ? null : to }),
          )}
        >
          {(["all", ...workMovementKinds] as const).map((each) => (
            <SegmentedControlItem key={each} id={each} fitLabel>
              {workKindText(each === "all" ? null : each)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {notice === "changed" ? (
          <div className="wkr-changed" role="status">
            <p>{t("session.work-report.changed")}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={moves.refresh}
            >
              {t("session.work-report.refreshList")}
            </button>
          </div>
        ) : null}
      </header>
      {!list && notice !== "failed" ? (
        <div className="wkr-jobs-wait">
          <SkeletonLines
            rows={8}
            label={t("session.work-report.loadingJobs")}
          />
        </div>
      ) : null}
      {list && current && list.total === 0 ? (
        <p className="wkr-none">
          {kind
            ? t("session.work-report.noKind")
            : t("session.work-report.noMoves")}
        </p>
      ) : null}
      <ul className="wkr-list" data-old={!current || undefined}>
        {shown.map((row) => (
          <li key={rowKey(row)} data-record={rowKey(row)}>
            <button
              type="button"
              disabled={!onOpenOrder}
              onClick={() => onOpenOrder?.(rowKey(row), row.id)}
            >
              <span className="wkr-job">
                <span className="wkr-job-title">
                  <span>{row.title}</span>
                  <WordsBy by={row.title_by} />
                </span>
                <span className="wkr-job-move">
                  <b>{workKindText(row.kind)}</b>{" "}
                  {workMoveTime(row.at, timeZone, today)}
                </span>
              </span>
              <span className="wkr-job is-quiet">
                <span className="wkr-job-place">
                  {[
                    (row.asset ?? row.location)?.name,
                    (row.asset ?? row.location)?.code,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </span>
                <span className="wkr-job-now">
                  {t("session.work-report.now")}
                  <Icon id={statusIcon(row)} size={14} />
                  {workStatusText(row)}
                </span>
              </span>
              {kind === "returned" && current ? (
                <span className="wkr-job-path">
                  {workPath(row, timeZone, today)}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      {notice === "failed" ? (
        <div className="wkr-list-failed" role="alert">
          <p>{t("session.work-report.listFailed")}</p>
          <TryAgain
            onClick={rows.length && current ? moves.more : moves.retry}
            busy={moves.busy}
            disabled={!online}
          />
        </div>
      ) : left > 0 && notice !== "changed" ? (
        <button
          type="button"
          className="wkr-more is-jobs"
          aria-disabled={moves.busy || !current || (held === 0 && !online)}
          onClick={() => {
            if (!current) return;
            if (held) setOpen(listed);
            else moves.more();
          }}
        >
          {workMoreText(left)}
          <Icon id="chevron-down" size={14} />
        </button>
      ) : null}
    </section>
  );
}
