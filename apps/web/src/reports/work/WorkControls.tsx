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
import { clearedOf, pickedIn, pickersFor } from "./work-pickers.ts";
import { typedDatesProblem } from "./work-place.ts";

export type WorkChoices = Record<BacklogFilterField, readonly BacklogChoice[]>;

/** How long a typed date rests before its figures are asked for. */
const TYPING_WAIT = 400;

export function WorkControls({
  dates,
  choice,
  moving,
  days,
  today,
  filters,
  choices,
  fields,
  onDates,
  onTyping,
  onFilters,
  onFilterOpen,
}: {
  dates: WorkDates;
  /** Changes with every choice on the page. */
  choice: string;
  /** An end is moving on the chart. */
  moving: boolean;
  /** The two days asked for, or where a moving end is now. */
  days: ReportDays;
  today: string;
  filters: BacklogFilters;
  choices: WorkChoices;
  fields: RefObject<HTMLDivElement | null>;
  onDates: (dates: WorkDates) => void;
  /** A day is being typed, so an end on its way stays where it was. */
  onTyping: () => void;
  onFilters: (filters: BacklogFilters) => void;
  onFilterOpen: () => void;
}) {
  const [filtering, setFiltering] = useState(false);
  const row = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [seen, setPickers] = useState({ filters, round: 0 });
  const pickers = pickersFor(seen, filters);
  if (pickers !== seen) setPickers(pickers);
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
        <WorkDays
          days={days}
          choice={choice}
          moving={moving}
          today={today}
          fields={fields}
          onDates={onDates}
          onTyping={onTyping}
        />
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          ref={toggle}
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
              key={`${field}:${pickers.round}`}
              label={backlogReportCopy.fields[field]}
              placeholder={backlogReportCopy.all[field]}
              disabled={choices[field].length === 0}
              options={choices[field]}
              value={filters[field]}
              onChange={(id) => {
                const next = { ...filters, [field]: id };
                setPickers(pickedIn(pickers, next));
                onFilters(next);
              }}
            />
          ))}
          {on > 0 ? (
            <button
              type="button"
              className="wkr-plain"
              onClick={() => {
                // This button goes once nothing is left to clear.
                toggle.current?.focus({ preventScroll: true });
                setPickers(clearedOf(pickers, NO_WORK_FILTERS));
                onFilters(NO_WORK_FILTERS);
              }}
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
  choice,
  moving,
  today,
  fields,
  onDates,
  onTyping,
}: {
  days: ReportDays;
  choice: string;
  moving: boolean;
  today: string;
  fields: RefObject<HTMLDivElement | null>;
  onDates: (dates: WorkDates) => void;
  onTyping: () => void;
}) {
  const [typed, setTyped] = useState<ReportDays | null>(null);
  const shown = typed ?? days;
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const error = useId();
  useEffect(() => () => clearTimeout(wait.current), []);
  // Any other choice, or an end that starts to move, replaces what was typed.
  useEffect(() => {
    clearTimeout(wait.current);
    setTyped(null);
  }, [choice]);
  useEffect(() => {
    if (!moving) return;
    clearTimeout(wait.current);
    setTyped(null);
  }, [moving]);
  const type = (next: ReportDays) => {
    onTyping();
    setTyped(next);
    clearTimeout(wait.current);
    if (typedDatesProblem(next, today) === null)
      wait.current = setTimeout(() => {
        setTyped(null);
        onDates(next);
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
