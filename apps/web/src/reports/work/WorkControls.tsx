import { t } from "@hum/i18n/session";
import { t as web } from "@hum/i18n/web";
import {
  type BacklogChoice,
  type BacklogFilterField,
  type BacklogFilters,
  backlogFilterFields,
  backlogReportCopy,
} from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  NO_WORK_FILTERS,
  type WorkDates,
  workFilterCount,
  workPresets,
} from "@hum/session/work-report";
import { workDatesName } from "@hum/session/work-report-words";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { DateField } from "@/date-field.tsx";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { pmComplianceDatesProblemText } from "../../pm-compliance-copy.ts";
import { Icon } from "../../shell/Icon.tsx";
import { RecordPicker } from "../../shell/RecordPicker.tsx";
import { typedDatesProblem } from "./work-place.ts";

export type WorkChoices = Record<BacklogFilterField, readonly BacklogChoice[]>;

/** How long a typed date rests before its figures are asked for. */
const TYPING_WAIT = 400;

export function WorkControls({
  dates,
  days,
  today,
  filters,
  choices,
  fields,
  onDates,
  onFilters,
  onFilterOpen,
}: {
  dates: WorkDates;
  /** The two days asked for, or where a moving end is now. */
  days: ReportDays;
  today: string;
  filters: BacklogFilters;
  choices: WorkChoices;
  fields: RefObject<HTMLDivElement | null>;
  onDates: (dates: WorkDates) => void;
  onFilters: (filters: BacklogFilters) => void;
  onFilterOpen: () => void;
}) {
  const [filtering, setFiltering] = useState(false);
  const row = useId();
  const on = workFilterCount(filters);
  const name = web("web.activity.filter");
  return (
    <>
      <div className="wkr-controls">
        <MenuTrigger>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-description={web("web.reports-overview.changePeriod")}
          >
            {workDatesName(dates)}
            <Icon id="chevron-down" size={14} />
          </button>
          <Menu
            aria-label={web("web.reports-overview.period")}
            selectionMode="single"
            selectedKeys={typeof dates === "string" ? [dates] : []}
          >
            {workPresets.map((preset) => (
              <MenuItem
                key={preset}
                id={preset}
                onAction={() => onDates(preset)}
              >
                {workDatesName(preset)}
              </MenuItem>
            ))}
          </Menu>
        </MenuTrigger>
        <WorkDays days={days} today={today} fields={fields} onDates={onDates} />
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-expanded={filtering}
          aria-controls={filtering ? row : undefined}
          data-on={on > 0 || undefined}
          onClick={() => {
            onFilterOpen();
            setFiltering(!filtering);
          }}
        >
          <Icon id="filter" size={16} />
          {on > 0 ? `${name} · ${on}` : name}
        </button>
      </div>
      {filtering ? (
        <div className="wkr-filters pmc-filters" id={row}>
          {backlogFilterFields.map((field) => (
            <RecordPicker
              key={`${field}:${on === 0}`}
              label={backlogReportCopy.fields[field]}
              placeholder={backlogReportCopy.all[field]}
              disabled={choices[field].length === 0}
              options={choices[field]}
              value={filters[field]}
              onChange={(id) => onFilters({ ...filters, [field]: id })}
            />
          ))}
          {on > 0 ? (
            <button
              type="button"
              className="wkr-plain"
              onClick={() => onFilters(NO_WORK_FILTERS)}
            >
              {backlogReportCopy.clearFilters}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** From and To. A day still being typed changes nothing but the field. */
function WorkDays({
  days,
  today,
  fields,
  onDates,
}: {
  days: ReportDays;
  today: string;
  fields: RefObject<HTMLDivElement | null>;
  onDates: (dates: WorkDates) => void;
}) {
  const [typed, setTyped] = useState<ReportDays | null>(null);
  const shown = typed ?? days;
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const error = useId();
  useEffect(() => () => clearTimeout(wait.current), []);
  // Dates chosen another way replace what was typed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of the days counts.
  useEffect(() => {
    clearTimeout(wait.current);
    setTyped(null);
  }, [days.from, days.to]);
  const type = (next: ReportDays) => {
    setTyped(next);
    clearTimeout(wait.current);
    if (typedDatesProblem(next, today) === null)
      wait.current = setTimeout(() => {
        if (next.from === days.from && next.to === days.to) setTyped(null);
        else onDates(next);
      }, TYPING_WAIT);
  };
  const found = typedDatesProblem(shown, today);
  const problem = typeof found === "object" ? found : null;
  const field = (end: "start" | "end") => {
    const part = end === "start" ? "from" : "to";
    const wrong = problem?.end === end;
    return (
      <div className="wkr-day" data-end={end}>
        <span aria-hidden="true">{t(`session.work-report.${part}`)}</span>
        <DateField
          aria-label={t(`session.work-report.${part}`)}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? error : undefined}
          required
          value={shown[part]}
          max={today}
          today={today}
          from={shown.from}
          to={shown.to}
          onChange={(event) => type({ ...shown, [part]: event.target.value })}
        />
      </div>
    );
  };
  return (
    <div className="wkr-days" ref={fields}>
      {field("start")}
      {field("end")}
      {problem ? (
        <p className="wkr-day-error" id={error} role="alert">
          {pmComplianceDatesProblemText(problem.problem)}
        </p>
      ) : null}
    </div>
  );
}
