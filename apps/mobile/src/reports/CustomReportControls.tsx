import { t } from "@hum/i18n/mobile";
import {
  addDays,
  backlogPriorityText,
  NO_CREW,
  priorities,
  type ReportFilterField,
  siteToday,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import {
  FormSheet,
  OptionSheet,
  Section,
  type SheetOption,
  SkeletonRows,
} from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import { Note } from "../auth/ui";
import {
  LoadFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { usePad } from "../pms/PmPages";
import { HumText, useShell } from "../shell/ui";
import {
  COMMON_DAYS,
  COMPARISONS,
  comparisonText,
  datesOf,
  fieldText,
  filterFields,
  PERIOD_UNITS,
  periodText,
  rangeProblem,
  rangeProblemText,
  type SharedDates,
  sharedFilter,
  withDates,
  withFilter,
} from "./custom-report-model.ts";
import {
  type CustomReportStore,
  hasChanges,
  type OpenReport,
} from "./custom-report-store.ts";
import { type FilterChip, FilterChips } from "./ReportParts";

type Range = { from: string; to: string };
type Sheet =
  | "period"
  | "periodDates"
  | "comparison"
  | "comparisonDates"
  | ReportFilterField;

const ANY = "";

/** The report's period, comparison and filters, for this reader only. */
export function CustomReportControls({
  store,
  state,
  timeZone,
  online,
}: {
  store: CustomReportStore;
  state: OpenReport;
  timeZone: string;
  online: boolean;
}) {
  useComplianceStore(store);
  const { colors, type } = useShell();
  const pad = usePad();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const { charts, dates } = state.definition;
  const shared = dates ?? null;
  const fields = [...new Set(charts.flatMap(filterFields))];
  const period =
    charts
      .map((chart) => datesOf(chart, shared))
      .find((each) => each !== null) ?? null;
  const chosen = fields
    .filter((field) => sharedFilter(charts, field) !== null)
    .join(" ");
  // A filter set in the report or a saved view needs its record's name.
  useEffect(() => {
    if (!online) return;
    for (const field of chosen.split(" "))
      if (isRecordField(field)) void store.loadOptions(field);
  }, [store, online, chosen]);
  useEffect(() => {
    if (!online) setSheet(null);
  }, [online]);

  const valueText = (field: ReportFilterField): string => {
    const value = sharedFilter(charts, field);
    if (value === null) return t("mobile.customReport.filter.all");
    if (field === "priority") {
      const level = priorities.find((each) => String(each) === value);
      return level ? backlogPriorityText(level) : value;
    }
    if (field === "crew" && value === NO_CREW)
      return t("mobile.customReport.filter.noCrew");
    const list = store.options(field);
    const found =
      list.state === "ready" && list.rows.find(({ id }) => id === value);
    return found ? found.name : t("mobile.customReport.filter.chosen");
  };
  const showDates = (next: SharedDates) => {
    setSheet(null);
    void store.change(withDates(next, shared));
  };
  const today = siteToday(new Date(), timeZone);
  const field = fields.find((each) => each === sheet);
  const chip = (
    name: string,
    value: string,
    opens: Sheet,
    chosen = false,
  ): FilterChip => ({
    key: opens,
    label: `${name}, ${value}`,
    shown: t("mobile.customReport.fact", { name, value }),
    chosen,
    onPress: online ? () => setSheet(opens) : undefined,
  });
  const changed = hasChanges(state);
  if (!period && fields.length === 0) return null;
  return (
    <>
      <View style={[pad, { gap: spacing.sm }]}>
        <Section flush title={t("mobile.customReport.filters")} />
        <FilterChips
          chips={[
            ...(period
              ? [
                  chip(
                    t("mobile.customReport.period.label"),
                    periodText(period),
                    "period",
                  ),
                  chip(
                    t("mobile.customReport.comparison.label"),
                    comparisonText(period),
                    "comparison",
                  ),
                ]
              : []),
            ...fields.map((each) =>
              chip(
                fieldText(each),
                valueText(each),
                each,
                sharedFilter(charts, each) !== null,
              ),
            ),
          ]}
          clear={
            changed && online
              ? {
                  label: t("mobile.customReport.clearChanges"),
                  onPress: () => void store.clearChanges(),
                }
              : null
          }
        />
        {changed ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {t("mobile.customReport.ownChanges")}
          </HumText>
        ) : null}
      </View>
      {period && sheet === "period" ? (
        <OptionSheet
          title={t("mobile.customReport.period.label")}
          selected={periodChoice(period)}
          options={[
            ...COMMON_DAYS.map((days) => ({
              id: String(days),
              label: t("mobile.customReport.period.last", { count: days }),
            })),
            ...PERIOD_UNITS.map((unit) => ({
              id: unit,
              label: t(`mobile.customReport.period.${unit}`),
            })),
            { id: "fixed", label: t("mobile.customReport.period.fixed") },
          ]}
          onPick={(id) => {
            const days = COMMON_DAYS.find((each) => String(each) === id);
            const unit = PERIOD_UNITS.find((each) => each === id);
            if (days)
              showDates({ ...period, period: { kind: "rolling", days } });
            else if (unit)
              showDates({ ...period, period: { kind: "to_date", unit } });
            else setSheet("periodDates");
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {period && sheet === "comparison" ? (
        <OptionSheet
          title={t("mobile.customReport.comparison.label")}
          selected={period.comparison.kind}
          options={COMPARISONS.map((kind) => ({
            id: kind,
            label: t(`mobile.customReport.comparison.${kind}`),
          }))}
          onPick={(id) => {
            const kind = COMPARISONS.find((each) => each === id);
            if (!kind) return;
            if (kind === "custom") setSheet("comparisonDates");
            else showDates({ ...period, comparison: { kind } });
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {period && sheet === "periodDates" ? (
        <RangeSheet
          today={today}
          title={t("mobile.customReport.period.label")}
          start={
            period.period.kind === "fixed"
              ? period.period
              : { from: addDays(today, -29), to: today }
          }
          onApply={({ from, to }) =>
            showDates({ ...period, period: { kind: "fixed", from, to } })
          }
          onClose={() => setSheet(null)}
        />
      ) : null}
      {period && sheet === "comparisonDates" ? (
        <RangeSheet
          today={today}
          title={t("mobile.customReport.comparison.label")}
          start={
            period.comparison.kind === "custom"
              ? period.comparison
              : { from: addDays(today, -59), to: addDays(today, -30) }
          }
          onApply={({ from, to }) =>
            showDates({ ...period, comparison: { kind: "custom", from, to } })
          }
          onClose={() => setSheet(null)}
        />
      ) : null}
      {field ? (
        <FilterSheet
          store={store}
          field={field}
          value={sharedFilter(charts, field)}
          onPick={(value) => {
            setSheet(null);
            void store.change(withFilter(field, value));
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );
}

function isRecordField(
  field: string,
): field is Exclude<ReportFilterField, "priority"> {
  return field !== "" && field !== "priority";
}

function periodChoice({ period }: SharedDates): string {
  return period.kind === "rolling"
    ? String(period.days)
    : period.kind === "to_date"
      ? period.unit
      : "fixed";
}

function FilterSheet({
  store,
  field,
  value,
  onPick,
  onClose,
}: {
  store: CustomReportStore;
  field: ReportFilterField;
  value: string | null;
  onPick: (value: string | null) => void;
  onClose: () => void;
}) {
  const records = field === "priority" ? null : field;
  const load = useCallback(() => {
    if (records) void store.loadOptions(records);
  }, [store, records]);
  useEffect(load, [load]);
  const list = records && store.options(records);
  const title = fieldText(field);
  if (list && list.state !== "ready")
    return (
      <FormSheet
        title={title}
        dismiss={{ label: t("mobile.customReport.filter.close") }}
        onClose={onClose}
        androidSystemInsets
      >
        {list.state === "failed" ? (
          <LoadFailed
            title={t("mobile.customReport.filter.failed")}
            body={t("mobile.customReport.filter.failedBody")}
            onRetry={load}
          />
        ) : (
          <SkeletonRows rows={4} />
        )}
      </FormSheet>
    );
  const options: SheetOption[] = list
    ? list.rows.map(({ id, name, code }) => ({
        id,
        label: name,
        detail: code ?? undefined,
      }))
    : priorities.map((level) => ({
        id: String(level),
        label: backlogPriorityText(level),
      }));
  return (
    <OptionSheet
      title={title}
      selected={value ?? ANY}
      options={[
        { id: ANY, label: t("mobile.customReport.filter.all") },
        ...(field === "crew"
          ? [{ id: NO_CREW, label: t("mobile.customReport.filter.noCrew") }]
          : []),
        ...options,
      ]}
      onPick={(id) => onPick(id === ANY ? null : id)}
      onClose={onClose}
    />
  );
}

function RangeSheet({
  title,
  today,
  start,
  onApply,
  onClose,
}: {
  title: string;
  today: string;
  start: Range;
  onApply: (range: Range) => void;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(start.from);
  const [to, setTo] = useState(start.to);
  const problem = rangeProblem(from, to);
  return (
    <FormSheet
      title={title}
      confirm={{
        label: t("mobile.customReport.period.apply"),
        disabled: problem !== null,
        busy: false,
        onPress: () => onApply({ from, to }),
      }}
      onClose={onClose}
    >
      <DateField
        label={t("mobile.customReport.period.from")}
        value={from}
        today={today}
        onChange={setFrom}
      />
      <DateField
        label={t("mobile.customReport.period.to")}
        value={to}
        today={today}
        onChange={setTo}
      />
      {problem ? (
        <Note tone="redline" icon="alert" body={rangeProblemText(problem)} />
      ) : null}
    </FormSheet>
  );
}
