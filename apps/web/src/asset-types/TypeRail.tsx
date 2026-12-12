import type { AssetType } from "@hum/session";
import { useId, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import {
  activityLine,
  activityPeople,
  type DetailState,
  drawingName,
  formatDay,
  formatMoment,
  levelSummary,
  shownDetail,
} from "../asset-types-model.ts";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { Drawing } from "./Drawing.tsx";

/** Details | Activity · N beside the type page (wide) or under it (compact). */
export function TypeRail({
  type,
  detail,
  organisation,
  siteName,
  timeZone,
  editable,
  compact,
  onDrawing,
  onDefaults,
  onRetry,
}: {
  type: AssetType;
  detail: DetailState | undefined;
  organisation: string;
  siteName: string;
  timeZone: string;
  editable: boolean;
  compact: boolean;
  onDrawing: () => void;
  onDefaults: () => void;
  onRetry: () => void;
}) {
  const [tab, setTab] = useState<"details" | "activity">("details");
  const panelId = useId();
  // The audit trail's Activity when the shell has it; else the type's own list.
  const record = useRecordActivity("asset_type", type.id, type.name);
  const shown = shownDetail(detail);
  const activity = shown?.type.id === type.id ? shown.activity : null;
  const people = activityPeople(activity ?? []);
  const archived = type.archivedAt !== null;
  const canEdit = editable && !archived;
  const summary = levelSummary(type.defaults);
  const drawn = drawingName(type.drawing);
  const required = type.fields.filter((f) => f.required).length;

  const body =
    tab === "details" ? (
      <dl className="at-rail-rows">
        <div>
          <dt>{words.source}</dt>
          <dd>
            <span className="at-rail-value">
              {type.starter ? words.starterType : words.customType}
            </span>
            <span className="at-rail-sub">
              {type.starter
                ? words.builtIn
                : archived
                  ? words.canBringBack
                  : people.createdBy
                    ? words.addedBy(people.createdBy)
                    : null}
            </span>
          </dd>
        </div>
        <div>
          <dt>
            {words.lineDrawing}
            {canEdit ? (
              <button type="button" className="at-link" onClick={onDrawing}>
                {type.drawing === null ? words.chooseDrawing : words.change}
              </button>
            ) : null}
          </dt>
          <dd>
            <span className="at-rail-drawing">
              <Drawing id={type.drawing} size={36} muted={archived} />
              <span className="at-rail-value">
                {drawn ? words.drawingName(drawn) : words.fallbackName}
              </span>
            </span>
            <span className="at-rail-sub">
              {drawn ? words.drawingNote : words.fallbackNote}
            </span>
          </dd>
        </div>
        <div>
          <dt>{words.scope}</dt>
          <dd>
            <span className="at-rail-value">
              {words.sharedAcross(organisation)}
            </span>
            <span className="at-rail-sub">{words.whoEdits}</span>
          </dd>
        </div>
        <div>
          <dt>{words.assetsUsing}</dt>
          <dd>
            <span className="at-rail-value">
              <span className="at-mono">{words.number(type.siteCount)}</span>{" "}
              {words.atSite(siteName)}
            </span>
            <span className="at-rail-sub">
              {words.acrossSites(type.totalCount)}
            </span>
          </dd>
        </div>
        <div>
          <dt>{words.extraFields}</dt>
          <dd>
            <span className="at-rail-value">
              <span className="at-mono">
                {words.number(type.fields.length)}
              </span>{" "}
              {required > 0 ? words.requiredCount(required) : null}
            </span>
          </dd>
        </div>
        <div>
          <dt>
            {words.defaultCriticality}
            {canEdit ? (
              <button type="button" className="at-link" onClick={onDefaults}>
                {words.edit}
              </button>
            ) : null}
          </dt>
          <dd>
            {summary ? (
              <>
                <span className="at-chip is-mono">
                  {words.crit(summary.level)}
                </span>
                <span className="at-rail-sub">
                  {words.setsLevel(summary.question, summary.answer)}
                </span>
              </>
            ) : (
              <>
                <span className="at-chip is-amber">
                  <Icon id="not-scored" size={14} />
                  {words.notScored}
                </span>
                <span className="at-rail-sub">{words.treatedAsC}</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>{words.lastUpdated}</dt>
          <dd>
            <span className="at-rail-value">
              {words.updated(
                formatDay(type.updatedAt, timeZone),
                people.lastBy,
              )}
            </span>
          </dd>
        </div>
      </dl>
    ) : record ? (
      <RecordActivity activity={record} />
    ) : activity === null ? (
      detail?.kind === "failed" ? (
        <div className="at-rail-failed" role="alert">
          <p>{words.activityFailed}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onRetry}
          >
            {words.tryAgain}
          </button>
        </div>
      ) : (
        <div
          className="at-rail-skeleton"
          role="status"
          aria-label={words.activityLoading}
        >
          {[180, 140, 200, 120].map((w) => (
            <span key={w} className="hum-skeleton" style={{ width: w }} />
          ))}
        </div>
      )
    ) : activity.length === 0 ? (
      <p className="at-rail-sub">{words.noActivity}</p>
    ) : (
      <ol className="at-activity">
        {activity.map((entry) => {
          const line = activityLine(entry);
          return (
            <li key={entry.id}>
              <p className="at-activity-title">{line.title}</p>
              <p className="at-rail-sub">
                {words.activityWho(
                  entry.actor.startsWith("system:")
                    ? words.systemActor
                    : entry.actor,
                  formatMoment(entry.at, timeZone),
                )}
              </p>
              {line.detail ? (
                <p className="at-activity-detail">{line.detail}</p>
              ) : null}
            </li>
          );
        })}
      </ol>
    );

  return (
    <div className={`at-rail-inner${compact ? " is-inline" : ""}`}>
      <div className="rail-head at-rail-head">
        <SegmentedControl
          className="rail-tabs"
          aria-label={words.railTabs}
          selectedKeys={[tab]}
          onSelectionChange={onChoice<typeof tab>(setTab)}
        >
          <SegmentedControlItem id="details" aria-controls={panelId}>
            {words.details}
          </SegmentedControlItem>
          <SegmentedControlItem id="activity" aria-controls={panelId}>
            {record
              ? record.total === null
                ? words.activity
                : words.activityCount(record.total)
              : activity
                ? words.activityCount(activity.length)
                : words.activity}
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
      <div id={panelId} className="rail-body at-rail-body">
        {body}
      </div>
    </div>
  );
}

export function TypeRailSkeleton() {
  return (
    <div className="at-rail-inner" aria-hidden="true">
      <div className="rail-head at-rail-head">
        <SegmentedControl
          className="rail-tabs"
          aria-label={words.railTabs}
          selectedKeys={["details"]}
        >
          <SegmentedControlItem id="details" excludeFromTabOrder>
            {words.details}
          </SegmentedControlItem>
          <SegmentedControlItem id="activity" excludeFromTabOrder>
            {words.activity}
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
      <div className="rail-body at-rail-skeleton">
        {[88, 166, 88, 166, 88, 166, 88, 166].map((w, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed skeleton rows
          <span key={i} className="hum-skeleton" style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}
