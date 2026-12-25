import { t } from "@hum/i18n/web";
import {
  embedReportFormula,
  type ReportCalculation,
  type ReportFormulaChoice,
  type ReportMeasure,
  reportFormulaLibrary,
  type SavedReportFormula,
} from "@hum/session";
import { useState, useSyncExternalStore } from "react";
import { SelectField } from "./fields.tsx";
import { type CalculationCheck, checkCalculation } from "./formula-edits.ts";
import {
  type FormulaLibrary,
  type FormulaSaved,
  sameFormula,
} from "./formula-library.ts";

interface Notice {
  text: string;
  failed: boolean;
}

const useLibraryState = (library: FormulaLibrary) =>
  useSyncExternalStore(library.subscribe, library.current, library.current);

const choiceKey = (choice: ReportFormulaChoice): string =>
  choice.origin === "personal"
    ? `personal:${choice.id}`
    : `built_in:${choice.kind}`;

function NoticeLine({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return (
    <p
      className={notice.failed ? "hum-field-error" : "hum-field-help"}
      role={notice.failed ? "alert" : "status"}
    >
      {notice.text}
    </p>
  );
}

function PersonalDetails({
  formula,
  check,
}: {
  formula: SavedReportFormula;
  check: CalculationCheck;
}) {
  return (
    <>
      {formula.description ? (
        <p className="rb-reading">{formula.description}</p>
      ) : null}
      {check.state === "ready" ? (
        <p className="hum-field-help">{check.words}</p>
      ) : (
        <p className="hum-field-error" role="alert">
          {t("web.report-builder.library.unfit", { why: check.why })}
        </p>
      )}
    </>
  );
}

/** Built-in and personal formulas to start from. Opening one replaces what is in the editor. */
export function FormulaPicker({
  library,
  measure,
  advanced,
  onOpen,
}: {
  library: FormulaLibrary;
  measure: ReportMeasure;
  advanced: boolean;
  onOpen: (choice: ReportFormulaChoice) => void;
}) {
  const { mine, saving } = useLibraryState(library);
  const [picked, setPicked] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const choices = reportFormulaLibrary(
    mine.state === "ready" ? mine.formulas : [],
    advanced,
  );
  const chosen = choices.find((choice) => choiceKey(choice) === picked);
  const personal = chosen?.origin === "personal" ? chosen : null;
  const check =
    personal &&
    checkCalculation(
      { ...embedReportFormula(personal), comparison: { kind: "none" } },
      measure,
    );
  const copy = async (from: SavedReportFormula) => {
    setNotice(null);
    const saved = await library.copy(from);
    if (!saved) return;
    if (saved.ok) setPicked(`personal:${saved.formula.id}`);
    setNotice(
      saved.ok
        ? {
            text: t("web.report-builder.library.copied", {
              name: saved.formula.name,
            }),
            failed: false,
          }
        : { text: saved.why, failed: true },
    );
  };
  return (
    <fieldset className="rb-group">
      <legend className="sr-only">
        {t("web.report-builder.library.label")}
      </legend>
      <SelectField
        label={t("web.report-builder.library.label")}
        value={chosen ? picked : ""}
        choices={[
          { value: "", label: t("web.report-builder.library.choose") },
          ...choices.map((choice) => ({
            value: choiceKey(choice),
            label: choice.name,
            group:
              choice.origin === "personal"
                ? t("web.report-builder.library.mine")
                : t("web.report-builder.library.builtIn"),
          })),
        ]}
        help={
          chosen?.origin === "built_in"
            ? chosen.help
            : t("web.report-builder.library.private")
        }
        onChange={(key) => {
          setPicked(key);
          setNotice(null);
        }}
      />
      {mine.state === "loading" ? (
        <p className="rb-note" role="status">
          {t("web.report-builder.library.loading")}
        </p>
      ) : mine.state === "failed" ? (
        <div role="alert">
          <p className="rb-note">{t("web.report-builder.library.failed")}</p>
          <button
            type="button"
            className="rb-text-btn"
            onClick={() => void library.load()}
          >
            {t("web.report-builder.tryAgain")}
          </button>
        </div>
      ) : mine.formulas.length === 0 ? (
        <p className="rb-note">{t("web.report-builder.library.none")}</p>
      ) : null}
      {personal && check ? (
        <PersonalDetails formula={personal} check={check} />
      ) : null}
      {chosen ? (
        <div className="rb-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving || check?.state === "problem"}
            onClick={() => {
              setNotice(null);
              onOpen(chosen);
            }}
          >
            {t("web.report-builder.library.open")}
          </button>
          {personal ? (
            <button
              type="button"
              className="rb-text-btn"
              disabled={saving}
              onClick={() => void copy(personal)}
            >
              {t("web.report-builder.library.copy")}
            </button>
          ) : null}
        </div>
      ) : null}
      <NoticeLine notice={notice} />
    </fieldset>
  );
}

/** Saves what is in the editor for its author alone; the chart is left as it is. */
export function FormulaSaver({
  library,
  calculation,
  opened,
  onSaved,
}: {
  library: FormulaLibrary;
  /** Null while the formula can't be kept. */
  calculation: ReportCalculation | null;
  /** The personal formula in the editor, if it came from one. */
  opened: SavedReportFormula | null;
  onSaved: (formula: SavedReportFormula) => void;
}) {
  const { saving } = useLibraryState(library);
  const [notice, setNotice] = useState<Notice | null>(null);
  const finish = async (work: Promise<FormulaSaved | null>, done: string) => {
    setNotice(null);
    const saved = await work;
    if (!saved) return;
    if (saved.ok) onSaved(saved.formula);
    setNotice(
      saved.ok
        ? { text: done, failed: false }
        : { text: saved.why, failed: true },
    );
  };
  return (
    <div className="rb-reference">
      {opened ? (
        <p className="hum-field-help">
          {t("web.report-builder.library.opened", { name: opened.name })}
        </p>
      ) : null}
      <div className="rb-actions">
        {opened ? (
          <button
            type="button"
            className="rb-text-btn"
            disabled={
              saving || !calculation || sameFormula(calculation, opened)
            }
            onClick={() => {
              if (calculation)
                void finish(
                  library.update(opened, calculation),
                  t("web.report-builder.library.updated"),
                );
            }}
          >
            {t("web.report-builder.library.update")}
          </button>
        ) : null}
        <button
          type="button"
          className="rb-text-btn"
          disabled={saving || !calculation}
          onClick={() => {
            if (calculation)
              void finish(
                library.create(calculation),
                t("web.report-builder.library.saved"),
              );
          }}
        >
          {opened
            ? t("web.report-builder.library.saveNew")
            : t("web.report-builder.library.save")}
        </button>
      </div>
      <NoticeLine notice={notice} />
    </div>
  );
}
