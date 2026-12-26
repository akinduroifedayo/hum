import { t } from "@hum/i18n/web";
import {
  columnAnswer,
  countImport,
  type ImportKind,
  type ImportOutcome,
  type ImportPeopleChoice,
  type ImportPreview,
  type ImportRefusal,
  type ImportReport,
  type ImportSet,
  type ImportTable,
  importKinds,
  importTotal,
  maySplit,
  type SavedMatches,
  type SaveMatches,
} from "@hum/session";
import {
  type FormEvent,
  type RefObject,
  useEffect,
  useMemo,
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
  type NumberedKind,
  importCopy as words,
} from "../import-copy.ts";
import {
  addKind,
  answerOf,
  applySet,
  assignColumn,
  blankChoices,
  type ColumnChoice,
  cellText,
  choiceOf,
  chooseBins,
  chooseIdentifier,
  chooseUnit,
  chosenUnit,
  type Draft,
  draftOf,
  type Filter,
  fieldChoices,
  kindTable,
  leaveOutRest,
  type Matching,
  matchingLayouts,
  type OpenFiles,
  placeAssets,
  questionCount,
  requestOf,
  rowsIn,
  type SaveOffer,
  saveOffers,
  sheetLines,
  sourceQuestions,
  splitGroups,
  splitMatches,
  startMatching,
  stockQuestions,
  undecidedColumns,
  valueDecisions,
} from "../import-model.ts";
import {
  choosePeople,
  keyOf,
  lastMerged,
  mergeInto,
  nearPairs,
  newPeople,
  pairedPeople,
  peopleChoice,
  peopleQuestions,
  undoLast,
} from "../import-people.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import {
  BinQuestion,
  BlanksQuestion,
  HeaderQuestion,
  IdentifyQuestion,
  ImportCountsTable,
  ImportFilters,
  ImportNote,
  KindQuestion,
  KindValuesQuestion,
  PlaceQuestion,
  UnitQuestion,
} from "./ImportParts.tsx";
import {
  MergeAction,
  MergeDialog,
  PairsNotice,
  PeopleDone,
  PeopleGrid,
  Tick,
} from "./ImportPeople.tsx";
import {
  DownloadErrors,
  firstColumns,
  RecordList,
  SheetFoot,
} from "./ImportSheet.tsx";
import { type GridColumn, RecordGrid } from "./RecordGrid.tsx";
import { SaveSets } from "./SaveSets.tsx";
import { ValueQuestion } from "./ValueQuestion.tsx";

/** What Hum answered for one set of choices. */
type Check = { key: string; files: string } & (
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

const withoutPeople = (set: ImportSet) =>
  JSON.stringify(set, (key, value) => (key === "people" ? undefined : value));

/** What the Admin typed for one layout to save, over what Hum offers. */
type Naming = { name?: string; update?: boolean };

export function OpenImport({
  sets,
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
  sets: readonly SavedMatches[];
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
    open.items.map((item) => draftOf(item, undefined, sets)),
  );
  const [issues, setIssues] = useState(open.issues);
  const [active, setActive] = useState("");
  const [selected, setSelected] = useState<ImportKind>("location");
  const [tab, setTab] = useState<"whole" | "sheet">(
    open.items.length > 1 ? "whole" : "sheet",
  );
  const pending = drafts.find((d) => !d.matches.length && !d.split);
  const draft =
    pending ?? drafts.find((d) => d.source.name === active) ?? drafts[0];
  const [check, setCheck] = useState<Check | null>(null);
  const choices = drafts.flatMap((d) => d.matches.map((m) => ({ d, m })));
  const mapping = requestOf(drafts);
  const files = mapping && withoutPeople(mapping);
  // While a merge or a confirm is checked, the people it is about stay in sight.
  const checked =
    check?.state === "done" && check.files === files
      ? check.preview.outcomes
      : null;
  /** Whether only work orders name people, so no file has a People sheet of its own. */
  const onlyNamed =
    !choices.some(({ m }) => m.kind === "person") &&
    !!checked?.some((o) => o.kind === "person");
  const matching =
    draft?.matches.find((m) => m.kind === selected) ??
    (onlyNamed && selected === "person" && draft?.table
      ? startMatching(draft.table, "person")
      : undefined) ??
    draft?.matches[0] ??
    (draft?.split && draft.table
      ? startMatching(draft.table, selected)
      : undefined);
  const table =
    draft && matching ? kindTable(draft, matching.kind) : draft?.table;
  const names = drafts.map((d) => d.source.name).join(", ");
  const replace = (d: Draft, changes: Partial<Draft>) => {
    setTicked(new Set());
    setDrafts(
      drafts.map((v) => ({
        ...v,
        placements: undefined,
        bins: undefined,
        people: undefined,
        ...(v === d ? changes : {}),
      })),
    );
  };
  const omit = (d: Draft) => {
    setTicked(new Set());
    setDrafts(
      drafts
        .filter((item) => item !== d)
        .map((item) => ({ ...item, people: undefined })),
    );
  };
  const kinds = importKinds.filter(
    (k) => choices.some((c) => c.m.kind === k) || (k === "person" && onlyNamed),
  );
  const singleKind = kinds.length === 1 ? kinds[0] : undefined;
  const [filter, setFilter] = useState<Filter>("all");
  const [onlyToDecide, setOnlyToDecide] = useState(false);
  /** Whether the People tab shows one file's own columns, in place of everyone. */
  const [peopleFile, setPeopleFile] = useState(false);
  const [showPairs, setShowPairs] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [merging, setMerging] = useState(false);
  const [panel, setPanel] = useState<
    | "identify"
    | "decide"
    | "split"
    | "place"
    | "bin"
    | "unit"
    | "blanks"
    | number
    | null
  >(null);
  const [again, setAgain] = useState(0);
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);
  const [save, setSave] = useState(true);
  const [naming, setNaming] = useState<Record<string, Naming>>({});
  /** The name Hum refused, until something about it changes. */
  const [taken, setTaken] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [unheard, setUnheard] = useState<Attempt | null>(null);
  const work = useRef<HTMLDivElement>(null);
  const records = useRef<HTMLElement>(null);
  /** What takes focus once it is drawn: a column's own `Select`, the old number's head, or the records. */
  const focusNext = useRef<number | "identify" | "records" | null>(null);

  const toSave = (offer: SaveOffer): SaveMatches => {
    const { name, update = true } = naming[offer.sources[0] ?? ""] ?? {};
    const { saved, sources } = offer;
    return saved && update
      ? { sources, name: saved.name, update: saved.id }
      : {
          sources,
          name: (name ?? [...(sources[0] ?? "")].slice(0, 200).join("")).trim(),
        };
  };
  const offers = asking && mapping ? saveOffers(drafts) : [];
  const saves = save ? offers.map(toSave) : [];
  const key = mapping && JSON.stringify(mapping);
  const current = check?.key === key ? check : null;
  const pairs = useMemo(() => nearPairs(checked ?? []), [checked]);
  const pairsOnly = showPairs && pairs.length > 0;
  const preview = current?.state === "done" ? current.preview : null;
  const questions = [
    ...drafts.flatMap((d) => sourceQuestions(d).map((q) => ({ d, ...q }))),
    ...stockQuestions(drafts, preview),
    ...peopleQuestions(drafts, preview),
  ];
  const left = questionCount(questions);
  // Until its answer is known, what the import may have saved isn't asked about.
  const held = asking || unheard?.key === key;

  const lost = useRef(onLost);
  lost.current = onLost;
  useEffect(() => {
    if (!key || !files || !online || held) return;
    const stop = new AbortController();
    void api.preview(siteId, JSON.parse(key), stop.signal).then((result) => {
      if (stop.signal.aborted) return;
      if (result.ok)
        setCheck({ key, files, state: "done", preview: result.value });
      else if (result.error.error === "file") {
        const e = result.error;
        setCheck({
          key,
          files,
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
        setCheck({ key, files, state: "refused", refusal: result.error });
      else {
        lost.current(result.error.error);
        setCheck({ key, files, state: "failed" });
      }
    });
    return () => stop.abort();
  }, [api, siteId, open, key, files, online, held, again]);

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
  const layoutSelect = (d: Draft) => {
    const fits = matchingLayouts(sets, d.table);
    if (!fits.length) return null;
    return (
      <Select
        aria-label={t("web.import.matches")}
        value={d.saved === undefined ? "" : (d.saved?.id ?? "none")}
        onChange={(event) => {
          const next = fits.find((set) => set.id === event.target.value);
          replace(d, applySet(d, next ?? null));
          setActive(d.source.name);
          setTab(drafts.length > 1 ? "whole" : "sheet");
          setPanel(null);
          setFilter("all");
          setOnlyToDecide(false);
          setChanged(false);
        }}
      >
        {d.saved === undefined ? (
          <option value="" disabled>
            {t("web.import.whichSet")}
          </option>
        ) : null}
        <option value="none">{t("web.import.noMatches")}</option>
        {fits.map((set) => (
          <option key={set.id} value={set.id}>
            {t("web.import.uses", { name: set.name })}
          </option>
        ))}
      </Select>
    );
  };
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
          {layoutSelect(draft)}
          {!table ? (
            <HeaderQuestion
              source={source}
              onChoose={(row) => replace(draft, draftOf(draft, row, sets))}
            />
          ) : draft.saved === undefined ? null : (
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
                setPeopleFile(kind === "person");
                focusNext.current = kind === "person" ? 0 : "identify";
              }}
            />
          )}
          {table ? (
            <button
              type="button"
              className="ai-text-button"
              onClick={() => replace(draft, { table: null, saved: undefined })}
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
                omit(draft);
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
    setPeopleFile(false);
    setShowPairs(false);
  };
  const showKind = (k: ImportKind, next: Filter = "all") => {
    if (k === "person" && onlyNamed) {
      selectSource(draft, k, next);
      if (narrow && next !== "all") focusNext.current = "records";
      return;
    }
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
    q.values === undefined &&
    (!draft.split || (splitGroups(draft) && q.kind === kind))
      ? [q.target]
      : [],
  );
  const unplaced =
    draft.split && !splitGroups(draft)
      ? new Map<number, number>()
      : valueDecisions(matching, table);
  const toDecide = [...undecided, ...unplaced.keys()];
  const pendingLabel = (index: number, count = unplaced.get(index)) =>
    answerOf(matching, index) === "separator"
      ? t("web.import.splitAt")
      : count && answerOf(matching, index) !== "order"
        ? words.valueCount(count)
        : t("web.import.values");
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
    if (!undecidedColumns(next).length && !valueDecisions(next, table).size)
      setOnlyToDecide(false);
  };
  const decide = ({ d, kind, target, values }: (typeof questions)[number]) => {
    selectSource(d, kind);
    if (target === "people") return;
    if (d.split?.column === target) setPanel("split");
    else if (typeof target !== "number" || values) setPanel(target);
    else focusNext.current = target;
  };
  const decideFirst = () => {
    if (questions[0]) decide(questions[0]);
  };
  const closeQuestion = () => {
    setPanel(null);
    focusNext.current =
      typeof panel === "number"
        ? panel
        : panel === "split" && draft.split
          ? draft.split.column
          : "identify";
  };
  /** After a question about the records, the whole import shows what its answers do. */
  const showResult = (next: Draft[]) => {
    setDrafts(next);
    setPanel(null);
    setTab("whole");
    setFilter("all");
    heading.current?.focus();
  };
  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!mapping || !key || !files || !preview || left > 0 || sending) return;
    const attempt =
      unheard?.key === key
        ? unheard
        : { key, id: crypto.randomUUID(), digest: preview.digest };
    setSending(true);
    const result: ImportResultOf<ImportReport> = await api.run(siteId, {
      id: attempt.id,
      digest: attempt.digest,
      ...mapping,
      ...(saves.length > 0 && { save: saves }),
    });
    setSending(false);
    if (result.ok) return onDone(result.value, singleKind);
    const { error } = result;
    if (error.error === "no_connection" || error.error === "server_error") {
      setUnheard(attempt);
      return;
    }
    setUnheard(null);
    if (error.error === "matches_taken") {
      setTaken(error.name ?? "");
      return;
    }
    setAsking(false);
    if (error.error === "preview_changed") {
      setCheck({ key, files, state: "done", preview: error.preview });
      setChanged(true);
      setTab("whole");
    } else if (isRefusal(error))
      setCheck({ key, files, state: "refused", refusal: error });
    else {
      setCheck({ key, files, state: "failed" });
      lost.current(error.error);
    }
  };

  const everyone =
    (kind === "person" && checked?.filter((o) => o.kind === "person")) || null;
  const listed = tab === "sheet" && !peopleFile ? everyone : null;
  const checking = check?.key !== key;
  const people = peopleChoice(drafts);
  const showing = pairsOnly
    ? pairedPeople(pairs)
    : (listed ?? []).filter((o) => filter === "all" || o.result === filter);
  const chosen = (listed ?? []).filter((o) => ticked.has(keyOf(o)));
  const [first, second] = chosen;
  const sayPeople = (choice: ImportPeopleChoice) => {
    setDrafts(choosePeople(drafts, choice));
    setTicked(new Set());
    setMerging(false);
    setChanged(false);
    heading.current?.focus();
  };
  const tick = (person: ImportOutcome) => {
    const next = new Set(ticked);
    if (!next.delete(keyOf(person))) next.add(keyOf(person));
    setTicked(next);
  };
  const merged = lastMerged(people, everyone ?? []);
  const arriving = newPeople(everyone ?? []);
  const said = people.confirmed
    ? words.confirmed(arriving)
    : merged && t("web.import.people.merged", { name: merged });
  const confirmPeople = listed !== null && arriving > 0 && !people.confirmed;

  const blocked =
    left > 0
      ? questions.some((q) => q.values || q.target === "people")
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
      {t("web.import.otherFiles")}
    </button>
  );
  const importButton = (
    <button
      type="button"
      className={`hum-btn hum-btn--${left > 0 ? "secondary" : "primary"}`}
      disabled={
        !ready ||
        !online ||
        panel === "split" ||
        panel === "place" ||
        panel === "bin" ||
        panel === "unit" ||
        panel === "blanks" ||
        typeof panel === "number"
      }
      onClick={() => setAsking(true)}
    >
      {counts && counts.new > 0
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
          {confirmPeople ? (
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={checking}
              onClick={() => sayPeople({ ...people, confirmed: true })}
            >
              {words.confirmValues("person", arriving)}
            </button>
          ) : (
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              onClick={decideFirst}
            >
              {t("web.import.decideFirst")}
            </button>
          )}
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
  const hasValues = (index: number) =>
    table.rows.some(({ cells }) => cells[index]?.trim());
  /** The file's own name for a column, which opens its values once it has a field. */
  const review = (index: number) => {
    const name = (
      <span className="import-file" title={columnName(index)}>
        {columnName(index)}
      </span>
    );
    if (!answerOf(matching, index) || !hasValues(index)) return name;
    return (
      <button
        type="button"
        className="ai-text-button import-value-button"
        aria-expanded={panel === index}
        onClick={() => setPanel(panel === index ? null : index)}
      >
        {name}{" "}
        <span className={unplaced.has(index) ? "import-left" : undefined}>
          {pendingLabel(index)}
        </span>
      </button>
    );
  };
  /** Whether a column's new field needs an answer before its values mean anything. */
  const asksNow = (
    k: ImportKind,
    field: ColumnChoice,
    index: number,
  ): boolean =>
    field !== "" &&
    field !== "left_out" &&
    field !== "source_id" &&
    hasValues(index) &&
    (columnAnswer(k, field) === "order" ||
      columnAnswer(k, field) === "choice" ||
      (columnAnswer(k, field) === "separator" &&
        table.rows.some(({ cells }) => maySplit(cells[index] ?? ""))));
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
            } else {
              change(
                assignColumn([matching], index, kind, picked)[0] ?? matching,
              );
              setPanel(asksNow(kind, picked, index) ? index : null);
            }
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
          setPanel(
            group === kind && asksNow(kind, picked, index) ? index : null,
          );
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
            {m.kind === "person" ? null : (
              <option
                value={`${m.kind}.source_id`}
                disabled={
                  typeof m.identify === "number" && m.identify !== index
                }
              >
                {fieldLabel(m, "source_id")}
              </option>
            )}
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
  const identifyHead =
    kind === "person" ? null : (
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
        key={`${name} ${kind} ${panel}`}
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
    ) : panel === "place" && preview ? (
      <PlaceQuestion
        preview={preview}
        onClose={closeQuestion}
        onConfirm={(answers) => showResult(placeAssets(drafts, answers))}
      />
    ) : panel === "bin" && preview?.parts ? (
      <BinQuestion
        parts={preview.parts}
        siteName={siteName}
        onClose={closeQuestion}
        onConfirm={(answers) => showResult(chooseBins(drafts, answers))}
      />
    ) : panel === "unit" && preview?.parts ? (
      <UnitQuestion
        count={preview.parts.no_unit}
        chosen={chosenUnit(drafts)}
        onClose={closeQuestion}
        onConfirm={(unit) => showResult(chooseUnit(drafts, unit))}
      />
    ) : panel === "blanks" ? (
      <BlanksQuestion
        blanks={blankChoices(matching, table)}
        chosen={matching.blanks}
        onClose={closeQuestion}
        onConfirm={(blanks) => {
          change({ ...matching, blanks });
          closeQuestion();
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
    ) : panel === "identify" && kind !== "person" ? (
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
    (sum, { kind, rows, result }) =>
      sum + (result === "error" || kind === "person" ? 0 : rows.length - 1),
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
          title={words.refusalTitle(
            current.refusal,
            name,
            choices.some(
              ({ d, m }) =>
                d !== refusedSource && m.kind === current.refusal.kind,
            ),
          )}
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
    const extra = d.split
      ? []
      : importKinds.filter((other) => !d.matches.some((m) => m.kind === other));
    return (
      <div key={d.source.name} className="import-source">
        <button
          className="ai-text-button"
          type="button"
          onClick={() => {
            selectSource(d, k);
            setPeopleFile(k === "person");
          }}
        >
          {d.source.name}
        </button>
        <span>{t("web.import.header", { row: String(header) })}</span>
        <button
          className="ai-text-button"
          type="button"
          onClick={() =>
            replace(d, {
              table: null,
              matches: [],
              split: undefined,
              saved: undefined,
            })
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
          onClick={() =>
            replace(d, { matches: [], split: undefined, saved: null })
          }
        >
          {t("web.import.notThis")}
        </button>
        {layoutSelect(d)}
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
              omit(d);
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
        {extra.length > 0 ? (
          <div className="import-add-kind">
            <Select
              aria-label={t("web.import.addKind")}
              value=""
              onChange={(event) => {
                const added = extra.find(
                  (other) => other === event.target.value,
                );
                if (!added) return;
                replace(d, { matches: addKind(d, added) });
                selectSource(d, added);
                setPeopleFile(added === "person");
              }}
            >
              <option value="" disabled>
                {t("web.import.addKind")}
              </option>
              {extra.map((other) => (
                <option key={other} value={other}>
                  {t(`web.import.kind.${other}`)}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>
    );
  };
  const sameKind = choices.filter((c) => c.m.kind === kind);
  const sourceBar = (
    <div className="import-sources">
      {sameKind.length > 1 || everyone ? (
        <Select
          aria-label={t("web.import.source")}
          value={listed ? "" : name}
          onChange={(event) => {
            const target = sameKind.find(
              (c) => c.d.source.name === event.target.value,
            );
            selectSource(target?.d ?? draft, kind);
            setPeopleFile(kind === "person" && target !== undefined);
          }}
        >
          {everyone ? (
            <option value="">{t("web.import.people.allFiles")}</option>
          ) : null}
          {sameKind.map((c) => (
            <option key={c.d.source.name} value={c.d.source.name}>
              {c.d.source.name}
            </option>
          ))}
        </Select>
      ) : null}
      {listed ? null : sourceLine(draft, kind)}
    </div>
  );
  const groups = kinds.map((k) => {
    const items = choices.filter((c) => c.m.kind === k);
    return {
      kind: k,
      file:
        items.length > 0
          ? items.map((c) => sourceLine(c.d, k))
          : [
              ...new Set(
                checked?.flatMap((o) =>
                  o.kind === k ? (o.origins ?? []).map((r) => r.source) : [],
                ),
              ),
            ].join(", "),
      counts: preview
        ? countImport(preview.outcomes.filter((o) => o.kind === k))
        : null,
      left: questionCount(questions.filter((q) => q.kind === k)),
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
  const stockAction = (target: "bin" | "unit", label: string) => (
    <button
      type="button"
      className="ai-text-button"
      onClick={() => {
        const d =
          drafts.find(
            (d) => d.source.name === preview?.parts?.places[0]?.source,
          ) ?? drafts.find((d) => d.matches.some((m) => m.kind === "part"));
        if (d) selectSource(d, "part");
        setPanel(target);
      }}
    >
      {label}
    </button>
  );
  const stockActions = preview?.parts ? (
    <>
      {preview.parts.no_unit > 0
        ? stockAction("unit", t("web.import.chooseUnit"))
        : null}
      {preview.parts.places.length > 0
        ? stockAction("bin", t("web.import.chooseBins"))
        : null}
    </>
  ) : null;
  const blanksAction =
    panel !== "blanks" &&
    matching.blanks &&
    blankChoices(matching, table).length > 0 ? (
      <button
        type="button"
        className="ai-text-button"
        onClick={() => setPanel("blanks")}
      >
        {t("web.import.chooseBlanks")}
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
              onClick={() =>
                replace(d, { split: undefined, matches: [], saved: null })
              }
            >
              {t("web.import.notThis")}
            </button>
          </div>
        ))}
      {counts ? <p>{words.sum(counts, importTotal(counts))}</p> : null}
      {together > 0 ? <p>{words.sameRows(together)}</p> : null}
      {newPeople(preview?.outcomes ?? []) > 0 ? (
        <section className="form-panel">
          <h2>{t("web.import.kind.person")}</h2>
          <p>{words.arrive(newPeople(preview?.outcomes ?? []))}</p>
          <PairsNotice
            count={pairs.length}
            shown={false}
            onShow={() => {
              showKind("person");
              setShowPairs(true);
            }}
          />
        </section>
      ) : null}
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
        {stockActions}
        {clearAction}
        {download}
      </div>
    </div>
  );

  const pairsNotice = (
    <PairsNotice
      count={pairs.length}
      shown={pairsOnly}
      onShow={(only) => {
        setShowPairs(only);
        setFilter("all");
      }}
    />
  );
  const mergeAction = (
    <MergeAction
      chosen={checking ? [] : chosen}
      onMerge={() => setMerging(true)}
    />
  );
  const peopleDone = (
    <PeopleDone said={said} onUndo={() => sayPeople(undoLast(people))} />
  );
  const filterPeople = (next: Filter) => {
    setFilter(next);
    setShowPairs(false);
  };
  const mergeDialog =
    merging && first && second ? (
      <MergeDialog
        two={[first, second]}
        onClose={() => setMerging(false)}
        onApart={() => {
          setMerging(false);
          setTicked(new Set());
        }}
        onMerge={(keep, other) => sayPeople(mergeInto(people, keep, other))}
      />
    ) : null;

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
          {newPeople(preview.outcomes) > 0 ? (
            <p>{words.arrive(newPeople(preview.outcomes))}</p>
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
            .filter((d) =>
              d.matches.some((m) => m.identify === null && m.kind !== "person"),
            )
            .map((d) => (
              <ImportNote
                key={d.source.name}
                title={t("web.import.dialogOnce", { file: d.source.name })}
              >
                {t("web.import.identifyNoneBody")}
              </ImportNote>
            ))}
          {preview.counts.left_out > 0 ? (
            <p>
              {words.filter("left_out")} ·{" "}
              {words.number(preview.counts.left_out)}
            </p>
          ) : null}
          {offers.length > 0 ? (
            <SaveSets
              offers={offers}
              saves={offers.map(toSave)}
              typed={(offer) => naming[offer.sources[0] ?? ""]?.name}
              save={save}
              taken={taken}
              busy={sending}
              onSave={(on) => {
                setSave(on);
                setTaken(null);
              }}
              onName={(offer, change) => {
                const at = offer.sources[0] ?? "";
                setNaming({ ...naming, [at]: { ...naming[at], ...change } });
                setTaken(null);
              }}
            />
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
            disabled={taken !== null || saves.some(({ name }) => !name)}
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
                {kind === "part" ? stockActions : null}
                {blanksAction}
                {clearAction}
                {listed ? (
                  <section
                    ref={records}
                    tabIndex={-1}
                    className="import-records"
                    aria-label={t("web.import.records")}
                  >
                    {pairsNotice}
                    <ImportFilters
                      counts={countImport(listed)}
                      filter={filter}
                      onFilter={filterPeople}
                      narrow
                    />
                    <RecordList
                      key={`${filter} ${pairsOnly}`}
                      kind={kind}
                      filter={filter}
                      outcomes={showing}
                      lead={(person) => (
                        <Tick person={person} ticked={ticked} onTick={tick} />
                      )}
                    />
                    {filter === "error" ? download : null}
                  </section>
                ) : (
                  <>
                    <section className="form-panel">
                      <h2>{t("web.import.columns")}</h2>
                      <ul className="import-columns">
                        {identifyHead ? <li>{identifyHead}</li> : null}
                        {table.headers.map((_, index) => (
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
              </>
            )}
            <div className="import-narrow-foot">
              {listed ? mergeAction : null}
              {listed ? peopleDone : null}
              {actions}
            </div>
          </>
        )}
        {dialog}
        {mergeDialog}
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
    .filter((index) => !onlyToDecide || toDecide.includes(index));
  const columns: GridColumn[] = [
    ...firstColumns(kind, filter, compact, (at) => ({
      row: words.number(lines[at]?.row ?? 0),
      outcome: lines[at]?.first ? lines[at].outcome : null,
    })),
    ...(kind === "person"
      ? []
      : [
          {
            key: "source",
            width: 184,
            pinned: "wide" as const,
            className: `is-file${panel === "identify" ? " is-open" : ""}`,
            head: identifyHead,
            cell: sourceOf,
            title: sourceOf,
          },
        ]),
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
            : draft.split?.column === index
              ? panel === "split"
                ? "is-open"
                : undefined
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
              left={left}
              names={questions.map(({ d, kind, target, values }) => ({
                key: JSON.stringify([d.source.name, kind, target, !!values]),
                name: [
                  d.source.name,
                  t(`web.import.kind.${kind}`),
                  target === "identify"
                    ? t(`web.import.identify.${kind as NumberedKind}`)
                    : target === "bin"
                      ? t("web.import.binQuestion")
                      : target === "unit"
                        ? t("web.import.unitQuestion")
                        : target === "blanks"
                          ? t("web.import.blanksQuestion")
                          : target === "people"
                            ? words.confirmValues(
                                "person",
                                newPeople(preview?.outcomes ?? []),
                              )
                            : words.columnName(d.table?.headers ?? [], target),
                  ...(values && target !== "blanks"
                    ? [words.valueCount(values)]
                    : []),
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
            {k !== kind ? null : listed ? (
              <>
                {sourceBar}
                <div className="import-notes">
                  {notes}
                  {pairsNotice}
                </div>
                <div ref={work} className="import-sheet">
                  <PeopleGrid
                    key={`${filter} ${pairsOnly}`}
                    people={showing}
                    filter={filter}
                    compact={compact}
                    ticked={ticked}
                    onTick={tick}
                  />
                </div>
                <SheetFoot
                  counts={countImport(listed)}
                  filter={filter}
                  onFilter={filterPeople}
                  shown=""
                  only={pairsOnly ? showing.length : undefined}
                >
                  {mergeAction}
                  {peopleDone}
                  {filter === "error" ? download : null}
                </SheetFoot>
              </>
            ) : (
              <>
                {sourceBar}
                <div className="import-notes">
                  {notes}
                  {kind === "asset" ? placeAction : null}
                  {kind === "part" ? stockActions : null}
                  {blanksAction}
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
              </>
            )}
          </TabPanel>
        ))}
      </Tabs>
      {dialog}
      {mergeDialog}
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
  names: readonly { key: string; name: string }[];
  left: number;
  rest: number;
  onDecide: (target: number) => void;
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
