import { t } from "@hum/i18n/web";
import {
  type ColumnRule,
  countImport,
  type ImportKind,
  type ImportPreview,
  type ImportRefusal,
  type ImportReport,
  type ImportTable,
  type ImportVerdictWord,
  importKinds,
  importTotal,
  type SavedMatches,
  type SaveMatches,
} from "@hum/session";
import {
  type FormEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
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
  applySet,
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
  undecidedColumns,
  valueDecisions,
} from "../import-model.ts";
import { proposalCopy } from "../import-proposals-copy.ts";
import {
  columnAsk,
  type FilledField,
  fillColumn,
  groupOf,
  holdsAsk,
  type ProposalGroup,
  proposalGroups,
  questionAfter,
  type Rejected,
  readAs,
  readSplit,
  rejectionOf,
  sheetFor,
  systemFor,
} from "../import-proposals-model.ts";
import {
  asksDates,
  dateAsk,
  datesToAsk,
  type Verdicts,
  verdictOn,
  withoutOrders,
} from "../import-review-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import type { ProposalGate } from "./ask-ai.ts";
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
import { NotYet } from "./NotYet.tsx";
import {
  DatesStatus,
  LastAnswer,
  ProposalStatus,
  Unrecorded,
  WhatWasSent,
} from "./ProposalNotes.tsx";
import { ColumnQuestion, HoldsQuestion } from "./ProposalQuestion.tsx";
import { type GridColumn, RecordGrid } from "./RecordGrid.tsx";
import { SaveSets } from "./SaveSets.tsx";
import { useProposals } from "./useProposals.ts";
import { useReview } from "./useReview.ts";
import { ValueQuestion } from "./ValueQuestion.tsx";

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
  proposals: string | null;
}

type Panel =
  | "identify"
  | "decide"
  | "split"
  | "place"
  | number
  /** A column with something from Hum to answer. */
  | `ask:${number}`;

/** The last answer to a proposal, and how things stood before and after it. */
interface Answered {
  said: string;
  before: { drafts: Draft[]; rejected: Rejected; verdicts: Verdicts };
  after: { drafts: Draft[]; rejected: Rejected; verdicts: Verdicts };
  at: { source: string; kind: ImportKind; panel: Panel } | null;
}

const refusals: readonly string[] = [
  "needs_identifying_column",
  "imported_without_ids",
  "identified_by_other_column",
];
const isRefusal = (error: { error: string }): error is ImportRefusal =>
  refusals.includes(error.error);

/** What the Admin typed for one layout to save, over what Hum offers. */
type Naming = { name?: string; update?: boolean };

export function OpenImport({
  gate = null,
  onSay,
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
  /** Null unless this page said what it sends to the AI before the files were chosen. */
  gate?: ProposalGate | null;
  /** Reaches a screen reader without moving focus. */
  onSay?: (words: string) => void;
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
  const proposals = useProposals({
    gate,
    siteId,
    api,
    online,
    drafts,
    onLost,
  });
  const { set: proposed, rejected } = proposals;
  const refusedToAsk =
    proposals.state?.is === "off" || proposals.state?.is === "changed";
  const datesGate = refusedToAsk ? null : gate;
  const review = useReview({
    gate: datesGate,
    siteId,
    api,
    online,
    drafts,
    onLost,
  });
  const { verdicts } = review;
  // Hum asks about dates once every column has an answer, so they come last.
  const datesLast =
    !!datesGate && review.state?.is !== "off" && review.state?.is !== "changed";
  const waits = (d: Draft) => !d.matches.length && !d.split;
  // Hum asks about every file at once, so their header rows come first.
  const pending =
    (gate &&
      drafts.find((d) => waits(d) && (!d.table || d.saved === undefined))) ||
    drafts.find(waits);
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
  const replace = (d: Draft, changes: Partial<Draft>) => {
    const next = drafts.map((v) => ({
      ...v,
      placements: undefined,
      ...(v === d ? changes : {}),
    }));
    setDrafts(next);
    return next;
  };
  const choices = drafts.flatMap((d) => d.matches.map((m) => ({ d, m })));
  const kinds = importKinds.filter((k) => choices.some((c) => c.m.kind === k));
  const singleKind = kinds.length === 1 ? kinds[0] : undefined;
  const questionsOf = (all: Draft[]) => {
    const found = all.flatMap((d) =>
      sourceQuestions(d).map((q) => ({ d, ...q })),
    );
    return datesLast
      ? [
          ...found.filter((q) => !asksDates(q)),
          ...found.filter((q) => asksDates(q)),
        ]
      : found;
  };
  const questions = questionsOf(drafts);
  const left = questionCount(questions);
  const [filter, setFilter] = useState<Filter>("all");
  const [onlyToDecide, setOnlyToDecide] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [last, setLast] = useState<Answered | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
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
  // A question that Undo brings back takes the focus again.
  const [undone, setUndone] = useState(0);
  const stateLine = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef<
    number | "identify" | "records" | "whole" | `ask:${number}` | null
  >(null);

  const mapping = requestOf(drafts);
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
  const request = mapping && {
    ...mapping,
    ...(review.reviewed && { review: review.reviewed }),
  };
  const key = request && JSON.stringify(request);
  const current = check?.key === key ? check : null;
  const preview = current?.state === "done" ? current.preview : null;
  // Until its answer is known, what the import may have saved isn't asked about.
  const held = asking || unheard?.key === key;

  /** The dates decided from a proposal need an answer again, or the audit trail would say it was by hand. */
  const misfitDates = () => {
    setDrafts(withoutOrders(drafts, verdicts));
    review.onMisfit();
  };
  const refusedReview = useEffectEvent(misfitDates);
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
      else if (result.error.error === "review_mismatch") refusedReview();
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
    const asked = typeof next === "string" && next.startsWith("ask:");
    const target =
      next === "whole"
        ? stateLine.current
        : work.current?.querySelector<HTMLElement>(
            asked
              ? `[data-column="${next.slice(4)}"] .import-value-button`
              : `[data-column="${next}"] button`,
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
  const holds = pending ? holdsAsk(proposed, pending, rejected) : null;
  // A proposal's own title takes the focus.
  const asksByHand = !holds || holds.about === "cant_place";
  const toHeading = useEffectEvent(() => {
    if (asksByHand) heading.current?.focus();
  });
  useEffect(() => {
    if (sourceName && pending) toHeading();
  }, [sourceName, pending]);
  const say = useEffectEvent(() => {
    const { sheets, columns } = proposals.open;
    if (sheets + columns) onSay?.(proposalCopy.arrived(sheets ? 0 : columns));
  });
  useEffect(() => {
    if (proposed) say();
  }, [proposed]);
  const sayDates = useEffectEvent(() => {
    const found = drafts.filter((d) =>
      d.matches.some((m) => {
        const at = m.columns.indexOf("installed_on");
        return dateAsk(review.set, d, at, verdicts)?.state === "proposed";
      }),
    ).length;
    if (found) onSay?.(proposalCopy.arrived(found));
  });
  useEffect(() => {
    if (review.set) sayDates();
  }, [review.set]);
  /** Says what an answer to a proposal did, with the way back. */
  const answered = (
    said: string,
    after: Partial<Answered["after"]>,
    at: Answered["at"],
  ) => {
    const before = { drafts, rejected, verdicts };
    setLast({ said, before, after: { ...before, ...after }, at });
    if (after.rejected) proposals.setRejected(after.rejected);
    if (after.verdicts) review.setVerdicts(after.verdicts);
    onSay?.(said);
  };
  const undoable =
    last?.after.drafts === drafts &&
    last.after.rejected === rejected &&
    last.after.verdicts === verdicts;
  const lastAnswer = (
    <LastAnswer
      last={undoable ? last.said : null}
      onUndo={() => {
        if (!last) return;
        setDrafts(last.before.drafts);
        proposals.setRejected(last.before.rejected);
        review.setVerdicts(last.before.verdicts);
        setLast(null);
        setUndone(undone + 1);
        onSay?.(t("web.import.ai.saidUndone"));
        if (!last.at) return setPanel(null);
        setActive(last.at.source);
        setSelected(last.at.kind);
        setTab("sheet");
        setPanel(last.at.panel);
      }}
    />
  );
  const reject = (d: Draft, kind: ImportKind | null, index: number | null) =>
    new Set(rejected).add(rejectionOf(d, kind, index));
  if (!matching || !draft || !table) {
    if (!draft) return null;
    const source = draft.source;
    const readFile = (
      kinds: readonly ImportKind[],
      changes: Partial<Draft>,
      said: string,
    ) => {
      answered(said, { drafts: replace(draft, changes) }, null);
      setActive(source.name);
      setSelected(kinds[0] ?? "location");
      setTab(drafts.length > 1 ? "whole" : "sheet");
      focusNext.current = drafts.length > 1 ? "whole" : "identify";
    };
    const kindQuestion = table ? (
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
    ) : null;
    return (
      <div className="sites-body">
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          {source.name}
        </h1>
        <div className="settings-page import-ask" key={source.name}>
          {fileProblem}
          {notices}
          <ProposalStatus proposals={proposals} />
          {layoutSelect(draft)}
          {!table ? (
            <HeaderQuestion
              source={source}
              onChoose={(row) => replace(draft, draftOf(draft, row, sets))}
            />
          ) : draft.saved === undefined ? null : gate ? (
            <HoldsQuestion
              key={`${source.name} ${undone}`}
              file={source.name}
              table={table}
              ask={holds}
              sheet={sheetFor(proposed, draft)}
              hint={systemFor(proposed, draft)}
              online={online}
              byHand={kindQuestion}
              onRead={(kinds) =>
                readFile(
                  kinds,
                  readAs(draft, kinds),
                  proposalCopy.saidHolds(source.name, kinds),
                )
              }
              onSplit={(split) => {
                const changes = readSplit(draft, split);
                const kinds = changes.matches?.map((m) => m.kind) ?? [];
                readFile(
                  kinds,
                  changes,
                  proposalCopy.saidHolds(source.name, kinds),
                );
              }}
              onReject={() =>
                answered(
                  t("web.import.ai.saidRejected", { column: source.name }),
                  { rejected: reject(draft, null, null) },
                  null,
                )
              }
            />
          ) : (
            kindQuestion
          )}
          {lastAnswer}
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
    count && matching.columns[index] !== "installed_on"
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
  const askAt = ({ d, kind, target, values }: (typeof questions)[number]) =>
    typeof target === "number" && !values
      ? columnAsk(proposed, d, kind, target, rejected)
      : null;
  const decide = (question: (typeof questions)[number]) => {
    const { d, kind, target, values } = question;
    selectSource(d, kind);
    if (d.split?.column === target) setPanel("split");
    else if (target === "identify" || values) setPanel(target);
    else if (askAt(question)) setPanel(`ask:${target}`);
    else focusNext.current = target;
  };
  const asks = questions.filter(askAt);
  const datesAt = (question: (typeof questions)[number]) =>
    asksDates(question) && typeof question.target === "number"
      ? dateAsk(review.set, question.d, question.target, verdicts)
      : null;
  const grouped = asks.length > 0 || questions.some(datesAt);
  const groupAt = (question: (typeof questions)[number]): ProposalGroup => {
    const ask = askAt(question);
    if (ask) return groupOf(ask);
    const dates = datesAt(question);
    return dates?.state === "proposed"
      ? "needs_a_look"
      : dates?.state === "cant_place"
        ? "cant_place"
        : "by_hand";
  };
  const openAsk =
    typeof panel === "string" && panel.startsWith("ask:")
      ? Number(panel.slice(4))
      : null;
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
          : openAsk !== null
            ? `ask:${openAsk}`
            : "identify";
  };
  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!mapping || !key || !preview || left > 0 || sending) return;
    const attempt =
      unheard?.key === key
        ? unheard
        : {
            key,
            id: crypto.randomUUID(),
            digest: preview.digest,
            proposals: proposals.recordAs,
          };
    setSending(true);
    const result: ImportResultOf<ImportReport> = await api.run(siteId, {
      id: attempt.id,
      digest: attempt.digest,
      ...request,
      ...(saves.length > 0 && { save: saves }),
      ...(attempt.proposals && { proposals: attempt.proposals }),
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
    if (error.error === "proposals_mismatch") return proposals.onMisfit();
    if (error.error === "review_mismatch") return misfitDates();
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
      ? questions.some((q) => q.values)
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
          <button
            type="button"
            className={`hum-btn hum-btn--${openAsk === null ? "primary" : "secondary"}`}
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
  const columnHead = (index: number) => {
    const name = (
      <span className="import-file" title={columnName(index)}>
        {columnName(index)}
      </span>
    );
    const ask = columnAsk(proposed, draft, kind, index, rejected);
    if (ask)
      return (
        <button
          type="button"
          className="ai-text-button import-value-button"
          aria-expanded={openAsk === index}
          onClick={() => setPanel(openAsk === index ? null : `ask:${index}`)}
        >
          {name}{" "}
          <span className="import-left">
            {t(`web.import.ai.${groupOf(ask)}`)}
          </span>
        </button>
      );
    const field = matching.columns[index];
    if (!field || field === "left_out" || !hasValues(index)) return name;
    return (
      <button
        type="button"
        className="ai-text-button import-value-button"
        aria-expanded={panel === index}
        onClick={() => setPanel(panel === index ? null : index)}
      >
        {name}{" "}
        <span className={unplaced.has(index) ? "import-left" : undefined}>
          {unplaced.has(index) &&
          dateAsk(review.set, draft, index, verdicts)?.state === "proposed"
            ? t("web.import.ai.needs_a_look")
            : pendingLabel(index)}
        </span>
      </button>
    );
  };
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
              setPanel(
                picked === "installed_on" && hasValues(index) && !datesLast
                  ? index
                  : null,
              );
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
            group === kind &&
              picked === "installed_on" &&
              hasValues(index) &&
              !datesLast
              ? index
              : null,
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
  const ask =
    openAsk === null
      ? null
      : columnAsk(proposed, draft, kind, openAsk, rejected);
  const confirmAsk = (index: number, fields: readonly FilledField[]) => {
    const next = replace(draft, {
      matches: fillColumn(draft, kind, index, fields),
    });
    answered(
      proposalCopy.saidField(
        columnName(index),
        fields,
        !draft.split && draft.matches.length > 1,
      ),
      { drafts: next },
      { source: name, kind, panel: `ask:${index}` },
    );
    setChanged(false);
    const rest = questionsOf(next);
    // Such as which way round its dates go, once they can be asked about.
    const own = datesLast
      ? undefined
      : rest.find(
          (q) => q.d.source.name === name && q.target === index && q.values,
        );
    goOn(next, index, own);
  };
  /** To the question after this column's, with the dates after every column. */
  const goOn = (
    all: Draft[],
    index: number,
    own?: (typeof questions)[number],
  ) => {
    const rest = questionsOf(all);
    const columns = datesLast ? rest.filter((q) => !asksDates(q)) : rest;
    const after =
      own ??
      questionAfter(columns.length ? columns : rest, {
        source: name,
        kind,
        index,
      });
    // An answer on its way would change a question already open.
    const wait =
      after &&
      asksDates(after) &&
      datesLast &&
      (review.state?.is ?? "waiting") === "waiting" &&
      datesToAsk(all, "") !== null;
    if (after && !wait) return decide(after);
    setPanel(null);
    focusNext.current = index;
  };
  const dates =
    typeof panel === "number"
      ? dateAsk(review.set, draft, panel, verdicts)
      : null;
  const verdictFor = (verdict: ImportVerdictWord) =>
    dates ? new Map(verdicts).set(dates.key, verdict) : verdicts;
  const confirmValues = (index: number, rule: ColumnRule) => {
    const next: Matching = {
      ...matching,
      rules: [
        ...(matching.rules ?? []).filter((r) => r.column !== index),
        rule,
      ],
    };
    const verdict =
      dates && "order" in rule && rule.order
        ? verdictOn(dates, rule.order)
        : null;
    if (!verdict || !("order" in rule) || !rule.order) {
      change(next);
      return closeQuestion();
    }
    const after = replace(draft, {
      matches: draft.matches.map((m) => (m === matching ? next : m)),
    });
    answered(
      t(`web.import.ai.saidDates.${rule.order}`, { column: columnName(index) }),
      { drafts: after, verdicts: verdictFor(verdict) },
      { source: name, kind, panel: index },
    );
    setChanged(false);
    setFilter("all");
    goOn(after, index);
  };
  const position = {
    at: asks.findIndex((q) => q.d === draft && q.target === openAsk),
    total: asks.length,
  };
  const question =
    openAsk !== null && ask ? (
      <ColumnQuestion
        key={`${name} ${kind} ${openAsk} ${undone}`}
        draft={draft}
        table={table}
        kind={kind}
        index={openAsk}
        ask={ask}
        position={position}
        online={online}
        narrow={narrow}
        onMove={(by) => {
          const to = asks[position.at + by];
          if (to) decide(to);
        }}
        onClose={closeQuestion}
        onConfirm={(fields) => confirmAsk(openAsk, fields)}
        onReject={() =>
          answered(
            t("web.import.ai.saidRejected", { column: columnName(openAsk) }),
            { rejected: reject(draft, kind, openAsk) },
            { source: name, kind, panel: `ask:${openAsk}` },
          )
        }
      />
    ) : typeof panel === "number" ? (
      <ValueQuestion
        key={`${name} ${kind} ${panel} ${undone}`}
        table={table}
        matching={matching}
        column={panel}
        ask={dates}
        beside={!!datesGate && !narrow}
        onReject={() =>
          answered(
            t("web.import.ai.saidRejected", { column: columnName(panel) }),
            { verdicts: verdictFor("reject") },
            { source: name, kind, panel },
          )
        }
        onClose={closeQuestion}
        onConfirm={(rule) => confirmValues(panel, rule)}
      />
    ) : panel === "place" && preview ? (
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
          const first = undecidedColumns(next)[0];
          if (
            first !== undefined &&
            columnAsk(proposed, draft, kind, first, rejected)
          )
            setPanel(`ask:${first}`);
          else focusNext.current = first ?? "identify";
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
      <ProposalStatus proposals={proposals} />
      <DatesStatus review={review} />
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
      <p ref={stateLine} className="import-state" role="status" tabIndex={-1}>
        {state}
      </p>
      {notes}
      {notices}
      {lastAnswer}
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
      {leftOut.length > 0 || preview?.not_yet ? (
        <section className="form-panel">
          <h2>{t("web.import.leftOut")}</h2>
          {leftOut.length > 0 ? (
            <p>
              {t("web.import.leftOutBody", {
                columns: leftOut.join(", "),
              })}
            </p>
          ) : null}
          <NotYet found={preview?.not_yet} drafts={drafts} />
        </section>
      ) : null}
      <WhatWasSent proposals={proposals} review={review} drafts={drafts} />
      <div className="import-actions">
        {placeAction}
        {clearAction}
        {download}
      </div>
    </div>
  );

  // An import sent before keeps what it was sent with.
  const unrecorded =
    unheard?.key === key ? false : proposals.unrecorded || review.unrecorded;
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
          {unrecorded ? (
            <Unrecorded
              waiting={
                proposals.state?.is === "waiting" ||
                review.state?.is === "waiting"
              }
            />
          ) : null}
          {leftOut.length > 0 ? (
            <p>
              {t("web.import.leftOutBody", {
                columns: leftOut.join(", "),
              })}
            </p>
          ) : null}
          <NotYet found={preview.not_yet} drafts={drafts} />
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
            label={
              unrecorded
                ? t("web.import.ai.unrecordedConfirm")
                : t("web.import.confirm")
            }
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
          <>
            {question}
            {lastAnswer}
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
                {placeAction}
                {clearAction}
                <section className="form-panel">
                  <h2>{t("web.import.columns")}</h2>
                  <ul className="import-columns">
                    <li>{identifyHead}</li>
                    {table.headers.map((_, index) => (
                      <li key={index} data-column={index}>
                        {columnHead(index)}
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
            <div className="import-narrow-foot">
              {tab === "whole" ? null : lastAnswer}
              {actions}
            </div>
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
          panel === index || openAsk === index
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
            {columnHead(index)}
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
              names={questions.map(({ d, kind, target, values }, at) => ({
                key: JSON.stringify([d.source.name, kind, target, !!values]),
                at,
                ...(grouped && {
                  group: groupAt({ d, kind, target, values }),
                }),
                name: [
                  d.source.name,
                  t(`web.import.kind.${kind}`),
                  target === "identify"
                    ? t(`web.import.identify.${kind}`)
                    : words.columnName(d.table?.headers ?? [], target),
                  ...(values ? [words.valueCount(values)] : []),
                  ...(grouped
                    ? [
                        proposalCopy.records(
                          kindTable(d, kind)?.rows.length ?? 0,
                        ),
                      ]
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
                  {lastAnswer}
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
  left,
  rest,
  onDecide,
  onLeaveRest,
  onClose,
}: {
  names: readonly {
    key: string;
    name: string;
    at: number;
    group?: ProposalGroup;
  }[];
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
      <div className="import-decide-lines">
        {proposalGroups.map((group) => {
          const lines = names.filter((n) => n.group === group);
          return lines.length ? (
            <div key={group ?? ""}>
              {group ? <h3>{t(`web.import.ai.${group}`)}</h3> : null}
              <ul>
                {lines.map(({ key, name, at }) => (
                  <li key={key}>
                    <button type="button" onClick={() => onDecide(at)}>
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null;
        })}
      </div>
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
