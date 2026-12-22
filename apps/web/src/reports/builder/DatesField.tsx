import { t } from "@hum/i18n/web";
import { addDays, siteToday } from "@hum/session";
import { useState } from "react";
import type { SharedDates } from "./builder-edits.ts";
import { comparisonText } from "./builder-words.ts";
import { DaysField, NumberField, SelectField } from "./fields.tsx";

type Period = SharedDates["period"];
type Comparison = SharedDates["comparison"];

const COMMON_DAYS = [7, 30, 90, 365] as const;
const UNITS = ["week", "month", "quarter", "year"] as const;
const COMPARISONS = [
  "none",
  "matched_elapsed",
  "full_previous",
  "custom",
] as const;
const MOST_DAYS = 3660;

const lastDays = (timeZone: string, days: number, before = 0) => {
  const to = addDays(siteToday(new Date(), timeZone), -before);
  return { from: addDays(to, 1 - days), to };
};

export const OPENING_DATES: SharedDates = {
  period: { kind: "rolling", days: 30 },
  comparison: { kind: "matched_elapsed" },
};

/** What a figure is compared with. `none` leaves the figure on its own. */
export function ComparisonField({
  value,
  timeZone,
  disabled = false,
  onChange,
}: {
  value: Comparison;
  timeZone: string;
  disabled?: boolean;
  onChange: (value: Comparison) => void;
}) {
  return (
    <>
      <SelectField
        label={t("web.report-builder.comparison.label")}
        value={value.kind}
        disabled={disabled}
        choices={COMPARISONS.map((kind) => ({
          value: kind,
          label: comparisonText(kind),
        }))}
        onChange={(kind) =>
          onChange(
            kind === "custom"
              ? { kind, ...lastDays(timeZone, 30, 30) }
              : { kind },
          )
        }
      />
      {value.kind === "custom" ? (
        <DaysField
          label={t("web.report-builder.comparison.custom")}
          value={value}
          disabled={disabled}
          onCommit={(days) => onChange({ kind: "custom", ...days })}
        />
      ) : null}
    </>
  );
}

const choiceOf = (period: Period): string =>
  period.kind === "rolling"
    ? String(period.days)
    : period.kind === "to_date"
      ? period.unit
      : period.kind;

export function DatesField({
  value,
  timeZone,
  disabled = false,
  onChange,
}: {
  value: SharedDates;
  timeZone: string;
  disabled?: boolean;
  onChange: (value: SharedDates) => void;
}) {
  const { period } = value;
  const [counting, setCounting] = useState(false);
  const common = COMMON_DAYS.some((days) => String(days) === choiceOf(period));
  const custom = period.kind === "rolling" && (counting || !common);
  const change = (next: Period) => onChange({ ...value, period: next });
  return (
    <>
      <SelectField
        label={t("web.report-builder.period.label")}
        value={custom ? "days" : choiceOf(period)}
        disabled={disabled}
        choices={[
          ...COMMON_DAYS.map((days) => ({
            value: String(days),
            label: t("web.report-builder.period.last", { count: days }),
          })),
          ...UNITS.map((unit) => ({
            value: unit,
            label: t(`web.report-builder.period.${unit}`),
          })),
          { value: "days", label: t("web.report-builder.period.days") },
          { value: "fixed", label: t("web.report-builder.period.fixed") },
        ]}
        onChange={(choice) => {
          setCounting(choice === "days");
          const unit = UNITS.find((each) => each === choice);
          if (unit) change({ kind: "to_date", unit });
          else if (choice === "fixed")
            change({ kind: "fixed", ...lastDays(timeZone, 30) });
          else if (choice !== "days")
            change({ kind: "rolling", days: Number(choice) });
          else if (period.kind !== "rolling")
            change({ kind: "rolling", days: 14 });
        }}
      />
      {custom && period.kind === "rolling" ? (
        <NumberField
          label={t("web.report-builder.period.count")}
          value={period.days}
          min={1}
          max={MOST_DAYS}
          whole
          disabled={disabled}
          onCommit={(days) => {
            if (days !== null) change({ kind: "rolling", days });
          }}
        />
      ) : null}
      {period.kind === "fixed" ? (
        <DaysField
          label={t("web.report-builder.period.fixed")}
          value={period}
          disabled={disabled}
          onCommit={(days) => change({ kind: "fixed", ...days })}
        />
      ) : null}
      <ComparisonField
        value={value.comparison}
        timeZone={timeZone}
        disabled={disabled}
        onChange={(comparison) => onChange({ ...value, comparison })}
      />
    </>
  );
}
