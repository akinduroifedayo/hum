import { t } from "@hum/i18n/web";
import {
  explainFormula,
  formulaOutcomeText,
  MAX_DRAFT_REQUEST,
  type ReportRun,
  reportChartDetails,
  reportDraftAssumptionText,
  reportDraftFormulaText,
  reportFormulaInputs,
  reportMeasureLabel,
} from "@hum/session";
import { type FormEvent, useId, useState } from "react";
import { findChart } from "./builder-edits.ts";
import { askProblemText, chartName } from "./builder-words.ts";
import { FormulaEditor } from "./FormulaEditor.tsx";
import type { FormulaLibrary } from "./formula-library.ts";
import type { OpenReportAuthor } from "./useReportAuthor.ts";

function FormulaRun({ run }: { run: ReportRun }) {
  const [result] = run.results ?? [];
  if (run.state !== "ready" || !result)
    return (
      <p className="hum-field-error" role="alert">
        {t("web.report-builder.preview.failed")}
      </p>
    );
  const total = reportChartDetails(result).calculation?.total;
  const inputs = reportFormulaInputs(result.chart.measure);
  if (!total || !inputs)
    return <p className="rb-note">{t("web.report-builder.preview.empty")}</p>;
  return (
    <div role="status">
      <p className="rb-figure">
        <strong>{formulaOutcomeText(total)}</strong>
      </p>
      <ul className="rb-facts">
        {explainFormula(total, inputs).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

function Proposal({
  open: { author, now },
  formulas,
  timeZone,
}: {
  open: OpenReportAuthor;
  formulas: FormulaLibrary;
  timeZone: string;
}) {
  const { session } = author;
  const [editing, setEditing] = useState(false);
  const { proposal, previewing, preview } = now.draft;
  if (!proposal) return null;
  const { calculation, measure } = proposal;
  return (
    <section className="rb-proposal">
      <h3 className="hum-type-row-title">{calculation.name}</h3>
      <p className="rb-reading">{reportDraftFormulaText(proposal)}</p>
      <p className="hum-field-help">{t("web.report-builder.ask.review")}</p>
      {preview ? <FormulaRun run={preview} /> : null}
      <div className="rb-actions">
        <button
          type="button"
          className="hum-btn"
          onClick={() => session.acceptFormula()}
        >
          {t("web.report-builder.ask.accept")}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={previewing}
          aria-busy={previewing || undefined}
          onClick={() => void author.previewFormula()}
        >
          {previewing
            ? t("web.report-builder.preview.running")
            : t("web.report-builder.ask.try")}
        </button>
        <button
          type="button"
          className="rb-text-btn"
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
        >
          {t("web.report-builder.ask.edit")}
        </button>
        <button
          type="button"
          className="rb-text-btn"
          onClick={() => session.rejectFormula()}
        >
          {t("web.report-builder.ask.reject")}
        </button>
      </div>
      {editing ? (
        <FormulaEditor
          key={JSON.stringify(calculation)}
          measure={measure}
          value={calculation}
          library={formulas}
          timeZone={timeZone}
          disabled={false}
          applyLabel={t("web.report-builder.ask.update")}
          onApply={(edited) => {
            session.editFormula(edited);
          }}
        />
      ) : null}
    </section>
  );
}

/** Words to a chart or formula. The answer lands in the draft, and undo takes it back. */
export function AskPanel({
  open,
  formulas,
  timeZone,
}: {
  open: OpenReportAuthor;
  formulas: FormulaLibrary;
  timeZone: string;
}) {
  const id = useId();
  const [words, setWords] = useState("");
  const { session } = open.author;
  const { asking, question, problem, selected, edits } = open.now.draft;
  const chart = findChart(edits.present, selected);
  const assumed = session.assumptions();
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (asking || words.trim() === "") return;
    const asked = words;
    setWords("");
    void session.ask(asked).then(() => {
      const { problem: failed, closed } = session.current();
      if (failed && !closed) setWords((typed) => typed || asked);
    });
  };
  return (
    <div className="rb-panel">
      <form className="rb-ask" onSubmit={send}>
        <label htmlFor={id} className="hum-label">
          {chart
            ? t("web.report-builder.ask.change", { name: chartName(chart) })
            : t("web.report-builder.ask.new")}
        </label>
        <textarea
          id={id}
          className="hum-input"
          rows={3}
          maxLength={MAX_DRAFT_REQUEST}
          value={words}
          placeholder={t("web.report-builder.ask.placeholder")}
          aria-describedby={`${id}-help`}
          onChange={(event) => setWords(event.target.value)}
        />
        <p id={`${id}-help`} className="hum-field-help">
          {t("web.report-builder.ask.help")}
        </p>
        <div className="rb-actions">
          {asking ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => session.stop()}
            >
              {t("web.report-builder.ask.stop")}
            </button>
          ) : (
            <button
              type="submit"
              className="hum-btn"
              disabled={words.trim() === ""}
            >
              {t("web.report-builder.ask.send")}
            </button>
          )}
          {chart ? (
            <button
              type="button"
              className="rb-text-btn"
              onClick={() => session.select(null)}
            >
              {t("web.report-builder.ask.startNew")}
            </button>
          ) : null}
        </div>
      </form>
      <div aria-live="polite">
        {asking ? (
          <p className="rb-note">{t("web.report-builder.ask.working")}</p>
        ) : null}
        {problem ? <p className="rb-note">{askProblemText(problem)}</p> : null}
      </div>
      {question ? (
        <section className="rb-proposal">
          <h3 className="hum-type-row-title">
            {t(`web.report-builder.ask.which.${question.about}`)}
          </h3>
          <div className="rb-actions">
            {question.about === "measure"
              ? question.choices.map((measure) => (
                  <button
                    key={measure}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={asking}
                    onClick={() => void session.pick({ measure })}
                  >
                    {reportMeasureLabel(measure)}
                  </button>
                ))
              : question.choices.map((type) => (
                  <button
                    key={type.id}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={asking}
                    onClick={() => void session.pick({ asset_type: type.id })}
                  >
                    {type.name}
                  </button>
                ))}
          </div>
        </section>
      ) : null}
      {assumed.length > 0 ? (
        <section className="rb-proposal">
          <h3 className="hum-type-row-title">
            {t("web.report-builder.ask.assumed")}
          </h3>
          <ul className="rb-facts">
            {assumed.map((assumption) => {
              const text = reportDraftAssumptionText(assumption);
              return <li key={text}>{text}</li>;
            })}
          </ul>
        </section>
      ) : null}
      <Proposal open={open} formulas={formulas} timeZone={timeZone} />
    </div>
  );
}
