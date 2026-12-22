import { t } from "@hum/i18n/web";
import {
  FORMULA_LIMITS,
  type FormulaClasses,
  type FormulaComparison,
  type FormulaCondition,
  type FormulaExpression,
  type FormulaFormat,
  formulaFunctions,
  formulaTones,
  formulaUnitText,
  MAX_FORMULA_DESCRIPTION,
  MAX_REPORT_NAME,
  REPORT_MEASURES,
  type ReportCalculation,
  type ReportFormulaChoice,
  type ReportMeasure,
  reportFormulaInputs,
  type SavedReportFormula,
} from "@hum/session";
import { useEffect, useId, useState } from "react";
import { Switch } from "@/switch.tsx";
import { ComparisonField } from "./DatesField.tsx";
import { FormulaPicker, FormulaSaver } from "./FormulaLibrary.tsx";
import {
  type Choice,
  inOrder,
  SegmentField,
  SelectField,
  TextField,
} from "./fields.tsx";
import {
  allowsFunction,
  type ConditionKind,
  changeExpression,
  checkCalculation,
  type ExpressionKind,
  type FormulaInputs,
  type FormulaPlace,
  newCondition,
} from "./formula-edits.ts";
import { type FormulaLibrary, startCalculation } from "./formula-library.ts";

const MAX_NUMBER = 18;
const COMPARISONS: readonly FormulaComparison[] = [
  "lt",
  "lte",
  "eq",
  "neq",
  "gte",
  "gt",
];
const UNITS = ["number", "percent", "hours", "work_orders", "records"] as const;

interface PartProps<T> {
  label: string;
  value: T;
  inputs: FormulaInputs;
  place: FormulaPlace;
  advanced: boolean;
  /** The formula's own classes, for a format to name. */
  classes: readonly string[];
  onChange: (value: T) => void;
}

function AmountField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      label={label}
      value={value}
      maxLength={MAX_NUMBER}
      onCommit={onChange}
    />
  );
}

function WhereField({
  value,
  onChange,
  ...part
}: Omit<PartProps<FormulaCondition | null>, "label" | "place">) {
  return (
    <>
      <Switch
        labelPlacement="start"
        isSelected={value !== null}
        onChange={(on) =>
          onChange(on ? newCondition("compare", part.inputs, "record") : null)
        }
      >
        {t("web.report-builder.formula.onlySome")}
      </Switch>
      {value ? (
        <ConditionField
          {...part}
          label={t("web.report-builder.formula.where")}
          place="record"
          value={value}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

function ExpressionField({
  label,
  value,
  onChange,
  ...part
}: PartProps<FormulaExpression>) {
  const { inputs, place, advanced } = part;
  const functions = formulaFunctions(true);
  const offered = new Set(formulaFunctions(advanced).map(({ kind }) => kind));
  const help = functions.find(({ kind }) => kind === value.kind)?.help;
  const choices: Choice<ExpressionKind>[] = [
    ...(place === "format"
      ? [
          {
            value: "result" as const,
            label: t("web.report-builder.formula.kind.result"),
          },
        ]
      : []),
    ...(place === "record"
      ? [
          {
            value: "field" as const,
            label: t("web.report-builder.formula.kind.field"),
          },
        ]
      : []),
    { value: "number", label: t("web.report-builder.formula.kind.number") },
    ...functions
      .filter(
        ({ kind }) =>
          kind === value.kind ||
          (offered.has(kind) && allowsFunction(kind, place)),
      )
      .map(({ kind, name }) => ({ value: kind, label: name })),
  ];
  return (
    <fieldset className="rb-part">
      <legend className="sr-only">{label}</legend>
      <SelectField
        label={label}
        value={value.kind}
        choices={choices}
        help={help}
        onChange={(kind) =>
          onChange(changeExpression(value, kind, inputs, place))
        }
      />
      <ExpressionParts value={value} onChange={onChange} {...part} />
    </fieldset>
  );
}

function ExpressionParts({
  value,
  onChange,
  ...part
}: Omit<PartProps<FormulaExpression>, "label">) {
  switch (value.kind) {
    case "result":
      return null;
    case "number": {
      const { unit } = value;
      return (
        <div className="rb-pair">
          <AmountField
            label={t("web.report-builder.formula.amount")}
            value={value.value}
            onChange={(amount) => onChange({ ...value, value: amount })}
          />
          <SelectField
            label={t("web.report-builder.formula.unit")}
            value={unit.kind === "money" ? "money" : unit.kind}
            choices={[
              ...(unit.kind === "money"
                ? [{ value: "money" as const, label: unit.currency }]
                : []),
              ...UNITS.map((kind) => ({
                value: kind,
                label: formulaUnitText({ kind }),
              })),
            ]}
            onChange={(kind) => {
              if (kind !== "money") onChange({ ...value, unit: { kind } });
            }}
          />
        </div>
      );
    }
    case "field":
      return (
        <SelectField
          label={t("web.report-builder.formula.field")}
          value={value.field}
          choices={part.inputs.fields.map(({ id, label, access }) => ({
            value: id,
            label,
            disabled: access === "restricted",
          }))}
          onChange={(field) => onChange({ kind: "field", field })}
        />
      );
    case "count":
      return (
        <WhereField
          {...part}
          value={value.where}
          onChange={(where) => onChange({ kind: "count", where })}
        />
      );
    case "sum":
    case "average":
    case "smallest":
    case "largest":
      return (
        <>
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.of")}
            place="record"
            value={value.of}
            onChange={(of) => onChange({ ...value, of })}
          />
          <WhereField
            {...part}
            value={value.where}
            onChange={(where) => onChange({ ...value, where })}
          />
        </>
      );
    case "if":
      return (
        <>
          <ConditionField
            {...part}
            label={t("web.report-builder.formula.when")}
            value={value.when}
            onChange={(when) => onChange({ ...value, when })}
          />
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.yes")}
            value={value.yes}
            onChange={(yes) => onChange({ ...value, yes })}
          />
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.no")}
            value={value.no}
            onChange={(no) => onChange({ ...value, no })}
          />
        </>
      );
    default:
      return (
        <>
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.first")}
            value={value.left}
            onChange={(left) => onChange({ ...value, left })}
          />
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.second")}
            value={value.right}
            onChange={(right) => onChange({ ...value, right })}
          />
        </>
      );
  }
}

function ConditionField({
  label,
  value,
  onChange,
  ...part
}: PartProps<FormulaCondition>) {
  const { inputs, place, advanced, classes } = part;
  const kinds: ConditionKind[] = [
    "compare",
    "known",
    ...(advanced || value.kind === "range" ? (["range"] as const) : []),
    ...(place === "format" && classes.length > 0 ? (["class"] as const) : []),
    ...(advanced || value.kind === "and" || value.kind === "or"
      ? (["and", "or"] as const)
      : []),
  ];
  return (
    <fieldset className="rb-part">
      <legend className="sr-only">{label}</legend>
      <SelectField
        label={label}
        value={value.kind}
        choices={kinds.map((kind) => ({
          value: kind,
          label: t(`web.report-builder.condition.${kind}`),
        }))}
        onChange={(kind) => {
          if (kind === value.kind) return;
          const joins = kind === "and" || kind === "or";
          onChange(
            joins
              ? {
                  kind,
                  of:
                    value.kind === "and" || value.kind === "or"
                      ? value.of
                      : [value],
                }
              : kind === "class"
                ? { kind, name: classes[0] ?? "" }
                : newCondition(kind, inputs, place),
          );
        }}
      />
      <ConditionParts value={value} onChange={onChange} {...part} />
    </fieldset>
  );
}

function ConditionParts({
  value,
  onChange,
  ...part
}: Omit<PartProps<FormulaCondition>, "label">) {
  switch (value.kind) {
    case "compare":
      return (
        <>
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.first")}
            value={value.left}
            onChange={(left) => onChange({ ...value, left })}
          />
          <SelectField
            label={t("web.report-builder.condition.op")}
            value={value.op}
            choices={COMPARISONS.map((op) => ({
              value: op,
              label: t(`web.report-builder.op.${op}`),
            }))}
            onChange={(op) => onChange({ ...value, op })}
          />
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.second")}
            value={value.right}
            onChange={(right) => onChange({ ...value, right })}
          />
        </>
      );
    case "known":
      return (
        <ExpressionField
          {...part}
          label={t("web.report-builder.formula.of")}
          value={value.of}
          onChange={(of) => onChange({ ...value, of })}
        />
      );
    case "range":
      return (
        <>
          <ExpressionField
            {...part}
            label={t("web.report-builder.formula.of")}
            value={value.of}
            onChange={(of) => onChange({ ...value, of })}
          />
          {(["from", "to"] as const).map((end) => {
            const bound = value[end];
            return (
              <div className="rb-bound" key={end}>
                <AmountField
                  label={t(`web.report-builder.range.${end}`)}
                  value={bound?.value ?? ""}
                  onChange={(amount) =>
                    onChange({
                      ...value,
                      [end]: amount
                        ? { value: amount, inclusive: bound?.inclusive ?? true }
                        : null,
                    })
                  }
                />
                {bound ? (
                  <Switch
                    labelPlacement="start"
                    isSelected={bound.inclusive}
                    onChange={(inclusive) =>
                      onChange({ ...value, [end]: { ...bound, inclusive } })
                    }
                  >
                    {t("web.report-builder.range.inclusive")}
                  </Switch>
                ) : null}
              </div>
            );
          })}
        </>
      );
    case "class":
      return (
        <SelectField
          label={t("web.report-builder.condition.class")}
          value={value.name}
          choices={part.classes.map((name) => ({ value: name, label: name }))}
          onChange={(name) => onChange({ kind: "class", name })}
        />
      );
    case "and":
    case "or":
      return (
        <>
          {inOrder(value.of).map(({ item, at, key }) => (
            <div key={key} className="rb-joined">
              <ConditionField
                {...part}
                label={t("web.report-builder.condition.place", {
                  place: at + 1,
                })}
                value={item}
                onChange={(next) =>
                  onChange({
                    ...value,
                    of: value.of.map((each, index) =>
                      index === at ? next : each,
                    ),
                  })
                }
              />
              {value.of.length > 1 ? (
                <button
                  type="button"
                  className="rb-text-btn"
                  onClick={() =>
                    onChange({
                      ...value,
                      of: value.of.filter((_, index) => index !== at),
                    })
                  }
                >
                  {t("web.report-builder.condition.remove", { place: at + 1 })}
                </button>
              ) : null}
            </div>
          ))}
          {value.of.length < FORMULA_LIMITS.choices ? (
            <button
              type="button"
              className="rb-text-btn"
              onClick={() =>
                onChange({
                  ...value,
                  of: [
                    ...value.of,
                    newCondition("compare", part.inputs, part.place),
                  ],
                })
              }
            >
              {t("web.report-builder.condition.add")}
            </button>
          ) : null}
        </>
      );
  }
}

const classNames = (classes: FormulaClasses | null): string[] =>
  classes ? [...classes.bands.map(({ name }) => name), classes.above] : [];

function ClassesField({
  value,
  onChange,
}: {
  value: FormulaClasses | null;
  onChange: (value: FormulaClasses | null) => void;
}) {
  const change = (at: number, next: Partial<FormulaClasses["bands"][number]>) =>
    value &&
    onChange({
      ...value,
      bands: value.bands.map((band, index) =>
        index === at ? { ...band, ...next } : band,
      ),
    });
  return (
    <>
      <Switch
        labelPlacement="start"
        isSelected={value !== null}
        onChange={(on) =>
          onChange(
            on
              ? {
                  bands: [
                    {
                      name: t("web.report-builder.classes.low"),
                      to: { value: "10", inclusive: false },
                    },
                  ],
                  above: t("web.report-builder.classes.high"),
                }
              : null,
          )
        }
      >
        {t("web.report-builder.classes.on")}
      </Switch>
      {value ? (
        <>
          {inOrder(value.bands).map(({ item: band, at, key }) => (
            <div className="rb-reference" key={key}>
              <TextField
                label={t("web.report-builder.classes.name", { place: at + 1 })}
                value={band.name}
                maxLength={FORMULA_LIMITS.name}
                onCommit={(name) => change(at, { name })}
              />
              <AmountField
                label={t("web.report-builder.classes.to")}
                value={band.to.value}
                onChange={(amount) =>
                  change(at, { to: { ...band.to, value: amount } })
                }
              />
              <Switch
                labelPlacement="start"
                isSelected={band.to.inclusive}
                onChange={(inclusive) =>
                  change(at, { to: { ...band.to, inclusive } })
                }
              >
                {t("web.report-builder.range.inclusive")}
              </Switch>
              {value.bands.length > 1 ? (
                <button
                  type="button"
                  className="rb-text-btn"
                  onClick={() =>
                    onChange({
                      ...value,
                      bands: value.bands.filter((_, index) => index !== at),
                    })
                  }
                >
                  {t("web.report-builder.classes.remove", { name: band.name })}
                </button>
              ) : null}
            </div>
          ))}
          <TextField
            label={t("web.report-builder.classes.above")}
            value={value.above}
            maxLength={FORMULA_LIMITS.name}
            onCommit={(above) => onChange({ ...value, above })}
          />
          {value.bands.length < FORMULA_LIMITS.choices ? (
            <button
              type="button"
              className="rb-text-btn"
              onClick={() => {
                const last = value.bands.at(-1);
                onChange({
                  ...value,
                  bands: [
                    ...value.bands,
                    {
                      name: t("web.report-builder.classes.name", {
                        place: value.bands.length + 1,
                      }),
                      to: {
                        value: String(Number(last?.to.value ?? 0) + 10),
                        inclusive: last?.to.inclusive ?? false,
                      },
                    },
                  ],
                });
              }}
            >
              {t("web.report-builder.classes.add")}
            </button>
          ) : null}
        </>
      ) : null}
    </>
  );
}

type Format = FormulaFormat & { readonly when: FormulaCondition };

function FormatsField({
  value,
  onChange,
  ...part
}: Omit<PartProps<readonly Format[]>, "label" | "place">) {
  const change = (at: number, next: Partial<Format>) =>
    onChange(
      value.map((each, index) => (index === at ? { ...each, ...next } : each)),
    );
  return (
    <fieldset className="rb-group">
      <legend className="hum-label">
        {t("web.report-builder.format.label")}
      </legend>
      <p className="hum-field-help">{t("web.report-builder.format.help")}</p>
      {inOrder(value).map(({ item: format, at, key }) => (
        <div className="rb-reference" key={key}>
          <TextField
            label={t("web.report-builder.format.name")}
            value={format.label}
            maxLength={FORMULA_LIMITS.name}
            onCommit={(label) => change(at, { label })}
          />
          <SegmentField
            label={t("web.report-builder.format.tone")}
            value={format.tone}
            choices={formulaTones.map((tone) => ({
              value: tone,
              label: t(`web.report-builder.tone.${tone}`),
            }))}
            onChange={(tone) => change(at, { tone })}
          />
          <ConditionField
            {...part}
            label={t("web.report-builder.formula.when")}
            place="format"
            value={format.when}
            onChange={(when) => change(at, { when })}
          />
          <button
            type="button"
            className="rb-text-btn"
            onClick={() => onChange(value.filter((_, index) => index !== at))}
          >
            {t("web.report-builder.format.remove", { name: format.label })}
          </button>
        </div>
      ))}
      {value.length < FORMULA_LIMITS.choices ? (
        <button
          type="button"
          className="rb-text-btn"
          onClick={() =>
            onChange([
              ...value,
              {
                tone: "attention",
                label: t("web.report-builder.tone.attention"),
                when: newCondition("compare", part.inputs, "format"),
              },
            ])
          }
        >
          {t("web.report-builder.format.add")}
        </button>
      ) : null}
    </fieldset>
  );
}

const usesAdvanced = ({ formula }: ReportCalculation): boolean =>
  formula.classes !== null || formula.formats.length > 0;

/**
 * A formula in parts, checked as it is written. Nothing reaches the report
 * until `onApply`, so a half-written formula never breaks the chart.
 */
export function FormulaEditor({
  measure,
  value,
  library,
  timeZone,
  disabled,
  applyLabel,
  onApply,
  onDraft,
}: {
  measure: ReportMeasure;
  value: ReportCalculation;
  library: FormulaLibrary;
  timeZone: string;
  disabled: boolean;
  applyLabel: string;
  onApply: (calculation: ReportCalculation) => void;
  /** Told whether the editor differs from `value`, and false once it goes. */
  onDraft?: ((unused: boolean) => void) | undefined;
}) {
  const status = useId();
  const [draft, setDraft] = useState(value);
  const [advanced, setAdvanced] = useState(() => usesAdvanced(value));
  const [opened, setOpened] = useState<SavedReportFormula | null>(null);
  const same = JSON.stringify(draft) === JSON.stringify(value);
  useEffect(() => {
    onDraft?.(!same);
    return () => onDraft?.(false);
  }, [onDraft, same]);
  const inputs = reportFormulaInputs(measure);
  if (!inputs)
    return <p className="rb-note">{t("web.report-builder.formula.notHere")}</p>;
  const check = checkCalculation(draft, measure);
  const { formula } = draft;
  const change = (next: Partial<ReportCalculation>) =>
    setDraft((now) => ({ ...now, ...next }));
  const reform = (next: Partial<ReportCalculation["formula"]>) =>
    setDraft((now) => ({ ...now, formula: { ...now.formula, ...next } }));
  const part = { inputs, advanced, classes: classNames(formula.classes) };
  const open = (choice: ReportFormulaChoice) => {
    const next = startCalculation(choice, draft, inputs);
    setDraft(next);
    setOpened(choice.origin === "personal" ? choice : null);
    if (usesAdvanced(next)) setAdvanced(true);
  };
  return (
    <fieldset className="rb-formula" disabled={disabled}>
      <legend className="sr-only">
        {t("web.report-builder.section.formula")}
      </legend>
      <FormulaPicker
        library={library}
        measure={measure}
        advanced={advanced}
        onOpen={open}
      />
      <TextField
        label={t("web.report-builder.formula.name")}
        value={draft.name}
        maxLength={MAX_REPORT_NAME}
        onCommit={(name) => change({ name })}
      />
      <TextField
        label={t("web.report-builder.formula.description")}
        value={draft.description ?? ""}
        maxLength={MAX_FORMULA_DESCRIPTION}
        rows={2}
        onCommit={(description) => change({ description: description || null })}
      />
      <ExpressionField
        {...part}
        label={t("web.report-builder.formula.start")}
        place="total"
        value={formula.expression}
        onChange={(expression) => reform({ expression })}
      />
      {REPORT_MEASURES[measure].dated ? (
        <ComparisonField
          value={draft.comparison}
          timeZone={timeZone}
          onChange={(comparison) => change({ comparison })}
        />
      ) : null}
      <Switch
        labelPlacement="start"
        isSelected={advanced}
        onChange={setAdvanced}
      >
        {t("web.report-builder.formula.advanced")}
      </Switch>
      {advanced ? (
        <>
          <ClassesField
            value={formula.classes}
            onChange={(classes) => reform({ classes })}
          />
          <FormatsField
            {...part}
            value={formula.formats}
            onChange={(formats) => reform({ formats })}
          />
        </>
      ) : null}
      <p
        id={status}
        className={check.state === "ready" ? "rb-reading" : "hum-field-error"}
        aria-live="polite"
      >
        {check.state === "ready" ? check.words : check.why}
      </p>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-describedby={status}
        disabled={check.state !== "ready" || same}
        onClick={() => {
          if (check.state === "ready") onApply(check.calculation);
        }}
      >
        {applyLabel}
      </button>
      <FormulaSaver
        library={library}
        calculation={check.state === "ready" ? check.calculation : null}
        opened={opened}
        onSaved={setOpened}
      />
    </fieldset>
  );
}
