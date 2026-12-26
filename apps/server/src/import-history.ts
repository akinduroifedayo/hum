import type { ActorTx } from "@hum/db";
import {
  type ImportBatchName,
  type ImportEdit,
  type ImportField,
  type ImportKind,
  type ImportRefusal,
  importDependencies,
  importKinds,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  type FileSource,
  listOf,
  type PlanSource,
  type SiteRecord,
} from "./import-plan.ts";

type Db = Pool | PoolClient;

/** One file an earlier import read records of a kind from. */
interface Loaded {
  id: string;
  number: number;
  /** Null for the only file of an import that kept no list of them. */
  name: string | null;
  /**
   * The first import of the file's own source, null when this one is. Not
   * there in an import from before Hum kept it for each file.
   */
  first_import?: string | null;
  /**
   * The file of that first import its old numbers are with. Null where Hum
   * kept none: all its files are then one list.
   */
  first_file: string | null;
  /**
   * The kinds its links named by old number. Not there where Hum didn't keep
   * it.
   */
  links_by_number: ImportKind[] | null;
  /** Whether it made or refreshed any that are still in Hum. */
  holds: boolean;
  /** Whether any of its rows is a record in Hum, changed by it or not: its columns are then its source's. */
  found: boolean;
  /** Null for an import from before sources were kept: its columns say whose it is. */
  continues: string[] | null;
  headers: string[];
  columns: (ImportField | null)[];
  identify: number | null;
}

/** An earlier file, with the first import of the source it is from. */
type Read = Loaded & { source: string };
type History = ReadonlyMap<ImportKind, readonly Read[]>;

/** What the Admin said a file continues, and what has to bear it out. */
interface ImportAnswer {
  /** The number of the import they named. */
  batch: number;
  /**
   * What its source called the identifying column, when no file of that source
   * had the heading this one gives it.
   */
  unproven: string | null;
  /**
   * The files that can show it holds the list's numbers. An export can be
   * capped, so one page of it may hold only new records (rule 10). Under a new
   * heading, only files with the same identifying column can.
   */
  files: ReadonlySet<string>;
}

export type SourcedFile = PlanSource & {
  from: FileSource;
  answer: ImportAnswer | null;
};

type Layout = Pick<Loaded, "headers" | "columns" | "identify">;
const layoutOf = ({ table, mapping }: PlanSource): Layout => ({
  headers: table.headers,
  columns: mapping.columns,
  identify: mapping.identify,
});
const sameHeaders = (a: Layout, b: Layout) =>
  JSON.stringify(a.headers) === JSON.stringify(b.headers);

/**
 * Whether two files read as exports of one source: the same columns, or the
 * same identifying column with every field both give under the same heading.
 * An export with fewer columns is still that export.
 */
function sameSource(a: Layout, b: Layout): boolean {
  if (a.identify === null || b.identify === null) return false;
  if (sameHeaders(a, b)) return a.identify === b.identify;
  const id = a.headers[a.identify];
  if (!id || id !== b.headers[b.identify]) return false;
  return a.columns.every((field, i) => {
    const at = field ? b.columns.indexOf(field) : -1;
    return at < 0 || a.headers[i] === b.headers[at];
  });
}

const WRITTEN = ["new", "refreshed"];

const idHeading = ({ headers, identify }: Layout): string =>
  (identify === null ? undefined : headers[identify]) ?? "";
/** Whether two files call their identifying column the same. A blank or repeated heading names no column. */
function sameIdColumn(a: Layout, b: Layout): boolean {
  if (sameHeaders(a, b)) return a.identify === b.identify;
  const id = idHeading(a);
  return (
    id !== "" &&
    id === idHeading(b) &&
    [a, b].every(
      ({ headers }) => headers.indexOf(id) === headers.lastIndexOf(id),
    )
  );
}

/** One undone with nothing kept left nothing to match, so its file can come in again with other columns (rule 27). */
async function loadedAt(
  db: Db,
  siteId: string,
  kind: ImportKind,
): Promise<Loaded[]> {
  const hasRow = (results: "$3" | "$4") => `EXISTS (
         SELECT 1 FROM import_batch_row r
         WHERE r.batch_id = b.id AND r.result = ANY (${results}::text[])
           AND coalesce(r.kind, b.kind) = $2
           AND (b.sources IS NULL OR r.origins @> jsonb_build_array(
             jsonb_build_object('source', s ->> 'name')))
           AND (b.undone_at IS NULL OR EXISTS (
             SELECT 1 FROM import_batch_kept k
             WHERE k.batch_id = b.id AND k.record_id = r.record_id)))`;
  const { rows } = await db.query<
    Loaded & { first: { id: string | null } | null }
  >(
    `SELECT b.id, b.number, s ->> 'name' AS name, b.continues -> $2::text AS continues,
       CASE WHEN s ? 'first_import' THEN jsonb_build_object('id', s -> 'first_import') END AS first,
       s ->> 'first_file' AS first_file, s -> 'links_by_number' AS links_by_number,
       coalesce(s -> 'headers', b.headers) AS headers,
       coalesce(s -> 'mapping' -> 'columns', b.columns) AS columns,
       CASE WHEN b.sources IS NULL THEN b.identify
         ELSE (s -> 'mapping' ->> 'identify')::int END AS identify,
       ${hasRow("$3")} AS holds,
       ${hasRow("$4")} AS found
     FROM import_batch b
     LEFT JOIN LATERAL jsonb_array_elements(b.sources) s ON true
     WHERE b.site_id = $1 AND coalesce(s -> 'mapping' ->> 'kind', b.kind) = $2
     ORDER BY b.number`,
    [siteId, kind, WRITTEN, [...WRITTEN, "no_change", "skipped"]],
  );
  return rows.map(({ first, ...row }) => ({ ...row, first_import: first?.id }));
}

/**
 * The source of each earlier file. An import with nothing in Hum says nothing
 * of its own: it only names the source it continued.
 */
function sourcesOf(loaded: readonly Loaded[]): Read[] {
  const sources = new Map<Loaded, string>();
  const sourceAt = (id: string) => {
    const at = loaded.find((l) => l.id === id && sources.has(l));
    return at && sources.get(at);
  };
  const join = (from: ReadonlySet<string>, source: string) => {
    for (const [l, was] of sources) if (from.has(was)) sources.set(l, source);
  };
  /**
   * An import from before `continues` still ties the others with its columns
   * once it has nothing left in Hum, when a later one names it as their first.
   */
  const joinAt = (first: string) => {
    const at = loaded.filter((l) => l.id === first && l.continues === null);
    const tied = new Set(
      [...sources].flatMap(([l, source]) =>
        l.continues === null && l.holds && at.some((f) => sameSource(f, l))
          ? source
          : [],
      ),
    );
    if (tied.size === 0) return;
    for (const l of at) sources.set(l, first);
    join(tied, first);
  };
  for (const id of new Set(loaded.map((l) => l.id))) {
    const own = loaded.filter((l) => l.id === id);
    const holding = own.filter((l) => l.holds);
    if (own.some((l) => l.first_import !== undefined)) {
      const firstOf = (l: Loaded) => l.first_import ?? id;
      for (const l of own) {
        const first = firstOf(l);
        if (sourceAt(first) === undefined) joinAt(first);
        const source =
          sourceAt(first) ??
          (holding.some((h) => firstOf(h) === first) ? first : undefined);
        if (source === undefined) continue;
        sources.set(l, source);
        // The first import still names its source with nothing left in Hum.
        for (const f of loaded)
          if (f.id === first && !sources.has(f)) sources.set(f, source);
      }
      continue;
    }
    // From before Hum kept each file's source: the files of one import are
    // one source, and join the ones they continue.
    const [{ continues } = { continues: null }] = own;
    const from = new Set(
      continues
        ? continues.flatMap((c) => sourceAt(c) ?? [])
        : loaded.flatMap((l) =>
            l.holds && holding.some((h) => sameSource(h, l))
              ? (sources.get(l) ?? [])
              : [],
          ),
    );
    const [source = holding.length > 0 ? id : undefined] = from;
    if (source === undefined) continue;
    for (const l of own) sources.set(l, source);
    if (holding.length > 0) join(from, source);
  }
  return loaded.flatMap((l) => {
    const source = sources.get(l);
    return source === undefined ? [] : [{ ...l, source }];
  });
}

const listsIn = (reads: readonly Read[], batch: string) =>
  new Set(reads.flatMap((l) => (l.id === batch ? listOf(l) : [])));

/**
 * For each list, an import that names it and no other one: the newest of
 * `reads` first. Lists that only ever came in together have the first import
 * of both, which names the one whose columns a file has.
 */
function namesFor(
  lists: Iterable<string>,
  reads: readonly Read[],
  all: readonly Read[],
): ImportBatchName[] {
  const names = new Map<string, ImportBatchName>();
  for (const list of lists) {
    const its = (l: Read) => listOf(l) === list;
    const alone = (l: Read) => its(l) && listsIn(all, l.id).size === 1;
    const at =
      reads.findLast(alone) ??
      all.findLast((l) => l.found && alone(l)) ??
      all.find(alone) ??
      all.find(its);
    if (at) names.set(at.id, { id: at.id, number: at.number });
  }
  return [...names.values()];
}

/**
 * The files of one first import whose old numbers go together: those whose
 * columns tie, in as many steps as it takes. Each list goes by its first
 * file's name, so their order never matters.
 */
function listsOf(files: readonly PlanSource[]): Map<PlanSource, string> {
  let lists: PlanSource[][] = [];
  for (const file of files) {
    const tied = lists.filter((list) =>
      list.some((f) => sameSource(layoutOf(f), layoutOf(file))),
    );
    lists = [
      ...lists.filter((list) => !tied.includes(list)),
      [...tied.flat(), file],
    ];
  }
  return new Map(
    lists.flatMap((list) => {
      const [first = ""] = list.map((f) => f.name).sort();
      return list.map((file) => [file, first] as const);
    }),
  );
}

/**
 * The sources whose records of another kind a file's links mean, where
 * something proves it: its own sheet holds that kind, both kinds of the source
 * started in one import, one of its sheets held both before, or an import
 * brought both in while the site had one source of the other kind, and it named
 * those by old number. Being sent beside a file proves nothing, or X's places
 * would become Y's.
 */
function linkedSources(
  file: PlanSource,
  source: string,
  kind: ImportKind,
  own: readonly Read[],
  linked: readonly Read[],
  here: readonly { name: string; source: string }[],
): ReadonlySet<string> | undefined {
  const sheet = here.find(({ name }) => name === file.name);
  if (sheet) return new Set([sheet.source]);
  if ([...linked, ...here].some((l) => l.source === source))
    return new Set([source]);
  const its = own.filter((l) => l.source === source);
  const sheets = linked.filter((l) =>
    its.some((i) => i.id === l.id && i.name === l.name),
  );
  if (sheets.length > 0) return new Set(sheets.map((l) => l.source));
  for (const { id, number, links_by_number } of its) {
    if (links_by_number && !links_by_number.includes(kind)) continue;
    const then = linked.filter((l) => l.number <= number);
    const sources = new Set(then.map((l) => l.source));
    if (sources.size === 1 && then.some((l) => l.id === id)) return sources;
  }
}

/**
 * Why a file can't continue the source it is said to, by its identifying
 * column (rule 14). Only what the headings prove: a new heading can be the
 * same column renamed.
 */
function otherIdColumn(
  layout: Layout,
  source: readonly Loaded[],
): ImportRefusal | null {
  if (source.some((l) => sameIdColumn(l, layout))) return null;
  const chosen = idHeading(layout);
  for (const l of source.toReversed()) {
    const heading = idHeading(l);
    if (l.identify === null) continue;
    const error = "identified_by_other_column";
    if (sameHeaders(l, layout))
      return { error, batch: l.number, column: l.identify };
    if (chosen === heading) continue;
    if (heading && layout.headers.includes(heading))
      return {
        error,
        batch: l.number,
        column: layout.headers.indexOf(heading),
      };
    if (chosen && l.headers.includes(chosen))
      return { error, batch: l.number, column: null, heading };
  }
  const last = source.findLast((l) => l.identify === null);
  return last && source.every((l) => l.identify === null)
    ? { error: "imported_without_ids", batch: last.number }
    : null;
}

/**
 * Which source and list each file is from: as the Admin said, or by its
 * columns. A file that neither ties to one list is refused, never taken for a
 * new one.
 */
export async function sourcesFor(
  db: Db,
  siteId: string,
  files: readonly PlanSource[],
): Promise<
  | { files: SourcedFile[]; history: History }
  | ImportRefusal
  | { error: "bad_request" }
> {
  const kinds = new Set(files.map((f) => f.mapping.kind));
  const history = new Map<ImportKind, readonly Read[]>();
  for (const kind of importKinds)
    if (
      [...kinds].some(
        (k) => k === kind || importDependencies[k].some((d) => d === kind),
      )
    )
      history.set(kind, sourcesOf(await loadedAt(db, siteId, kind)));
  const readsOf = (kind: ImportKind) => history.get(kind) ?? [];
  if (
    files.some(
      ({ continues }) =>
        continues &&
        !files.some(
          (f) =>
            f.continues === continues &&
            listsIn(readsOf(f.mapping.kind), continues).size > 0,
        ),
    )
  )
    return { error: "bad_request" };

  const found = new Map<PlanSource, Pick<SourcedFile, "answer" | "from">>();
  for (const kind of importKinds) {
    if (!kinds.has(kind)) continue;
    const reads = readsOf(kind);
    // By name, so the first refusal is the same whatever order they came in.
    const group = files
      .filter((f) => f.mapping.kind === kind)
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    /**
     * The lists the file can be from as the Admin said. An import of several
     * names the one whose columns the file has. One that brought in none of
     * this kind is no answer for it.
     */
    const answerOf = (file: PlanSource) => {
      if (!file.continues) return file.continues === null ? null : undefined;
      const named = listsIn(reads, file.continues);
      if (named.size < 2) return named.size > 0 ? named : undefined;
      const fits = new Set(
        reads.flatMap((l) =>
          l.id === file.continues && sameSource(l, layoutOf(file))
            ? listOf(l)
            : [],
        ),
      );
      return fits.size === 1 ? fits : named;
    };
    const own = group.some((f) => answerOf(f) === null);
    if (own && group.some(answerOf)) return { error: "bad_request" };
    const known = reads.filter((l) => l.found);
    for (const file of group) {
      const where = file.name ? { source: file.name, kind } : {};
      const layout = layoutOf(file);
      const answer = answerOf(file);
      if (layout.identify === null && (known.length > 0 || group.length > 1))
        return { error: "needs_identifying_column", ...where };
      const said = answer !== undefined;
      if (answer === null || known.length === 0) {
        found.set(file, {
          from: { source: "", first_file: null, said, links: new Map() },
          answer: null,
        });
        continue;
      }
      const fits = known.filter((l) => sameSource(l, layout));
      const other = known.findLast((l) => sameHeaders(l, layout));
      if (!answer && fits.length === 0 && other)
        return {
          ...(other.identify === null
            ? { error: "imported_without_ids", batch: other.number }
            : {
                error: "identified_by_other_column",
                batch: other.number,
                column: other.identify,
              }),
          ...where,
        };
      const from =
        answer ??
        new Set((fits.length > 0 ? fits : known).map((l) => listOf(l)));
      const [list] = from;
      const read = reads.find((l) => listOf(l) === list);
      if (!read || from.size > 1 || (!answer && (fits.length === 0 || own)))
        return {
          error: "source_unclear",
          batches: namesFor(from, answer ? known : fits, reads),
          ...where,
        };
      const { source, first_file } = read;
      const its = known.filter((l) => listOf(l) === list);
      const refusal = answer && otherIdColumn(layout, its);
      if (refusal) return { ...refusal, ...where };
      found.set(file, {
        from: { source, first_file, said, links: new Map() },
        answer: answer
          ? {
              batch: reads.find((l) => l.id === file.continues)?.number ?? 0,
              unproven: its.some((l) => sameIdColumn(l, layout))
                ? null
                : idHeading(its.at(-1) ?? layout),
              files: new Set(),
            }
          : null,
      });
    }
    const starting = listsOf(
      group.filter((f) => found.get(f)?.from.source === ""),
    );
    for (const [file, first_file] of starting) {
      const at = found.get(file);
      if (at) at.from = { ...at.from, first_file };
    }
  }
  const sourced = files.flatMap((file) => {
    const at = found.get(file);
    return at ? [{ ...file, ...at }] : [];
  });
  const sourcedOf = (kind: ImportKind) =>
    sourced.flatMap((f) =>
      f.mapping.kind === kind
        ? [
            {
              name: f.name,
              source: f.from.source,
              list: listOf(f.from),
              layout: layoutOf(f),
            },
          ]
        : [],
    );
  return {
    history,
    files: sourced.map((file) => {
      const { from, answer, mapping } = file;
      const links = new Map<ImportKind, ReadonlySet<string>>();
      for (const kind of importDependencies[mapping.kind]) {
        const sources = linkedSources(
          file,
          from.source,
          kind,
          readsOf(mapping.kind),
          readsOf(kind),
          sourcedOf(kind),
        );
        if (sources) links.set(kind, sources);
      }
      const files = sourcedOf(mapping.kind).flatMap((f) =>
        f.list === listOf(from) &&
        (answer?.unproven === null || sameIdColumn(f.layout, layoutOf(file)))
          ? [f.name]
          : [],
      );
      return {
        ...file,
        from: { ...from, links },
        answer: answer && { ...answer, files: new Set(files) },
      };
    }),
  };
}

/**
 * The old number each record at a site came in under, and the source and lists
 * that gave it: several when files with other columns said the same of it.
 */
export async function numbersAt(
  db: Db,
  siteId: string,
  history: History,
): Promise<
  (id: string) => Pick<SiteRecord, "source_ids" | "source" | "lists" | "batch">
> {
  const { rows } = await db.query<{
    record_id: string;
    kind: ImportKind;
    origins: { source: string }[] | null;
    source_id: string;
    batch: ImportBatchName;
  }>(
    `SELECT r.record_id, coalesce(r.kind, b.kind) AS kind, r.source_id, r.origins,
       jsonb_build_object('id', b.id, 'number', b.number) AS batch
     FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id
     WHERE b.site_id = $1 AND r.result = 'new' AND r.source_id IS NOT NULL`,
    [siteId],
  );
  const keyOf = (kind: ImportKind, batch: string, file: string | null) =>
    JSON.stringify([kind, batch, file]);
  const files = new Map(
    [...history].flatMap(([kind, reads]) =>
      reads.map((l) => [keyOf(kind, l.id, l.name), l] as const),
    ),
  );
  const numbers = new Map(
    rows.map(({ record_id, kind, origins, source_id, batch }) => {
      // The only file of an import that kept no list of them has no name.
      const its = [null, ...(origins ?? []).map((o) => o.source)].flatMap(
        (file) => files.get(keyOf(kind, batch.id, file)) ?? [],
      );
      const source = its[0]?.source ?? batch.id;
      const lists = new Set(its.map((l) => listOf(l)));
      return [
        record_id,
        {
          source_ids: [source_id],
          source,
          lists: lists.size > 0 ? lists : new Set([listOf({ source })]),
          batch,
        },
      ];
    }),
  );
  return (id) => numbers.get(id) ?? { source_ids: [] };
}

/**
 * The last edit to each record's own details since an import last wrote it,
 * even one put back since (rule 15). Comments and work around a record write
 * other tables, so they never count.
 */
export async function editsSince(
  db: Db,
  kind: ImportKind,
  ids: readonly string[],
): Promise<Map<string, ImportEdit>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<
    Omit<ImportEdit, "at"> & { id: string; at: Date }
  >(
    `SELECT t.id, e.created_at AS at, coalesce(e.source_name, e.actor_name) AS name,
       CASE WHEN EXISTS (
         SELECT 1 FROM agent_proposal p, jsonb_each_text(p.saved_versions) v
         WHERE p.${kind}_id = t.id AND p.status = 'confirmed'
           AND v.value = e.after_value ->> 'version')
       THEN 'proposal' ELSE coalesce(e.source, 'person') END AS by
     FROM unnest($1::uuid[]) AS t (id)
     CROSS JOIN LATERAL (
       SELECT max(i.id) AS id FROM audit_entry i
       WHERE i.table_name = $2 AND i.record_id = t.id AND i.source = 'import'
         -- Hiding a record on undo writes none of its details.
         AND (i.before_value IS NULL OR i.before_value -> 'undone_at' <> 'null'
           OR i.after_value -> 'undone_at' = 'null')
         -- A refresh and its undo leave the record, and its last edit, as before.
         AND NOT EXISTS (
           SELECT 1 FROM import_batch_refresh f JOIN import_batch b ON b.id = f.batch_id
           WHERE f.batch_id = i.source_id AND f.record_id = i.record_id
             AND b.undone_at IS NOT NULL)
     ) written
     CROSS JOIN LATERAL (
       SELECT * FROM audit_entry e
       WHERE e.table_name = $2 AND e.record_id = t.id
         AND e.id > coalesce(written.id, 0) AND e.source IS DISTINCT FROM 'import'
         AND EXISTS (
           SELECT 1 FROM jsonb_each(e.after_value) n
           WHERE n.key <> ALL (hum_system_columns() || 'undone_at'::text)
             AND n.value IS DISTINCT FROM e.before_value -> n.key)
       ORDER BY e.id DESC LIMIT 1
     ) e`,
    [ids, kind],
  );
  return new Map(
    rows.map(({ id, by, name, at }) => [
      id,
      { by, name, at: at.toISOString() },
    ]),
  );
}

/**
 * Holds every record of these kinds that an import made at the site, and
 * their trees, until the import ends. An edit already under way finishes
 * first, and the plan read after this sees it; a later one waits, then lands
 * on the refreshed record. Locks are taken in the order an undo takes them.
 */
export async function lockImported(
  tx: ActorTx,
  siteId: string,
  kinds: ReadonlySet<ImportKind>,
): Promise<void> {
  const tree = (kind: ImportKind) =>
    tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2::text, 0))",
      [kind, siteId],
    );
  const rows = (kind: ImportKind) =>
    tx.client.query(
      `SELECT 1 FROM ${kind} WHERE id IN (
         SELECT r.record_id FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id
         WHERE b.site_id = $1 AND r.result = 'new' AND coalesce(r.kind, b.kind) = $2)
       ORDER BY id FOR NO KEY UPDATE`,
      [siteId, kind],
    );
  if (kinds.has("asset")) {
    await tree("asset");
    await rows("asset");
  }
  if (kinds.has("location")) {
    await rows("location");
    await tree("location");
  }
}
