import { paginate } from "@hum/labels";
import {
  defaultLabelOptions,
  type LabelHandoff,
  type LabelRecord,
  type LabelSize,
  labelKey,
  labelSizes,
  labelStocks,
  MAX_LABEL_COPIES,
  type Units,
} from "@hum/session";
import { useId, useMemo, useReducer, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { RadioChoice, RadioGroup } from "@/radio.tsx";
import { Switch } from "@/switch.tsx";
import type { LabelsApi } from "../labels-api.ts";
import { labelsCopy as words } from "../labels-copy.ts";
import {
  batchSummary,
  chosenLabels,
  entriesOf,
  initialPrint,
  type LabelFilter,
  pickerRows,
  printProblem,
  printReducer,
} from "../labels-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { PagePreview } from "./LabelPreview.tsx";
import "./labels-studio.css";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { useModalDialog } from "../modal-dialog.ts";
import { onChoice } from "../segments.ts";

/** Hands the PDF to the browser's print dialog; never a sign the printer printed it. */
function openPrintDialog(pdf: Blob): void {
  const url = URL.createObjectURL(pdf);
  const frame = document.createElement("iframe");
  frame.className = "lbl-print-frame";
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.open(url, "_blank", "noopener");
    }
  };
  document.body.append(frame);
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 120_000);
}

function CopiesStepper({
  record,
  copies,
  onChange,
}: {
  record: LabelRecord;
  copies: number;
  onChange: (copies: number) => void;
}) {
  return (
    <fieldset className="lst-stepper" aria-label={words.copiesOf(record.name)}>
      <button
        type="button"
        aria-label={words.fewer}
        disabled={copies <= 1}
        onClick={() => onChange(copies - 1)}
      >
        −
      </button>
      <span>{words.copies(copies)}</span>
      <button
        type="button"
        aria-label={words.more}
        disabled={copies >= MAX_LABEL_COPIES}
        onClick={() => onChange(copies + 1)}
      >
        +
      </button>
    </fieldset>
  );
}

function download(pdf: Blob): void {
  const url = URL.createObjectURL(pdf);
  const a = document.createElement("a");
  a.href = url;
  a.download = "hum-labels.pdf";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface PrintLabelsProps {
  siteId: string;
  units: Units;
  /** Every location and asset of the site, in tree order. */
  records: readonly LabelRecord[];
  initial: readonly LabelRecord[];
  mode: "single" | "batch";
  /** A location and everything inside it, for `Include child assets & locations`. */
  under: (record: LabelRecord) => readonly LabelRecord[];
  api: LabelsApi;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
  onSignedOut: () => void;
  onClose: () => void;
}

export function PrintLabels({
  siteId,
  units,
  records,
  initial,
  mode,
  under,
  api,
  online,
  notify,
  onSignedOut,
  onClose,
}: PrintLabelsProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [state, dispatch] = useReducer(printReducer, null, () =>
    initialPrint(defaultLabelOptions(units), initial),
  );
  const [pageIndex, setPageIndex] = useState(0);
  const [single, setSingle] = useState(mode === "single");
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerId = useId();
  const server = window.location.origin;

  useModalDialog(ref);

  const chosen = useMemo(
    () => chosenLabels(records, state.selected),
    [records, state.selected],
  );
  const summary = batchSummary(chosen, state.options);
  const pages = useMemo(
    () => paginate(chosen, state.options.size),
    [chosen, state.options.size],
  );
  const page = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const rows = pickerRows(records, state.filter, state.query);
  const preparing = state.run.kind === "preparing";
  const canPrint =
    online && summary.labels > 0 && !summary.tooMany && !preparing;

  const run = async (handoff: Exclude<LabelHandoff, "share">) => {
    dispatch({ type: "print_started", handoff });
    const result = await api.print(siteId, {
      entries: entriesOf(chosen),
      options: state.options,
      handoff,
    });
    if (!result.ok) {
      const problem = printProblem(result.error);
      if (problem === "signed_out") onSignedOut();
      dispatch({ type: "print_failed", problem, handoff });
      return;
    }
    dispatch({ type: "print_done" });
    if (handoff === "print") {
      openPrintDialog(result.value.pdf);
      notify(words.printed(result.value.labels), true);
    } else {
      download(result.value.pdf);
      notify(words.downloaded(result.value.labels), true);
    }
  };

  const toggle = (record: LabelRecord, on: boolean) =>
    dispatch({
      type: "toggle",
      records:
        state.includeChildren && record.kind === "location"
          ? under(record)
          : [record],
      on,
    });

  const setSize = (size: LabelSize) => {
    setPageIndex(0);
    dispatch({ type: "options", options: { size } });
  };

  const record = single ? chosen[0] : undefined;
  const firstLocation = initial.find((r) => r.kind === "location");
  const locationSelection = firstLocation ? under(firstLocation) : [];
  const retry =
    state.run.kind === "failed" &&
    (state.run.problem === "failed" || state.run.problem === "no_connection")
      ? state.run.handoff
      : null;

  const banner = !online
    ? words.problems.no_connection(summary.labels)
    : state.run.kind === "failed"
      ? words.problems[state.run.problem](summary.labels)
      : null;

  const closePrint = () => {
    ref.current?.close();
    onClose();
  };

  const close = (
    <button
      type="button"
      className="lst-icon-btn"
      aria-label={words.close}
      onClick={closePrint}
      disabled={preparing}
    >
      <Icon id="close" size={16} />
    </button>
  );

  const problems = (
    <>
      {summary.tooMany ? (
        <p className="hum-field-error">{words.tooMany}</p>
      ) : null}
      {banner ? (
        <div className="lst-banner" role="alert">
          <Icon id="alert" size={16} />
          <p>{banner}</p>
          {retry && canPrint ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => run(retry)}
            >
              {words.tryAgain}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );

  const printButton = (
    <button
      type="button"
      className="hum-btn hum-btn--primary"
      disabled={!canPrint}
      onClick={() => run("print")}
    >
      <Icon id="printer" size={16} />
      {state.run.kind === "preparing" && state.run.handoff === "print"
        ? words.preparing
        : words.print(summary.labels)}
    </button>
  );

  const downloadButton = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      disabled={!canPrint}
      onClick={() => run("download")}
    >
      <Icon id="download" size={16} />
      {words.download}
    </button>
  );

  const preview = (
    <PagePreview
      labels={pages[page] ?? []}
      options={state.options}
      server={server}
      title={words.preview}
    />
  );

  if (record) {
    return (
      <dialog
        ref={ref}
        className="lst-modal"
        aria-labelledby={titleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!preparing) closePrint();
        }}
      >
        <header className="lst-modal-head">
          <div>
            <h2 id={titleId} className="hum-type-title-section">
              {words.printOne}
            </h2>
            <p className="lst-sub">
              {record.code ? `${record.name} · ${record.code}` : record.name}
            </p>
          </div>
          {close}
        </header>
        <div className="lst-modal-body">
          <div className="lst-modal-preview">{preview}</div>
          <div className="lst-modal-settings">
            <RadioGroup
              aria-labelledby={`${titleId}-size-legend`}
              name={`${titleId}-size`}
              value={state.options.size}
              onChange={(size) => setSize(size as LabelSize)}
              optionsClassName=""
            >
              <fieldset role="presentation" className="lst-sizes">
                <legend id={`${titleId}-size-legend`} className="lst-section">
                  {words.size}
                </legend>
                <div className="lst-size-box">
                  {labelSizes.map((size) => (
                    <RadioChoice
                      key={size}
                      className="lst-size-row"
                      value={size}
                    >
                      {({ isSelected }) => (
                        <>
                          <span className="lst-size-name">
                            {words.sizes[size].name}
                            {isSelected ? <Icon id="check" size={16} /> : null}
                          </span>
                          <span className="lst-measure">
                            {size === "sheet"
                              ? words.sheetRow(
                                  state.options.stock,
                                  record.copies,
                                )
                              : words.rollMeasure[size].metric}
                          </span>
                        </>
                      )}
                    </RadioChoice>
                  ))}
                </div>
              </fieldset>
            </RadioGroup>
            <div className="lst-copies-row">
              <span>{words.copiesLabel}</span>
              <CopiesStepper
                record={record}
                copies={record.copies}
                onChange={(copies) =>
                  dispatch({ type: "copies", key: labelKey(record), copies })
                }
              />
            </div>
            <p className="lst-note">
              {words.singleNote(record.code)}{" "}
              <button
                type="button"
                className="lst-link"
                onClick={() => setSingle(false)}
              >
                {words.openBatch} →
              </button>
            </p>
            {problems}
          </div>
        </div>
        <footer className="lst-modal-foot">
          {downloadButton}
          {printButton}
        </footer>
      </dialog>
    );
  }

  const bedHeading =
    state.options.size === "sheet"
      ? words.bedHeading[state.options.stock]
      : words.bedHeading[state.options.size];
  const pageOf = pages.length > 0 ? words.pageOf(page + 1, pages.length) : null;

  return (
    <dialog
      ref={ref}
      className={pickerOpen ? "lst-studio is-picking" : "lst-studio"}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!preparing) closePrint();
      }}
    >
      <header className="lst-head">
        <button
          type="button"
          className="hum-btn hum-btn--secondary lst-picker-trigger"
          aria-expanded={pickerOpen}
          aria-controls={pickerId}
          onClick={() => setPickerOpen((open) => !open)}
        >
          {words.chooseLabels(summary.records)}
        </button>
        <div className="lst-crumb">
          <span className="lst-crumb-parent">{words.breadcrumb} ›</span>
          <h2 id={titleId} className="hum-type-title-section">
            {words.title}
          </h2>
        </div>
        <p className="lst-head-meta">
          {words.pureBw}
          {pageOf ? (
            <>
              <span className="lst-bar" aria-hidden="true" />
              {pageOf}
            </>
          ) : null}
        </p>
        {close}
      </header>

      <section
        id={pickerId}
        className="lst-picker"
        aria-labelledby={`${pickerId}-title`}
      >
        <div className="lst-picker-head">
          <h3 id={`${pickerId}-title`}>{words.pickerTitle}</h3>
          <span className="lst-mono">{words.labelCount(summary.labels)}</span>
        </div>
        <SegmentedControl
          className="lst-segments"
          aria-label={words.filters.all}
          selectedKeys={[state.filter]}
          onSelectionChange={onChoice<LabelFilter>((filter) =>
            dispatch({ type: "filter", filter }),
          )}
        >
          {(Object.keys(words.filters) as LabelFilter[]).map((f) => (
            <SegmentedControlItem key={f} id={f}>
              {words.filters[f]}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <div className="lst-search">
          <Icon id="search" size={16} />
          <input
            className="hum-input"
            type="search"
            placeholder={words.find}
            aria-label={words.find}
            value={state.query}
            onChange={(e) => dispatch({ type: "query", query: e.target.value })}
          />
        </div>
        <Switch
          className="lst-switch"
          labelPlacement="start"
          isSelected={state.includeChildren}
          onChange={(on) => dispatch({ type: "include_children", on })}
        >
          {words.includeChildren}
        </Switch>
        {rows.length === 0 && state.query ? (
          <div className="lst-empty">
            <p>{words.noResults(state.query)}</p>
            <p className="lst-muted">{words.searchScope}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => dispatch({ type: "query", query: "" })}
            >
              {words.resetSearch}
            </button>
          </div>
        ) : (
          <ul className="lst-rows">
            {rows.map((r) => {
              const key = labelKey(r);
              const copies = state.selected.get(key);
              return (
                <li
                  key={key}
                  className={copies ? "lst-row is-chosen" : "lst-row"}
                >
                  <Checkbox
                    className="lst-row-pick"
                    isSelected={copies !== undefined}
                    aria-label={words.choose(r.name)}
                    onChange={(on) => toggle(r, on)}
                  >
                    <span className="lst-row-text">
                      <span className="lst-row-name">
                        {r.kind === "location" ? (
                          <Icon id="pin" size={14} />
                        ) : null}
                        <span>{r.name}</span>
                      </span>
                      {r.code ? (
                        <span className="lst-mono lst-muted">{r.code}</span>
                      ) : null}
                    </span>
                  </Checkbox>
                  {copies ? (
                    <CopiesStepper
                      record={r}
                      copies={copies}
                      onChange={(next) =>
                        dispatch({ type: "copies", key, copies: next })
                      }
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {summary.records > 0 ? (
          <footer className="lst-picker-foot">
            <span>{words.pickedKinds(summary.locations, summary.assets)}</span>
            <button
              type="button"
              className="lst-link"
              onClick={() => dispatch({ type: "clear" })}
            >
              {words.clearShort}
            </button>
          </footer>
        ) : null}
      </section>
      {pickerOpen ? (
        <div
          className="lst-dim"
          aria-hidden="true"
          onClick={() => setPickerOpen(false)}
        />
      ) : null}

      <section className="lst-bed" aria-label={words.preview}>
        {pages.length === 0 ? (
          <div className="lst-empty is-preview">
            <p>{words.noLabels}</p>
            {firstLocation && locationSelection.length > 0 ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() =>
                  dispatch({
                    type: "toggle",
                    records: locationSelection,
                    on: true,
                  })
                }
              >
                {words.pickLocation(
                  firstLocation.name,
                  locationSelection.length,
                )}
              </button>
            ) : null}
          </div>
        ) : (
          <div className={`lst-paper is-${state.options.size}`}>
            <div className="lst-paper-head">
              <span>{bedHeading}</span>
              <span>{pageOf}</span>
            </div>
            {preview}
            {pages.length > 1 ? (
              <div className="lst-pager">
                <button
                  type="button"
                  className="lst-icon-btn"
                  aria-label={words.prevPage}
                  disabled={page === 0}
                  onClick={() => setPageIndex(page - 1)}
                >
                  ‹
                </button>
                <span className="lst-mono">{pageOf}</span>
                <button
                  type="button"
                  className="lst-icon-btn"
                  aria-label={words.nextPage}
                  disabled={page >= pages.length - 1}
                  onClick={() => setPageIndex(page + 1)}
                >
                  ›
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      <section className="lst-rail" aria-label={words.labelSize}>
        <RadioGroup
          aria-labelledby={`${titleId}-sizes-legend`}
          name={`${titleId}-size`}
          value={state.options.size}
          onChange={(size) => setSize(size as LabelSize)}
          optionsClassName=""
        >
          <fieldset role="presentation" className="lst-sizes">
            <legend id={`${titleId}-sizes-legend`} className="lst-section">
              {words.labelSize}
            </legend>
            <div className="lst-size-box">
              {labelSizes.map((size) => (
                <RadioChoice key={size} className="lst-size" value={size}>
                  {({ isSelected }) => (
                    <>
                      <span className="lst-size-name">
                        {words.sizes[size].name}
                        {isSelected ? <Icon id="check" size={16} /> : null}
                      </span>
                      <span className="lst-muted">{words.sizes[size].use}</span>
                      <span className="lst-measure">
                        {size === "sheet"
                          ? words.sheetMeasure[state.options.stock]
                          : words.rollMeasure[size].both}
                      </span>
                    </>
                  )}
                </RadioChoice>
              ))}
            </div>
          </fieldset>
        </RadioGroup>
        {state.options.size === "sheet" ? (
          <div className="lst-group">
            <h3 className="lst-section">{words.paperGuides}</h3>
            <SegmentedControl
              className="lst-segments"
              aria-label={words.stockLabel}
              selectedKeys={[state.options.stock]}
              onSelectionChange={onChoice<(typeof labelStocks)[number]>(
                (stock) => dispatch({ type: "options", options: { stock } }),
              )}
            >
              {labelStocks.map((stock) => (
                <SegmentedControlItem key={stock} id={stock}>
                  {words.stocks[stock]}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            <p className="lst-muted">{words.stockNote(units)}</p>
            <Switch
              className="lst-switch"
              labelPlacement="start"
              isSelected={state.options.cut_guides}
              onChange={(on) =>
                dispatch({ type: "options", options: { cut_guides: on } })
              }
            >
              {words.cutGuides}
            </Switch>
          </div>
        ) : null}
        <div className="lst-group">
          <h3 className="lst-section">{words.printedOnEvery}</h3>
          <p className="lst-muted">{words.printedOnEveryBody}</p>
        </div>
        <div className="lst-rail-foot">
          <p className="lst-total">
            <span>{words.batchTotal}</span>
            <span className="lst-total-count">
              {words.total(summary.labels, summary.pages)}
            </span>
          </p>
          {problems}
          {printButton}
          {downloadButton}
        </div>
      </section>
    </dialog>
  );
}
