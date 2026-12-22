import { t } from "@hum/i18n/web";
import {
  backlogPriorityText,
  NO_CREW,
  priorities,
  type ReportFilterField,
} from "@hum/session";
import { useEffect, useState } from "react";
import { RecordPicker } from "../../shell/RecordPicker.tsx";
import { fieldText } from "./builder-words.ts";
import { SelectField } from "./fields.tsx";
import {
  type RecordFilterField,
  type ReportRecords,
  useRecordList,
} from "./report-records.ts";

interface FilterProps<Field> {
  field: Field;
  value: string | null;
  records: ReportRecords;
  disabled: boolean;
  onChange: (value: string | null) => void;
}

/** A search that changes the filter only when a record is picked or cleared. */
function RecordChoice({
  field,
  value,
  records,
  disabled,
  onChange,
}: FilterProps<RecordFilterField>) {
  const list = useRecordList(records, field);
  const [shown, setShown] = useState(value);
  const [round, setRound] = useState(0);
  useEffect(() => setShown(value), [value]);
  const label = fieldText(field);
  const ready = list.state === "ready";
  const options = ready
    ? [
        ...(field === "crew"
          ? [{ id: NO_CREW, name: t("web.report-builder.filter.noCrew") }]
          : []),
        ...list.options,
      ]
    : [];
  const missing =
    ready && value !== null && !options.some(({ id }) => id === value);
  return (
    <fieldset
      className="rb-record"
      aria-label={label}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        if (shown === value) return;
        setShown(value);
        setRound(round + 1);
      }}
    >
      <RecordPicker
        key={round}
        label={label}
        placeholder={
          list.state === "loading"
            ? t("web.report-builder.filter.loading")
            : t("web.report-builder.filter.all")
        }
        disabled={disabled || !ready}
        error={
          list.state === "failed"
            ? t("web.report-builder.filter.failed")
            : missing
              ? t("web.report-builder.filter.missing")
              : undefined
        }
        options={options}
        value={shown}
        onChange={(id) => {
          setShown(id);
          if (id !== null) onChange(id);
        }}
      />
      {list.state === "failed" ? (
        <button
          type="button"
          className="rb-text-btn"
          onClick={() => records.load(field)}
        >
          {t("web.report-builder.tryAgain")}
        </button>
      ) : value !== null && !disabled ? (
        <button
          type="button"
          className="rb-text-btn"
          aria-label={t("web.report-builder.filter.clearNamed", { label })}
          onClick={() => {
            setRound(round + 1);
            onChange(null);
          }}
        >
          {t("web.report-builder.filter.clear")}
        </button>
      ) : null}
    </fieldset>
  );
}

const ANY = "any";

export function FilterField({
  field,
  ...rest
}: FilterProps<ReportFilterField | "asset_type">) {
  if (field !== "priority") return <RecordChoice field={field} {...rest} />;
  return (
    <SelectField
      label={fieldText(field)}
      value={rest.value ?? ANY}
      disabled={rest.disabled}
      choices={[
        { value: ANY, label: t("web.report-builder.filter.all") },
        ...priorities.map((level) => ({
          value: String(level),
          label: backlogPriorityText(level),
        })),
      ]}
      onChange={(value) => rest.onChange(value === ANY ? null : value)}
    />
  );
}
