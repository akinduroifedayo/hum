import { t } from "@hum/i18n/web";
import type { HomeWidget } from "@hum/session";
import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Checkbox } from "@/checkbox.tsx";
import { createHomePinsApi } from "../home-pins-api.ts";
import { createHomeWidgetsApi } from "../home-widgets-api.ts";
import { createReportBuilderApi } from "../report-builder-api.ts";
import {
  chartName,
  fieldText,
  previewProblemText,
} from "../reports/builder/builder-words.ts";
import { ChartPanel } from "../reports/builder/ChartPanel.tsx";
import { ChartPreview } from "../reports/builder/ChartPreview.tsx";
import { Section } from "../reports/builder/fields.tsx";
import {
  type FormulaLibrary,
  useFormulaLibrary,
} from "../reports/builder/formula-library.ts";
import { OverPanel } from "../reports/builder/ReportInspector.tsx";
import { commitTyping } from "../reports/builder/report-leave.ts";
import {
  type ReportRecords,
  useReportRecords,
} from "../reports/builder/report-records.ts";
import {
  asksBeforeClosing,
  createHomeWidgetAuthor,
  type HomeWidgetAsk,
  type HomeWidgetAuthor,
  keepWidgetDraft,
  type WidgetAuthorState,
} from "./home-widget-author.ts";
import { type HomeVisit, useController, useStore } from "./useHome.ts";

const makeId = () => crypto.randomUUID();

function Preview({
  author,
  now,
  timeZone,
}: {
  author: HomeWidgetAuthor;
  now: WidgetAuthorState;
  timeZone: string;
}) {
  const { running, result, problem } = now.preview;
  return (
    <section className="rb-panel" aria-label={t("web.home.widget.preview")}>
      {running ? (
        <div className="rb-notice">
          <p role="status">{t("web.report-builder.preview.running")}</p>
          <button
            type="button"
            className="rb-text-btn"
            onClick={() => author.cancelPreview()}
          >
            {t("web.report-builder.preview.cancel")}
          </button>
        </div>
      ) : problem ? (
        <div className="rb-notice" role="status">
          <p>
            {previewProblemText(problem)}
            {result ? ` ${t("web.report-builder.preview.outdated")}` : ""}
          </p>
          <button
            type="button"
            className="rb-text-btn"
            onClick={() => void author.preview()}
          >
            {t("web.report-builder.tryAgain")}
          </button>
        </div>
      ) : null}
      {result ? (
        <ChartPreview
          result={result}
          name={chartName(now.chart)}
          timeZone={timeZone}
        />
      ) : null}
    </section>
  );
}

/** Asks, in place of the panel's buttons, before unsaved changes go. */
export function DiscardWidgetEdits({
  keepRef,
  onKeep,
  onDiscard,
}: {
  keepRef?: RefObject<HTMLButtonElement | null>;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const id = useId();
  return (
    <div
      className="wk-discard"
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
    >
      <p id={`${id}-title`} className="hum-type-title-section wk-discard-title">
        {t("web.report-builder.discard.title.changes")}
      </p>
      <p id={`${id}-body`} className="wk-discard-body">
        {t("web.home.widget.discardBody")}
      </p>
      <div className="wk-row-actions">
        <button
          ref={keepRef}
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onKeep}
        >
          {t("web.report-builder.discard.keep")}
        </button>
        <button
          type="button"
          className="hum-btn is-destructive"
          onClick={onDiscard}
        >
          {t("web.report-builder.discard.confirm")}
        </button>
      </div>
    </div>
  );
}

/** The panel over a session its caller holds. */
export function HomeWidgetEditor({
  author,
  now,
  records,
  formulas,
  timeZone,
  mayFollow,
  onClose,
  onSaved,
  onRemoved,
}: {
  author: HomeWidgetAuthor;
  now: WidgetAuthorState;
  records: ReportRecords;
  formulas: FormulaLibrary;
  timeZone: string;
  mayFollow: boolean;
  /** `stale` when Home may show the widget as it was, so it needs reading again. */
  onClose: (stale: boolean) => void;
  onSaved: (widget: HomeWidget) => void;
  onRemoved: (name: string) => void;
}) {
  const [removing, setRemoving] = useState(false);
  const { chart, busy, closed, problem, isNew, changed } = now;
  const [asked, setAsked] = useState(false);
  const asking = asked && !closed;
  const formulaUnused = useRef(false);
  const noteFormula = useCallback((unused: boolean) => {
    formulaUnused.current = unused;
  }, []);
  const opener = useRef<HTMLElement | null>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) {
      keepButton.current?.focus();
      return;
    }
    const from = opener.current;
    opener.current = null;
    if (from) (from.isConnected ? from : cancelButton.current)?.focus();
  }, [asking]);
  const close = () => onClose(author.stale());
  const leave = () => {
    if (busy) return;
    const { activeElement } = document;
    flushSync(commitTyping);
    if (!asksBeforeClosing(author.current(), formulaUnused.current)) {
      close();
      return;
    }
    opener.current =
      activeElement instanceof HTMLElement && activeElement !== document.body
        ? activeElement
        : cancelButton.current;
    setAsked(true);
  };
  const save = async () => {
    commitTyping();
    const saved = await author.save();
    if (saved) onSaved(saved);
  };
  const remove = async () => {
    if (await author.remove()) onRemoved(chartName(chart));
    else setRemoving(false);
  };
  return (
    <OverPanel
      title={isNew ? t("web.home.widget.new") : t("web.home.widget.edit")}
      onCancel={asking ? () => setAsked(false) : leave}
    >
      <div className="rb-inspector-fields">
        {closed ? (
          <p className="rb-notice is-problem" role="alert">
            {t("web.home.widget.closed")}
          </p>
        ) : (
          <>
            {problem ? (
              <p className="rb-notice is-problem" role="alert">
                {t(`web.home.widget.problem.${problem}`)}
              </p>
            ) : null}
            <Preview author={author} now={now} timeZone={timeZone} />
            <ChartPanel
              content={now.content}
              chart={chart}
              edit={author.edit}
              records={records}
              formulas={formulas}
              onFormulaDraft={noteFormula}
              timeZone={timeZone}
              newId={makeId}
              disabled={busy}
            />
            {mayFollow && now.fields.length > 0 ? (
              <Section title={t("web.home.widget.homeFilters")} open>
                <p className="hum-field-help">
                  {t("web.home.widget.homeFiltersHint")}
                </p>
                {now.fields.map((field) => (
                  <Checkbox
                    key={field}
                    isSelected={now.home.includes(field)}
                    isDisabled={busy}
                    onChange={(follows) => author.follow(field, follows)}
                  >
                    {fieldText(field)}
                  </Checkbox>
                ))}
              </Section>
            ) : null}
            {isNew ? null : removing ? (
              <div className="rb-notice">
                <p>{t("web.home.widget.removeAsk")}</p>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy}
                  onClick={() => setRemoving(false)}
                >
                  {t("web.home.layouts.keep")}
                </button>
                <button
                  type="button"
                  className="hum-btn is-destructive"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  {t("web.home.pins.remove")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="rb-text-btn"
                disabled={busy}
                onClick={() => setRemoving(true)}
              >
                {t("web.home.pins.remove")}
              </button>
            )}
          </>
        )}
      </div>
      <footer className="rb-inspector-foot">
        {asking ? (
          <DiscardWidgetEdits
            keepRef={keepButton}
            onKeep={() => setAsked(false)}
            onDiscard={close}
          />
        ) : (
          <>
            <button
              ref={cancelButton}
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={leave}
            >
              {t("web.report-builder.cancel")}
            </button>
            <button
              type="button"
              className="hum-btn"
              disabled={
                busy || closed || problem === "changed" || !(isNew || changed)
              }
              aria-busy={busy || undefined}
              onClick={() => void save()}
            >
              {busy
                ? t("web.home.widget.saving")
                : isNew
                  ? t("web.home.widget.addToHome")
                  : t("web.report-builder.inspector.save")}
            </button>
          </>
        )}
      </footer>
    </OverPanel>
  );
}

/** Makes a standalone widget, or edits one. Mount it with the widget's id as its key. */
export function HomeWidgetPanel({
  siteId,
  timeZone,
  ask,
  access,
  visit,
  onClose,
  onSaved,
  onRemoved,
}: {
  siteId: string;
  timeZone: string;
  ask: HomeWidgetAsk;
  access: string;
  visit: HomeVisit;
  onClose: (stale: boolean) => void;
  onSaved: (widget: HomeWidget) => void;
  onRemoved: (name: string) => void;
}) {
  const { start, filters, draft } = ask;
  const author = useController(() => {
    const { save } = createHomeWidgetsApi();
    const { remove } = createHomePinsApi();
    const { start: run, run: read, cancel } = createReportBuilderApi();
    const made = createHomeWidgetAuthor({
      site: siteId,
      start,
      draft,
      filters: filters ?? {},
      api: { save, remove, start: run, run: read, cancel },
    });
    void made.preview();
    return made;
  });
  const now = useStore(author, () => author?.current() ?? null);
  useEffect(
    () => (author ? keepWidgetDraft(author, visit, access, ask) : undefined),
    [author, visit, access, ask],
  );
  const records = useReportRecords(siteId);
  const formulas = useFormulaLibrary(siteId);
  return author && now ? (
    <HomeWidgetEditor
      author={author}
      now={now}
      records={records}
      formulas={formulas}
      timeZone={timeZone}
      mayFollow={filters !== null}
      onClose={onClose}
      onSaved={onSaved}
      onRemoved={onRemoved}
    />
  ) : null;
}
