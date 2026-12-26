import { t } from "@hum/i18n/web";
import {
  type ImportPreview,
  type ImportRefusal,
  type ImportReport,
  type ImportTable,
  importTotal,
  type SavedMatches,
} from "@hum/session";
import {
  type FormEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Select } from "@/select.tsx";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import { Modal, Primary } from "../asset-types/TypeDialogs.tsx";
import type { ImportApi, ImportResultOf } from "../import-api.ts";
import { importFieldName, importCopy as words } from "../import-copy.ts";
import {
  type ColumnChoice,
  cellText,
  choiceOf,
  chooseColumn,
  chooseIdentifier,
  decisionsLeft,
  type Filter,
  fieldChoices,
  leaveOutRest,
  leftOutColumns,
  type Matching,
  mappingOf,
  reuseMapping,
  sameMapping,
  sheetLines,
  startMatching,
  undecidedColumns,
  valueDecisions,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import {
  IdentifyQuestion,
  ImportCountsTable,
  ImportFilters,
  ImportNote,
  KindQuestion,
} from "./ImportParts.tsx";
import {
  DownloadErrors,
  firstColumns,
  RecordList,
  SheetFoot,
} from "./ImportSheet.tsx";
import { type GridColumn, RecordGrid } from "./RecordGrid.tsx";
import { ValueQuestion } from "./ValueQuestion.tsx";

export interface OpenFile {
  name: string;
  /** Its bytes in base64, sent as they are with every check. */
  file: string;
  table: ImportTable;
}

/** What Hum answered for one set of choices. */
type Check = { key: string } & (
  | { state: "failed" }
  | { state: "refused"; refusal: ImportRefusal }
  | { state: "done"; preview: ImportPreview }
);

/** An import that was sent. Sent again it keeps its id, so it runs once. */
interface Attempt {
  key: string;
  id: string;
  digest: string;
}

const refusals: readonly string[] = [
  "needs_identifying_column",
  "imported_without_ids",
  "identified_by_other_column",
];
const isRefusal = (error: { error: string }): error is ImportRefusal =>
  refusals.includes(error.error);

/** One CSV file from its columns to its import. Nothing is saved before `Import`. */
export function OpenImport({
  sets,
  initial,
  siteId,
  siteName,
  open,
  api,
  online,
  compact,
  narrow,
  heading,
  onDone,
  onAnother,
  onLost,
}: {
  sets: SavedMatches[];
  initial: SavedMatches | null | undefined;
  siteId: string;
  siteName: string;
  open: OpenFile;
  api: ImportApi;
  online: boolean;
  compact: boolean;
  narrow: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  onDone: (report: ImportReport) => void;
  onAnother: () => void;
  /** The person may not import here any more, or is signed out. */
  onLost: (error: string) => void;
}) {
  const { table } = open;
  const [selected, setSelected] = useState(initial);
  const [matching, setMatching] = useState<Matching | null>(() =>
    selected ? reuseMapping(selected.mapping) : null,
  );
  const [save, setSave] = useState(true);
  const [update, setUpdate] = useState(true);
  const [name, setName] = useState(open.name);
  const [taken, setTaken] = useState(false);
  const saveName = update && selected ? selected.name : name.trim();
  const [tab, setTab] = useState<"whole" | "sheet">("sheet");
  const [filter, setFilter] = useState<Filter>("all");
  const [onlyToDecide, setOnlyToDecide] = useState(false);
  const [panel, setPanel] = useState<"identify" | "decide" | number | null>(
    null,
  );
  const [check, setCheck] = useState<Check | null>(null);
  const [again, setAgain] = useState(0);
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [unheard, setUnheard] = useState<Attempt | null>(null);
  const work = useRef<HTMLDivElement>(null);
  /** What takes focus once it is drawn: a column's own `Select`, or the old number's head. */
  const focusNext = useRef<number | "identify" | null>(null);

  const mapping = matching && mappingOf(matching);
  const offerSave =
    !!mapping && (!selected || !sameMapping(selected.mapping, mapping));
  const key = mapping && JSON.stringify(mapping);
  const current = check?.key === key ? check : null;
  const preview = current?.state === "done" ? current.preview : null;
  // Until its answer is known, what the import may have saved isn't asked about.
  const held = asking || unheard?.key === key;

  const lost = useRef(onLost);
  lost.current = onLost;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` asks once more
  useEffect(() => {
    if (!key || !online || held) return;
    const stop = new AbortController();
    void api
      .preview(
        siteId,
        { file_name: open.name, file: open.file, mapping: JSON.parse(key) },
        stop.signal,
      )
      .then((result) => {
        if (stop.signal.aborted) return;
        if (result.ok) setCheck({ key, state: "done", preview: result.value });
        else if (isRefusal(result.error))
          setCheck({ key, state: "refused", refusal: result.error });
        else {
          lost.current(result.error.error);
          setCheck({ key, state: "failed" });
        }
      });
    return () => stop.abort();
  }, [api, siteId, open, key, online, held, again]);

  useEffect(() => {
    const next = focusNext.current;
    if (next === null) return;
    const target = work.current?.querySelector<HTMLElement>(
      `[data-column="${next}"] button`,
    );
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });

  const fileProblem = !online ? (
    <OfflineNote body={t("web.import.offline")} />
  ) : null;

  const layouts = sets.length ? (
    <Select
      aria-label={t("web.import.matches")}
      value={selected === undefined ? "" : (selected?.id ?? "none")}
      onChange={(e) => {
        const next = sets.find((set) => set.id === e.target.value);
        setSelected(next ?? null);
        setMatching(next ? reuseMapping(next.mapping) : null);
        setPanel(null);
        setFilter("all");
        setOnlyToDecide(false);
        setUpdate(true);
        setTaken(false);
      }}
    >
      {selected === undefined ? (
        <option value="" disabled>
          {t("web.import.whichSet")}
        </option>
      ) : null}
      <option value="none">{t("web.import.noMatches")}</option>
      {sets.map((set) => (
        <option key={set.id} value={set.id}>
          {t("web.import.uses", { name: set.name })}
        </option>
      ))}
    </Select>
  ) : null;
  if (!matching)
    return (
      <div className="sites-body">
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          {open.name}
        </h1>
        <div className="settings-page import-ask">
          {fileProblem}
          {layouts}
          {selected === undefined ? null : (
            <KindQuestion
              file={open.name}
              table={table}
              onKind={(kind) => {
                setMatching(startMatching(table, kind));
                focusNext.current = "identify";
              }}
            />
          )}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onAnother}
          >
            {t("web.import.chooseAnother")}
          </button>
        </div>
      </div>
    );

  const { kind } = matching;
  const pending = valueDecisions(matching, table);
  const left = decisionsLeft(matching, pending);
  const pendingLabel = (index: number) => {
    const count = pending.get(index);
    return count && matching.columns[index] !== "installed_on"
      ? words.valueCount(count)
      : t("web.import.values");
  };
  const undecided = undecidedColumns(matching);
  const leftOut = leftOutColumns(matching);
  const toDecide = [...undecided, ...pending.keys()];
  const counts = preview?.counts ?? null;
  const change = (next: Matching) => {
    setMatching(next);
    setChanged(false);
    setFilter("all");
    if (!undecidedColumns(next).length && !valueDecisions(next, table).size)
      setOnlyToDecide(false);
  };
  const decide = (target: number | "identify") => {
    setTab("sheet");
    if (target === "identify" || pending.has(target)) setPanel(target);
    else {
      setPanel(null);
      focusNext.current = target;
    }
  };
  const decideFirst = () =>
    decide(
      matching.identify === undefined
        ? "identify"
        : (toDecide[0] ?? "identify"),
    );
  const closeQuestion = () => {
    setPanel(null);
    focusNext.current = typeof panel === "number" ? panel : "identify";
  };
  const showFilter = (next: Filter) => {
    setFilter(next);
    setTab("sheet");
  };

  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!mapping || !key || !preview || left > 0 || sending) return;
    const attempt =
      unheard?.key === key
        ? unheard
        : { key, id: crypto.randomUUID(), digest: preview.digest };
    setSending(true);
    const result: ImportResultOf<ImportReport> = await api.run(siteId, {
      id: attempt.id,
      digest: attempt.digest,
      file_name: open.name,
      file: open.file,
      mapping,
      ...(offerSave &&
        save && {
          save: {
            name: saveName,
            ...(update && selected && { update: selected.id }),
          },
        }),
    });
    setSending(false);
    if (result.ok) return onDone(result.value);
    const { error } = result;
    if (error.error === "no_connection" || error.error === "server_error") {
      setUnheard(attempt);
      return;
    }
    setUnheard(null);
    if (error.error === "matches_taken") {
      setTaken(true);
      return;
    }
    setAsking(false);
    if (error.error === "preview_changed") {
      setCheck({ key, state: "done", preview: error.preview });
      setChanged(true);
      setTab("whole");
    } else if (isRefusal(error))
      setCheck({ key, state: "refused", refusal: error });
    else {
      setCheck({ key, state: "failed" });
      lost.current(error.error);
    }
  };

  const blocked =
    left > 0
      ? pending.size
        ? words.decisions(left)
        : t("web.import.needsDecisions")
      : !mapping
        ? t("web.import.needsName")
        : counts?.new === 0
          ? t("web.import.nothingNew")
          : null;
  const ready = left === 0 && counts !== null && counts.new > 0;
  const another = (primary: boolean) => (
    <button
      type="button"
      className={`hum-btn hum-btn--${primary ? "primary" : "secondary"}`}
      onClick={onAnother}
    >
      {t("web.import.chooseAnother")}
    </button>
  );
  const importButton = (
    <button
      type="button"
      className={`hum-btn hum-btn--${left > 0 ? "secondary" : "primary"}`}
      disabled={!ready || !online}
      onClick={() => setAsking(true)}
    >
      {counts && counts.new > 0
        ? words.importAction(kind, counts.new)
        : t("web.import.importNone")}
    </button>
  );
  const actions = (
    <>
      {blocked ? <p className="import-why">{blocked}</p> : null}
      {left > 0 ? (
        <>
          {narrow ? null : (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              aria-expanded={panel === "decide"}
              onClick={() => setPanel(panel === "decide" ? null : "decide")}
            >
              {t("web.import.toDecide", { n: words.number(left) })}
            </button>
          )}
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            onClick={decideFirst}
          >
            {t("web.import.decideFirst")}
          </button>
        </>
      ) : null}
      {current?.state === "refused" || (left === 0 && counts?.new === 0) ? (
        another(true)
      ) : (
        <>
          {left === 0 && !narrow ? another(false) : null}
          {left > 0 && narrow ? null : importButton}
        </>
      )}
    </>
  );

  const columnName = (index: number) => words.columnName(table.headers, index);
  const columnSelect = (index: number) => {
    const choice = choiceOf(matching, index);
    const named = matching.identify;
    const idTaken =
      typeof named === "number" && named !== index && choice !== "source_id";
    const label = (name: string, taken: boolean) =>
      taken ? t("web.import.taken", { field: name }) : name;
    return (
      <Select
        aria-label={t("web.import.columnLabel", { column: columnName(index) })}
        value={choice}
        onChange={(event) => {
          const next = event.target.value as ColumnChoice;
          change(chooseColumn(matching, index, next));
          setPanel(
            next === "installed_on" &&
              table.rows.some((row) => row.cells[index]?.trim())
              ? index
              : null,
          );
        }}
      >
        <option value="" disabled>
          {t("web.import.chooseField")}
        </option>
        <option value="source_id" disabled={idTaken}>
          {label(importFieldName("source_id", kind), idTaken)}
        </option>
        {fieldChoices(matching, index).map(({ field, taken }) => (
          <option key={field} value={field} disabled={taken}>
            {label(importFieldName(field, kind), taken)}
          </option>
        ))}
        <option value="left_out">{t("web.import.leaveOut")}</option>
      </Select>
    );
  };
  const review = (index: number) => {
    const field = matching.columns[index];
    if (
      !field ||
      field === "left_out" ||
      !table.rows.some((row) => row.cells[index]?.trim())
    )
      return (
        <span className="import-file" title={columnName(index)}>
          {columnName(index)}
        </span>
      );
    return (
      <button
        type="button"
        className="ai-text-button import-value-button"
        aria-expanded={panel === index}
        onClick={() => setPanel(panel === index ? null : index)}
      >
        <span className="import-file" title={columnName(index)}>
          {columnName(index)}
        </span>
        <span className={pending.has(index) ? "import-left" : undefined}>
          {pendingLabel(index)}
        </span>
      </button>
    );
  };
  const identified =
    matching.identify === undefined
      ? t("web.import.notChosen")
      : matching.identify === null
        ? t("web.import.notInFile")
        : columnName(matching.identify);
  const identifyHead = (
    <div data-column="identify">
      <button
        type="button"
        className="import-head-button"
        aria-expanded={panel === "identify"}
        onClick={() => setPanel(panel === "identify" ? null : "identify")}
      >
        <span>{importFieldName("source_id", kind)}</span>
        <span
          className={
            matching.identify === undefined ? "import-left" : "import-file"
          }
        >
          {identified}
        </span>
      </button>
    </div>
  );
  const question =
    typeof panel === "number" ? (
      <ValueQuestion
        key={panel}
        table={table}
        matching={matching}
        column={panel}
        onClose={closeQuestion}
        onConfirm={(rule) => {
          change({
            ...matching,
            rules: [
              ...(matching.rules ?? []).filter((r) => r.column !== panel),
              rule,
            ],
          });
          closeQuestion();
        }}
      />
    ) : (
      <IdentifyQuestion
        kind={kind}
        table={table}
        chosen={matching.identify}
        onClose={closeQuestion}
        onConfirm={(column) => {
          const next = chooseIdentifier(matching, column);
          change(next);
          setPanel(null);
          focusNext.current = undecidedColumns(next)[0] ?? "identify";
        }}
      />
    );

  const errors = (preview?.outcomes ?? []).filter(
    ({ result }) => result === "error",
  );
  const cellsOf = new Map(table.rows.map(({ row, cells }) => [row, cells]));
  const download = (
    <DownloadErrors
      kind={kind}
      file={open.name}
      headers={table.headers}
      errors={errors.map((outcome) => ({
        outcome,
        cells: outcome.rows.map((row) => cellsOf.get(row) ?? []),
      }))}
    />
  );
  const together = (preview?.outcomes ?? []).reduce(
    (sum, { rows, result }) => sum + (result === "error" ? 0 : rows.length - 1),
    0,
  );

  const notes = (
    <>
      {fileProblem}
      {layouts}
      {changed ? (
        <ImportNote title={t("web.import.changed", { site: siteName })}>
          {t("web.import.changedBody")}
        </ImportNote>
      ) : null}
      {current?.state === "refused" ? (
        <ImportNote
          title={
            current.refusal.error === "identified_by_other_column"
              ? t("web.import.refusedFile", { file: open.name })
              : t("web.import.again", { file: open.name })
          }
        >
          {words.refusal(current.refusal, kind, siteName, table.headers)}
        </ImportNote>
      ) : null}
      {current?.state === "failed" ? (
        <LoadFailed
          title={t("web.import.checkFailed")}
          body={
            online ? t("web.import.checkFailedBody") : t("web.import.offline")
          }
          offline={!online}
          onRetry={() => {
            setCheck(null);
            setAgain(again + 1);
          }}
        />
      ) : null}
    </>
  );

  const state =
    left > 0
      ? words.stateDecide(kind, left)
      : !mapping
        ? t("web.import.needsName")
        : counts
          ? counts.new > 0
            ? words.stateReady(kind, counts.new)
            : t("web.import.nothingNew")
          : current
            ? t("web.import.nothingSaved")
            : t("web.import.checking");
  const whole = (
    <div className="import-whole">
      <p className="import-state" role="status">
        {state}
      </p>
      {notes}
      <ImportCountsTable
        kind={kind}
        file={open.name}
        counts={counts}
        records={words.rowsRead(table.rows.length)}
        left={left}
        narrow={narrow}
        onOpen={showFilter}
        onChangeKind={() => {
          setSelected(null);
          setMatching(null);
          setPanel(null);
        }}
      />
      {counts ? <p>{words.sum(counts, importTotal(counts))}</p> : null}
      {together > 0 ? <p>{words.sameRows(together)}</p> : null}
      {leftOut.length > 0 ? (
        <section className="form-panel">
          <h2>{t("web.import.leftOut")}</h2>
          <p>
            {t("web.import.leftOutBody", {
              columns: leftOut.map(columnName).join(", "),
            })}
          </p>
        </section>
      ) : null}
      <div className="import-actions">{download}</div>
    </div>
  );

  const dialog = asking && preview && mapping && (
    <Modal
      width={520}
      title={words.dialogTitle(kind, preview.counts.new, siteName)}
      intro={t("web.import.dialogIntro", { file: open.name })}
      busy={sending}
      onClose={() => setAsking(false)}
      onSubmit={run}
      body={
        <div className="import-dialog">
          {leftOut.length > 0 ? (
            <p>
              {t("web.import.leftOutBody", {
                columns: leftOut.map(columnName).join(", "),
              })}
            </p>
          ) : null}
          {preview.counts.error > 0 ? (
            <p>{words.dialogErrors(preview.counts.error)}</p>
          ) : null}
          {preview.counts.no_change + preview.counts.skipped > 0 ? (
            <p>
              {words.dialogHere(
                preview.counts.no_change + preview.counts.skipped,
              )}
            </p>
          ) : null}
          {mapping.identify === null ? (
            <ImportNote title={t("web.import.dialogOnce", { file: open.name })}>
              {t("web.import.identifyNoneBody")}
            </ImportNote>
          ) : null}
          {preview.counts.left_out > 0 ? (
            <p>
              {words.filter("left_out")} ·{" "}
              {words.number(preview.counts.left_out)}
            </p>
          ) : null}
          {offerSave ? (
            <>
              <Checkbox
                isSelected={save}
                isDisabled={sending}
                onChange={(on) => {
                  setSave(on);
                  setTaken(false);
                }}
              >
                {t("web.import.saveSet")}
              </Checkbox>
              {save && selected ? (
                <Select
                  aria-label={t("web.import.matches")}
                  disabled={sending}
                  value={update ? "update" : "new"}
                  onChange={(event) => {
                    setUpdate(event.target.value === "update");
                    setTaken(false);
                  }}
                >
                  <option value="update">
                    {t("web.import.updateSet", { name: selected.name })}
                  </option>
                  <option value="new">{t("web.import.newSet")}</option>
                </Select>
              ) : null}
              {save && (!selected || !update) ? (
                <label>
                  {t("web.import.setName")}
                  <input
                    className="hum-input"
                    required
                    maxLength={200}
                    readOnly={sending}
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      setTaken(false);
                    }}
                  />
                </label>
              ) : null}
              {taken ? <p role="alert">{t("web.import.nameTaken")}</p> : null}
            </>
          ) : null}
          {unheard && !sending ? (
            <p className="hum-field-error" role="alert">
              {t("web.import.lost")}
            </p>
          ) : null}
        </div>
      }
      note={
        !online
          ? statesCopy.noConnection
          : sending
            ? t("web.import.importingNote")
            : ""
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={sending}
            onClick={() => setAsking(false)}
          >
            {t("web.import.notYet")}
          </button>
          <Primary
            disabled={offerSave && save && (!saveName || taken)}
            busy={sending}
            online={online}
            label={t("web.import.confirm")}
            busyLabel={t("web.import.importing")}
          />
        </>
      }
    />
  );

  if (narrow)
    return (
      <div ref={work} className="import-narrow">
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          {open.name}
        </h1>
        {panel === "identify" || typeof panel === "number" ? (
          question
        ) : (
          <>
            <Select
              aria-label={t("web.import.show")}
              value={tab}
              onChange={(event) =>
                setTab(event.target.value === "sheet" ? "sheet" : "whole")
              }
            >
              <option value="whole">{t("web.import.wholeTab")}</option>
              <option value="sheet">
                {left > 0
                  ? `${t(`web.import.kind.${kind}`)} · ${words.decisions(left)}`
                  : t(`web.import.kind.${kind}`)}
              </option>
            </Select>
            {tab === "whole" ? (
              whole
            ) : (
              <>
                {notes}
                <section className="form-panel">
                  <h2>{t("web.import.columns")}</h2>
                  <ul className="import-columns">
                    <li>{identifyHead}</li>
                    {table.headers.map((_, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a column is known by its place
                      <li key={index} data-column={index}>
                        {review(index)}
                        {columnSelect(index)}
                      </li>
                    ))}
                  </ul>
                  {undecided.length > 0 ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => change(leaveOutRest(matching))}
                    >
                      {words.leaveRest(undecided.length)}
                    </button>
                  ) : null}
                </section>
                {preview ? (
                  <section className="import-records">
                    <ImportFilters
                      counts={preview.counts}
                      filter={filter}
                      onFilter={setFilter}
                      narrow
                    />
                    <RecordList
                      key={filter}
                      kind={kind}
                      filter={filter}
                      outcomes={preview.outcomes}
                    />
                    {filter === "error" ? download : null}
                  </section>
                ) : null}
              </>
            )}
            <div className="import-narrow-foot">{actions}</div>
          </>
        )}
        {dialog}
      </div>
    );

  const lines = sheetLines(table, preview?.outcomes ?? null, filter);
  const sourceOf = (at: number) => {
    const line = lines[at];
    return typeof matching.identify === "number"
      ? (line?.cells[matching.identify] ?? "").trim()
      : "";
  };
  const shownColumns = table.headers
    .map((_, index) => index)
    .filter((index) => !onlyToDecide || toDecide.includes(index));
  const columns: GridColumn[] = [
    ...firstColumns(kind, filter, compact, (at) => ({
      row: words.number(lines[at]?.row ?? 0),
      outcome: lines[at]?.first ? lines[at].outcome : null,
    })),
    {
      key: "source",
      width: 184,
      pinned: "wide",
      className: `is-file${panel === "identify" ? " is-open" : ""}`,
      head: identifyHead,
      cell: sourceOf,
      title: sourceOf,
    },
    ...shownColumns.map((index): GridColumn => {
      const text = (at: number) => {
        const line = lines[at];
        return line ? cellText(line, matching, index) : { file: "", hum: null };
      };
      return {
        key: String(index),
        width: widthOf(table, index),
        className:
          panel === index
            ? "is-open"
            : choiceOf(matching, index) === "left_out"
              ? "is-left-out"
              : undefined,
        head: (
          <div data-column={index}>
            {columnSelect(index)}
            {review(index)}
          </div>
        ),
        cell: (at) => {
          const { file, hum, noMatch } = text(at);
          if (noMatch)
            return (
              <span className="import-left">
                {file} · {t("web.import.noMatch")}
              </span>
            );
          return hum === null ? (
            file
          ) : (
            <>
              <span className="import-file">{file}</span> → {hum}
            </>
          );
        },
        title: (at) => {
          const { file, hum } = text(at);
          return hum === null ? file : `${file} → ${hum}`;
        },
      };
    }),
  ];

  // The dialog stays outside the tabs, which draw what is in them twice.
  return (
    <>
      <Tabs
        className="import-work"
        selectedKey={tab}
        onSelectionChange={(next) => {
          setTab(next === "sheet" ? "sheet" : "whole");
          setPanel(null);
        }}
      >
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          {open.name}
        </h1>
        <div className="import-bar">
          <TabList aria-label={open.name}>
            <Tab id="whole">{t("web.import.wholeTab")}</Tab>
            <Tab
              id="sheet"
              count={
                left > 0 ? (
                  <span className="import-left">
                    <span aria-hidden="true">{words.number(left)}</span>
                    <span className="sr-only">{words.decisions(left)}</span>
                  </span>
                ) : (
                  <span className="import-ready">
                    <Icon id="check" size={14} />
                    <span className="sr-only">{t("web.import.decided")}</span>
                  </span>
                )
              }
            >
              {t(`web.import.kind.${kind}`)}
            </Tab>
          </TabList>
          <div className="import-bar-actions">{actions}</div>
          {panel === "decide" ? (
            <DecideList
              names={[
                ...(matching.identify === undefined
                  ? [
                      {
                        target: "identify" as const,
                        name: t(`web.import.identify.${kind}`),
                      },
                    ]
                  : []),
                ...Array.from(pending.keys(), (index) => ({
                  target: index,
                  name: `${columnName(index)} · ${pendingLabel(index)}`,
                })),
                ...undecided.map((index) => ({
                  target: index,
                  name: columnName(index),
                })),
              ]}
              left={left}
              rest={undecided.length}
              onDecide={decide}
              onLeaveRest={() => {
                change(leaveOutRest(matching));
                setPanel(null);
                focusNext.current = "identify";
              }}
              onClose={() => setPanel(null)}
            />
          ) : null}
        </div>
        <TabPanel id="whole" className="import-panel">
          {whole}
        </TabPanel>
        <TabPanel id="sheet" className="import-panel is-grid">
          <div className="import-notes">{notes}</div>
          <div ref={work} className="import-sheet">
            <RecordGrid
              key={`${filter} ${onlyToDecide}`}
              label={t(`web.import.kind.${kind}`)}
              columns={columns}
              lines={lines.length}
              empty={t(`web.import.none.${filter}`)}
            />
            {panel === "identify" || typeof panel === "number"
              ? question
              : null}
          </div>
          <SheetFoot
            counts={counts}
            filter={filter}
            onFilter={setFilter}
            shown={
              key && !current && online
                ? t("web.import.checking")
                : words.rowsRead(table.rows.length)
            }
          >
            {toDecide.length > 0 ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-pressed={onlyToDecide}
                onClick={() => setOnlyToDecide(!onlyToDecide)}
              >
                {words.onlyToDecide(toDecide.length)}
              </button>
            ) : null}
            {filter === "error" ? download : null}
          </SheetFoot>
        </TabPanel>
      </Tabs>
      {dialog}
    </>
  );
}

/** Wide enough for what the column's first rows hold, within the sheet's limits. */
function widthOf(table: ImportTable, column: number): number {
  const longest = table.rows
    .slice(0, 200)
    .reduce(
      (most, { cells }) => Math.max(most, (cells[column] ?? "").length),
      (table.headers[column] ?? "").length,
    );
  return Math.min(280, Math.max(200, longest * 7 + 24));
}

/** What still needs a choice. A line goes to its column. */
function DecideList({
  names,
  left,
  rest,
  onDecide,
  onLeaveRest,
  onClose,
}: {
  names: readonly { target: number | "identify"; name: string }[];
  left: number;
  rest: number;
  onDecide: (target: number | "identify") => void;
  onLeaveRest: () => void;
  onClose: () => void;
}) {
  return (
    <section
      className="import-decide"
      aria-label={t("web.import.toDecide", { n: words.number(left) })}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <ul>
        {names.map(({ target, name }) => (
          <li key={target}>
            <button type="button" onClick={() => onDecide(target)}>
              {name}
            </button>
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <footer>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onLeaveRest}
          >
            {words.leaveRest(rest)}
          </button>
        </footer>
      ) : null}
    </section>
  );
}
