import { t } from "@hum/i18n/web";
import {
  countImport,
  type ImportKind,
  type ImportPreview,
  type ImportRefusal,
  type ImportReport,
  type ImportTable,
  importKinds,
  importTotal,
} from "@hum/session";
import {
  type FormEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import { Modal, Primary } from "../asset-types/TypeDialogs.tsx";
import type { ImportApi, ImportResultOf } from "../import-api.ts";
import {
  importFieldName,
  importFileProblem,
  importCopy as words,
} from "../import-copy.ts";
import {
  addKind,
  assignColumn,
  type ColumnChoice,
  cellText,
  choiceOf,
  chooseIdentifier,
  type Draft,
  draftOf,
  type Filter,
  fieldChoices,
  kindTable,
  leaveOutRest,
  type Matching,
  type OpenFiles,
  placeAssets,
  requestOf,
  rowsIn,
  sheetLines,
  sourceQuestions,
  splitMatches,
  startMatching,
  undecidedColumns,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import {
  HeaderQuestion,
  IdentifyQuestion,
  ImportCountsTable,
  ImportFilters,
  ImportNote,
  KindQuestion,
  KindValuesQuestion,
  PlaceQuestion,
} from "./ImportParts.tsx";
import {
  DownloadErrors,
  firstColumns,
  RecordList,
  SheetFoot,
} from "./ImportSheet.tsx";
import { type GridColumn, RecordGrid } from "./RecordGrid.tsx";

/** What Hum answered for one set of choices. */
type Check = { key: string } & (
  | { state: "file"; text: string; source?: string }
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

export function OpenImport({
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
  siteId: string;
  siteName: string;
  open: OpenFiles;
  api: ImportApi;
  online: boolean;
  compact: boolean;
  narrow: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  onDone: (report: ImportReport, singleKind?: ImportKind) => void;
  onAnother: () => void;
  /** The person may not import here any more, or is signed out. */
  onLost: (error: string) => void;
}) {
  const [drafts, setDrafts] = useState(() =>
    open.items.map((item) => draftOf(item)),
  );
  const [issues, setIssues] = useState(open.issues);
  const [active, setActive] = useState("");
  const [selected, setSelected] = useState<ImportKind>("location");
  const [tab, setTab] = useState<"whole" | "sheet">("sheet");
  const pending = drafts.find((d) => !d.matches.length && !d.split);
  const draft =
    pending ?? drafts.find((d) => d.source.name === active) ?? drafts[0];
  const matching =
    draft?.matches.find((m) => m.kind === selected) ??
    draft?.matches[0] ??
    (draft?.split && draft.table
      ? startMatching(draft.table, selected)
      : undefined);
  const table =
    draft && matching ? kindTable(draft, matching.kind) : draft?.table;
  const names = drafts.map((d) => d.source.name).join(", ");
  const replace = (d: Draft, changes: Partial<Draft>) =>
    setDrafts(
      drafts.map((v) => ({
        ...v,
        placements: undefined,
        ...(v === d ? changes : {}),
      })),
    );
  const choices = drafts.flatMap((d) => d.matches.map((m) => ({ d, m })));
  const kinds = importKinds.filter((k) => choices.some((c) => c.m.kind === k));
  const singleKind = kinds.length === 1 ? kinds[0] : undefined;
  const questions = drafts.flatMap((d) =>
    sourceQuestions(d).map((q) => ({ d, ...q })),
  );
  const left = questions.length;
  const [filter, setFilter] = useState<Filter>("all");
  const [onlyToDecide, setOnlyToDecide] = useState(false);
  const [panel, setPanel] = useState<
    "identify" | "decide" | "split" | "place" | null
  >(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [again, setAgain] = useState(0);
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [unheard, setUnheard] = useState<Attempt | null>(null);
  const work = useRef<HTMLDivElement>(null);
  const records = useRef<HTMLElement>(null);
  /** What takes focus once it is drawn: a column's own `Select`, the old number's head, or the records. */
  const focusNext = useRef<number | "identify" | "records" | null>(null);

  const mapping = requestOf(drafts);
  const key = mapping && JSON.stringify(mapping);
  const current = check?.key === key ? check : null;
  const preview = current?.state === "done" ? current.preview : null;
  // Until its answer is known, what the import may have saved isn't asked about.
  const held = asking || unheard?.key === key;

  const lost = useRef(onLost);
  lost.current = onLost;
  useEffect(() => {
    if (!key || !online || held) return;
    const stop = new AbortController();
    void api.preview(siteId, JSON.parse(key), stop.signal).then((result) => {
      if (stop.signal.aborted) return;
      if (result.ok) setCheck({ key, state: "done", preview: result.value });
      else if (result.error.error === "file") {
        const e = result.error;
        setCheck({
          key,
          state: "file",
          source: e.source,
          text:
            e.problem === "too_many_rows"
              ? t("web.import.setRows")
              : e.problem === "too_large"
                ? t("web.import.setBytes")
                : importFileProblem(e),
        });
      } else if (isRefusal(result.error))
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
    if (next === "records") {
      if (!records.current) return;
      focusNext.current = null;
      records.current.scrollIntoView({ block: "start" });
      records.current.focus({ preventScroll: true });
      return;
    }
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

  const notices = issues.map((issue) =>
    issue.excluded ? (
      <p className="import-by" key={issue.file}>
        <span className="import-file">{issue.file}</span> {issue.text}
      </p>
    ) : (
      <ImportNote key={issue.file} title={issue.file}>
        {issue.text}
      </ImportNote>
    ),
  );
  const sourceName = draft?.source.name;
  useEffect(() => {
    if (sourceName && pending) heading.current?.focus();
  }, [sourceName, pending, heading]);
  if (!matching || !draft || !table) {
    if (!draft) return null;
    const source = draft.source;
    return (
      <div className="sites-body">
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          {source.name}
        </h1>
        <div className="settings-page import-ask" key={source.name}>
          {fileProblem}
          {notices}
          {!table ? (
            <HeaderQuestion
              source={source}
              onChoose={(row) => replace(draft, draftOf(draft, row))}
            />
          ) : (
            <KindQuestion
              file={source.name}
              table={table}
              onKind={(kind) => {
                replace(draft, {
                  columnTab: kind,
                  matches: [startMatching(table, kind)],
                });
                setActive(source.name);
                setSelected(kind);
                setTab(drafts.length > 1 ? "whole" : "sheet");
                focusNext.current = "identify";
              }}
            />
          )}
          {table ? (
            <button
              type="button"
              className="ai-text-button"
              onClick={() => replace(draft, { table: null })}
            >
              {t("web.import.header", { row: String(table.header_row) })} ·{" "}
              {t("web.import.change")}
            </button>
          ) : null}
          {drafts.length > 1 ? (
            <button
              className="hum-btn hum-btn--secondary"
              type="button"
              onClick={() => {
                setIssues([
                  ...issues,
                  {
                    file: source.name,
                    excluded: true,
                    text: t("web.import.excluded"),
                  },
                ]);
                setDrafts(drafts.filter((d) => d !== draft));
              }}
            >
              {t("web.import.omit")}
            </button>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onAnother}
          >
            {t("web.import.otherFiles")}
          </button>
        </div>
      </div>
    );
  }
  const { kind } = matching;
  const name = draft.source.name;
  const visible = preview ? rowsIn(preview.outcomes, kind, name) : null;
  const selectSource = (d: Draft, k: ImportKind, next: Filter = "all") => {
    setActive(d.source.name);
    setSelected(k);
    setTab("sheet");
    setFilter(next);
    setPanel(null);
    setOnlyToDecide(false);
  };
  const showKind = (k: ImportKind, next: Filter = "all") => {
    const options = choices.filter((c) => c.m.kind === k);
    const first =
      (next === "all" ? options.find((c) => c.d === draft) : undefined) ??
      options.find(
        ({ d }) =>
          next !== "all" &&
          preview &&
          rowsIn(preview.outcomes, k, d.source.name).some(
            (o) => o.result === next,
          ),
      ) ??
      options[0];
    if (first) selectSource(first.d, k, next);
    if (first && narrow && next !== "all") focusNext.current = "records";
  };
  const undecided = questions.flatMap((q) =>
    q.d === draft &&
    typeof q.target === "number" &&
    (!draft.split || (draft.split.choices.length && q.kind === kind))
      ? [q.target]
      : [],
  );
  const leftOut = drafts.flatMap((d) =>
    d.table
      ? d.table.headers.flatMap((_, index) =>
          d.matches.length > 0 &&
          d.split?.column !== index &&
          d.matches.every((m) => choiceOf(m, index) === "left_out")
            ? [
                drafts.length === 1
                  ? words.columnName(d.table?.headers ?? [], index)
                  : `${d.source.name} · ${words.columnName(d.table?.headers ?? [], index)}`,
              ]
            : [],
        )
      : [],
  );
  const counts = preview?.counts ?? null;
  const change = (next: Matching) => {
    replace(draft, {
      matches: draft.matches.map((m) => (m === matching ? next : m)),
    });
    setChanged(false);
    setFilter("all");
    if (undecidedColumns(next).length === 0) setOnlyToDecide(false);
  };
  const decide = ({ d, kind, target }: (typeof questions)[number]) => {
    selectSource(d, kind);
    if (d.split?.column === target) setPanel("split");
    else if (target === "identify") setPanel("identify");
    else focusNext.current = target;
  };
  const decideFirst = () => {
    if (questions[0]) decide(questions[0]);
  };
  const closeQuestion = () => {
    setPanel(null);
    focusNext.current =
      panel === "split" && draft.split ? draft.split.column : "identify";
  };
  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!mapping || !key || !preview || sending) return;
    const attempt =
      unheard?.key === key
        ? unheard
        : { key, id: crypto.randomUUID(), digest: preview.digest };
    setSending(true);
    const result: ImportResultOf<ImportReport> = await api.run(siteId, {
      id: attempt.id,
      digest: attempt.digest,
      ...mapping,
    });
    setSending(false);
    if (result.ok) return onDone(result.value, singleKind);
    const { error } = result;
    if (error.error === "no_connection" || error.error === "server_error") {
      setUnheard(attempt);
      return;
    }
    setUnheard(null);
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
      ? t("web.import.needsDecisions")
      : !mapping
        ? t("web.import.needsName")
        : counts?.new === 0
          ? t("web.import.nothingNew")
          : null;
  const ready = counts !== null && counts.new > 0;
  const another = (primary: boolean) => (
    <button
      type="button"
      className={`hum-btn hum-btn--${primary ? "primary" : "secondary"}`}
      onClick={onAnother}
    >
      {t("web.import.otherFiles")}
    </button>
  );
  const importButton = (
    <button
      type="button"
      className={`hum-btn hum-btn--${left > 0 ? "secondary" : "primary"}`}
      disabled={!ready || !online || panel === "split" || panel === "place"}
      onClick={() => setAsking(true)}
    >
      {ready
        ? singleKind
          ? words.importAction(singleKind, counts.new)
          : t("web.import.setAction", {
              count: counts.new,
              n: words.number(counts.new),
            })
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
      {current?.state === "refused" || counts?.new === 0 ? (
        another(true)
      ) : (
        <>
          {left === 0 && !narrow ? another(false) : null}
          {left > 0 && narrow ? null : importButton}
        </>
      )}
    </>
  );

  const leaveRemaining = () =>
    replace(draft, {
      matches: draft.matches.map((m) =>
        draft.split && m !== matching ? m : leaveOutRest(m),
      ),
    });
  const beginSplit = (index: number) => {
    if (!draft.split)
      replace(draft, {
        columnTab: kind,
        split: { column: index, choices: [] },
      });
    setOnlyToDecide(false);
    setPanel("split");
  };
  const columnName = (index: number) => words.columnName(table.headers, index);
  const columnSelect = (index: number) => {
    const marked = draft.split?.column === index;
    const candidates = draft.split ? [matching] : draft.matches;
    const owner = candidates.find(
      (m) => !["", "left_out"].includes(choiceOf(m, index)),
    );
    const choice = marked
      ? "split"
      : owner
        ? `${owner.kind}.${choiceOf(owner, index)}`
        : choiceOf(matching, index);
    const fieldLabel = (
      m: Matching,
      field: Parameters<typeof importFieldName>[0],
    ) => {
      const label = importFieldName(field, m.kind);
      return candidates.length === 1
        ? label
        : `${t(`web.import.kind.${m.kind}`)} · ${label}`;
    };
    return (
      <Select
        aria-label={t("web.import.columnLabel", { column: columnName(index) })}
        value={choice}
        onChange={(event) => {
          if (event.target.value === "split") return beginSplit(index);
          const [group, field] = event.target.value.split(".");
          const picked = (field ?? "left_out") as ColumnChoice;
          if (draft.split) {
            if (marked) {
              replace(draft, {
                split: undefined,
                columnTab: kind,
                matches: assignColumn(
                  [startMatching(table, kind)],
                  index,
                  kind,
                  picked,
                ),
              });
              setPanel(null);
            } else
              change(
                assignColumn([matching], index, kind, picked)[0] ?? matching,
              );
            return;
          }
          replace(draft, {
            matches: assignColumn(
              draft.matches,
              index,
              group as ImportKind,
              picked,
            ),
          });
          setChanged(false);
          setFilter("all");
        }}
      >
        <option value="" disabled>
          {t("web.import.chooseField")}
        </option>
        {!draft.split || marked ? (
          <option value="split">{t("web.import.kindColumn")}</option>
        ) : null}
        {candidates.map((m) => (
          <optgroup key={m.kind} label={t(`web.import.kind.${m.kind}`)}>
            <option
              value={`${m.kind}.source_id`}
              disabled={typeof m.identify === "number" && m.identify !== index}
            >
              {fieldLabel(m, "source_id")}
            </option>
            {fieldChoices(m, index).map(({ field, taken }) => (
              <option key={field} value={`${m.kind}.${field}`} disabled={taken}>
                {taken
                  ? t("web.import.taken", {
                      field: fieldLabel(m, field),
                    })
                  : fieldLabel(m, field)}
              </option>
            ))}
          </optgroup>
        ))}
        <option value="left_out">{t("web.import.leaveOut")}</option>
      </Select>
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
    panel === "place" && preview ? (
      <PlaceQuestion
        preview={preview}
        onClose={closeQuestion}
        onConfirm={(answers) => {
          setDrafts(placeAssets(drafts, answers));
          setPanel(null);
          setTab("whole");
          setFilter("all");
        }}
      />
    ) : panel === "split" && draft.table && draft.split ? (
      <KindValuesQuestion
        table={draft.table}
        column={draft.split.column}
        previous={draft.split}
        onClose={closeQuestion}
        onConfirm={(split) => {
          if (!draft.table) return;
          const matches = splitMatches(draft.table, split).map((m) =>
            draft.split?.choices.length
              ? (draft.matches.find((prev) => prev.kind === m.kind) ?? m)
              : m,
          );
          replace(draft, { split, matches });
          setPanel(null);
          setFilter("all");
          const first = matches[0];
          if (first) {
            setSelected(first.kind);
            setActive(name);
            focusNext.current = "identify";
          } else setTab("whole");
        }}
      />
    ) : panel === "identify" ? (
      <IdentifyQuestion
        kind={kind}
        table={table}
        chosen={matching.identify}
        excluded={draft.split?.column}
        onClose={closeQuestion}
        onConfirm={(column) => {
          const next = chooseIdentifier(matching, column);
          change(next);
          setPanel(null);
          focusNext.current = undecidedColumns(next)[0] ?? "identify";
        }}
      />
    ) : null;

  const errors = (preview?.outcomes ?? []).filter(
    ({ result }) => result === "error",
  );
  const cellsOf = new Map(
    drafts.map((d) => [
      d.source.name,
      new Map(d.table?.rows.map((r) => [r.row, r.cells])),
    ]),
  );
  const download = (
    <DownloadErrors
      kind={kind}
      file={name}
      headers={table.headers}
      sources={drafts.map((d) => ({
        name: d.source.name,
        headers: d.table?.headers ?? [],
      }))}
      errors={errors.map((outcome) => ({
        outcome,
        cells:
          outcome.origins?.map(
            (o) => cellsOf.get(o.source)?.get(o.row) ?? [],
          ) ?? [],
      }))}
    />
  );
  const together = (preview?.outcomes ?? []).reduce(
    (sum, { rows, result }) => sum + (result === "error" ? 0 : rows.length - 1),
    0,
  );

  const refusedSource =
    current?.state === "refused"
      ? drafts.find((d) => d.source.name === current.refusal.source)
      : null;
  const notes = (
    <>
      {fileProblem}
      {current?.state === "file" ? (
        <ImportNote title={current.source ?? t("web.import.wholeTab")}>
          {current.text}
        </ImportNote>
      ) : null}
      {changed ? (
        <ImportNote title={t("web.import.changed", { site: siteName })}>
          {t("web.import.changedBody")}
        </ImportNote>
      ) : null}
      {current?.state === "refused" ? (
        <ImportNote
          title={
            current.refusal.error === "identified_by_other_column"
              ? t("web.import.refusedFile", {
                  file: current.refusal.source ?? name,
                })
              : t("web.import.again", { file: current.refusal.source ?? name })
          }
        >
          {words.refusal(
            current.refusal,
            current.refusal.kind ?? kind,
            siteName,
            refusedSource?.table?.headers ?? table.headers,
          )}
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
      ? singleKind
        ? words.stateDecide(singleKind, left)
        : words.decisions(left)
      : !mapping
        ? t("web.import.needsName")
        : counts
          ? counts.new > 0
            ? singleKind
              ? words.stateReady(singleKind, counts.new)
              : t("web.import.setReady", {
                  count: counts.new,
                  n: words.number(counts.new),
                })
            : t("web.import.nothingNew")
          : current
            ? t("web.import.nothingSaved")
            : t("web.import.checking");
  const sourceLine = (d: Draft, k: ImportKind) => {
    const header = d.table?.header_row ?? 1;
    const extra =
      !d.split &&
      importKinds.find((other) => !d.matches.some((m) => m.kind === other));
    return (
      <div key={d.source.name} className="import-source">
        <button
          className="ai-text-button"
          type="button"
          onClick={() => selectSource(d, k)}
        >
          {d.source.name}
        </button>
        <span>{t("web.import.header", { row: String(header) })}</span>
        <button
          className="ai-text-button"
          type="button"
          onClick={() =>
            replace(d, { table: null, matches: [], split: undefined })
          }
        >
          {t("web.import.change")}
        </button>
        {header > 1 ? (
          <span>
            {t("web.import.above", {
              count: header - 1,
              n: words.number(header - 1),
            })}
          </span>
        ) : null}
        <button
          type="button"
          className="ai-text-button"
          onClick={() => replace(d, { matches: [], split: undefined })}
        >
          {t("web.import.notThis")}
        </button>
        {drafts.length > 1 &&
        (current?.state === "refused" || current?.state === "file") ? (
          <button
            className="ai-text-button"
            type="button"
            onClick={() => {
              setIssues([
                ...issues,
                {
                  file: d.source.name,
                  excluded: true,
                  text: t("web.import.excluded"),
                },
              ]);
              setDrafts(drafts.filter((item) => item !== d));
              setTab("whole");
            }}
          >
            {t("web.import.omit")}
          </button>
        ) : null}
        {d.split ? (
          <button
            type="button"
            className="ai-text-button"
            onClick={() => {
              selectSource(d, k);
              setPanel("split");
            }}
          >
            {t("web.import.editKinds")}
          </button>
        ) : null}
        {extra ? (
          <button
            type="button"
            className="ai-text-button"
            onClick={() => {
              if (!d.table) return;
              replace(d, {
                matches: addKind(d, extra),
              });
              selectSource(d, extra);
            }}
          >
            {t("web.import.addKind")}
          </button>
        ) : null}
      </div>
    );
  };
  const sameKind = choices.filter((c) => c.m.kind === kind);
  const sourceBar = (
    <div className="import-sources">
      {sameKind.length > 1 ? (
        <Select
          aria-label={t("web.import.source")}
          value={name}
          onChange={(event) => {
            const target = sameKind.find(
              (c) => c.d.source.name === event.target.value,
            );
            if (target) selectSource(target.d, kind);
          }}
        >
          {sameKind.map((c) => (
            <option key={c.d.source.name} value={c.d.source.name}>
              {c.d.source.name}
            </option>
          ))}
        </Select>
      ) : null}
      {sourceLine(draft, kind)}
    </div>
  );
  const groups = kinds.map((k) => {
    const items = choices.filter((c) => c.m.kind === k);
    return {
      kind: k,
      file: items.map((c) => sourceLine(c.d, k)),
      counts: preview
        ? countImport(preview.outcomes.filter((o) => o.kind === k))
        : null,
      left: questions.filter((q) => q.kind === k).length,
    };
  });
  const placeAction = preview?.outcomes.some(
    (o) => o.reason?.code === "location_missing",
  ) ? (
    <button
      type="button"
      className="ai-text-button"
      onClick={() => {
        const origin = preview.outcomes.find(
          (o) => o.reason?.code === "location_missing",
        )?.origins?.[0];
        const item = drafts.find((d) => d.source.name === origin?.source);
        if (item) selectSource(item, "asset", "error");
        setPanel("place");
      }}
    >
      {t("web.import.place")}
    </button>
  ) : null;
  const clearAction = drafts.some((d) => d.placements?.length) ? (
    <button
      className="ai-text-button"
      type="button"
      onClick={() =>
        setDrafts(drafts.map((d) => ({ ...d, placements: undefined })))
      }
    >
      {t("web.import.clearPlaces")}
    </button>
  ) : null;
  const whole = (
    <div className="import-whole">
      <p className="import-state" role="status">
        {state}
      </p>
      {notes}
      {notices}
      <ImportCountsTable
        narrow={narrow}
        groups={groups}
        outcomes={preview?.outcomes}
        total={counts}
        onOpen={(f, k) => showKind(k ?? kind, f)}
      />
      {drafts
        .filter((d) => !d.matches.length && d.split)
        .map((d) => (
          <div key={d.source.name} className="import-source">
            {d.source.name}
            <button
              className="ai-text-button"
              type="button"
              onClick={() => replace(d, { split: undefined, matches: [] })}
            >
              {t("web.import.notThis")}
            </button>
          </div>
        ))}
      {counts ? <p>{words.sum(counts, importTotal(counts))}</p> : null}
      {together > 0 ? <p>{words.sameRows(together)}</p> : null}
      {leftOut.length > 0 ? (
        <section className="form-panel">
          <h2>{t("web.import.leftOut")}</h2>
          <p>
            {t("web.import.leftOutBody", {
              columns: leftOut.join(", "),
            })}
          </p>
        </section>
      ) : null}
      <div className="import-actions">
        {placeAction}
        {clearAction}
        {download}
      </div>
    </div>
  );

  const dialog = asking && preview && mapping && (
    <Modal
      width={520}
      title={
        singleKind
          ? words.dialogTitle(singleKind, preview.counts.new, siteName)
          : t("web.import.setConfirm", {
              site: siteName,
              count: preview.counts.new,
              n: words.number(preview.counts.new),
            })
      }
      intro={t("web.import.dialogIntro", { file: names })}
      busy={sending}
      onClose={() => setAsking(false)}
      onSubmit={run}
      body={
        <div className="import-dialog">
          {leftOut.length > 0 ? (
            <p>
              {t("web.import.leftOutBody", {
                columns: leftOut.join(", "),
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
          {drafts
            .filter((d) => d.matches.some((m) => m.identify === null))
            .map((d) => (
              <ImportNote
                key={d.source.name}
                title={t("web.import.dialogOnce", { file: d.source.name })}
              >
                {t("web.import.identifyNoneBody")}
              </ImportNote>
            ))}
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
          {name}
        </h1>
        {question ? (
          question
        ) : (
          <>
            <Select
              aria-label={t("web.import.show")}
              value={tab === "whole" ? "whole" : kind}
              onChange={(event) =>
                event.target.value === "whole"
                  ? setTab("whole")
                  : showKind(event.target.value as ImportKind)
              }
            >
              <option value="whole">{t("web.import.wholeTab")}</option>
              {groups.map((g) => (
                <option key={g.kind} value={g.kind}>
                  {t(`web.import.kind.${g.kind}`)} · {words.decisions(g.left)}
                </option>
              ))}
            </Select>
            {tab === "whole" ? (
              whole
            ) : (
              <>
                {notes}
                {sourceBar}
                {placeAction}
                {clearAction}
                <section className="form-panel">
                  <h2>{t("web.import.columns")}</h2>
                  <ul className="import-columns">
                    <li>{identifyHead}</li>
                    {table.headers.map((_, index) => (
                      <li key={index} data-column={index}>
                        <span className="import-file">{columnName(index)}</span>
                        {columnSelect(index)}
                      </li>
                    ))}
                  </ul>
                  {undecided.length > 0 ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={leaveRemaining}
                    >
                      {words.leaveRest(undecided.length)}
                    </button>
                  ) : null}
                </section>
                {preview ? (
                  <section
                    ref={records}
                    tabIndex={-1}
                    className="import-records"
                    aria-label={t("web.import.records")}
                  >
                    <ImportFilters
                      counts={countImport(visible ?? [])}
                      filter={filter}
                      onFilter={setFilter}
                      narrow
                    />
                    <RecordList
                      key={filter}
                      kind={kind}
                      filter={filter}
                      outcomes={visible ?? []}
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

  const lines = sheetLines(table, visible, filter);
  const sourceOf = (at: number) => {
    const line = lines[at];
    return typeof matching.identify === "number"
      ? (line?.cells[matching.identify] ?? "").trim()
      : "";
  };
  const shownColumns = table.headers
    .map((_, index) => index)
    .filter((index) => !onlyToDecide || undecided.includes(index));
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
          draft.split?.column === index
            ? panel === "split"
              ? "is-open"
              : undefined
            : choiceOf(matching, index) === "left_out"
              ? "is-left-out"
              : undefined,
        head: (
          <div data-column={index}>
            {columnSelect(index)}
            <span className="import-file" title={columnName(index)}>
              {columnName(index)}
            </span>
          </div>
        ),
        cell: (at) => {
          const { file, hum } = text(at);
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
        selectedKey={tab === "whole" ? "whole" : kind}
        onSelectionChange={(next) => {
          if (next === "whole") setTab("whole");
          else showKind(next as ImportKind);
          setPanel(null);
        }}
      >
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          {name}
        </h1>
        <div className="import-bar">
          <TabList aria-label={name}>
            <Tab id="whole">{t("web.import.wholeTab")}</Tab>
            {groups.map((g) => (
              <Tab
                key={g.kind}
                id={g.kind}
                count={
                  g.left ? (
                    <span className="import-left">
                      <span aria-hidden="true">{words.number(g.left)}</span>
                      <span className="sr-only">{words.decisions(g.left)}</span>
                    </span>
                  ) : (
                    <span className="import-ready">
                      <Icon id="check" size={14} />
                      <span className="sr-only">{t("web.import.decided")}</span>
                    </span>
                  )
                }
              >
                {t(`web.import.kind.${g.kind}`)}
              </Tab>
            ))}
          </TabList>
          <div className="import-bar-actions">{actions}</div>
          {panel === "decide" ? (
            <DecideList
              names={questions.map(({ d, kind, target }) => ({
                key: JSON.stringify([d.source.name, kind, target]),
                name: [
                  d.source.name,
                  t(`web.import.kind.${kind}`),
                  target === "identify"
                    ? t(`web.import.identify.${kind}`)
                    : words.columnName(d.table?.headers ?? [], target),
                ].join(" · "),
              }))}
              rest={tab === "sheet" ? undecided.length : 0}
              onDecide={(i) => {
                const q = questions[i];
                if (q) decide(q);
              }}
              onLeaveRest={() => {
                leaveRemaining();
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
        {kinds.map((k) => (
          <TabPanel key={k} id={k} className="import-panel is-grid">
            {k === kind ? (
              <>
                {sourceBar}
                <div className="import-notes">
                  {notes}
                  {kind === "asset" ? placeAction : null}
                  {clearAction}
                </div>
                <div ref={work} className="import-sheet">
                  <RecordGrid
                    key={`${filter} ${onlyToDecide}`}
                    label={t(`web.import.kind.${kind}`)}
                    columns={columns}
                    lines={lines.length}
                    empty={t(`web.import.none.${filter}`)}
                  />
                  {question}
                </div>
                <SheetFoot
                  counts={visible ? countImport(visible) : null}
                  filter={filter}
                  onFilter={setFilter}
                  shown={
                    key && !current && online
                      ? t("web.import.checking")
                      : words.rowsRead(table.rows.length)
                  }
                >
                  {undecided.length > 0 ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-pressed={onlyToDecide}
                      onClick={() => setOnlyToDecide(!onlyToDecide)}
                    >
                      {words.onlyToDecide(undecided.length)}
                    </button>
                  ) : null}
                  {filter === "error" ? download : null}
                </SheetFoot>
              </>
            ) : null}
          </TabPanel>
        ))}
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
  rest,
  onDecide,
  onLeaveRest,
  onClose,
}: {
  names: readonly { key: string; name: string }[];
  rest: number;
  onDecide: (target: number) => void;
  onLeaveRest: () => void;
  onClose: () => void;
}) {
  return (
    <section
      className="import-decide"
      aria-label={t("web.import.toDecide", { n: words.number(names.length) })}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <ul>
        {names.map(({ key, name }, target) => (
          <li key={key}>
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
