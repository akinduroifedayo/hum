import {
  type DateOrder,
  dateHints,
  type ImportReviewed,
  type ImportReviewRead,
  type ImportSet,
  type ImportUpload,
  type ImportVerdictWord,
} from "@hum/session";
import {
  type Draft,
  kindTable,
  type Matching,
  requestOf,
  type SourceQuestion,
  valueDecisions,
} from "./import-model.ts";

/** One column of dates, as it stood when Hum asked or was answered. */
interface DateColumn {
  /** Changes with the file, its header row and the rows the column is about. */
  key: string;
  upload: ImportUpload;
  sheet: string | null;
  column: number;
}

/** The column of dates in one sheet, or null when it has none. */
export function dateColumn(draft: Draft): DateColumn | null {
  const { source, upload, table } = draft;
  const column = draft.matches
    .find((m) => m.kind === "asset")
    ?.columns.indexOf("installed_on");
  if (!table || column === undefined || column === -1) return null;
  const rows = kindTable(draft, "asset")?.rows ?? [];
  return {
    key: JSON.stringify([
      source.name,
      table.header_row,
      column,
      rows.map(({ row }) => row),
    ]),
    upload,
    sheet: source.sheet,
    column,
  };
}

const assetsOf = ({ matches }: Draft): Matching | undefined =>
  matches.find((m) => m.kind === "asset");

export interface AskedDates {
  id: string;
  request: ImportSet;
  uploads: readonly ImportUpload[];
  columns: readonly DateColumn[];
}

/**
 * The columns of dates to ask about: some can be read two ways, the rest of
 * the column says which, and nobody has decided. Null until every column has
 * an answer, because the server reads the dates through the whole mapping.
 */
export function datesToAsk(drafts: Draft[], id: string): AskedDates | null {
  const request = requestOf(drafts);
  if (!request) return null;
  const columns = drafts.flatMap((draft) => {
    const at = dateColumn(draft);
    const matching = assetsOf(draft);
    const table = kindTable(draft, "asset");
    return at &&
      matching &&
      table &&
      valueDecisions(matching, table).has(at.column) &&
      dateHints(table, at.column, null).length === 1
      ? [at]
      : [];
  });
  return columns.length
    ? {
        id,
        request,
        uploads: [...new Set(drafts.map((d) => d.upload))],
        columns,
      }
    : null;
}

export const coversDates = (
  asked: Pick<AskedDates, "columns">,
  { columns }: Pick<AskedDates, "columns">,
) => columns.every(({ key }) => asked.columns.some((c) => c.key === key));

/** What the AI said about one column, null when it couldn't tell. */
export interface DateProposal {
  target: string;
  proposed: { order: DateOrder; reason: string } | null;
}

/** One stored answer, by the key of each column. */
export interface ReviewSet {
  id: string;
  columns: readonly DateColumn[];
  dates: ReadonlyMap<string, DateProposal>;
}

export function reviewSet(
  { columns, uploads }: AskedDates,
  id: string,
  { dates }: Pick<ImportReviewRead, "dates">,
): ReviewSet {
  return {
    id,
    columns,
    dates: new Map(
      columns.flatMap(({ key, upload, sheet, column }) => {
        const found = dates.find(
          (d) =>
            uploads[d.file] === upload &&
            d.sheet === sheet &&
            d.column === column,
        );
        if (!found) return [];
        const { target, proposal } = found;
        const order =
          proposal.group === "needs_a_look" ? proposal.values[0] : undefined;
        return [
          [
            key,
            {
              target,
              proposed:
                order && proposal.group === "needs_a_look"
                  ? { order, reason: proposal.reason }
                  : null,
            },
          ],
        ];
      }),
    ),
  };
}

/** What the person did with the proposals they saw, by column. */
export type Verdicts = ReadonlyMap<string, ImportVerdictWord>;

/** What Hum has to say about a column of dates. */
export interface DateAsk {
  key: string;
  state: "proposed" | "cant_place" | "rejected";
  proposed: DateProposal["proposed"];
}

export function dateAsk(
  set: ReviewSet | null,
  draft: Draft,
  column: number,
  verdicts: Verdicts,
): DateAsk | null {
  const at = dateColumn(draft);
  const found = at?.column === column ? set?.dates.get(at.key) : undefined;
  if (!at || !found) return null;
  const { proposed } = found;
  return {
    key: at.key,
    state: !proposed
      ? "cant_place"
      : verdicts.get(at.key) === "reject"
        ? "rejected"
        : "proposed",
    proposed,
  };
}

/** What picking this order makes of the proposal. A rejected one stays rejected. */
export const verdictOn = (
  { state, proposed }: DateAsk,
  order: DateOrder,
): ImportVerdictWord | null =>
  !proposed
    ? null
    : state === "rejected"
      ? "reject"
      : proposed.order === order
        ? "accept"
        : "edit";

const orderIn = (draft: Draft, column: number): DateOrder | null => {
  const rule = assetsOf(draft)?.rules?.find((r) => r.column === column);
  return rule && "order" in rule ? rule.order : null;
};

/** What a preview and an import send, for the columns whose order still stands. */
export function reviewedAs(
  set: ReviewSet | null,
  verdicts: Verdicts,
  drafts: readonly Draft[],
): ImportReviewed | null {
  if (!set) return null;
  const said = drafts.flatMap((draft) => {
    const at = dateColumn(draft);
    const verdict = at && verdicts.get(at.key);
    const target = at && set.dates.get(at.key)?.target;
    return at && verdict && target && orderIn(draft, at.column)
      ? [{ target, verdict }]
      : [];
  });
  return said.length ? { id: set.id, verdicts: said } : null;
}

/** The files with no order for the columns decided from a proposal, so they are asked again. */
export const withoutOrders = (drafts: readonly Draft[], verdicts: Verdicts) =>
  drafts.map((draft) => {
    const at = dateColumn(draft);
    return at && verdicts.has(at.key)
      ? {
          ...draft,
          matches: draft.matches.map((m) =>
            m.kind === "asset"
              ? { ...m, rules: m.rules?.filter((r) => r.column !== at.column) }
              : m,
          ),
        }
      : draft;
  });

/** The column of dates that went to the AI, for each file with one. */
export const sentDates = (set: ReviewSet | null, drafts: readonly Draft[]) =>
  new Map(
    drafts.flatMap((draft) => {
      const at = dateColumn(draft);
      return at && set?.dates.has(at.key) ? [[draft, at.column] as const] : [];
    }),
  );

/** Whether a question is about a column of dates. */
export const asksDates = ({
  d,
  kind,
  target,
  values,
}: SourceQuestion & { d: Draft }) =>
  values !== undefined &&
  typeof target === "number" &&
  d.matches.find((m) => m.kind === kind)?.columns[target] === "installed_on";
