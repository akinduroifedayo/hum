import {
  type AiSettingsView,
  aiFeatureRows,
  aiFeatureSends,
  type ImportField,
  type ImportKind,
  type ImportProposalsRead,
  type ImportProposalsRequest,
  type ImportProposedParents,
  type ImportProposedSheet,
  type ImportProposedSplit,
  type ImportProposedType,
  type ImportSplit,
  type ImportSystemHint,
  type ImportUpload,
  importKinds,
  parentInputs,
} from "@hum/session";
import type { ImportApi } from "./import-api.ts";
import {
  assetMatch,
  assetsOf,
  childCount,
  coveredBy,
  parentGroups,
  parentsHold,
  ruledBy,
  typesLeft,
} from "./import-assets-model.ts";
import {
  type ColumnChoice,
  chooseColumn,
  type Draft,
  kindTable,
  type Matching,
  type SourceQuestion,
  splitMatches,
  startMatching,
  valueDecisions,
} from "./import-model.ts";

/** What the page said it sends, and to whom. */
export interface Disclosure {
  /** Hum's name for the destination and the data, sent with the request. */
  id: string;
  provider: string;
  /** The words AI settings shows for import matching. */
  sends: string;
}

/** Null unless import matching would send something now. */
export function disclosureOf(view: AiSettingsView): Disclosure | null {
  const row = aiFeatureRows(view).find((r) => r.feature === "import_matching");
  if (
    view.status.kind !== "ready" ||
    !view.import_disclosure ||
    !row?.on ||
    !aiFeatureSends(view, "import_matching").length
  )
    return null;
  return {
    id: view.import_disclosure,
    provider: view.status.provider.label,
    sends: row.detail,
  };
}

/** Whether Ask Hum answers about an import here. It follows import matching's disclosure too. */
export const asksAboutImports = (view: AiSettingsView): boolean =>
  disclosureOf(view) !== null &&
  !!aiFeatureRows(view).find((r) => r.feature === "ask_hum")?.on &&
  aiFeatureSends(view, "ask_hum").length > 0;

/** Why nothing is sent although matching is on: its provider can't be used now. */
export function matchingDown(view: AiSettingsView): string | null {
  const row = aiFeatureRows(view).find((r) => r.feature === "import_matching");
  return row?.on && !disclosureOf(view) ? row.detail : null;
}

export const sameDisclosure = (a: Disclosure, b: Disclosure | null) =>
  a.id === b?.id && a.provider === b.provider && a.sends === b.sends;

/** Whether Hum's answer says this request stopped before it was sent to the AI. */
export const stoppedInHum = (
  result: Awaited<ReturnType<ImportApi["propose"]>>,
) =>
  result.ok
    ? STOPPED_IN_HUM.has(result.value.why)
    : ["file", "matches_taken", "bad_request", "id_taken"].includes(
        result.error.error,
      );
// Not `ai_off`: matching can go off after the send too.
const STOPPED_IN_HUM: ReadonlySet<ImportProposalsRead["why"]> = new Set([
  "changed",
  "nothing_to_send",
  "too_large",
  "malformed",
  "unavailable",
]);

/** Every sheet Hum read of each file, those that can't be imported too. */
export type Sheets = ReadonlyMap<ImportUpload, readonly (string | null)[]>;

export interface Asked {
  id: string;
  uploads: readonly ImportUpload[];
  files: ImportProposalsRequest["files"];
}

/**
 * What to ask about. Null until every header row and saved set is settled, and
 * when saved matches already answer every sheet.
 */
export function askOf(
  drafts: readonly Draft[],
  sheets: Sheets,
  id: string,
): Asked | null {
  if (
    drafts.some((d) => !d.table || d.saved === undefined) ||
    drafts.every((d) => d.saved)
  )
    return null;
  const uploads = [...new Set(drafts.map((d) => d.upload))];
  return {
    id,
    uploads,
    files: uploads.map((upload) => ({
      ...upload,
      sources: (sheets.get(upload) ?? []).map((sheet) => {
        const draft = drafts.find(
          (d) => d.upload === upload && d.source.sheet === sheet,
        );
        return draft?.table
          ? {
              sheet,
              header_row: draft.table.header_row,
              ...(draft.saved && { matches: draft.saved.id }),
            }
          : { sheet, header_row: null, skip: "left_out" as const };
      }),
    })),
  };
}

const sourceIn = (asked: Asked, { upload, source }: Draft) =>
  asked.files[asked.uploads.indexOf(upload)]?.sources.find(
    (s) => s.sheet === source.sheet,
  );

/** Whether the server takes this set with an import of these files. */
export const fitsImport = (asked: Asked, drafts: readonly Draft[]) =>
  drafts.every((d) => {
    const source = sourceIn(asked, d);
    return !!source && source.header_row === d.table?.header_row;
  });

/** Whether asking again would add nothing. A file left out or a saved set used since doesn't. */
export const covers = (asked: Asked, drafts: readonly Draft[]) =>
  fitsImport(asked, drafts) &&
  drafts.every((d) => d.saved || !sourceIn(asked, d)?.matches);

export const sameAsk = (a: Asked, b: Asked) =>
  a.uploads.length === b.uploads.length &&
  a.uploads.every((upload, i) => upload === b.uploads[i]) &&
  JSON.stringify(a.files.map((f) => f.sources)) ===
    JSON.stringify(b.files.map((f) => f.sources));

/** One answer with proposals, and the request it answers. */
export interface ProposalSet {
  asked: Asked;
  read: ImportProposalsRead;
}

/** What an import sends, so the audit trail can say what became of each proposal. */
export interface RecordAs {
  proposals: string;
  /** The answer's own id for each file the import sends, in the order `requestOf` does. */
  proposal_files: string[];
}

/** Null when the server wouldn't take the set with these files. */
export function recordOf(
  { asked, read }: ProposalSet,
  drafts: readonly Draft[],
): RecordAs | null {
  if (!fitsImport(asked, drafts)) return null;
  const ids = [...new Set(drafts.map((d) => d.upload))].map(
    (upload) => read.files[asked.uploads.indexOf(upload)]?.id,
  );
  return ids.every((id) => id !== undefined)
    ? { proposals: asked.id, proposal_files: ids }
    : null;
}

function answerFor(set: ProposalSet | null, draft: Draft) {
  const source = set && sourceIn(set.asked, draft);
  if (!source || source.header_row !== draft.table?.header_row) return null;
  return set.read.files[set.asked.uploads.indexOf(draft.upload)] ?? null;
}

export function sheetFor(
  set: ProposalSet | null,
  draft: Draft,
): ImportProposedSheet | null {
  const sheet = answerFor(set, draft)?.sheets.find(
    (s) => s.sheet === draft.source.sheet,
  );
  return sheet?.state === "asked" ? sheet : null;
}

export const systemFor = (
  set: ProposalSet | null,
  draft: Draft,
): ImportSystemHint | null => answerFor(set, draft)?.system ?? null;

/** The proposals a person rejected. A later answer for the same column doesn't bring one back. */
export type Rejected = ReadonlySet<string>;

/** `index` is null for what the whole sheet holds. */
export const rejectionOf = (
  draft: Draft,
  kind: ImportKind | null,
  index: number | null,
) =>
  JSON.stringify([
    draft.source.name,
    draft.table?.header_row,
    draft.split && index !== null ? kind : null,
    index,
  ]);

/** What a sheet holds, while its Admin hasn't said. */
export type HoldsAsk =
  | { about: "kinds"; values: ImportKind[]; reason: string }
  | { about: "split"; split: ImportProposedSplit }
  | { about: "cant_place" };

export function holdsAsk(
  set: ProposalSet | null,
  draft: Draft,
  rejected: Rejected,
): HoldsAsk | null {
  if (!draft.table || draft.matches.length || draft.split) return null;
  const sheet = sheetFor(set, draft);
  if (!sheet || rejected.has(rejectionOf(draft, null, null))) return null;
  if (sheet.split) return { about: "split", split: sheet.split };
  if (!sheet.kinds) return null;
  return sheet.kinds.group === "cant_place"
    ? { about: "cant_place" }
    : {
        about: "kinds",
        values: sheet.kinds.values,
        reason: sheet.kinds.reason,
      };
}

export interface FilledField {
  kind: ImportKind;
  field: ColumnChoice;
}

/** What Hum has to say about a column nobody has decided. */
export type ColumnAsk =
  | { state: "proposed"; fields: FilledField[]; reason: string }
  /** The proposal, with the column that fills its field already. */
  | { state: "taken"; fields: FilledField[]; reason: string; by: number }
  | { state: "cant_place" | "rejected" | "procedure" | "unreadable" };

export type ProposalGroup = "needs_a_look" | "cant_place" | "by_hand";
/** As the list of what is left shows them. Without the AI it has none. */
export const proposalGroups = [
  undefined,
  "needs_a_look",
  "cant_place",
  "by_hand",
] as const;

/** The review's two groups. Hum never says it is sure, and a column it kept from the AI has none. */
export const groupOf = ({ state }: ColumnAsk): ProposalGroup =>
  state === "proposed" || state === "taken"
    ? "needs_a_look"
    : state === "cant_place"
      ? "cant_place"
      : "by_hand";

const openIn = (draft: Draft, kind: ImportKind, index: number) =>
  draft.matches.filter(
    (m) => (!draft.split || m.kind === kind) && m.columns[index] === "",
  );

/** Null for a decided column, and for one Hum has nothing to say about. */
export function columnAsk(
  set: ProposalSet | null,
  draft: Draft,
  kind: ImportKind,
  index: number,
  rejected: Rejected,
): ColumnAsk | null {
  const open = openIn(draft, kind, index);
  if (!open.length || draft.split?.column === index) return null;
  const column = sheetFor(set, draft)?.columns.find((c) => c.index === index);
  if (column?.manual) return { state: column.manual };
  if (!column?.proposal) return null;
  if (rejected.has(rejectionOf(draft, kind, index)))
    return { state: "rejected" };
  if (column.proposal.group === "cant_place") return { state: "cant_place" };
  const { values, reason } = column.proposal;
  const fields = open.flatMap((m) =>
    values
      .filter((word) => word.startsWith(`${m.kind}.`))
      .map((word) => ({
        kind: m.kind,
        field: word.slice(m.kind.length + 1) as ImportField,
      })),
  );
  // Its fields belong to a kind this sheet isn't read as.
  if (!fields.length) return { state: "cant_place" };
  const by = open.flatMap((m) =>
    fields.flatMap(({ kind, field }) => {
      const at = kind === m.kind ? m.columns.indexOf(field as ImportField) : -1;
      return at === -1 ? [] : [at];
    }),
  )[0];
  return by === undefined
    ? { state: "proposed", fields, reason }
    : { state: "taken", fields, reason, by };
}

/** What one sheet's proposal is about, besides its columns' fields. */
export type RejectedAbout =
  | { values: number; field: string }
  | { word: string }
  | "parents";

export const rejectionFor = (draft: Draft, about: RejectedAbout) =>
  JSON.stringify([draft.source.name, draft.table?.header_row, about]);

/** What the AI says a column's words mean, for the field the person gave it. */
export interface ValueAsk {
  field: string;
  /** Hum's value for each cell that has one. */
  to: ReadonlyMap<string, string>;
  reasons: string[];
}

/** Null once the person answered for the column's values, or rejected these. */
export function valueAsk(
  set: ProposalSet | null,
  draft: Draft,
  kind: ImportKind,
  index: number,
  rejected: Rejected,
): ValueAsk | null {
  const matching = draft.matches.find((m) => m.kind === kind);
  const choice = matching?.columns[index];
  const table = kindTable(draft, kind);
  const said = sheetFor(set, draft)?.columns.find((c) => c.index === index);
  if (!choice || !table || !said?.values.length) return null;
  const field = `${kind}.${choice}`;
  if (
    matching?.rules?.some((rule) => rule.column === index) ||
    rejected.has(rejectionFor(draft, { values: index, field }))
  )
    return null;
  const held = new Set(
    table.rows.map(({ cells }) => (cells[index] ?? "").trim()),
  );
  const about = said.values.filter(
    (v) => v.field === field && v.from.some((cell) => held.has(cell)),
  );
  if (!about.length) return null;
  return {
    field,
    to: new Map(
      about.flatMap(({ from, to }) =>
        from.flatMap((cell) => (held.has(cell) ? [[cell, to] as const] : [])),
      ),
    ),
    reasons: [...new Set(about.map(({ reason }) => reason))],
  };
}

/** Whether one of these columns holds an instruction, so nothing proposed may use it. */
const holds = (
  set: ProposalSet | null,
  draft: Draft,
  columns: readonly number[],
) =>
  sheetFor(set, draft)?.columns.some(
    ({ index, held, manual }) =>
      (held || manual === "procedure") && columns.includes(index),
  ) ?? false;

/** The type rules nobody has answered that some asset of this file fits. */
export function typeAsks(
  set: ProposalSet | null,
  draft: Draft,
  rejected: Rejected,
): ImportProposedType[] {
  const matching = assetMatch(draft);
  const sheet = sheetFor(set, draft);
  if (
    !set ||
    !matching ||
    !sheet ||
    holds(set, draft, [matching.columns.indexOf("name")])
  )
    return [];
  const assets = assetsOf(draft);
  return set.read.types.filter(
    (type) =>
      type.sheets.includes(sheet.id) &&
      !ruledBy(matching.types, type) &&
      !rejected.has(rejectionFor(draft, { word: type.contains })) &&
      coveredBy(assets, type.contains).length > 0,
  );
}

/** The hierarchy the assets' names or numbers show, until the person answers. */
export function parentsAsk(
  set: ProposalSet | null,
  draft: Draft,
  rejected: Rejected,
): ImportProposedParents | null {
  const matching = assetMatch(draft);
  const said = sheetFor(set, draft)?.parents;
  if (
    !matching ||
    !said ||
    matching.parents ||
    holds(set, draft, [said.column, ...parentInputs(matching)]) ||
    rejected.has(rejectionFor(draft, "parents")) ||
    !parentsHold({ ...matching, parents: { column: said.column } })
  )
    return null;
  return childCount(parentGroups(draft, { column: said.column })) ? said : null;
}

export const typeTarget = (word: string) => `type:${word}` as const;

/** A mapped column can open its value proposal while other fields are undecided. */
export function valueQuestions(
  set: ProposalSet | null,
  draft: Draft,
  rejected: Rejected,
): SourceQuestion[] {
  return draft.matches.flatMap((m): SourceQuestion[] => {
    const table = kindTable(draft, m.kind);
    const asked = table ? valueDecisions(m, table) : new Map();
    return m.columns.flatMap((_, target) => {
      const ask = valueAsk(set, draft, m.kind, target, rejected);
      // A field that takes only Hum's words asks about its values already.
      return ask && !asked.has(target)
        ? [{ kind: m.kind, target, values: ask.to.size }]
        : [];
    });
  });
}

/** Once all columns have fields, include asset types and hierarchy too. */
export function furtherQuestions(
  set: ProposalSet | null,
  draft: Draft,
  rejected: Rejected,
): SourceQuestion[] {
  const values = valueQuestions(set, draft, rejected);
  if (!assetMatch(draft)) return values;
  const kind = "asset" as const;
  const { unclear } = typesLeft(assetsOf(draft), assetMatch(draft)?.types);
  return [
    ...values,
    ...typeAsks(set, draft, rejected).map(({ contains }) => ({
      kind,
      target: typeTarget(contains),
    })),
    ...(unclear.length ? [{ kind, target: "type_clash" as const }] : []),
    ...(parentsAsk(set, draft, rejected)
      ? [{ kind, target: "parents" as const }]
      : []),
  ];
}

/** How many proposals nobody has answered, by sheet, by column and besides. */
export function openProposals(
  set: ProposalSet | null,
  drafts: readonly Draft[],
  rejected: Rejected,
) {
  let sheets = 0;
  let columns = 0;
  let further = 0;
  for (const draft of drafts) {
    const holds = holdsAsk(set, draft, rejected);
    if (holds && holds.about !== "cant_place") sheets++;
    for (const { index } of sheetFor(set, draft)?.columns ?? []) {
      const kinds = draft.split ? draft.matches : draft.matches.slice(0, 1);
      for (const { kind } of kinds) {
        const ask = columnAsk(set, draft, kind, index, rejected);
        if (ask && groupOf(ask) === "needs_a_look") columns++;
        if (valueAsk(set, draft, kind, index, rejected)) further++;
      }
    }
    further += typeAsks(set, draft, rejected).length;
    if (parentsAsk(set, draft, rejected)) further++;
  }
  return { sheets, columns, further };
}

/** Fills one column, for the kinds that still ask about it. The rest leave it out. */
export const fillColumn = (
  draft: Draft,
  kind: ImportKind,
  index: number,
  fields: readonly FilledField[],
): Matching[] => {
  const open = openIn(draft, kind, index);
  return draft.matches.map((m) =>
    open.includes(m)
      ? chooseColumn(
          m,
          index,
          fields.find((f) => f.kind === m.kind)?.field ?? "left_out",
        )
      : m,
  );
};

/** Reads a sheet as these kinds, with every column still to decide. */
export function readAs(
  draft: Draft,
  kinds: readonly ImportKind[],
): Partial<Draft> {
  const { table } = draft;
  const held = importKinds.filter((k) => kinds.includes(k));
  return table
    ? { columnTab: held[0], matches: held.map((k) => startMatching(table, k)) }
    : {};
}

export function readSplit(draft: Draft, split: ImportSplit): Partial<Draft> {
  if (!draft.table) return {};
  const matches = splitMatches(draft.table, split);
  return { split, matches, columnTab: matches[0]?.kind };
}

/** The proposed split with the person's answer for the rows without a value. */
export const splitWith = (
  { column, choices, blank }: ImportProposedSplit,
  rest: ImportSplit["choices"][number]["kind"] | null,
): ImportSplit | null =>
  blank && !rest
    ? null
    : {
        column,
        choices: [...choices, ...(rest ? [{ value: "", kind: rest }] : [])],
      };

/** The question after the one just answered, or the first one left. */
export function questionAfter<T extends SourceQuestion & { d: Draft }>(
  questions: readonly T[],
  { source, kind, index }: { source: string; kind: ImportKind; index: number },
): T | undefined {
  const here = questions.findIndex(
    ({ d, kind: k, target }) =>
      d.source.name === source &&
      k === kind &&
      typeof target === "number" &&
      target > index,
  );
  return questions[here === -1 ? 0 : here];
}

/**
 * Follow the answer's upload order, even for sheets since left out. A
 * cant_place proposal counts. A null proposal has no such evidence.
 */
export function sentHeadings(set: ProposalSet | null) {
  if (!set) return [];
  return set.read.files.flatMap((answer, index) => {
    const name = set.asked.files[index]?.file_name;
    if (!name) return [];
    return answer.sheets.flatMap(({ id, sheet, columns }) => {
      const headings = columns
        .filter((c) => c.proposal && !c.localOnly)
        .map((c) => c.heading);
      const file = sheet === null ? name : `${name} › ${sheet}`;
      return headings.length ? [{ id, file, headings }] : [];
    });
  });
}
