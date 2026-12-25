import { t } from "@hum/i18n/web";
import {
  type CombinedReportField,
  type CreditMethod,
  combinedFilterText,
  combinedMeasureText,
  creditMethods,
  creditMethodText,
  dayIn,
  MAX_COMBINED_FILTERS,
  MAX_COMBINED_MEASURES,
  MAX_COMBINED_TEXT,
  MAX_REPORT_NAME,
  PM_COMPLIANCE_DAYS,
  type ReportCombination,
  type ReportFilter,
  reportChartChoices,
  reportCombinationPeriod,
  workOrderActivities,
  workOrderActivityText,
} from "@hum/session";
import { useId, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { DateField } from "@/date-field.tsx";
import { LoadFailed } from "../../shell/States.tsx";
import { useLeftCheck } from "../../shell/useLeftCheck.ts";
import {
  DaysField,
  inOrder,
  Section,
  SegmentField,
  SelectField,
  TextField,
} from "../builder/fields.tsx";
import { type CombinedApi, createCombinedApi } from "./combined-api.ts";
import {
  addFilter,
  type CombinationChange,
  changedCombination,
  type FilterDraft,
  filterOf,
  groupBy,
  hasMeasure,
  isBackwards,
  newFilterDraft,
  recordMeasures,
  removeFilter,
  setActivity,
  toggleMeasure,
} from "./combined-edits.ts";
import { canRetry } from "./combined-loader.ts";
import { calculationChoices, fieldChoices } from "./combined-words.ts";
import { useCombinedFields } from "./useCombined.ts";

const ownApi = createCombinedApi();
const NONE = "";
const FIXED = "fixed";

type Change = (change: CombinationChange) => void;

interface SettingsProps {
  item: ReportCombination;
  fields: readonly CombinedReportField[];
  timeZone: string;
  disabled: boolean;
  onChange: Change;
  onRemove: () => void;
}
type PartProps = Pick<
  SettingsProps,
  "item" | "fields" | "disabled" | "onChange"
>;

function ValueInput({
  label,
  type,
  value,
  onChange,
}: {
  label: string;
  type: "text" | "number";
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="hum-field rb-field">
      <label htmlFor={id} className="hum-label">
        {label}
      </label>
      <input
        id={id}
        className="hum-input"
        type={type}
        step={type === "number" ? "any" : undefined}
        autoComplete="off"
        maxLength={type === "text" ? MAX_COMBINED_TEXT : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

interface ValueProps {
  field: CombinedReportField;
  draft: FilterDraft;
  /** The site's own day. */
  today: string;
  onDraft: (draft: FilterDraft) => void;
}

/** Either end can stay open, so each can be cleared. */
function DateRange({ field, draft, today, onDraft }: ValueProps) {
  const id = useId();
  const pair = useRef<HTMLDivElement>(null);
  const { error, leave } = useLeftCheck(
    isBackwards(field, draft)
      ? t("web.report-builder.period.wrongOrder")
      : null,
  );
  return (
    <div ref={pair} className="rb-days">
      {(["from", "to"] as const).map((end) => {
        const wrong = end === "to" ? error : null;
        return (
          <div key={end} className="hum-field rb-field">
            <label htmlFor={`${id}-${end}`} className="hum-label">
              {t(`web.report-combined.filter.${end}`)}
            </label>
            <DateField
              id={`${id}-${end}`}
              today={today}
              value={draft[end]}
              from={draft.from}
              to={draft.to}
              aria-invalid={wrong ? true : undefined}
              aria-describedby={wrong ? `${id}-error` : undefined}
              onChange={(event) =>
                onDraft({ ...draft, [end]: event.target.value })
              }
              onBlur={(event) => {
                if (!pair.current?.contains(event.relatedTarget)) leave();
              }}
            />
            {wrong ? (
              <p id={`${id}-error`} className="hum-field-error" role="alert">
                {wrong}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function FilterValue(props: ValueProps) {
  const id = useId();
  const { field, draft, today, onDraft } = props;
  const { kind } = field;
  const type = kind === "number" ? kind : "text";
  if (draft.mode === "range" && kind === "date")
    return <DateRange {...props} />;
  if (draft.mode === "range")
    return (
      <div className="rb-pair">
        {(["from", "to"] as const).map((end) => (
          <ValueInput
            key={end}
            label={t(`web.report-combined.filter.${end}`)}
            type={type}
            value={draft[end]}
            onChange={(text) => onDraft({ ...draft, [end]: text })}
          />
        ))}
      </div>
    );
  if (kind === "choice")
    return (
      <fieldset className="rb-group">
        <legend className="hum-label">
          {t("web.report-combined.filter.anyOf")}
        </legend>
        {(field.options ?? []).map(({ id, label }) => (
          <Checkbox
            key={id}
            isSelected={draft.picked.includes(id)}
            onChange={(on) =>
              onDraft({
                ...draft,
                picked: on
                  ? [...draft.picked, id]
                  : draft.picked.filter((each) => each !== id),
              })
            }
          >
            {label}
          </Checkbox>
        ))}
      </fieldset>
    );
  if (kind === "boolean")
    return (
      <SelectField
        label={t("web.report-combined.filter.value")}
        value={draft.text}
        choices={[
          { value: NONE, label: t("web.report-combined.filter.choose") },
          { value: "true", label: t("web.report-combined.filter.yes") },
          { value: "false", label: t("web.report-combined.filter.no") },
        ]}
        onChange={(text) => onDraft({ ...draft, text })}
      />
    );
  if (kind === "date")
    return (
      <div className="hum-field rb-field">
        <label htmlFor={id} className="hum-label">
          {t("web.report-combined.filter.value")}
        </label>
        <DateField
          id={id}
          today={today}
          value={draft.text}
          onChange={(event) => onDraft({ ...draft, text: event.target.value })}
        />
      </div>
    );
  return (
    <ValueInput
      label={t("web.report-combined.filter.value")}
      type={type}
      value={draft.text}
      onChange={(text) => onDraft({ ...draft, text })}
    />
  );
}

function NewFilter({
  fields,
  today,
  onAdd,
}: {
  fields: readonly CombinedReportField[];
  today: string;
  onAdd: (filter: ReportFilter) => void;
}) {
  const [fieldId, setFieldId] = useState(NONE);
  const [draft, setDraft] = useState<FilterDraft>(newFilterDraft("text"));
  const [wrong, setWrong] = useState(false);
  const field = fields.find(({ id }) => id === fieldId);
  const pick = (id: string) => {
    setFieldId(id);
    setWrong(false);
    setDraft(
      newFilterDraft(fields.find((each) => each.id === id)?.kind ?? "text"),
    );
  };
  const add = () => {
    // The pair of dates says so itself.
    if (field && isBackwards(field, draft)) return;
    const filter = field && filterOf(field, draft);
    setWrong(!filter);
    if (!filter) return;
    onAdd(filter);
    pick(NONE);
  };
  return (
    <div className="rc-value">
      <SelectField
        label={t("web.report-combined.filter.add")}
        value={fieldId}
        choices={[
          { value: NONE, label: t("web.report-combined.field.choose") },
          ...fieldChoices(fields, "filter"),
        ]}
        onChange={pick}
      />
      {field ? (
        <>
          {field.kind === "number" || field.kind === "date" ? (
            <SegmentField
              label={t("web.report-combined.filter.match")}
              value={draft.mode}
              choices={[
                {
                  value: "range",
                  label: t("web.report-combined.filter.mode.range"),
                },
                { value: "is", label: t("web.report-combined.filter.mode.is") },
              ]}
              onChange={(mode) => setDraft({ ...draft, mode })}
            />
          ) : null}
          <FilterValue
            field={field}
            draft={draft}
            today={today}
            onDraft={(next) => {
              setWrong(false);
              setDraft(next);
            }}
          />
          {wrong ? (
            <p className="hum-field-error" role="alert">
              {t("web.report-combined.filter.needsValue")}
            </p>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={add}
          >
            {t("web.report-combined.filter.apply")}
          </button>
        </>
      ) : null}
    </div>
  );
}

function Filters({
  item,
  fields,
  timeZone,
  disabled,
  onChange,
}: PartProps & Pick<SettingsProps, "timeZone">) {
  const { filters } = item.report;
  return (
    <>
      <p className="hum-field-help">{t("web.report-combined.filter.help")}</p>
      {filters.length > 0 ? (
        <ul className="rb-list">
          {inOrder(filters).map(({ item: filter, at, key }) => {
            const text = combinedFilterText(filter, fields);
            return (
              <li key={key}>
                <span>{text}</span>
                <button
                  type="button"
                  className="rb-text-btn"
                  aria-label={t("web.report-combined.removeNamed", {
                    name: text,
                  })}
                  disabled={disabled}
                  onClick={() => onChange((now) => removeFilter(now, at))}
                >
                  {t("web.report-combined.remove")}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {disabled || filters.length >= MAX_COMBINED_FILTERS ? null : (
        <NewFilter
          fields={fields}
          today={dayIn(timeZone, new Date())}
          onAdd={(filter) => onChange((now) => addFilter(now, filter))}
        />
      )}
    </>
  );
}

function Measures({ item, fields, disabled, onChange }: PartProps) {
  const { measures } = item.report;
  const full = measures.length >= MAX_COMBINED_MEASURES;
  const calculated = measures.filter((measure) => "field" in measure);
  const add = (choice: string) => {
    const at = choice.indexOf(":");
    const kind = choice.slice(0, at);
    const field = choice.slice(at + 1);
    if (kind !== "sum" && kind !== "average") return;
    onChange((now) =>
      hasMeasure(now, { kind, field })
        ? now
        : toggleMeasure(now, { kind, field }),
    );
  };
  return (
    <>
      <fieldset className="rb-group" disabled={disabled}>
        <legend className="hum-label">
          {t("web.report-combined.measure.label")}
        </legend>
        {inOrder(recordMeasures).map(({ item: measure, key }) => {
          const on = hasMeasure(item, measure);
          return (
            <Checkbox
              key={key}
              isSelected={on}
              isDisabled={disabled || (on ? measures.length === 1 : full)}
              onChange={() => onChange((now) => toggleMeasure(now, measure))}
            >
              {combinedMeasureText(measure, fields)}
            </Checkbox>
          );
        })}
      </fieldset>
      {calculated.length > 0 ? (
        <ul className="rb-list">
          {inOrder(calculated).map(({ item: measure, key }) => {
            const text = combinedMeasureText(measure, fields);
            return (
              <li key={key}>
                <span>{text}</span>
                <button
                  type="button"
                  className="rb-text-btn"
                  aria-label={t("web.report-combined.removeNamed", {
                    name: text,
                  })}
                  disabled={disabled || measures.length === 1}
                  onClick={() => onChange((now) => toggleMeasure(now, measure))}
                >
                  {t("web.report-combined.remove")}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <SelectField
        label={t("web.report-combined.measure.calculate")}
        value={NONE}
        disabled={disabled || full}
        help={
          full
            ? t("web.report-combined.measure.full", {
                count: MAX_COMBINED_MEASURES,
              })
            : undefined
        }
        choices={[
          { value: NONE, label: t("web.report-combined.field.choose") },
          ...calculationChoices(fields),
        ]}
        onChange={add}
      />
    </>
  );
}

function Dates({
  item: { dates },
  timeZone,
  disabled,
  onChange,
}: Pick<SettingsProps, "item" | "timeZone" | "disabled" | "onChange">) {
  const setDates = (next: ReportCombination["dates"]) =>
    onChange((now) => ({ ...now, dates: next }));
  return (
    <>
      <SelectField
        label={t("web.report-builder.period.label")}
        help={t("web.report-combined.datesHelp")}
        value={dates.kind === "fixed" ? FIXED : String(dates.days)}
        disabled={disabled}
        choices={[
          ...PM_COMPLIANCE_DAYS.map((days) => ({
            value: String(days),
            label: t("web.report-builder.period.last", { count: days }),
          })),
          { value: FIXED, label: t("web.report-builder.period.fixed") },
        ]}
        onChange={(choice) => {
          const days = PM_COMPLIANCE_DAYS.find(
            (each) => String(each) === choice,
          );
          setDates(
            days === undefined
              ? {
                  kind: "fixed",
                  ...reportCombinationPeriod(
                    dates,
                    dayIn(timeZone, new Date()),
                  ),
                }
              : { kind: "days", days },
          );
        }}
      />
      {dates.kind === "fixed" ? (
        <DaysField
          label={t("web.report-builder.period.fixed")}
          value={dates}
          disabled={disabled}
          onCommit={({ from, to }) => setDates({ kind: "fixed", from, to })}
        />
      ) : null}
    </>
  );
}

/** Every setting of one combination, once the site's fields are known. */
export function CombinedSettings({
  item,
  fields,
  timeZone,
  disabled,
  onChange,
  onRemove,
}: SettingsProps) {
  const [refused, setRefused] = useState(false);
  const change: Change = (make) => {
    setRefused(changedCombination(item, make) === null);
    onChange(make);
  };
  const part = { item, fields, disabled, onChange: change };
  const { report, credit, chart } = item;
  const known = fields.some(({ id }) => id === report.group);
  return (
    <div className="rb-panel">
      <p className="rb-note">{t("web.report-combined.how")}</p>
      {refused ? (
        <p className="hum-field-error" role="alert">
          {t("web.report-combined.refused")}
        </p>
      ) : null}
      <TextField
        label={t("web.report-combined.title")}
        value={item.title ?? ""}
        placeholder={t("web.report-combined.untitled")}
        maxLength={MAX_REPORT_NAME}
        disabled={disabled}
        onCommit={(title) =>
          change((now) => ({ ...now, title: title || null }))
        }
      />
      <SelectField
        label={t("web.report-combined.activity")}
        value={report.activity}
        disabled={disabled}
        choices={workOrderActivities.map((activity) => ({
          value: activity,
          label: workOrderActivityText(activity),
        }))}
        onChange={(activity) => change((now) => setActivity(now, activity))}
      />
      <Measures {...part} />
      <SelectField
        label={t("web.report-builder.chart.group")}
        value={report.group ?? NONE}
        disabled={disabled}
        choices={[
          { value: NONE, label: t("web.report-builder.chart.noGroup") },
          ...(report.group !== null && !known
            ? [
                {
                  value: report.group,
                  label: t("web.report-combined.field.missing"),
                  disabled: true,
                },
              ]
            : []),
          ...fieldChoices(fields, "group"),
        ]}
        onChange={(group) => change((now) => groupBy(now, group || null))}
      />
      <SegmentField
        label={t("web.report-builder.chart.type")}
        value={chart}
        disabled={disabled}
        choices={reportChartChoices(report).map((choice) => ({
          value: choice.chart,
          label: t(`web.report-builder.view.${choice.chart}`),
          disabled: choice.problem !== null,
        }))}
        onChange={(next) => change((now) => ({ ...now, chart: next }))}
      />
      {report.group === null ? (
        <p className="hum-field-help">{t("web.report-combined.needsGroup")}</p>
      ) : null}
      <Section title={t("web.report-builder.section.dates")} open>
        <Dates {...part} timeZone={timeZone} />
      </Section>
      <Section title={t("web.report-builder.section.filters")} open>
        <Filters {...part} timeZone={timeZone} />
      </Section>
      <Section title={t("web.report-combined.credit.title")} open>
        <SelectField<CreditMethod | "">
          label={t("web.report-combined.credit.label")}
          help={t("web.report-combined.credit.help")}
          value={credit ?? NONE}
          disabled={disabled}
          choices={[
            { value: NONE, label: t("web.report-combined.credit.none") },
            ...creditMethods.map((method) => ({
              value: method,
              label: creditMethodText(method),
            })),
          ]}
          onChange={(method) =>
            change((now) => ({ ...now, credit: method || null }))
          }
        />
      </Section>
      <button
        type="button"
        className="rb-text-btn"
        disabled={disabled}
        onClick={onRemove}
      >
        {t("web.report-combined.removeAll")}
      </button>
    </div>
  );
}

/** The settings beside the report. Mount it with the combination's id as its key. */
export function CombinedPanel({
  site,
  api = ownApi,
  ...props
}: Omit<SettingsProps, "fields"> & { site: string; api?: CombinedApi }) {
  const { value, problem, retry } = useCombinedFields(site, api);
  if (value) return <CombinedSettings {...props} fields={value} />;
  if (!problem)
    return (
      <p className="rb-note" role="status">
        {t("web.report-combined.fieldsLoading")}
      </p>
    );
  return (
    <LoadFailed
      title={t("web.report-combined.fieldsFailed")}
      body={t(`web.report-combined.problem.${problem}`)}
      offline={problem === "no_connection"}
      onRetry={canRetry(problem) ? retry : undefined}
    />
  );
}
