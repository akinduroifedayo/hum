import { t } from "@hum/i18n/web";
import {
  columnAnswer,
  countImport,
  type ImportBatch,
  type ImportKind,
  type ImportOutcome,
  type ImportPeopleChoice,
  type ImportPreview,
  type ImportReport,
  type ImportSet,
  type ImportSourceQuestion,
  type ImportTable,
  importKinds,
  importTotal,
  isChoiceField,
  type SavedMatches,
  type SaveMatches,
} from "@hum/session";
import {
  createRef,
  type FormEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import { Modal, Primary } from "../asset-types/TypeDialogs.tsx";
import type { AssetTypesApi } from "../asset-types-api.ts";
import type { ImportApi, ImportResultOf } from "../import-api.ts";
import {
  type AnswerTarget,
  type AskedReview,
  reviewOf,
} from "../import-ask-model.ts";
import {
  assetMatch,
  parentsByHand,
  parentsHold,
  withRule,
  withTypeRows,
} from "../import-assets-model.ts";
import {
  comingIn,
  importFieldName,
  importFileProblem,
  type NumberedKind,
  importCopy as words,
} from "../import-copy.ts";
import {
  addKind,
  answerOf,
  answerSource,
  applySet,
  assignColumn,
  blankChoices,
  type ColumnChoice,
  cellText,
  changeDraft,
  choiceOf,
  chooseBins,
  chooseIdentifier,
  chooseMeterKind,
  chooseUnit,
  chosenMeterKind,
  chosenUnit,
  columnsLeftOut,
  type Draft,
  draftOf,
  type FileRefusal,
  type Filter,
  fieldChoices,
  idsAsk,
  keptAs,
  kindTable,
  leaveOutRest,
  type Matching,
  MIN_DATA_COLUMN,
  mappingOf,
  matchingLayouts,
  missingField,
  namesSeveral,
  type OpenFiles,
  type PlaceFaults,
  placeAssets,
  placeFaults,
  questionCount,
  questionStart,
  readAsOf,
  repeatedRows,
  requestOf,
  rowsIn,
  type SaveOffer,
  saveOffers,
  sheetLines,
  sourceAsk,
  sourceChange,
  sourceQuestions,
  splitGroups,
  splitMatches,
  startMatching,
  stockQuestions,
  takeBack,
  undecidedColumns,
  valueDecisions,
  wrongSource,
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
import { proposalCopy } from "../import-proposals-copy.ts";
import {
  columnAsk,
  type FilledField,
  fillColumn,
  furtherQuestions,
  groupOf,
  holdsAsk,
  type ProposalGroup,
  parentsAsk,
  proposalGroups,
  questionAfter,
  type RecordAs,
  type Rejected,
  type RejectedAbout,
  readAs,
  readSplit,
  rejectionFor,
  rejectionOf,
  type Sheets,
  sheetFor,
  systemFor,
  typeAsks,
  typeTarget,
  valueAsk,
  valueQuestions,
} from "../import-proposals-model.ts";
import type { Supply, SupplyState } from "../import-supply.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import {
  AssetsPanel,
  ParentsQuestion,
  TypeClashQuestion,
  type TypeList,
  TypeRuleQuestion,
  TypesQuestion,
} from "./AssetQuestions.tsx";
import { AddFiles, FilesPanel, SupplyStatus } from "./ImportFiles.tsx";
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
  MeterKindQuestion,
  PlaceQuestion,
  PmsOff,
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
  MissingList,
  missingColumns,
  RecordList,
  SheetFoot,
} from "./ImportSheet.tsx";
import {
  LastAnswer,
  ProposalStatus,
  Unrecorded,
  WhatWasSent,
} from "./ProposalNotes.tsx";
import { ColumnQuestion, HoldsQuestion } from "./ProposalQuestion.tsx";
import { type GridColumn, RecordGrid, reveal } from "./RecordGrid.tsx";
import { SaveSets } from "./SaveSets.tsx";
import { SameIdsQuestion, SourceQuestion } from "./SourceQuestions.tsx";
import { SplitQuestion } from "./SplitQuestion.tsx";
import { type ProposalGate, useProposals } from "./useProposals.ts";
import { useUntilNextAction } from "./useUntilNextAction.ts";
import { ChoiceValues, ValueQuestion } from "./ValueQuestion.tsx";

type SourceTrigger = "ask" | "change" | "origin";

/** What Hum answered for one set of choices. */
type Check = { key: string } & (
  | { state: "file"; text: string; source?: string }
  | { state: "failed" }
  /** It can't use where the Admin said a file is from. */
  | { state: "lost" }
  /** These files have to say which system they are from. */
  | { state: "needed"; files: ImportSourceQuestion[] }
  | { state: "refused"; refusal: FileRefusal }
  | { state: "done"; files: string; preview: ImportPreview }
);

/** An import that was sent. Sent again it keeps its id, so it runs once. */
interface Attempt {
  key: string;
  id: string;
  digest: string;
  record: RecordAs | null;
}

type Panel =
  | "blanks"
  | "identify"
  | "decide"
  | "split"
  | "place"
  | "bin"
  | "unit"
  | "meter_kind"
  | "source"
  | "ids"
  | "types"
  | "type_clash"
  | `type:${string}`
  | "parents"
  | number
  /** A column with something from Hum to answer. */
  | `ask:${number}`;

/** The last answer to a proposal, and how things stood before it. */
interface Answered {
  said: string;
  before: { drafts: Draft[]; rejected: Rejected };
  at: { source: string; kind: ImportKind; panel: Panel } | null;
}

const refusals: readonly string[] = [
  "needs_identifying_column",
  "imported_without_ids",
  "identified_by_other_column",
  "no_shared_ids",
  "identifier_unconfirmed",
];
const isRefusal = (error: { error: string }): error is FileRefusal =>
  refusals.includes(error.error);

/** The request itself is never wrong, so a bad one means what it says of a source no longer holds. */
const failedCheck = (
  key: string,
  request: ImportSet,
  error: string,
): Check => ({
  key,
  state:
    error === "bad_request" &&
    request.files.some((f) => f.sources.some((s) => s.continues !== undefined))
      ? "lost"
      : "failed",
});
const withoutPeople = (set: ImportSet) =>
  JSON.stringify(set, (key, value) => (key === "people" ? undefined : value));

export function OpenImport({
  gate = null,
  onSay,
  sets,
  supply,
  supplied,
  siteId,
  siteName,
  open,
  api,
  assetTypes = null,
  online,
  compact,
  narrow,
  heading,
  past = [],
  when,
  onDone,
  onAnother,
  onLost,
  onSetChanged,
  onReview,
}: {
  /** Null unless this page said what it sends to the AI before the files were chosen. */
  gate?: ProposalGate | null;
  /** Reaches a screen reader without moving focus. Empty once it no longer holds. */
  onSay?: (words: string) => void;
  sets: readonly SavedMatches[];
  supply: Supply;
  supplied: SupplyState;
  siteId: string;
  siteName: string;
  open: OpenFiles;
  api: ImportApi;
  /** Where the types an Admin may give new assets come from. */
  assetTypes?: Pick<AssetTypesApi, "list"> | null;
  online: boolean;
  compact: boolean;
  narrow: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  /** The site's imports, where they have loaded, to tell one from another. */
  past?: readonly ImportBatch[];
  when: (iso: string) => string;
  onDone: (report: ImportReport, singleKind?: ImportKind) => void;
  onAnother: () => void;
  /** The person may not import here any more, or is signed out. */
  onLost: (error: string) => void;
  /** Someone else changed a saved set, or deleted it. */
  onSetChanged: (id: string, set: SavedMatches | null) => void;
  /** Where Ask Hum is offered: what it is asked about, and the way back from its links. */
  onReview?: {
    sheets: Sheets;
    pillHost: (node: HTMLDivElement | null) => void;
    show: (review: AskedReview | null) => void;
    follow: RefObject<((target: AnswerTarget) => void) | null>;
  };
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
  const waits = (d: Draft) => !d.matches.length && !d.split;
  // Hum asks about every file at once, so their header rows come first.
  const pending =
    (gate &&
      drafts.find((d) => waits(d) && (!d.table || d.saved === undefined))) ||
    drafts.find(waits);
  const draft =
    pending ?? drafts.find((d) => d.source.name === active) ?? drafts[0];
  const [check, setCheck] = useState<Check | null>(null);
  const choices = drafts.flatMap((d) => d.matches.map((m) => ({ d, m })));
  // Whether a location can come in never depends on the placements, so what
  // the last check found of them holds for every set of placements on it.
  const [faults, setFaults] = useState<Record<string, PlaceFaults>>({});
  const unplacedKey = drafts.some((d) => d.placements?.length)
    ? JSON.stringify(
        requestOf(drafts.map((d) => ({ ...d, placements: undefined }))),
      )
    : "";
  const mapping = requestOf(drafts, faults[unplacedKey]);
  const { attachments, revision, sending: supplying, failed } = supplied;
  const suppliedAll = !supplying && failed === 0;
  const files =
    mapping &&
    withoutPeople({ ...mapping, ...(attachments && { attachments }) });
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
  const sourceName = draft?.source.name;
  const shownKind = matching?.kind;
  const names = drafts.map((d) => d.source.name).join(", ");
  const replace = (d: Draft, changes: Partial<Draft>) => {
    setTicked(new Set());
    const next = changeDraft(drafts, d, changes).map((v) => ({
      ...v,
      people: undefined,
    }));
    setDrafts(next);
    return next;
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
  const [panel, setPanel] = useState<Panel | null>(null);
  const openAsk =
    typeof panel === "string" && panel.startsWith("ask:")
      ? Number(panel.slice(4))
      : null;
  /** What Hum last asked of each file, to change an answer without losing it first. */
  const [asked, setAsked] = useState<Record<string, ImportSourceQuestion>>({});
  const [again, setAgain] = useState(0);
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);
  const [save, setSave] = useState(true);
  const [naming, setNaming] = useState<Record<string, string>>({});
  const [latest, setLatest] = useState<Record<string, SavedMatches | null>>({});
  const [updates, setUpdates] = useState<Record<string, string | null>>({});
  /** The name Hum refused, until something about it changes. */
  const [taken, setTaken] = useState<string | null>(null);
  const [setChanges, setSetChanges] = useState<
    Record<string, { source: string; was: string }>
  >({});
  const [sending, setSending] = useState(false);
  const [unheard, setUnheard] = useState<Attempt | null>(null);
  const work = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLDivElement>(null);
  const records = useRef<HTMLElement>(null);
  /** What takes focus once it is drawn: a column's own `Select`, the old number's head, or the records. */
  const focusNext = useRef<
    | "retry"
    | SourceTrigger
    | number
    | "identify"
    | "records"
    | "whole"
    | { picker: HTMLButtonElement | null }
    | { values: number }
    | null
  >(null);
  const askButton = useRef<HTMLButtonElement>(null);
  // Opening a question can unmount the tab containing its trigger.
  const sourceReturn = useRef<{
    tab: typeof tab;
    active: string;
    selected: ImportKind;
    trigger: SourceTrigger;
  } | null>(null);
  // A question that Undo brings back takes the focus again.
  const [undone, setUndone] = useState(0);
  const stateLine = useRef<HTMLParagraphElement>(null);

  const toSave = (offer: SaveOffer): SaveMatches => {
    const name = naming[offer.sources[0] ?? ""];
    const { saved, sources } = offer;
    return saved && offer.update
      ? {
          sources,
          name: saved.name,
          update: { id: saved.id, version: saved.version },
        }
      : {
          sources,
          name: (name ?? [...(sources[0] ?? "")].slice(0, 200).join("")).trim(),
        };
  };
  const offers = asking && mapping ? saveOffers(drafts, latest, updates) : [];
  // Keep the message beside an actionable choice even if its original
  // file now agrees with the set, or another file was chosen to update it.
  const changes = Object.entries(setChanges).map(([id, { source, was }]) => {
    const set = latest[id] ?? null;
    const offer = set
      ? (offers.find((o) => o.saved?.id === id && o.sources.includes(source)) ??
        offers.find((o) => o.saved?.id === id))
      : offers.find((o) => o.sources.includes(source));
    const text =
      set && !offer
        ? t("web.import.setSame", { name: set.name })
        : words.setChanged(was, set);
    return { id, offer, text };
  });
  const saves = save ? offers.map(toSave) : [];
  const refused = saves.some((s) => !s.update && s.name === taken);
  const key =
    mapping &&
    JSON.stringify([
      { ...mapping, ...(attachments && { attachments }) },
      revision,
    ]);
  const current = check?.key === key ? check : null;
  const pairs = useMemo(() => nearPairs(checked ?? []), [checked]);
  const pairsOnly = showPairs && pairs.length > 0;
  const preview = current?.state === "done" ? current.preview : null;
  const questionsOf = (all: readonly Draft[], without = rejected) =>
    all.flatMap((d) =>
      [
        ...sourceQuestions(d),
        ...(d.matches.some((m) => undecidedColumns(m).length)
          ? valueQuestions(proposed, d, without)
          : furtherQuestions(proposed, d, without)),
      ].map((q) => ({ d, ...q })),
    );
  const questions = [
    ...questionsOf(drafts),
    ...stockQuestions(drafts, preview),
    ...peopleQuestions(drafts, preview),
  ];
  const left = questionCount(questions);
  // Until its answer is known, what the import may have saved isn't asked about.
  const held = asking || unheard?.key === key;

  const needSources = (key: string, files: ImportSourceQuestion[]) => {
    setCheck({ key, state: "needed", files });
    // Where that changes the request, Hum asks afresh about what is left.
    setDrafts((was) => takeBack(was, files));
    setAsked((was) => ({
      ...was,
      ...Object.fromEntries(files.map((file) => [file.source, file])),
    }));
  };
  const lost = useRef(onLost);
  lost.current = onLost;
  const [types, setTypes] = useState<TypeList>("loading");
  const wantsTypes = drafts.some(assetMatch) && types !== "failed";
  const typesKnown = typeof types !== "string";
  useEffect(() => {
    if (!assetTypes || !wantsTypes || typesKnown || !online) return;
    let gone = false;
    void assetTypes.list(siteId).then((result) => {
      if (gone) return;
      if (result.ok)
        setTypes(
          result.value.types
            // An import has nothing for a detail that must be filled in.
            .filter((a) => !a.archivedAt && !a.fields.some((f) => f.required))
            .map(({ id, name }) => ({ id, name })),
        );
      else {
        lost.current(result.error.error);
        setTypes("failed");
      }
    });
    return () => {
      gone = true;
    };
  }, [assetTypes, siteId, wantsTypes, typesKnown, online]);
  const typeName = (id: string) =>
    (typeof types === "string"
      ? undefined
      : types.find((type) => type.id === id)?.name) ??
    proposed?.read.types.find(({ type }) => type.id === id)?.type.name ??
    t("web.import.assets.type");
  const received = useRef((_key: string, _preview: ImportPreview) => {});
  received.current = (key, preview) => {
    setCheck({
      key,
      state: "done",
      files: withoutPeople(JSON.parse(key)[0]),
      preview,
    });
    if (unplacedKey)
      setFaults({ ...faults, [unplacedKey]: placeFaults(preview) });
  };
  useEffect(() => {
    if (!key || !files || !online || held || !suppliedAll) return;
    const stop = new AbortController();
    const request: ImportSet = JSON.parse(key)[0];
    void api.preview(siteId, request, stop.signal).then((result) => {
      if (stop.signal.aborted) return;
      if (result.ok) received.current(key, result.value);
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
      } else if (result.error.error === "sources_needed")
        needSources(key, result.error.files);
      else if (result.error.error === "attachments") {
        const { problem } = result.error;
        if (problem === "gone") supply.gone();
        else
          setCheck({
            key,
            state: "file",
            source: t("web.import.files.title"),
            text: words.filesProblem(problem),
          });
      } else if (isRefusal(result.error))
        setCheck({ key, state: "refused", refusal: result.error });
      else {
        lost.current(result.error.error);
        setCheck(failedCheck(key, request, result.error.error));
      }
    });
    return () => stop.abort();
  }, [api, siteId, open, key, files, online, held, again, supply, suppliedAll]);

  useEffect(() => {
    const next = focusNext.current;
    if (next === null) return;
    if (typeof next === "object" && "picker" in next) {
      focusNext.current = null;
      // A picker that stayed on screen restores its own focus.
      if (next.picker?.getClientRects().length) return;
      const file = overview.current?.querySelector<HTMLButtonElement>(
        "button[data-active-source]",
      );
      (file ?? heading.current)?.focus();
      return;
    }
    if (next === "records") {
      if (!records.current) return;
      focusNext.current = null;
      records.current.scrollIntoView({ block: "start" });
      records.current.focus({ preventScroll: true });
      return;
    }
    if (next === "retry") {
      if (!askButton.current) return;
      focusNext.current = null;
      askButton.current.focus();
      return;
    }
    if (next === "ask" || next === "change" || next === "origin") {
      const container =
        tab === "whole"
          ? overview.current
          : narrow
            ? work.current
            : work.current?.parentElement;
      const target =
        next === "ask"
          ? askButton.current
          : container?.querySelector<HTMLButtonElement>(
              `button[data-source-action="${next}"]`,
            );
      focusNext.current = null;
      (
        target ??
        container?.querySelector<HTMLButtonElement>(
          "button[data-active-source]",
        ) ??
        heading.current
      )?.focus();
      return;
    }
    const target =
      next === "whole"
        ? stateLine.current
        : typeof next === "object"
          ? work.current?.querySelector<HTMLElement>(
              `[data-column="${next.values}"] .import-value-button`,
            )
          : work.current?.querySelector<HTMLElement>(
              `[data-column="${next}"] button`,
            );
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });

  /** The column the open question is about, which it stands beside. */
  const questionColumn =
    panel === "split"
      ? draft?.split?.column
      : panel === "decide"
        ? null
        : (openAsk ?? panel);
  const placeQuestion = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const sheet = work.current;
    const question = sheet?.querySelector<HTMLElement>(".import-question");
    const scroller = sheet?.querySelector<HTMLElement>(".import-scroll");
    const head = scroller?.querySelector<HTMLElement>(
      `thead [data-column="${questionColumn}"]`,
    );
    const column = head?.closest("th");
    if (!sheet || !question || !scroller || !head || !column) return;
    const place = () => {
      reveal(scroller, head);
      const start = questionStart(
        column.getBoundingClientRect(),
        sheet.getBoundingClientRect(),
        question.offsetWidth,
      );
      question.classList.toggle("is-low", start === null);
      question.style.insetInlineStart = start === null ? "" : `${start}px`;
    };
    place();
    placeQuestion.current = place;
    const watch = new ResizeObserver(place);
    watch.observe(sheet);
    return () => {
      placeQuestion.current = null;
      watch.disconnect();
    };
  }, [questionColumn, sourceName, shownKind, narrow, undone]);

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
    const picker = createRef<HTMLButtonElement>();
    return (
      <div className="import-set">
        <Select
          ref={picker}
          aria-label={t("web.import.matches")}
          value={
            d.saved === undefined
              ? ""
              : d.saved && latest[d.saved.id] !== null
                ? d.saved.id
                : "none"
          }
          onChange={(event) => {
            const next = fits.find((set) => set.id === event.target.value);
            replace(d, applySet(d, next ?? null));
            focusNext.current = { picker: picker.current };
            setSetChanges({});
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
      </div>
    );
  };
  const holds = pending ? holdsAsk(proposed, pending, rejected) : null;
  // A proposal's own title takes the focus.
  const asksByHand = !holds || holds.about === "cant_place";
  const toHeading = useEffectEvent(() => {
    if (asksByHand) heading.current?.focus();
  });
  useEffect(() => {
    if (sourceName && pending) toHeading();
  }, [sourceName, pending]);
  // Changing a choice and going anywhere else are both the next action.
  const now = [
    drafts,
    rejected,
    tab,
    active,
    selected,
    panel,
    filter,
    onlyToDecide,
    peopleFile,
    showPairs,
    ticked,
    merging,
    asking,
  ];
  const [last, setLast] = useUntilNextAction<Answered>(now);
  // A screen reader hears the same line for as long, unless new proposals come.
  const [spoken, setSpoken] = useUntilNextAction<string>([...now, proposed]);
  const tell = useEffectEvent((words: string) => onSay?.(words));
  useEffect(() => tell(spoken ?? ""), [spoken]);
  useEffect(() => () => tell(""), []);
  const hush = useEffectEvent(() => setSpoken(null));
  useEffect(() => {
    if (!online) hush();
  }, [online]);
  const say = useEffectEvent(() => {
    const { sheets, columns } = proposals.open;
    if (sheets + columns) setSpoken(proposalCopy.arrived(sheets ? 0 : columns));
  });
  useEffect(() => {
    if (proposed) say();
  }, [proposed]);
  /** Says what an answer to a proposal did, with the way back. */
  const answerProposal = (said: string, at: Answered["at"]) => {
    setLast({ said, before: { drafts, rejected }, at });
    setSpoken(said);
  };
  const lastAnswer = (
    <LastAnswer
      last={last?.said ?? null}
      onUndo={() => {
        if (!last) return;
        setDrafts(last.before.drafts);
        proposals.setRejected(last.before.rejected);
        setLast(null);
        setUndone(undone + 1);
        setSpoken(t("web.import.ai.saidUndone"));
        if (!last.at) return setPanel(null);
        setActive(last.at.source);
        setSelected(last.at.kind);
        setTab("sheet");
        setPanel(last.at.panel);
      }}
    />
  );
  const reject = (
    d: Draft,
    kind: ImportKind | null,
    index: number | null,
    column: string,
    at: Answered["at"],
  ) => {
    proposals.setRejected(new Set(rejected).add(rejectionOf(d, kind, index)));
    answerProposal(t("web.import.ai.saidRejected", { column }), at);
  };
  /** A question about a file's assets, as the list of what is left names it. */
  const furtherName = (d: Draft, target: string) => {
    if (target === "parents") return t("web.import.assets.title");
    const rule = typeAsks(proposed, d, rejected).find(
      ({ contains }) => typeTarget(contains) === target,
    );
    return rule
      ? proposalCopy.rule(rule.contains, rule.type.name)
      : t("web.import.assets.types");
  };
  const needed =
    current?.state === "needed" ? sourceAsk(drafts, current.files) : null;
  const ids =
    current?.state === "refused" ? idsAsk(drafts, current.refusal) : null;
  /** One question as the list of what is left names it. */
  const questionName = ({
    d,
    kind,
    target,
    values,
  }: (typeof questions)[number]) => [
    d.source.name,
    t(`web.import.kind.${kind}`),
    target === "identify"
      ? t(`web.import.identify.${kind as NumberedKind}`)
      : target === "bin"
        ? t("web.import.binQuestion")
        : target === "unit"
          ? t("web.import.unitQuestion")
          : target === "people"
            ? words.confirmValues("person", newPeople(preview?.outcomes ?? []))
            : target === "meter_kind"
              ? t("web.import.meterKindQuestion")
              : target === "blanks"
                ? t("web.import.blanksQuestion")
                : typeof target === "number"
                  ? words.columnName(d.table?.headers ?? [], target)
                  : furtherName(d, target),
    ...(values && target !== "blanks" ? [words.valueCount(values)] : []),
  ];
  const followed = useRef((_target: AnswerTarget) => {});
  if (onReview) onReview.follow.current = (target) => followed.current(target);
  const reviewed = onReview
    ? reviewOf({
        drafts,
        sheets: onReview.sheets,
        questions,
        nameOf: (question) => questionName(question).join(" · "),
        sources: {
          source: needed?.draft.source.name,
          same_ids: ids?.draft.source.name,
        },
        set: mapping && { ...mapping, ...(attachments && { attachments }) },
        preview,
      })
    : null;
  const toReview = useEffectEvent(() => onReview?.show(reviewed));
  useEffect(() => toReview(), [reviewed?.key]);
  // A question about files waits for the choice in front of it.
  followed.current = () => heading.current?.focus();
  if (!matching || !draft || !table) {
    if (!draft) return null;
    const source = draft.source;
    const readFile = (
      kinds: readonly ImportKind[],
      changes: Partial<Draft>,
      said: string,
    ) => {
      replace(draft, changes);
      answerProposal(said, null);
      setActive(source.name);
      setSelected(kinds[0] ?? "location");
      setTab(drafts.length > 1 ? "whole" : "sheet");
      setPeopleFile(kinds[0] === "person");
      focusNext.current =
        drafts.length > 1 ? "whole" : kinds[0] === "person" ? 0 : "identify";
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
          setPeopleFile(kind === "person");
          focusNext.current = kind === "person" ? 0 : "identify";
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
              onReject={() => reject(draft, null, null, source.name, null)}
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
  const visible = preview ? rowsIn(preview.outcomes, kind, name, drafts) : null;
  // These are missing from every file of their kind, so no one file holds them.
  const missing = preview?.missing.filter((m) => m.kind === kind) ?? [];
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
      (next === "all" || next === "missing"
        ? options.find((c) => c.d === draft)
        : undefined) ??
      options.find(
        ({ d }) =>
          next !== "all" &&
          preview &&
          rowsIn(preview.outcomes, k, d.source.name, drafts).some(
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
      : new Map([
          ...questions.flatMap(({ d, kind: k, target, values }) =>
            d === draft && k === kind && typeof target === "number" && values
              ? [[target, values] as const]
              : [],
          ),
          ...valueDecisions(matching, table),
        ]);
  const toDecide = [...undecided, ...unplaced.keys()];
  const pendingLabel = (index: number, count = unplaced.get(index)) =>
    answerOf(matching, index) === "separator"
      ? t("web.import.splitAt")
      : count && answerOf(matching, index) !== "order"
        ? words.valueCount(count)
        : t("web.import.values");
  const leftOut = columnsLeftOut(drafts).map(({ draft: d, column }) => {
    const name = words.columnName(d.table?.headers ?? [], column);
    return drafts.length === 1 ? name : `${d.source.name} · ${name}`;
  });
  const counts = preview?.counts ?? null;
  const incoming = counts && comingIn(counts);
  const filterBy = (next: Filter) => {
    setFilter(next);
    // A question stands under a column of the file, and this list has none.
    if (next === "missing") setPanel(null);
  };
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
    if (target === "people") return;
    if (d.split?.column === target) setPanel("split");
    else if (typeof target !== "number" || values) setPanel(target);
    else if (askAt(question)) setPanel(`ask:${target}`);
    else focusNext.current = target;
  };
  /** Whether a question is about a proposal that isn't a column's field. */
  const proposesMore = ({ d, kind, target }: (typeof questions)[number]) =>
    typeof target === "number"
      ? valueAsk(proposed, d, kind, target, rejected) !== null
      : target === "parents" || target.toString().startsWith("type:");
  const proposalAsks = questions.filter((q) => askAt(q) || proposesMore(q));
  const groupAt = (question: (typeof questions)[number]): ProposalGroup => {
    const ask = askAt(question);
    return ask
      ? groupOf(ask)
      : proposesMore(question)
        ? "needs_a_look"
        : "by_hand";
  };
  const decideFirst = () => {
    if (questions[0]) decide(questions[0]);
  };
  const wrong =
    current?.state === "refused" ? wrongSource(drafts, current.refusal) : null;
  /** What a file could be changed to, once Hum has said or been told where it is from. */
  const changeOf = (d: Draft) =>
    d.matches.some((m) => m.kind !== "person") && (d.from || preview?.read_as)
      ? sourceChange(drafts, d, asked[d.source.name])
      : null;
  const openSource = (
    d: Draft,
    k: ImportKind,
    next: "source" | "ids",
    trigger: SourceTrigger = "ask",
  ) => {
    sourceReturn.current = { tab, active, selected, trigger };
    selectSource(d, k);
    setPanel(next);
  };
  /** The step the filled button takes about where a file is from. */
  const sourceButton =
    current?.state === "lost"
      ? {
          label: t("web.import.from.again"),
          onClick: () => {
            setDrafts(drafts.map((d) => ({ ...d, from: undefined })));
            focusNext.current = "retry";
          },
        }
      : needed
        ? {
            label: t("web.import.from.say"),
            onClick: () => openSource(needed.draft, needed.kind, "source"),
          }
        : ids
          ? {
              label: t("web.import.from.check"),
              onClick: () => openSource(ids.draft, ids.kind, "ids"),
            }
          : wrong
            ? {
                label: t("web.import.from.fix"),
                onClick: () => {
                  const kind = changeOf(wrong)?.kind;
                  if (kind) openSource(wrong, kind, "source");
                },
              }
            : null;
  followed.current = (target) => {
    if (target.to === "decision") {
      const question = target.at === null ? null : questions[target.at];
      if (question) decide(question);
      else if (sourceButton) sourceButton.onClick();
      else heading.current?.focus();
      return;
    }
    const { kind: k, result, source } = target;
    const held = choices.find(
      (c) => c.m.kind === k && c.d.source.name === source,
    );
    if (held) {
      selectSource(held.d, held.m.kind, result);
      if (narrow) focusNext.current = "records";
    } else if (k) showKind(k, result);
    else {
      setTab("whole");
      if (narrow) focusNext.current = "whole";
    }
  };
  const answered = (next: Draft[]) => {
    setDrafts(next);
    setPanel(null);
    setChanged(false);
    focusNext.current = "identify";
  };
  const closeQuestion = () => {
    setPanel(null);
    const from = sourceReturn.current;
    if ((panel === "source" || panel === "ids") && from) {
      setTab(from.tab);
      if (from.trigger !== "change") {
        setActive(from.active);
        setSelected(from.selected);
      }
      focusNext.current = from.trigger;
      return;
    }
    focusNext.current =
      typeof panel === "number"
        ? { values: panel }
        : panel === "split" && draft.split
          ? draft.split.column
          : openAsk !== null
            ? { values: openAsk }
            : "identify";
  };
  const closeDialog = () => {
    setAsking(false);
    // Keep save-new decisions, but require a fresh choice to overwrite.
    setUpdates(
      Object.fromEntries(Object.keys(updates).map((key) => [key, null])),
    );
    setSetChanges({});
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
        : {
            key,
            id: crypto.randomUUID(),
            digest: preview.digest,
            record: proposals.recordAs,
          };
    setSending(true);
    const result: ImportResultOf<ImportReport> = await api.run(siteId, {
      id: attempt.id,
      digest: attempt.digest,
      ...mapping,
      ...(attachments && { attachments }),
      ...(saves.length > 0 && { save: saves }),
      ...attempt.record,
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
    if (error.error === "matches_changed") {
      const { id, set } = error;
      const sent = saves.find((s) => s.update?.id === id);
      setLatest({ ...latest, [id]: set });
      setSetChanges({
        ...setChanges,
        [id]: { source: sent?.sources[0] ?? "", was: sent?.name ?? "" },
      });
      onSetChanged(id, set);
      return;
    }
    closeDialog();
    if (error.error === "proposals_mismatch") return proposals.onMisfit();
    if (error.error === "attachments" && error.problem === "gone") {
      supply.gone();
      setTab("whole");
    } else if (error.error === "preview_changed") {
      received.current(key, error.preview);
      setChanged(true);
      setTab("whole");
    } else if (error.error === "sources_needed") needSources(key, error.files);
    else if (isRefusal(error))
      setCheck({ key, state: "refused", refusal: error });
    else {
      setCheck(failedCheck(key, mapping, error.error));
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
        : t("web.import.needsChoices")
      : !mapping
        ? missingField(drafts)
        : supplying
          ? t("web.import.files.waiting")
          : failed > 0
            ? t("web.import.files.unsent")
            : incoming === 0
              ? t("web.import.nothingComesIn")
              : null;
  const ready = left === 0 && suppliedAll && !!incoming;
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
        panel === "source" ||
        panel === "meter_kind" ||
        panel === "blanks" ||
        panel === "types" ||
        panel === "type_clash" ||
        panel === "parents" ||
        typeof panel === "number"
      }
      onClick={() => setAsking(true)}
    >
      {counts && incoming
        ? words.importAction(singleKind, counts)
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
              className={`hum-btn hum-btn--${openAsk === null ? "primary" : "secondary"}`}
              onClick={decideFirst}
            >
              {t("web.import.decideFirst")}
            </button>
          )}
        </>
      ) : null}
      {left === 0 && sourceButton ? (
        <>
          {narrow ? null : another(false)}
          <button
            ref={askButton}
            type="button"
            className="hum-btn hum-btn--primary"
            onClick={sourceButton.onClick}
          >
            {sourceButton.label}
          </button>
        </>
      ) : current?.state === "refused" || (left === 0 && incoming === 0) ? (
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
        namesSeveral(table, field, index)));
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
  const source = needed?.draft === draft ? needed : changeOf(draft);
  const Question =
    typeof panel === "number" && answerOf(matching, panel) === "separator"
      ? SplitQuestion
      : matching.kind === "work_order" &&
          typeof panel === "number" &&
          isChoiceField(matching.columns[panel])
        ? ChoiceValues
        : ValueQuestion;
  const ask =
    openAsk === null
      ? null
      : columnAsk(proposed, draft, kind, openAsk, rejected);
  const confirmAsk = (index: number, fields: readonly FilledField[]) => {
    const next = replace(draft, {
      matches: fillColumn(draft, kind, index, fields),
    });
    answerProposal(
      proposalCopy.saidField(
        columnName(index),
        fields,
        !draft.split && draft.matches.length > 1,
      ),
      { source: name, kind, panel: `ask:${index}` },
    );
    setChanged(false);
    const rest = questionsOf(next);
    // Such as which way round its dates go.
    const own = rest.find(
      (q) => q.d.source.name === name && q.target === index && q.values,
    );
    const after = own ?? questionAfter(rest, { source: name, kind, index });
    if (after) return decide(after);
    setPanel(null);
    focusNext.current = index;
  };
  const position = {
    at: proposalAsks.findIndex(
      (q) =>
        q.d === draft &&
        (openAsk !== null
          ? q.target === openAsk
          : q.target === panel && q.kind === kind),
    ),
    total: proposalAsks.length,
  };
  const onMove = (by: -1 | 1) => {
    const to = proposalAsks[position.at + by];
    if (to) decide(to);
  };
  const place = { position, onMove, onClose: closeQuestion };
  /** Goes on to what is left once a proposal beyond a column's field has its answer. */
  const goOn = (rest: typeof questions) => {
    // Rejecting what the AI said leaves some columns their own question.
    const own = rest.find(
      (q) => q.d.source.name === name && q.kind === kind && q.target === panel,
    );
    const next = own ?? rest[0];
    if (next) return decide(next);
    setPanel(null);
    focusNext.current = "identify";
  };
  const answerFurther = (next: Matching, said: string, asked: boolean) => {
    const all = replace(draft, {
      matches: draft.matches.map((m) => (m === matching ? next : m)),
    });
    answerProposal(said, { source: name, kind, panel: panel ?? "types" });
    setChanged(false);
    setFilter("all");
    if (asked) return goOn(questionsOf(all));
    setPanel(null);
    focusNext.current = "identify";
  };
  const rejectFurther = (about: RejectedAbout, what: string) => {
    const without = new Set(rejected).add(rejectionFor(draft, about));
    proposals.setRejected(without);
    answerProposal(t("web.import.ai.saidRejected", { column: what }), {
      source: name,
      kind,
      panel: panel ?? "types",
    });
    goOn(questionsOf(drafts, without));
  };
  const values =
    typeof panel === "number"
      ? valueAsk(proposed, draft, kind, panel, rejected)
      : null;
  const typeRule =
    typeAsks(proposed, draft, rejected).find(
      ({ contains }) => typeTarget(contains) === panel,
    ) ?? null;
  const asksParents = parentsAsk(proposed, draft, rejected);
  const openParents =
    panel !== "parents" || kind !== "asset"
      ? null
      : matching.parents && parentsHold(matching)
        ? matching.parents
        : asksParents
          ? { column: asksParents.column }
          : parentsByHand(draft);
  const openAssets = (d: Draft, next: "types" | "parents") => {
    selectSource(d, "asset");
    setPanel(next);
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
        onMove={onMove}
        onClose={closeQuestion}
        onConfirm={(fields) => confirmAsk(openAsk, fields)}
        onReject={() =>
          reject(draft, kind, openAsk, columnName(openAsk), {
            source: name,
            kind,
            panel: `ask:${openAsk}`,
          })
        }
      />
    ) : typeof panel === "number" ? (
      <Question
        key={`${name} ${kind} ${panel} ${values ? undone : ""}`}
        table={table}
        matching={matching}
        column={panel}
        online={online}
        proposal={
          values
            ? {
                ask: values,
                position,
                onMove,
                onReject: () =>
                  rejectFurther(
                    { values: panel, field: values.field },
                    columnName(panel),
                  ),
              }
            : undefined
        }
        onClose={closeQuestion}
        onConfirm={(rule) => {
          const next = {
            ...matching,
            rules: [
              ...(matching.rules ?? []).filter((r) => r.column !== panel),
              rule,
            ],
          };
          if (values)
            return answerFurther(
              next,
              proposalCopy.saidValues(columnName(panel)),
              true,
            );
          change(next);
          closeQuestion();
        }}
      />
    ) : typeRule && kind === "asset" ? (
      <TypeRuleQuestion
        key={`${name} ${panel} ${undone}`}
        draft={draft}
        rule={typeRule}
        types={types}
        online={online}
        place={{ ...place, proposed: true }}
        onConfirm={(rule) =>
          answerFurther(
            withRule(matching, rule),
            proposalCopy.saidRule(
              rule.contains,
              rule.type === typeRule.type.id
                ? typeRule.type.name
                : typeName(rule.type),
            ),
            true,
          )
        }
        onReject={() =>
          rejectFurther(
            { word: typeRule.contains },
            proposalCopy.rule(typeRule.contains, typeRule.type.name),
          )
        }
      />
    ) : panel === "type_clash" && kind === "asset" ? (
      <TypeClashQuestion
        key={name}
        draft={draft}
        nameOf={typeName}
        onClose={closeQuestion}
        onConfirm={(rows) => {
          change(withTypeRows(matching, rows));
          closeQuestion();
        }}
      />
    ) : panel === "types" && kind === "asset" ? (
      <TypesQuestion
        key={`${name} ${undone}`}
        draft={draft}
        types={types}
        nameOf={typeName}
        online={online}
        place={{ ...place, proposed: false }}
        onConfirm={(next) => {
          change({ ...matching, types: next });
          closeQuestion();
        }}
      />
    ) : openParents ? (
      <ParentsQuestion
        key={`${name} ${undone}`}
        draft={draft}
        parents={openParents}
        reason={asksParents?.reason ?? null}
        online={online}
        place={{ ...place, proposed: asksParents !== null }}
        onConfirm={(parents, count) =>
          answerFurther(
            { ...matching, parents },
            proposalCopy.saidParents(count),
            asksParents !== null,
          )
        }
        onReject={
          asksParents
            ? () => rejectFurther("parents", t("web.import.ai.parentsProposal"))
            : undefined
        }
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
    ) : panel === "meter_kind" && preview?.meters ? (
      <MeterKindQuestion
        count={preview.meters.no_kind}
        chosen={chosenMeterKind(drafts)}
        onClose={closeQuestion}
        onConfirm={(choice) => showResult(chooseMeterKind(drafts, choice))}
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
          const first = undecidedColumns(next)[0];
          if (
            first !== undefined &&
            columnAsk(proposed, draft, kind, first, rejected)
          )
            setPanel(`ask:${first}`);
          else focusNext.current = first ?? "identify";
        }}
      />
    ) : panel === "source" && source ? (
      <SourceQuestion
        key={`${name} ${current?.key}`}
        choices={source}
        needed={source === needed}
        past={past}
        when={when}
        onClose={closeQuestion}
        onConfirm={(from) => answered(answerSource(drafts, source, from))}
      />
    ) : panel === "ids" && ids?.draft === draft ? (
      <SameIdsQuestion
        key={`${name} ${current?.key}`}
        file={name}
        table={table}
        column={ids.column}
        continues={ids.continues}
        previous={ids.previous}
        heading={ids.heading}
        value={ids.value}
        onClose={closeQuestion}
        onConfirm={() =>
          answered(
            drafts.map((d) =>
              d === draft
                ? {
                    ...d,
                    from: {
                      continues: ids.continues,
                      confirmed: {
                        column: ids.column,
                        was: ids.context
                          ? {
                              ...(typeof d.from?.confirmed?.was === "object"
                                ? d.from.confirmed.was
                                : {}),
                              [ids.kind]: ids.heading,
                            }
                          : ids.heading,
                        ...(ids.context && {
                          contexts: {
                            ...d.from?.confirmed?.contexts,
                            [ids.kind]: ids.context,
                          },
                        }),
                      },
                    },
                  }
                : d,
            ),
          )
        }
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
      sources={drafts.flatMap((d) =>
        d.matches.map((m) => ({
          name: d.source.name,
          headers: d.table?.headers ?? [],
          mapping: mappingOf(m),
        })),
      )}
      errors={errors.map((outcome) => ({
        outcome,
        cells:
          outcome.origins?.map(
            (o) => cellsOf.get(o.source)?.get(o.row) ?? [],
          ) ?? [],
      }))}
    />
  );
  const together = repeatedRows(preview?.outcomes ?? [], drafts);

  const refusedSource =
    current?.state === "refused"
      ? drafts.find((d) => d.source.name === current.refusal.source)
      : null;
  const notes = (
    <>
      {fileProblem}
      <ProposalStatus proposals={proposals} />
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
            ids ? undefined : refusedSource?.from,
          )}
        </ImportNote>
      ) : null}
      {needed ? (
        <ImportNote
          title={
            needed.draft.lost
              ? t("web.import.from.lost", { files: needed.draft.source.name })
              : t("web.import.from.unclear", {
                  file: needed.draft.source.name,
                })
          }
        >
          {words.sourceNeeded(needed)}
        </ImportNote>
      ) : null}
      {current?.state === "lost" ? (
        <ImportNote
          title={t("web.import.from.lost", {
            files: drafts
              .filter((d) => d.from)
              .map((d) => d.source.name)
              .join(", "),
          })}
        >
          {t("web.import.from.lostAnswers")}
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
        ? missingField(drafts)
        : counts
          ? incoming
            ? words.stateReady(singleKind, counts)
            : t("web.import.nothingComesIn")
          : current
            ? t("web.import.nothingSaved")
            : (blocked ?? t("web.import.checking"));
  const sourceLine = (d: Draft, k: ImportKind) => {
    const header = d.table?.header_row ?? 1;
    const read = readAsOf(drafts, d, preview?.read_as);
    const confirmed = d.from?.confirmed;
    const was =
      typeof confirmed?.was === "string" ? confirmed.was : confirmed?.was[k];
    const extra = d.split
      ? []
      : importKinds.filter((other) => !d.matches.some((m) => m.kind === other));
    return (
      <div key={d.source.name} className="import-source">
        <button
          className="ai-text-button"
          type="button"
          data-active-source={d === draft && k === kind ? true : undefined}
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
        {read ? <span>{words.readAs(read, drafts.length > 1)}</span> : null}
        {read && confirmed && was !== undefined ? (
          <span>
            {words.sameIds(
              { column: confirmed.column, was },
              d.table?.headers ?? [],
            )}
          </span>
        ) : null}
        {read && changeOf(d) ? (
          <button
            data-source-action={
              d === draft && k === kind ? "change" : undefined
            }
            type="button"
            className="ai-text-button"
            aria-label={t("web.import.from.change", { file: d.source.name })}
            onClick={() => openSource(d, k, "source", "change")}
          >
            {t("web.import.change")}
          </button>
        ) : null}
        {drafts.length > 1 &&
        (current?.state === "refused" ||
          current?.state === "needed" ||
          current?.state === "file") ? (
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
  const meterAction = preview?.meters?.no_kind ? (
    <button
      type="button"
      className="ai-text-button"
      onClick={() => {
        const d = drafts.find((d) => d.matches.some((m) => m.kind === "meter"));
        if (d) selectSource(d, "meter");
        setPanel("meter_kind");
      }}
    >
      {t("web.import.chooseMeterKind")}
    </button>
  ) : null;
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
  // An old number another file gave comes in only once this one continues that file.
  const unmatched = drafts.find((d) =>
    preview?.outcomes.some(
      (o) =>
        o.reason?.code === "source_unconfirmed" &&
        o.origins?.some((origin) => origin.source === d.source.name),
    ),
  );
  const unmatchedKind = unmatched && changeOf(unmatched)?.kind;
  const originAction =
    unmatched && unmatchedKind ? (
      <button
        type="button"
        className="ai-text-button"
        data-source-action="origin"
        onClick={() => openSource(unmatched, unmatchedKind, "source", "origin")}
      >
        {unmatched.source.name} · {t("web.import.from.fix")}
      </button>
    ) : null;
  const blanksAction =
    panel !== "blanks" &&
    matching.blanks &&
    blankChoices(matching, table).records > 0 ? (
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
  const newPms = groups.find((g) => g.kind === "pm")?.counts?.new ?? 0;
  const whole = (
    <div ref={overview} className="import-whole">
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
        missing={preview?.missing}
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
      <FilesPanel
        found={preview?.attachments}
        outcomes={preview?.outcomes ?? []}
        status={
          <div className="import-files">
            <SupplyStatus supply={supply} state={supplied} online={online} />
            <AddFiles
              supply={supply}
              online={online}
              label={t("web.import.files.add")}
            />
          </div>
        }
        add={
          <AddFiles
            supply={supply}
            online={online}
            label={t("web.import.files.addMissing")}
            small
          />
        }
      />
      <AssetsPanel
        drafts={drafts}
        onTypes={(d) => openAssets(d, "types")}
        onParents={(d) => openAssets(d, "parents")}
        onClearParents={(d) =>
          replace(d, {
            matches: d.matches.map((m) => ({ ...m, parents: undefined })),
          })
        }
      />
      <PmsOff count={newPms} />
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
      <WhatWasSent proposals={proposals} />
      <div className="import-actions">
        {placeAction}
        {stockActions}
        {originAction}
        {meterAction}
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

  // An import sent before keeps what it was sent with.
  const unrecorded = unheard?.key === key ? false : proposals.unrecorded;
  const dialog = asking && preview && mapping && (
    <Modal
      width={520}
      title={words.dialogTitle(singleKind, preview.counts, siteName)}
      intro={t("web.import.dialogIntro", { file: names })}
      busy={sending}
      onClose={closeDialog}
      onSubmit={run}
      body={
        <div className="import-dialog">
          {unrecorded ? (
            <Unrecorded waiting={proposals.state?.is === "waiting"} />
          ) : null}
          {preview.counts.refreshed > 0 ? (
            <p>{words.stateReady(singleKind, preview.counts)}</p>
          ) : null}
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
          {preview.attachments?.matched.length ? (
            <p>{words.filesComeIn(preview.attachments.matched.length)}</p>
          ) : null}
          {preview.attachments?.missing.length ? (
            <p>{words.filesMissing(preview.attachments.missing.length)}</p>
          ) : null}
          {newPms > 0 ? <p>{words.pmsOff(newPms)}</p> : null}
          {preview.counts.error > 0 ? (
            <p>{words.dialogErrors(preview.counts.error)}</p>
          ) : null}
          {preview.counts.no_change > 0 ? (
            <p>{words.dialogHere(preview.counts.no_change)}</p>
          ) : null}
          {preview.counts.skipped > 0 ? (
            <p>{words.dialogEdited(preview.counts.skipped)}</p>
          ) : null}
          {preview.missing.length > 0 ? (
            <p>{words.dialogMissing(preview.missing.length)}</p>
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
              typed={(offer) => naming[offer.sources[0] ?? ""]}
              save={save}
              taken={taken}
              changed={(offer) => changes.find((c) => c.offer === offer)?.text}
              busy={sending}
              onSave={(on) => {
                setSave(on);
                setTaken(null);
              }}
              onName={(offer, change) => {
                const at = offer.sources[0] ?? "";
                if (change.name !== undefined)
                  setNaming({ ...naming, [at]: change.name });
                if (offer.saved && change.update !== undefined)
                  setUpdates({
                    ...updates,
                    [keptAs(offer.saved)]: change.update ? at : null,
                  });
                const { update, name } = toSave(offer);
                if (!update && name === taken) setTaken(null);
              }}
            />
          ) : null}
          {changes.map(({ id, offer, text }) =>
            offer && save ? null : (
              <p key={id} role="alert">
                {text}
              </p>
            ),
          )}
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
            onClick={closeDialog}
          >
            {t("web.import.notYet")}
          </button>
          <Primary
            disabled={refused || saves.some(({ name }) => !name)}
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
                {kind === "part" ? stockActions : null}
                {originAction}
                {kind === "meter" ? meterAction : null}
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
                      missing={0}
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
                          missing={missing.length}
                          filter={filter}
                          onFilter={filterBy}
                          narrow
                        />
                        {filter === "missing" ? (
                          <MissingList kind={kind} missing={missing} />
                        ) : (
                          <RecordList
                            key={filter}
                            kind={kind}
                            filter={filter}
                            outcomes={visible ?? []}
                          />
                        )}
                        {filter === "error" ? download : null}
                      </section>
                    ) : null}
                  </>
                )}
              </>
            )}
            <div className="import-narrow-foot">
              <div ref={onReview?.pillHost} className="import-pill-host" />
              {listed ? mergeAction : null}
              {listed ? peopleDone : null}
              {tab === "whole" ? null : lastAnswer}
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
  const fileColumns = (): GridColumn[] => [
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

  const sheet =
    filter === "missing"
      ? {
          columns: missingColumns(kind, missing, compact),
          lines: missing.length,
        }
      : { columns: fileColumns(), lines: lines.length };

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
                ...(proposalAsks.length > 0 && {
                  group: groupAt({ d, kind, target, values }),
                }),
                name: [
                  ...questionName({ d, kind, target, values }),
                  ...(proposalAsks.length > 0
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
                  missing={0}
                  filter={filter}
                  onFilter={filterPeople}
                  shown=""
                  only={pairsOnly ? showing.length : undefined}
                >
                  {lastAnswer}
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
                  {originAction}
                  {kind === "meter" ? meterAction : null}
                  {blanksAction}
                  {clearAction}
                </div>
                <div ref={work} className="import-sheet">
                  <RecordGrid
                    key={`${filter} ${onlyToDecide}`}
                    label={t(`web.import.kind.${kind}`)}
                    columns={sheet.columns}
                    lines={sheet.lines}
                    empty={t(`web.import.none.${filter}`)}
                    onPins={() => placeQuestion.current?.()}
                  />
                  {question}
                </div>
                <SheetFoot
                  counts={visible ? countImport(visible) : null}
                  missing={missing.length}
                  filter={filter}
                  onFilter={filterBy}
                  shown={
                    key && !current && online
                      ? t("web.import.checking")
                      : words.rowsRead(table.rows.length)
                  }
                >
                  {lastAnswer}
                  {toDecide.length > 0 && filter !== "missing" ? (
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
  return Math.min(280, Math.max(MIN_DATA_COLUMN, longest * 7 + 24));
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
