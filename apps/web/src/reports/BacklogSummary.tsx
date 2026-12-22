import {
  type Backlog,
  type BacklogMeasure,
  type BacklogSelection,
  backlogCopy,
  backlogHoursText,
  backlogMeasureTexts,
  backlogMissingText,
  backlogRefreshedText,
  backlogReportCopy,
  backlogTargetLines,
  judgeBacklogSelection,
} from "@hum/session";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { pmComplianceOfflineText } from "../pm-compliance-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";

export function BacklogSummary({
  backlog,
  shown,
  measure,
  onMeasure,
  online,
  fresh,
  timeZone,
}: {
  backlog: Backlog;
  shown: BacklogSelection;
  measure: BacklogMeasure;
  onMeasure: (measure: BacklogMeasure) => void;
  online: boolean;
  fresh: boolean;
  timeZone: string;
}) {
  const [first, second] = backlogMeasureTexts(shown, measure);
  const judgement = judgeBacklogSelection(shown, backlog.limits);
  const lifted = fresh && Boolean(judgement?.lead);
  return (
    <section className={`pmc-card wash-card${lifted ? " lift is-lifted" : ""}`}>
      <SegmentedControl
        className="pmc-measure"
        aria-label={backlogCopy.measure}
        selectedKeys={[measure]}
        onSelectionChange={onChoice(onMeasure)}
      >
        <SegmentedControlItem id="count" fitLabel>
          {backlogCopy.measureCount}
        </SegmentedControlItem>
        <SegmentedControlItem id="hours" fitLabel>
          {backlogCopy.measureHours}
        </SegmentedControlItem>
      </SegmentedControl>
      {online ? null : (
        <p className="pmc-offline" role="status">
          <Icon id="wifi-off" size={14} />
          <span>{pmComplianceOfflineText(backlog.as_of, timeZone)}</span>
        </p>
      )}
      <p className="sr-only" role="status">
        {first}
      </p>
      <div className="pmc-card-main">
        <span className="pmc-number" aria-hidden="true">
          {measure === "count"
            ? shown.orders.length
            : backlogHoursText(shown.orders)}
        </span>
        {judgement ? null : (
          <span className="pmc-judgement">
            <span className="pmc-state">{backlogReportCopy.targetSubset}</span>
          </span>
        )}
      </div>
      {judgement ? (
        <ul className="pmc-limits">
          {backlogTargetLines(judgement).map((line) => (
            <li key={line.measure}>
              <span>{line.label}</span>
              {line.target ? (
                <span className="pmc-target">{line.target}</span>
              ) : null}
              <span
                className={`pmc-state${line.tone ? ` is-${line.tone}` : ""}`}
              >
                {line.tone ? (
                  <Icon
                    id={line.tone === "amber" ? "warning" : "check-circle"}
                    size={14}
                  />
                ) : null}
                {line.state}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="pmc-card-foot">
        <p>{[second, backlogMissingText(shown.orders)].join(" · ")}</p>
        <p>{backlogRefreshedText(backlog, timeZone)}</p>
      </div>
    </section>
  );
}
