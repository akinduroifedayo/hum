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
  type KeyboardEvent,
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
  importCopy as words,
} from "../import-copy.ts";
import {
  addKind,
  assignColumn,
  type ColumnChoice,
  canIdentify,
  cellText,
  changeHeader,
  changeKind,
  changeSplit,
  choiceOf,
  chooseIdentifier,
  commit,
  type Decisions,
  type Draft,
  draftOf,
  endSplit,
  type Filter,
  fieldChoices,
  headMove,
  kindOf,
  kindTable,
  leaveOutRest,
  type Matching,
  type OpenFiles,
  omittedKinds,
  originLabel,
  type PlaceFaults,
  placeAssets,
  placeFaults,
  placementsOf,
  requestOf,
  rowsIn,
  sheetLines,
  sourceQuestions,
  startMatching,
  typesAhead,
  undecidedColumns,
  undoLast,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { liftToast } from "../shell/lift-toast.ts";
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
  LeftOutColumns,
  PlaceQuestion,
  type QuestionDraft,
} from "./ImportParts.tsx";
import {
  DownloadErrors,
  firstColumns,
  RecordList,
  SheetFoot,
} from "./ImportSheet.tsx";
import {
  dialogLines,
  importHeadline,
  leftOutByFile,
  noneRefused,
  nothingComesIn,
} from "./import-lines.ts";
import { QuestionPlace } from "./QuestionPlace.tsx";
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
  /** What it was confirmed on, as it isn't checked again until its answer is known. */
  check: Check;
}

/** A file's question asked again, over answers that stay until it is confirmed. */
interface Asked {
  file: string;
  what: "kind" | "header";
  /** The control that asked, which takes focus back. */
  from: string;
  /** The question it was asked from, which comes back with it. */
  under?: Asked;
}

/** What takes focus once it is drawn. */
type Focus =
  | number
  | "identify"
  | "records"
  | "state"
  | "place"
  | { asked: string };

const isPending = (d: Draft) => !d.matches.length && !d.split;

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
  inHum,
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
  /** The kinds of record an earlier import left in Hum here. */
  inHum: readonly ImportKind[];
  heading: RefObject<HTMLHeadingElement | null>;
  onDone: (report: ImportReport, singleKind?: ImportKind) => void;
  onAnother: () => void;
  /** The person may not import here any more, or is signed out. */
  onLost: (error: string) => void;
}) {
  const [decisions, setDecisions] = useState<Decisions>(() => ({
    drafts: open.items.map((item) => draftOf(item)),
    issues: open.issues,
    last: null,
  }));
  const { issues, last } = decisions;
  // Whatever its kind, a file with nothing to tell its records apart by can't
  // come in after an import of every kind. It is out before it is asked about.
  const isOut = (d: Draft) =>
    isPending(d) &&
    d.table !== null &&
    importKinds.every((k) => inHum.includes(k)) &&
    !canIdentify(d.table);
  const refusedFiles = decisions.drafts.filter(isOut);
  const drafts = decisions.drafts.filter((d) => !isOut(d));
  const [asked, setAsked] = useState<Asked | null>(null);
  const [active, setActive] = useState("");
  const [selected, setSelected] = useState<ImportKind>("location");
  const [tab, setTab] = useState<"whole" | "sheet">("sheet");
  const pending = drafts.find(isPending);
  const askedDraft = asked && drafts.find((d) => d.source.name === asked.file);
  const draft =
    askedDraft ??
    pending ??
    drafts.find((d) => d.source.name === active) ??
    drafts[0];
  const matching =
    draft?.matches.find((m) => m.kind === selected) ??
    draft?.matches[0] ??
    (draft?.split && draft.table
      ? startMatching(draft.table, selected)
      : undefined);
  const table =
    draft && matching ? kindTable(draft, matching.kind) : draft?.table;
  const names = drafts.map((d) => d.source.name).join(", ");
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
  /** The column whose values are being asked about. Its own answer stays until then. */
  const [splitting, setSplitting] = useState<number | null>(null);
  /** The check that found the assets to place, which stays while the question is open. */
  const [placing, setPlacing] = useState<{
    key: string;
    preview: ImportPreview;
  } | null>(null);
  // The sheet and one-column page mount separate forms for the same question.
  const questionId = JSON.stringify([
    draft?.source.name,
    draft?.table?.header_row,
    matching?.kind,
    panel,
    panel === "split" ? splitting : null,
    panel === "place" ? placing?.key : null,
  ]);
  const answer = useMemo<QuestionDraft>(
    () => ({ id: questionId }),
    [questionId],
  );
  /** What was open when `Place assets` was pressed. */
  const [placingFrom, setPlacingFrom] = useState<"whole" | "sheet">("sheet");
  const [faults, setFaults] = useState<Record<string, PlaceFaults>>({});
  const [check, setCheck] = useState<Check | null>(null);
  const [again, setAgain] = useState(0);
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [unheard, setUnheard] = useState<Attempt | null>(null);
  /** Whether `Clear placements` was there when the last check came back. */
  const hadClear = useRef(false);
  const records = useRef<HTMLElement>(null);
  const focusNext = useRef<Focus | null>(null);
  /** The column the last answer was about, where `Undo` puts focus. */
  const answered = useRef<{ file: string; column: number } | null>(null);

  // Whether a location can come in never depends on the placements, so what
  // the last check found of them holds for every set of placements on it.
  const unplaced = drafts.some((d) => d.placements?.length)
    ? JSON.stringify(
        requestOf(drafts.map((d) => ({ ...d, placements: undefined }))),
      )
    : "";
  const found = faults[unplaced];
  const mapping = requestOf(drafts, found);
  const { aside } = placementsOf(drafts, found);
  const key = mapping && JSON.stringify(mapping);
  const current =
    check?.key === key ? check : unheard?.key === key ? unheard.check : null;
  const preview = current?.state === "done" ? current.preview : null;
  // While Hum checks, what the last check put under the counts keeps its place, unseen.
  const before =
    key && !current && check?.state === "done" ? check.preview : null;
  // Until its answer is known, what the import may have saved isn't asked about.
  const held = asking || unheard?.key === key;

  const lost = useRef(onLost);
  lost.current = onLost;
  const checked = useRef((_key: string, _preview: ImportPreview) => {});
  checked.current = (key, preview) => {
    setCheck({ key, state: "done", preview });
    if (unplaced) setFaults({ ...faults, [unplaced]: placeFaults(preview) });
  };
  useEffect(() => {
    if (!key || !online || held) return;
    const stop = new AbortController();
    void api.preview(siteId, JSON.parse(key), stop.signal).then((result) => {
      if (stop.signal.aborted) return;
      if (result.ok) checked.current(key, result.value);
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
    const target = heading.current?.parentElement?.querySelector<HTMLElement>(
      typeof next === "object"
        ? `[data-asked="${next.asked}"]`
        : next === "state" || next === "place"
          ? `[data-focus="${next}"]`
          : `[data-column="${next}"] button`,
    );
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });

  const fileProblem = !online ? (
    <OfflineNote body={t("web.import.offline")} />
  ) : null;

  const notices = [
    ...refusedFiles.map((d) => (
      <ImportNote
        key={`refused-${d.source.name}`}
        title={t("web.import.again", { file: d.source.name })}
        actions={
          <button
            className="ai-text-button"
            type="button"
            onClick={() => omit(d)}
          >
            {t("web.import.leaveFileOut")}
          </button>
        }
      >
        {t("web.import.noColumn")}
      </ImportNote>
    )),
    ...issues.map((issue, index) =>
      issue.excluded ? (
        <p className="import-by" key={index}>
          <span className="import-file">{issue.file}</span> {issue.text}
        </p>
      ) : (
        <ImportNote key={index} title={issue.file}>
          {issue.text}
        </ImportNote>
      ),
    ),
  ];
  const swap = (d: Draft, next: Draft) =>
    drafts.map((v) => (v === d ? next : v));
  const confirm = (
    said: string,
    next: Draft[],
    {
      column,
      issues,
      omitted = [],
    }: {
      column?: number;
      issues?: OpenFiles["issues"];
      omitted?: Draft[];
    } = {},
  ) => {
    setDecisions(
      commit(
        decisions,
        said,
        [...next, ...refusedFiles.filter((d) => !omitted.includes(d))],
        issues,
      ),
    );
    answered.current =
      draft && column !== undefined
        ? { file: draft.source.name, column }
        : null;
    setChanged(false);
    setFilter("all");
  };
  const undo = () => {
    const back = undoLast(decisions);
    setDecisions(back);
    setAsked(null);
    setPanel(null);
    setChanged(false);
    setFilter("all");
    setOnlyToDecide(false);
    // A question that comes back takes focus itself.
    if (back.drafts.some((d) => isPending(d) && !isOut(d))) return;
    const at = answered.current;
    focusNext.current =
      tab === "whole"
        ? "state"
        : at && at.file === draft?.source.name
          ? at.column
          : "identify";
  };
  const omit = (d: Draft) => {
    const file = d.source.name;
    const rest = drafts.filter((v) => v !== d);
    confirm(t("web.import.did.omit", { file }), rest, {
      omitted: [d],
      issues: [
        ...issues,
        { file, excluded: true, text: t("web.import.excluded") },
      ],
    });
    setAsked(null);
    setPanel(null);
    setTab("whole");
    if (!rest.some(isPending)) focusNext.current = "state";
  };
  const asideText = aside.length
    ? t("web.import.asideBody", {
        assets: aside
          .map(({ name, origin }) => originLabel(name, origin))
          .join(", "),
      })
    : "";
  const asideTitle = t("web.import.aside", {
    count: aside.length,
    n: words.number(aside.length),
  });
  // One region that stays through every tab and question, so each line is heard once.
  const heard = (
    <p role="status" className="sr-only">
      {[last?.said, asideText && `${asideTitle}. ${asideText}`]
        .filter(Boolean)
        .join(". ")}
    </p>
  );
  const didLine = last ? (
    <>
      <span data-import-done="" title={last.said}>
        {last.said}
      </span>
      <button type="button" className="ai-text-button" onClick={undo}>
        {t("web.import.undoLast")}
      </button>
    </>
  ) : null;
  if (!draft)
    return (
      <>
        {heard}
        <div className="sites-body">
          <h1 ref={heading} tabIndex={-1} className="sr-only">
            {t("web.import.wholeTab")}
          </h1>
          <div className="settings-page import-ask">
            {fileProblem}
            {notices}
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              data-focus="state"
              onClick={onAnother}
            >
              {t("web.import.chooseFiles")}
            </button>
            {didLine ? <div className="import-source">{didLine}</div> : null}
          </div>
        </div>
      </>
    );
  const what =
    askedDraft && asked
      ? asked.what
      : draft === pending
        ? draft.table
          ? "kind"
          : "header"
        : null;
  if (!matching || !table || what) {
    const source = draft.source;
    const close = asked
      ? () => {
          setAsked(asked.under ?? null);
          focusNext.current = { asked: asked.from };
        }
      : undefined;
    return (
      <>
        {heard}
        <div className="sites-body">
          <h1 ref={heading} tabIndex={-1} className="sr-only">
            {source.name}
          </h1>
          <div
            className="settings-page import-ask"
            key={JSON.stringify([source.name, what, draft.table?.header_row])}
          >
            {fileProblem}
            {notices}
            {what === "header" || !draft.table ? (
              <HeaderQuestion
                source={source}
                chosen={draft.table?.header_row}
                online={online}
                onClose={close}
                onChoose={(row) => {
                  const next = changeHeader(draft, row);
                  if (next === draft) return close?.();
                  confirm(
                    t("web.import.did.header", {
                      row: String(row),
                      file: source.name,
                    }),
                    swap(draft, next),
                  );
                  setAsked(asked?.under ?? null);
                  if (isOut(next)) {
                    setTab("whole");
                    if (!drafts.some((d) => d !== draft && isPending(d)))
                      focusNext.current = "state";
                  } else if (!asked?.under && !isPending(next))
                    focusNext.current = tab === "whole" ? "state" : "identify";
                }}
              />
            ) : (
              <KindQuestion
                file={source.name}
                table={draft.table}
                chosen={draft.matches.length ? kindOf(draft) : null}
                online={online}
                onClose={close}
                onKind={(kind) => {
                  const next = changeKind(draft, kind);
                  if (next === draft) return close?.();
                  confirm(
                    t("web.import.did.kind", {
                      file: source.name,
                      kind: t(`web.import.kind.${kind}`),
                    }),
                    swap(draft, next),
                  );
                  setAsked(null);
                  setActive(source.name);
                  setSelected(kind);
                  const to = asked
                    ? tab
                    : drafts.length > 1
                      ? "whole"
                      : "sheet";
                  setTab(to);
                  if (!drafts.some((d) => d !== draft && isPending(d)))
                    focusNext.current = to === "whole" ? "state" : "identify";
                }}
              />
            )}
            {what === "kind" && draft.table ? (
              <button
                type="button"
                className="ai-text-button"
                data-asked="ask-header"
                onClick={() =>
                  setAsked({
                    file: source.name,
                    what: "header",
                    from: "ask-header",
                    under: asked ?? undefined,
                  })
                }
              >
                {t("web.import.header", {
                  row: String(draft.table.header_row),
                })}{" "}
                · {t("web.import.change")}
              </button>
            ) : null}
            {drafts.length > 1 ? (
              <button
                className="hum-btn hum-btn--secondary"
                type="button"
                onClick={() => omit(draft)}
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
            {didLine ? <div className="import-source">{didLine}</div> : null}
          </div>
        </div>
      </>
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
    (!draft.split || (q.target !== draft.split.column && q.kind === kind))
      ? [q.target]
      : [],
  );
  const leftOut = leftOutByFile(drafts);
  /** Why this file needs a column that identifies its records of this kind. */
  const mustIdentify = (d: Draft, k: ImportKind) =>
    noneRefused({
      kind: k,
      site: siteName,
      inHum,
      shared: choices.some((c) => c.d !== d && c.m.kind === k),
    });
  const counts = preview?.counts ?? null;
  const only = onlyToDecide && undecided.length > 0;
  const change = (said: string, next: Matching, column?: number) =>
    confirm(
      said,
      swap(draft, {
        ...draft,
        matches: draft.matches.map((m) => (m === matching ? next : m)),
      }),
      { column },
    );
  const askSplit = (column: number) => {
    setSplitting(column);
    setPanel("split");
  };
  const decide = ({ d, kind, target }: (typeof questions)[number]) => {
    selectSource(d, kind);
    if (d.split && d.split.column === target) askSplit(target);
    else if (target === "identify") setPanel("identify");
    else focusNext.current = target;
  };
  const decideFirst = () => {
    if (questions[0]) decide(questions[0]);
  };
  const closeQuestion = () => {
    setPanel(null);
    if (panel === "place") {
      setTab(placingFrom);
      focusNext.current = "place";
    } else
      focusNext.current =
        panel === "split" && splitting !== null ? splitting : "identify";
  };
  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!mapping || !key || !current || !preview || sending) return;
    const attempt =
      unheard?.key === key
        ? unheard
        : {
            key,
            id: crypto.randomUUID(),
            digest: preview.digest,
            check: current,
          };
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
      checked.current(key, error.preview);
      setChanged(true);
      setTab("whole");
    } else if (isRefusal(error))
      setCheck({ key, state: "refused", refusal: error });
    else {
      setCheck({ key, state: "failed" });
      lost.current(error.error);
    }
  };

  const nothing = counts && nothingComesIn(counts, drafts.length);
  const blocked =
    left > 0
      ? t("web.import.needsDecisions")
      : !mapping
        ? t("web.import.needsName")
        : nothing;
  const ready = counts !== null && !nothing;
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
        panel === "identify"
      }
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
      {current?.state === "refused" || nothing ? (
        another(true)
      ) : (
        <>
          {left === 0 && !narrow ? another(false) : null}
          {left > 0 && narrow ? null : importButton}
        </>
      )}
    </>
  );

  const leaveRemaining = () => {
    confirm(
      t("web.import.did.leaveRest", {
        count: undecided.length,
        n: words.number(undecided.length),
      }),
      swap(draft, {
        ...draft,
        matches: draft.matches.map((m) =>
          draft.split && m !== matching ? m : leaveOutRest(m),
        ),
      }),
    );
    focusNext.current = "identify";
  };
  const columnName = (index: number) => words.columnName(table.headers, index);
  // Left and right move between the heads. Only its open list changes an answer.
  const onHeadKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const head = event.currentTarget;
    const list = head.getAttribute("role") === "combobox";
    if (list && head.getAttribute("aria-expanded") === "true") return;
    if (list && typesAhead(event)) return event.preventDefault();
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    const heads = [
      ...(heading.current?.parentElement?.querySelectorAll<HTMLElement>(
        "[data-column] button",
      ) ?? []),
    ];
    const to = headMove(event.key, heads.indexOf(head), heads.length);
    if (to === null) return;
    event.preventDefault();
    if (!narrow) heads[to]?.focus();
  };
  const columnSelect = (index: number) => {
    const marked = draft.split?.column === index;
    const candidates = draft.split ? [matching] : draft.matches;
    const holds = (m: Matching) =>
      !["", "left_out", "source_id"].includes(choiceOf(m, index));
    // A field reads before another kind's old number in the same column.
    const owner =
      candidates.find(holds) ??
      candidates.find((m) => choiceOf(m, index) === "source_id");
    const choice = (panel === "split" ? splitting === index : marked)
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
        onKeyDown={onHeadKey}
        onChange={(event) => {
          if (event.target.value === "split") {
            setOnlyToDecide(false);
            return askSplit(index);
          }
          const [group, field] = event.target.value.split(".");
          const picked = (field ?? "left_out") as ColumnChoice;
          const groupKind = importKinds.find((k) => k === group) ?? kind;
          const said =
            picked === "left_out" || picked === ""
              ? t("web.import.did.leaveOut", { column: columnName(index) })
              : t("web.import.did.column", {
                  column: columnName(index),
                  field: importFieldName(picked, groupKind),
                });
          if (panel === "split") setPanel(null);
          if (marked)
            confirm(said, swap(draft, endSplit(draft, kind, picked)), {
              column: index,
            });
          else if (draft.split)
            change(
              said,
              assignColumn([matching], index, kind, picked)[0] ?? matching,
              index,
            );
          else
            confirm(
              said,
              swap(draft, {
                ...draft,
                matches: assignColumn(draft.matches, index, groupKind, picked),
              }),
              { column: index },
            );
          // Among only the columns to decide, a decided one goes.
          focusNext.current = only
            ? (undecided.find((column) => column !== index) ?? "identify")
            : index;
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
        onKeyDown={onHeadKey}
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
  const toPlace = placing?.key === key ? placing.preview : preview;
  const question =
    panel === "place" && toPlace ? (
      <PlaceQuestion
        key={answer.id}
        answer={answer}
        preview={toPlace}
        online={online}
        narrow={narrow}
        onClose={closeQuestion}
        onConfirm={(answers) => {
          confirm(
            t("web.import.did.place", {
              count: answers.length,
              n: words.number(answers.length),
            }),
            placeAssets(drafts, answers),
          );
          setPanel(null);
          setTab(placingFrom);
          focusNext.current = placingFrom === "whole" ? "state" : "identify";
        }}
      />
    ) : panel === "split" && draft.table && splitting !== null ? (
      <KindValuesQuestion
        key={answer.id}
        answer={answer}
        table={draft.table}
        column={splitting}
        previous={draft.split?.column === splitting ? draft.split : undefined}
        online={online}
        narrow={narrow}
        onClose={closeQuestion}
        onConfirm={(split) => {
          const next = changeSplit(draft, split);
          const to = (
            next.matches.find((m) => m.kind === kind) ?? next.matches[0]
          )?.kind;
          confirm(
            to === undefined || to === kind
              ? t("web.import.did.split", { file: name })
              : t("web.import.did.splitMoved", {
                  file: name,
                  kind: t(`web.import.kind.${to}`),
                }),
            swap(draft, next),
          );
          setPanel(null);
          if (to) {
            setSelected(to);
            setActive(name);
            focusNext.current = next === draft ? splitting : "identify";
          } else {
            setTab("whole");
            focusNext.current = "state";
          }
        }}
      />
    ) : panel === "identify" ? (
      <IdentifyQuestion
        key={answer.id}
        answer={answer}
        kind={kind}
        table={table}
        chosen={matching.identify}
        excluded={draft.split?.column}
        online={online}
        file={name}
        noneRefused={mustIdentify(draft, kind)}
        onClose={closeQuestion}
        onConfirm={(column) => {
          const next = chooseIdentifier(matching, column);
          change(
            column === null
              ? t("web.import.did.identifyNone")
              : t("web.import.did.identify", { column: columnName(column) }),
            next,
          );
          setPanel(null);
          focusNext.current = undecidedColumns(next)[0] ?? "identify";
        }}
      />
    ) : null;

  const shape = preview ?? before;
  const unseen = preview ? undefined : ({ visibility: "hidden" } as const);
  const errors = (shape?.outcomes ?? []).filter(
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
  const together = (shape?.outcomes ?? []).reduce(
    (sum, { rows, result }) => sum + (result === "error" ? 0 : rows.length - 1),
    0,
  );

  const refusedSource =
    current?.state === "refused"
      ? drafts.find((d) => d.source.name === current.refusal.source)
      : null;
  // Another file of this import holds the kind that was refused.
  const sharedKind =
    current?.state === "refused" &&
    choices.some(
      ({ d, m }) => d !== refusedSource && m.kind === current.refusal.kind,
    );
  const notes = (
    <>
      {fileProblem}
      {aside.length > 0 ? (
        <ImportNote quiet title={asideTitle}>
          {asideText}
        </ImportNote>
      ) : null}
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
            !refusedSource?.table || canIdentify(refusedSource.table),
          )}
          actions={
            refusedSource && drafts.length > 1 ? (
              <button
                className="ai-text-button"
                type="button"
                onClick={() => omit(refusedSource)}
              >
                {t("web.import.leaveFileOut")}
              </button>
            ) : undefined
          }
        >
          {words.refusal(
            current.refusal,
            current.refusal.kind ?? kind,
            siteName,
            refusedSource?.table?.headers ?? table.headers,
            sharedKind,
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
            focusNext.current = tab === "whole" ? "state" : "identify";
            setCheck(null);
            setAgain(again + 1);
          }}
        />
      ) : null}
    </>
  );

  const state = importHeadline({
    left,
    named: mapping !== null,
    singleKind,
    files: drafts.length,
    counts,
    answered: current !== null,
    online,
  });
  const askAgain = (d: Draft, what: Asked["what"], from: string) => {
    setPanel(null);
    setAsked({ file: d.source.name, what, from });
  };
  const sourceLine = (d: Draft, k: ImportKind) => {
    const at = `${drafts.indexOf(d)}-${k}`;
    const header = d.table?.header_row ?? 1;
    const extra =
      !d.split &&
      importKinds.find((other) => !d.matches.some((m) => m.kind === other));
    return (
      <div key={d.source.name} className="import-source">
        <button
          className="ai-text-button import-source-name"
          type="button"
          title={d.source.name}
          onClick={() => selectSource(d, k)}
        >
          {d.source.name}
        </button>
        <span>{t("web.import.header", { row: String(header) })}</span>
        <button
          className="ai-text-button"
          type="button"
          data-asked={`header-${at}`}
          onClick={() => askAgain(d, "header", `header-${at}`)}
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
          data-asked={`kind-${at}`}
          onClick={() => askAgain(d, "kind", `kind-${at}`)}
        >
          {t("web.import.notThis")}
        </button>
        {drafts.length > 1 &&
        (current?.state === "file" ||
          d.matches.some(
            (m) => m.identify === undefined && mustIdentify(d, m.kind),
          )) ? (
          <button
            className="ai-text-button"
            type="button"
            onClick={() => omit(d)}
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
              if (d.split) askSplit(d.split.column);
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
              confirm(
                t("web.import.did.addKind", {
                  file: d.source.name,
                  kind: t(`web.import.kind.${extra}`),
                }),
                swap(d, { ...d, matches: addKind(d, extra) }),
              );
              selectSource(d, extra);
              focusNext.current = "identify";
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
  const placeAction = shape?.outcomes.some(
    (o) => o.reason?.code === "location_missing",
  ) ? (
    <button
      type="button"
      className="ai-text-button"
      data-place=""
      data-focus={preview ? "place" : undefined}
      disabled={!preview}
      style={unseen}
      onClick={() => {
        if (!preview || !key) return;
        setPlacing({ key, preview });
        setPlacingFrom(tab);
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
      onClick={() => {
        confirm(
          t("web.import.did.clearPlaces"),
          drafts.map((d) =>
            d.placements ? { ...d, placements: undefined } : d,
          ),
        );
        focusNext.current = tab === "whole" ? "state" : "identify";
      }}
    >
      {t("web.import.clearPlaces")}
    </button>
  ) : null;
  // Above the sheet each of the two has a line. While Hum checks there are at
  // least as many as before, so the sheet doesn't move twice.
  const offersPlace = (narrow || kind === "asset") && placeAction !== null;
  if (preview) hadClear.current = clearAction !== null;
  const holds = before
    ? Number(offersPlace) + Number(hadClear.current) - (clearAction ? 1 : 0)
    : 0;
  const sheetActions = (
    <>
      {preview && offersPlace ? placeAction : null}
      {clearAction}
      {Array.from({ length: Math.max(0, holds) }, (_, i) => (
        <button
          key={i}
          type="button"
          className="ai-text-button"
          data-hold=""
          disabled
          style={unseen}
        >
          {t("web.import.place")}
        </button>
      ))}
    </>
  );
  const whole = (
    <div className="import-whole">
      <p
        className="import-state"
        role="status"
        tabIndex={-1}
        data-focus="state"
        style={{ outline: "none" }}
      >
        {state}
      </p>
      {notes}
      {notices}
      <ImportCountsTable
        narrow={narrow}
        groups={groups}
        outcomes={preview?.outcomes}
        last={before?.outcomes}
        waiting={omittedKinds(drafts)}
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
              data-asked={`kind-${drafts.indexOf(d)}`}
              onClick={() => askAgain(d, "kind", `kind-${drafts.indexOf(d)}`)}
            >
              {t("web.import.notThis")}
            </button>
          </div>
        ))}
      {shape ? (
        <p data-sum="" style={unseen}>
          {words.sum(shape.counts, importTotal(shape.counts))}
        </p>
      ) : null}
      {together > 0 ? <p style={unseen}>{words.sameRows(together)}</p> : null}
      {leftOut.length > 0 ? <LeftOutColumns files={leftOut} /> : null}
      <div className="import-actions">
        {placeAction}
        {clearAction}
        {errors.length > 0 ? (
          <span data-errors="" style={{ display: "contents", ...unseen }}>
            {download}
          </span>
        ) : null}
      </div>
    </div>
  );

  const dialog = asking && preview && mapping && (
    <Modal
      width={480}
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
          <ul className="import-lines">
            {dialogLines(preview, leftOut, singleKind).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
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
      <>
        {heard}
        <div className="import-narrow">
          <h1 ref={heading} tabIndex={-1} className="sr-only">
            {name}
          </h1>
          {question ? (
            <>
              {fileProblem}
              {question}
            </>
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
                  {sheetActions}
                  <section className="form-panel">
                    <h2>{t("web.import.columns")}</h2>
                    <ul className="import-columns">
                      <li>{identifyHead}</li>
                      {table.headers.map((_, index) => (
                        <li key={index} data-column={index}>
                          <span className="import-file">
                            {columnName(index)}
                          </span>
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
                      {preview && filter === "error" ? download : null}
                    </section>
                  ) : null}
                </>
              )}
              <div ref={liftToast} className="import-narrow-foot">
                {didLine ? (
                  <div className="import-source">{didLine}</div>
                ) : null}
                {actions}
              </div>
            </>
          )}
          {dialog}
        </div>
      </>
    );

  // The grid's own column keys. The last is what the question is about.
  const subjects =
    panel === "place"
      ? ["on-import", String(matching.columns.indexOf("name"))]
      : [
          panel === "split" && splitting !== null
            ? String(splitting)
            : "source",
        ];
  const lines = sheetLines(table, visible, filter);
  const sourceOf = (at: number) => {
    const line = lines[at];
    return typeof matching.identify === "number"
      ? (line?.cells[matching.identify] ?? "").trim()
      : "";
  };
  const shownColumns = table.headers
    .map((_, index) => index)
    .filter((index) => !only || undecided.includes(index));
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
          panel === "split" && splitting === index
            ? "is-open"
            : draft.split?.column !== index &&
                choiceOf(matching, index) === "left_out"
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
      {heard}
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
              }}
              onClose={() => setPanel(null)}
            />
          ) : null}
        </div>
        <TabPanel id="whole" className="import-panel">
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              minHeight: "100%",
            }}
          >
            {whole}
            {didLine ? (
              <footer
                className="import-foot"
                style={{
                  position: "sticky",
                  insetBlockEnd: 0,
                  marginBlockStart: "auto",
                  background: "var(--bg-sheet)",
                }}
              >
                {didLine}
              </footer>
            ) : null}
          </div>
        </TabPanel>
        {kinds.map((k) => (
          <TabPanel key={k} id={k} className="import-panel is-grid">
            {k === kind ? (
              <>
                {sourceBar}
                <div className="import-notes">
                  {notes}
                  {sheetActions}
                </div>
                <div className="import-sheet">
                  <RecordGrid
                    key={`${filter} ${only}`}
                    label={t(`web.import.kind.${kind}`)}
                    columns={columns}
                    lines={lines.length}
                    empty={t(`web.import.none.${filter}`)}
                  />
                  {question ? (
                    <QuestionPlace subjects={subjects}>
                      {question}
                    </QuestionPlace>
                  ) : null}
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
                  {didLine}
                  {undecided.length > 0 ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-pressed={only}
                      onClick={() => setOnlyToDecide(!only)}
                    >
                      {words.onlyToDecide(undecided.length)}
                    </button>
                  ) : null}
                  {preview && filter === "error" ? download : null}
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
