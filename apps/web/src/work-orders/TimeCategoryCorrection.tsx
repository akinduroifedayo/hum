import {
  MAX_CORRECTION_REASON_LENGTH,
  type TimeCategory,
  type WorkOrderLabour,
} from "@hum/session";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { CategoryHistory } from "../cost/CostLedger.tsx";
import type { CostApi, TimeCategoryFailure } from "../cost-api.ts";
import { costCopy as words } from "../cost-copy.ts";
import { timeCategoryText } from "../cost-model.ts";
import {
  categoryCorrection,
  correctionProblem,
  currentEntry,
  refreshesEntry,
  type TimeEntryRow,
  timeEntryRows,
} from "../time-category-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

/**
 * Time entries under Time worked with their category and its history, and a
 * Supervisor's `Correct category` (#416, DESIGN.md "Time"; rule 8). Reads the
 * work order's labour and keeps only hours and categories, so the action
 * doesn't depend on seeing labour money (rule 7). A new `refreshKey` reads
 * again; null waits for the detail.
 */
export function TimeEntries({
  api,
  workOrderId,
  siteId,
  timeZone,
  refreshKey,
  mayCorrect,
  online,
  readCategories,
  onCorrected,
}: {
  api: CostApi;
  workOrderId: string;
  siteId: string;
  timeZone: string;
  refreshKey: string | null;
  mayCorrect: boolean;
  online: boolean;
  readCategories: WorkOrdersApi["timeCategories"];
  onCorrected: () => void;
}) {
  const headingId = useId();
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "loaded"; rows: TimeEntryRow[] }
    | { kind: "failed" }
  >({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [open, setOpen] = useState<TimeEntryRow | null>(null);
  const refresh = () => setTries((n) => n + 1);
  useEffect(() => {
    if (refreshKey === null) return;
    let live = true;
    void api.workOrderLabour(workOrderId).then((result) => {
      if (live)
        setState(
          result.ok
            ? { kind: "loaded", rows: timeEntryRows(result.value) }
            : { kind: "failed" },
        );
    });
    return () => {
      live = false;
    };
  }, [api, workOrderId, refreshKey, tries]);

  const rows = state.kind === "loaded" ? state.rows : [];
  if (state.kind === "loading" || (state.kind === "loaded" && !rows.length))
    return null;
  return (
    <section className="wo-time-entries" aria-labelledby={headingId}>
      <h3 id={headingId} className="wo-time-late-heading">
        {words.timeEntries}
      </h3>
      {state.kind === "failed" ? (
        <div className="cost-failed" role="alert">
          <p>{words.timeEntriesFailed}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={refresh}
          >
            {words.tryAgain}
          </button>
        </div>
      ) : (
        <ul className="wo-time-list">
          {rows.map((row) => (
            <li key={row.timeId} className="wo-time-row">
              <div className="cost-row-text">
                <span className="wo-time-person">
                  <span className="wo-time-person-name">{row.personName}</span>
                  <span className="cost-category-chip">{row.category}</span>
                </span>
                {row.corrections.length > 0 ? (
                  <CategoryHistory
                    changes={row.corrections}
                    timeZone={timeZone}
                  />
                ) : null}
              </div>
              <span className="wo-time-actions">
                <span className="wo-mono-reading wo-time-person-duration">
                  {row.duration}
                </span>
                {mayCorrect ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={!online || open !== null}
                    aria-label={words.correctCategoryFor(
                      row.personName,
                      row.duration,
                    )}
                    onClick={() => setOpen(row)}
                  >
                    {words.correctCategory}
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && mayCorrect ? (
        <CorrectCategoryDialog
          entry={open}
          current={currentEntry(rows, open)}
          api={api}
          siteId={siteId}
          online={online}
          readCategories={readCategories}
          onRefresh={refresh}
          onClose={() => setOpen(null)}
          onSaved={(labour) => {
            setOpen(null);
            setState({ kind: "loaded", rows: timeEntryRows(labour) });
            onCorrected();
          }}
        />
      ) : null}
    </section>
  );
}

function CorrectCategoryDialog({
  entry,
  current,
  api,
  siteId,
  online,
  readCategories,
  onRefresh,
  onClose,
  onSaved,
}: {
  entry: TimeEntryRow;
  /** The same entry as last read; null once it changed or went away. */
  current: TimeEntryRow | null;
  api: CostApi;
  siteId: string;
  online: boolean;
  readCategories: WorkOrdersApi["timeCategories"];
  onRefresh: () => void;
  onClose: () => void;
  onSaved: (labour: WorkOrderLabour) => void;
}) {
  const [categories, setCategories] = useState<TimeCategory[] | "failed">();
  const [tries, setTries] = useState(0);
  const [category, setCategory] = useState("");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<TimeCategoryFailure["error"] | null>(
    null,
  );
  // State lands a render late: the ref refuses a second submit at once.
  const inFlight = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    void readCategories(siteId, abort.signal).then((result) => {
      if (!abort.signal.aborted)
        setCategories(result.ok ? result.value : "failed");
    });
    return () => abort.abort();
  }, [readCategories, siteId, tries]);

  const live = Array.isArray(categories) ? categories : [];
  const categoryError =
    category === "" || !live.some((item) => item.key === category)
      ? words.categoryInvalid
      : category === entry.categoryKey
        ? words.timeUnchanged
        : failure === "work_order_time_category_invalid"
          ? words.categoryInvalid
          : null;
  const reasonError =
    !reason.trim() || [...reason.trim()].length > MAX_CORRECTION_REASON_LENGTH
      ? words.reasonInvalid(MAX_CORRECTION_REASON_LENGTH)
      : null;
  const stale = current === null || failure === "time_category_changed";
  const refused =
    failure !== null &&
    refreshesEntry(failure) &&
    failure !== "time_category_changed";
  const blocked = stale || refused || !Array.isArray(categories);
  let problem: string | null = null;
  if (stale) problem = words.timeChanged;
  else if (refused && failure) problem = correctionProblem(failure);
  else if (categories === "failed") problem = words.categoriesFailed;
  else if (categories === undefined) problem = words.categoriesLoading;
  else if (!online) problem = words.timeOffline;
  else if (
    failure &&
    failure !== "work_order_time_category_invalid" &&
    failure !== "time_category_unchanged" &&
    failure !== "invalid"
  )
    problem = correctionProblem(failure);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || blocked || !online || !current) return;
    setTried(true);
    if (categoryError || reasonError) return;
    const input = categoryCorrection(current, category, reason);
    if (!input) {
      setFailure("bad_request");
      return;
    }
    inFlight.current = true;
    setFailure(null);
    setSaving(true);
    try {
      const result = await api.correctTimeCategory(current.timeId, input);
      if (result.ok) {
        onSaved(result.value);
        return;
      }
      setFailure(result.error.error);
      if (refreshesEntry(result.error.error)) onRefresh();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const disabled = saving || blocked;
  return (
    <Modal
      width={480}
      title={words.correctCategory}
      intro={words.correctCategoryIntro}
      busy={saving}
      onClose={onClose}
      onSubmit={(event) => void submit(event)}
      body={
        <>
          <p className="cost-row-meta">
            <span>{entry.personName}</span>
            <span className="cost-category-chip">{entry.category}</span>
            <span className="wo-mono-reading">{entry.duration}</span>
          </p>
          <Row
            label={words.category}
            error={
              tried || failure === "work_order_time_category_invalid"
                ? categoryError
                : null
            }
          >
            {(control) => (
              <select
                {...control}
                className="hum-input at-input"
                required
                disabled={disabled}
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value);
                  setFailure(null);
                }}
              >
                <option value="">{words.chooseCategory}</option>
                {live.map((item) => (
                  <option key={item.key} value={item.key}>
                    {timeCategoryText(item)}
                  </option>
                ))}
              </select>
            )}
          </Row>
          <Row
            label={words.reason}
            error={tried || failure === "invalid" ? reasonError : null}
          >
            {(control) => (
              <textarea
                {...control}
                className="hum-input at-input at-textarea"
                required
                disabled={disabled}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Row>
        </>
      }
      note={problem}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving}
            onClick={onClose}
          >
            {words.cancel}
          </button>
          {categories === "failed" ? (
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={!online}
              onClick={() => {
                setCategories(undefined);
                setTries((n) => n + 1);
              }}
            >
              {words.tryAgain}
            </button>
          ) : (
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              disabled={disabled || !online}
            >
              {saving ? words.saving : words.save}
            </button>
          )}
        </>
      }
    />
  );
}
