import { t } from "@hum/i18n/mobile";
import {
  addDays,
  backlogPriorityText,
  dayWithYear,
  NO_CREW,
  priorities,
  type ReportFilterField,
  siteToday,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  Section,
  type SheetOption,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { ChoiceField, FieldGroup, Note } from "../auth/ui";
import { calendarDay } from "../pm-compliance/model.ts";
import {
  LoadFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { useShell } from "../shell/ui";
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
  const row = (label: string, value: string, opens: Sheet) => (
    <InfoRow
      key={opens}
      plain={!online}
      label={label}
      detail={value}
      onPress={online ? () => setSheet(opens) : undefined}
    />
  );
  if (!period && fields.length === 0) return null;
  return (
    <>
      <Section
        title={t("mobile.customReport.filters")}
        foot={
          hasChanges(state) ? t("mobile.customReport.ownChanges") : undefined
        }
      >
        {period
          ? row(
              t("mobile.customReport.period.label"),
              periodText(period),
              "period",
            )
          : null}
        {period
          ? row(
              t("mobile.customReport.comparison.label"),
              comparisonText(period),
              "comparison",
            )
          : null}
        {fields.map((each) => row(fieldText(each), valueText(each), each))}
        {hasChanges(state) && online ? (
          <TextAction
            label={t("mobile.customReport.clearChanges")}
            onPress={() => void store.clearChanges()}
          />
        ) : null}
      </Section>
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
  start,
  onApply,
  onClose,
}: {
  title: string;
  start: Range;
  onApply: (range: Range) => void;
  onClose: () => void;
}) {
  const { platform } = useShell();
  const [from, setFrom] = useState(start.from);
  const [to, setTo] = useState(start.to);
  const [choosing, setChoosing] = useState<"from" | "to" | null>(null);
  const problem = rangeProblem(from, to);
  const field = (which: "from" | "to") => {
    const day = which === "from" ? from : to;
    const set = which === "from" ? setFrom : setTo;
    const value = new Date(`${day}T12:00:00`);
    const choose = () => {
      if (platform === "android")
        DateTimePickerAndroid.open({
          mode: "date",
          value,
          onValueChange: (_, date) => set(calendarDay(date)),
        });
      else setChoosing((was) => (was === which ? null : which));
    };
    return (
      <View key={which} style={styles.day}>
        <FieldGroup>
          <ChoiceField
            label={t(`mobile.customReport.period.${which}`)}
            value={dayWithYear(day)}
            onPress={choose}
          />
        </FieldGroup>
        {platform === "ios" && choosing === which ? (
          <DateTimePicker
            mode="date"
            display="inline"
            value={value}
            onValueChange={(_, date) => set(calendarDay(date))}
          />
        ) : null}
      </View>
    );
  };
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
      {field("from")}
      {field("to")}
      {problem ? (
        <Note tone="redline" icon="alert" body={rangeProblemText(problem)} />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  day: { gap: spacing.sm },
});
