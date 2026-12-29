import type { ActorTx } from "@hum/db";
import {
  type ImportBatchName,
  type ImportEdit,
  type ImportField,
  type ImportKind,
  type ImportReadAs,
  type ImportRefusal,
  type ImportSourceOption,
  type ImportSourceQuestion,
  type ImportSourcesNeeded,
  importDependencies,
  importKinds,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  type FileSource,
  listOf,
  type PlanSource,
  type SiteRecord,
  systemOf,
} from "./import-plan.ts";

type Db = Pool | PoolClient;

/** One file an earlier import read records of a kind from. */
interface Loaded {
  id: string;
  number: number;
  kind: ImportKind;
  /** Null for the only file of an import that kept no list of them. */
  name: string | null;
  /** What it goes by. */
  file: string;
  /**
   * The first import of the file's own source, null when this one is. Not
   * there in an import from before Hum kept it for each file.
   */
  first_import?: string | null;
  /** The file that heads its system there. Not there in an import from before Hum asked. */
  first_system?: string | null;
  /** The file its old numbers are with. Null where Hum kept none. */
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

/** An earlier file, with the first import of the system it is from. */
type Read = Loaded & { source: string };
type System = Pick<FileSource, "source" | "first_system">;

/** What bears out what the Admin said a file continues, where that has its kind. */
interface ImportAnswer {
  /** The number of the import they named. */
  batch: number;
  /** Whether its columns are those of a file it continues. */
  fits: boolean;
  /**
   * What its source called the identifying column, when no file of that source
   * had the heading this one gives it.
   */
  unproven: string | null;
  previous: { import: ImportBatchName; file: string };
  previousColumn: number | null;
  renamed: boolean;
  listFiles: ReadonlySet<string>;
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

/**
 * Every file the site's imports read, up to a batch if given, as it was then.
 * One undone with nothing kept left nothing to match, so its file can come in
 * again with other columns (rule 27).
 */
async function loadedAt(
  db: Db,
  siteId: string,
  before?: { number: number; created_at: Date },
): Promise<Loaded[]> {
  const { rows } = await db.query<
    Omit<Loaded, "holds" | "found"> & {
      first: Pick<Loaded, "first_import" | "first_system">;
      has:
        | { kind: ImportKind; files: string[] | null; holds: boolean }[]
        | null;
    }
  >(
    // One pass over the rows: a check for each file costs so much on paper that
    // PostgreSQL compiles the query first, which takes far longer than running it.
    `WITH has AS (
       SELECT r.batch_id, coalesce(r.kind, b.kind) AS kind,
         jsonb_path_query_array(r.origins, '$[*].source') AS files,
         bool_or(r.result = ANY ($2::text[])) AS holds
       FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id
       LEFT JOIN import_batch_kept k ON k.batch_id = b.id AND k.record_id = r.record_id
       WHERE b.site_id = $1 AND r.result = ANY ($3::text[])
         AND (b.undone_at IS NULL OR b.undone_at > $5 OR k.record_id IS NOT NULL)
       GROUP BY 1, 2, 3)
     SELECT b.id, b.number, coalesce(s -> 'mapping' ->> 'kind', b.kind) AS kind,
       s ->> 'name' AS name, coalesce(s ->> 'name', b.file_name) AS file,
       b.continues -> coalesce(s -> 'mapping' ->> 'kind', b.kind) AS continues,
       (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}') FROM jsonb_each(s) e
        WHERE e.key IN ('first_import', 'first_system')) AS first,
       s ->> 'first_file' AS first_file, s -> 'links_by_number' AS links_by_number,
       coalesce(s -> 'headers', b.headers) AS headers,
       coalesce(s -> 'mapping' -> 'columns', b.columns) AS columns,
       CASE WHEN b.sources IS NULL THEN b.identify
         ELSE (s -> 'mapping' ->> 'identify')::int END AS identify,
       h.has
     FROM import_batch b
     LEFT JOIN LATERAL jsonb_array_elements(b.sources) s ON true
     LEFT JOIN (SELECT batch_id, jsonb_agg(has) AS has FROM has GROUP BY 1) h
       ON h.batch_id = b.id
     WHERE b.site_id = $1 AND (b.sources IS NULL OR s -> 'mapping' <> 'null'::jsonb)
       AND b.number < coalesce($4::int, b.number + 1)
     ORDER BY b.number`,
    [
      siteId,
      WRITTEN,
      [...WRITTEN, "no_change", "skipped"],
      before?.number ?? null,
      before?.created_at ?? null,
    ],
  );
  return rows.map(({ first, has, ...row }) => {
    const its = (has ?? []).filter(
      ({ kind, files }) =>
        kind === row.kind && (row.name === null || files?.includes(row.name)),
    );
    return {
      ...row,
      ...first,
      holds: its.some(({ holds }) => holds),
      // People match by identity and never establish a numbered source.
      found: row.kind !== "person" && its.length > 0,
    };
  });
}

/**
 * The source of each file of one kind from before Hum asked for its system,
 * out of all of that kind: a later one can still say which it continued. An
 * import with nothing in Hum says nothing of its own.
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
    const unsaid = (l: Loaded) =>
      l.continues === null && l.first_system === undefined;
    const at = loaded.filter((l) => l.id === first && unsaid(l));
    const tied = new Set(
      [...sources].flatMap(([l, source]) =>
        unsaid(l) && l.holds && at.some((f) => sameSource(f, l)) ? source : [],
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
    return source === undefined || l.first_system !== undefined
      ? []
      : [{ ...l, source }];
  });
}

type List = Pick<FileSource, "source" | "first_system" | "first_file">;
/** Undefined where the system never had the kind: the list starts here. */
type Named = Omit<List, "first_file"> & { first_file?: string | null };

/** What Hum knows of the systems a site's imports are from. */
export class History {
  readonly #loaded: readonly Loaded[];
  readonly #files: readonly Read[];
  readonly #several = new Set<string>();
  /** What a later file said of an import from before Hum asked: its files are one system, or apart. */
  readonly #said = new Map<string, "one" | "apart">();
  readonly #inSystem = new Map<string, Read[]>();

  constructor(loaded: readonly Loaded[]) {
    this.#loaded = loaded;
    const before = importKinds.flatMap((kind) =>
      sourcesOf(loaded.filter((l) => l.kind === kind)),
    );
    this.#files = [
      ...before,
      ...loaded.flatMap((l) =>
        l.first_system === undefined
          ? []
          : [{ ...l, source: l.first_import ?? l.id }],
      ),
    ].sort((a, b) => a.number - b.number || (a.file < b.file ? -1 : 1));
    const seen = new Set<string>();
    for (const { id, source, kind } of before) {
      if (id !== source) continue;
      const key = JSON.stringify([id, kind]);
      if (seen.has(key)) this.#several.add(id);
      seen.add(key);
    }
    for (const { source, first_system, found } of this.#files)
      if (first_system !== undefined && found && this.#several.has(source))
        this.#said.set(source, first_system === null ? "one" : "apart");
    for (const file of this.#files)
      if (file.found)
        for (const system of new Set(this.listsOf(file).map(systemOf))) {
          const its = this.#inSystem.get(system);
          if (its) its.push(file);
          else this.#inSystem.set(system, [file]);
        }
  }

  has(id: string): boolean {
    return this.#loaded.some((l) => l.id === id);
  }
  /** The files with anything in Hum, oldest first. */
  get found(): readonly Read[] {
    return this.#files.filter((l) => l.found);
  }
  in(system: System): readonly Read[] {
    return this.#inSystem.get(systemOf(system)) ?? [];
  }

  /**
   * The lists a file's records are in, its own first. One of several files that
   * came in before Hum asked is on its own and with the rest of its import,
   * until someone says which.
   */
  listsOf({ id, name, source, first_system, first_file }: Read): List[] {
    if (first_system !== undefined)
      return [{ source, first_system, first_file }];
    const all = { source, first_system: null, first_file: null };
    const head =
      this.#several.has(source) && this.#said.get(source) !== "one"
        ? id === source
          ? name
          : first_file
        : null;
    return head === null
      ? [all]
      : [{ source, first_system: head, first_file: head }, all];
  }

  /** The systems whose numbers may be this one's. */
  near(system: System): ReadonlySet<string> {
    const { source } = system;
    return new Set([
      systemOf(system),
      ...(this.#several.has(source)
        ? [systemOf({ source, first_system: null })]
        : []),
    ]);
  }

  /** The system of an import's file, or of all its files. Undefined where that is no single one, or nothing of it is left. */
  #systemAt(id: string, file: string | null | undefined): System | undefined {
    const its = this.#files.filter(
      (l) => l.id === id && (typeof file !== "string" || l.file === file),
    );
    const systems = new Map(
      its.flatMap((l) => {
        const [own, all] = this.listsOf(l);
        const at = file === null && l.id === l.source && all ? all : own;
        return at ? [[systemOf(at), at] as const] : [];
      }),
    );
    const [system] = systems.values();
    if (!system || systems.size > 1) return;
    if (
      system.first_system === null &&
      this.#said.get(system.source) === "apart"
    )
      return;
    return this.#files.some((l) => l.id === id && l.found) &&
      this.in(system).length > 0
      ? system
      : undefined;
  }

  /** The list of each kind that a file continuing this one goes on with, or undefined where that isn't one answer. */
  named(
    id: string,
    file: string | null | undefined,
    kinds: readonly ImportKind[],
  ): Map<ImportKind, Named> | undefined {
    const system = this.#systemAt(id, file);
    if (!system) return;
    const { source, first_system } = system;
    const inIt = (l: Read) =>
      this.listsOf(l).filter((at) => systemOf(at) === systemOf(system));
    const named = new Map<ImportKind, Named>();
    for (const kind of kinds) {
      const own =
        typeof file === "string" &&
        this.#files.find(
          (l) => l.id === id && l.file === file && l.kind === kind,
        );
      const lists = new Map(
        (own ? [own] : this.in(system).filter((l) => l.kind === kind))
          .flatMap(inIt)
          .map((at) => [listOf(at), at] as const),
      );
      if (lists.size > 1) return;
      const [list] = lists.values();
      named.set(kind, list ?? { source, first_system });
    }
    return named;
  }

  /** The files that gave a list its numbers. */
  inList(list: Named, kind: ImportKind): Read[] {
    const { first_file } = list;
    if (first_file === undefined) return [];
    const key = listOf({ ...list, first_file });
    return this.in(list).filter(
      (l) =>
        l.kind === kind && this.listsOf(l).some((at) => listOf(at) === key),
    );
  }

  filesOf(system: System): string[] {
    return [...new Set(this.in(system).map((l) => l.file))];
  }

  readonly #options = new Map<
    string,
    {
      named: Map<ImportKind, Named>;
      option: Omit<ImportSourceOption, "fits">;
    }[]
  >();

  /** Everything a file of these kinds could be from: each once, by its newest import that has them. */
  #optionsFor(kinds: readonly ImportKind[]) {
    const key = kinds.join();
    const known = this.#options.get(key);
    if (known) return known;
    const ranked = this.found
      .map((l) => ({
        ...l,
        among: this.found.filter(
          (o) => o.id === l.id && o.file === l.file && kinds.includes(o.kind),
        ).length,
      }))
      .sort(
        (a, b) =>
          b.among - a.among ||
          b.number - a.number ||
          (a.file < b.file ? -1 : 1),
      );
    const options = new Map<string, ReturnType<typeof make>>();
    const make = (
      { id, number }: Read,
      file: string | null,
      named: Map<ImportKind, Named>,
      system: System,
    ) => ({
      named,
      option: {
        import: { id, number },
        file,
        files: this.filesOf(system),
        kinds: importKinds.filter((kind) =>
          this.in(system).some((l) => l.kind === kind),
        ),
      },
    });
    for (const alone of [true, false])
      for (const l of ranked) {
        const file = alone ? l.file : null;
        if (!alone && !this.#several.has(l.id)) continue;
        const named = this.named(l.id, file, kinds);
        const [system] = named?.values() ?? [];
        if (!named || !system) continue;
        const lists = JSON.stringify([...named.values()]);
        if (!options.has(lists))
          options.set(lists, make(l, file, named, system));
      }
    const made = [...options.values()].sort(
      (a, b) =>
        b.option.import.number - a.option.import.number ||
        Number(a.option.file === null) - Number(b.option.file === null) ||
        ((a.option.file ?? "") < (b.option.file ?? "") ? -1 : 1),
    );
    this.#options.set(key, made);
    return made;
  }

  ask(
    source: string,
    files: readonly PlanSource[],
    group: boolean,
  ): ImportSourceQuestion {
    const kinds = importKinds.filter((kind) =>
      files.some((f) => f.mapping.kind === kind),
    );
    const could_be = this.#optionsFor(kinds).map(({ named, option }) => {
      const fits = files.flatMap((file) => {
        const list = named.get(file.mapping.kind);
        const its = list ? this.inList(list, file.mapping.kind) : [];
        return its.length > 0
          ? its.some((l) => sameSource(l, layoutOf(file)))
          : [];
      });
      return { ...option, fits: fits.length > 0 && fits.every(Boolean) };
    });
    const [only, ...more] = could_be.filter(({ fits }) => fits);
    return {
      source,
      kinds,
      group,
      suggested:
        only && more.length === 0
          ? { import: only.import, file: only.file }
          : null,
      could_be,
    };
  }

  /** Files of one request can be the first to say that an old import's files are apart. */
  hear(answers: Iterable<System>) {
    for (const { source, first_system } of answers)
      if (first_system !== null && this.#several.has(source))
        this.#said.set(source, "apart");
  }

  /**
   * What tells a file's system from others. The files of an import from before
   * Hum asked are one until someone says they are apart.
   */
  #systemOf(l: Read): string {
    const { source, kind } = l;
    const [own] = this.listsOf(l);
    const all = systemOf({ source, first_system: null });
    if (!own || this.#said.get(source) !== "apart") return all;
    if (own.first_system !== null) return systemOf(own);
    const first = this.#files.filter((f) => f.id === source && f.kind === kind);
    return first.length === 1 && first[0]
      ? systemOf({ source, first_system: first[0].name })
      : JSON.stringify([l.id, l.file]);
  }

  /**
   * The systems whose records of another kind a file's links mean: its own,
   * and for one from before Hum asked that has none, those that something kept
   * ties it to, or else the only ones there are. Being sent beside a file, or
   * having what no other has, proves nothing.
   */
  linked(
    file: PlanSource,
    from: List,
    kind: ImportKind,
    here: boolean,
  ): ReadonlySet<string> {
    const own = systemOf(from);
    const its = this.in(from).filter((l) => l.kind === file.mapping.kind);
    if (
      here ||
      this.in(from).some((l) => l.kind === kind) ||
      !its.some((l) => l.id === from.source && l.first_system === undefined)
    )
      return new Set([own]);
    const before = this.found.filter(
      (l) => l.kind === kind && l.first_system === undefined,
    );
    const areOne = (files: readonly Read[]) =>
      new Set(files.map((l) => this.#systemOf(l))).size === 1;
    const tiedTo = (files: readonly Read[]) =>
      new Set([
        own,
        ...files.flatMap((l) =>
          this.listsOf(l)
            .filter((at) =>
              areOne([l, ...this.in(at).filter((o) => o.kind === kind)]),
            )
            .map(systemOf),
        ),
      ]);
    const sheets = before.filter((l) =>
      its.some((i) => i.id === l.id && i.name === l.name),
    );
    if (sheets.length > 0) return tiedTo(sheets);
    for (const { id, number, links_by_number } of its) {
      const then = before.filter((l) => l.number <= number);
      if (
        links_by_number?.includes(kind) &&
        areOne(then) &&
        then.some((l) => l.id === id)
      )
        return tiedTo(then);
    }
    const hasOwn = (system: string) =>
      this.#inSystem.get(system)?.some((l) => l.kind === file.mapping.kind);
    const untied = before.filter((l) => !hasOwn(this.#systemOf(l)));
    return areOne(untied) &&
      untied.every(
        ({ source }) =>
          source === from.source ||
          !hasOwn(systemOf({ source, first_system: null })),
      )
      ? tiedTo(untied)
      : new Set([own]);
  }

  /** The numbers of earlier imports, for naming them. */
  numberOf(id: string): number {
    return this.#loaded.find((l) => l.id === id)?.number ?? 0;
  }
}

export const historyAt = async (
  ...at: Parameters<typeof loadedAt>
): Promise<History> => new History(await loadedAt(...at));

/**
 * The files of one kind that start a system's numbers together: those whose
 * columns tie, in as many steps as it takes. Each list goes by its first
 * file's name, so their order never matters.
 */
function listsFrom(files: readonly PlanSource[]): Map<PlanSource, string> {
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
 * Why a file can't continue the list it is said to, by its identifying column
 * (rule 14). Only what the headings prove: a new heading can be the same
 * column renamed.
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

/** With no common number, a mapped field or an ambiguous heading cannot
 * establish a rename. Check all older layouts of this kind and list. */
function canConfirmRename(layout: Layout, prior: readonly Read[]): boolean {
  const valid = (l: Layout) => {
    const headings = l.headers.map((h) => h.toLowerCase());
    return (
      l.identify !== null &&
      l.columns[l.identify] === null &&
      headings.every((h) => /\p{L}/u.test(h)) &&
      new Set(headings).size === headings.length
    );
  };
  const last = prior.at(-1);
  if (!last || !valid(last) || !valid(layout)) return false;
  const has = (l: Layout, id: string) =>
    l.headers.some((h) => h.toLowerCase() === id.toLowerCase());
  return !prior.some(
    (l) => has(l, idHeading(layout)) || has(layout, idHeading(l)),
  );
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : 1;

/**
 * Whether a file says enough of its system, and which it is for one that
 * continues another. Every one that doesn't is asked at once.
 */
function answersFor(
  history: History,
  files: readonly PlanSource[],
  file_name: string,
): Map<PlanSource, Named> | ImportSourcesNeeded {
  const bySource = new Map<string, PlanSource[]>();
  for (const file of files)
    bySource.set(file.name, [...(bySource.get(file.name) ?? []), file]);
  const named = new Map<PlanSource, Named>();
  const keyed = new Set<string>();
  const continuing = new Set<string>();
  const starting = new Map<ImportKind, Set<string>>();
  const answers = [...bySource].flatMap(([name, its]) => {
    const [file] = its;
    if (!file) return [];
    const kinds = its.map((f) => f.mapping.kind);
    const at = file.continues
      ? history.named(file.continues, file.continues_file, kinds)
      : undefined;
    return { name, its, file, kinds, at };
  });
  const said = answers.flatMap(({ at }) => [...(at?.values() ?? [])]);
  /** Some say an old import's files are one system, others that they are apart. */
  const contradicted = ({ source }: System) =>
    new Set(
      said.flatMap((s) => (s.source === source ? s.first_system === null : [])),
    ).size > 1;
  for (const { name, its, file, kinds, at: answer } of answers) {
    if (file.system !== undefined) keyed.add(name);
    const at = [...(answer?.values() ?? [])].some(contradicted)
      ? undefined
      : answer;
    if (at) continuing.add(name);
    else
      for (const kind of kinds)
        starting.set(kind, (starting.get(kind) ?? new Set()).add(name));
    for (const f of its) {
      const list = at?.get(f.mapping.kind);
      if (list) named.set(f, list);
    }
  }
  // One new file that needs a key means all of them do.
  const group =
    keyed.size > 0 ||
    continuing.size > 0 ||
    [...starting.values()].some((names) => names.size > 1);
  const asked: ImportSourceQuestion[] = [];
  for (const [name, its] of bySource) {
    const [file] = its;
    if (!file || continuing.has(name)) continue;
    const { continues, system } = file;
    if (system !== undefined) continue;
    const isNew =
      continues === null || (!continues && history.found.length === 0);
    if (isNew && !group) continue;
    asked.push(history.ask(name || file_name, its, group));
  }
  return asked.length > 0
    ? {
        error: "sources_needed",
        files: asked.sort((a, b) => (a.source < b.source ? -1 : 1)),
      }
    : named;
}

/**
 * Which system and list each file is from, as the Admin said. Hum never takes
 * one for another's, or for a new one, by itself.
 */
export async function sourcesFor(
  db: Db,
  siteId: string,
  files: readonly PlanSource[],
  file_name: string,
): Promise<
  | { files: SourcedFile[]; history: History }
  | ImportRefusal
  | ImportSourcesNeeded
  | { error: "bad_request" }
> {
  const history = await historyAt(db, siteId);
  if (files.some(({ continues }) => continues && !history.has(continues)))
    return { error: "bad_request" };
  // By kind, then name, so the first refusal is the same whatever order they came in.
  const ordered = importKinds.flatMap((kind) =>
    files.filter((f) => f.mapping.kind === kind).sort(byName),
  );
  const whereOf = ({ name, mapping: { kind } }: PlanSource) =>
    name ? { source: name, kind } : {};
  for (const file of ordered) {
    const { kind, identify } = file.mapping;
    if (kind === "person") continue;
    if (
      identify === null &&
      (history.found.some((l) => l.kind === kind) ||
        files.some((f) => f !== file && f.mapping.kind === kind))
    )
      return { error: "needs_identifying_column", ...whereOf(file) };
  }

  const named = answersFor(
    history,
    files.filter((f) => f.mapping.kind !== "person"),
    file_name,
  );
  if ("error" in named) return named;
  history.hear(named.values());
  const heads = new Map<string, string>();
  for (const { name, system } of [...files].sort(byName))
    if (system !== undefined && !heads.has(system)) heads.set(system, name);
  const listed = new Map<PlanSource, Named>(
    files.map((file) => [
      file,
      named.get(file) ?? {
        source: "",
        first_system: heads.get(file.system ?? "") ?? null,
      },
    ]),
  );
  const starting = new Map<string, PlanSource[]>();
  for (const [file, list] of listed) {
    if (list.first_file !== undefined) continue;
    const key = JSON.stringify([systemOf(list), file.mapping.kind]);
    starting.set(key, [...(starting.get(key) ?? []), file]);
  }
  for (const together of starting.values())
    for (const [file, first_file] of listsFrom(together)) {
      const list = listed.get(file);
      if (list) listed.set(file, { ...list, first_file });
    }
  const fromOf = (file: PlanSource): List => {
    const {
      source = "",
      first_system = null,
      first_file = null,
    } = listed.get(file) ?? {};
    return { source, first_system, first_file };
  };

  const answers = new Map<PlanSource, ImportAnswer>();
  for (const file of ordered) {
    if (!file.continues || file.mapping.kind === "person") continue;
    const layout = layoutOf(file);
    const its = history.inList(fromOf(file), file.mapping.kind);
    const last = its.at(-1);
    if (!last) continue;
    const refusal = otherIdColumn(layout, its);
    if (refusal) return { ...refusal, ...whereOf(file) };
    const proven = its.some((l) => sameIdColumn(l, layout));
    const list = listOf(fromOf(file));
    const sameList = files.filter(
      (f) => f.mapping.kind === file.mapping.kind && listOf(fromOf(f)) === list,
    );
    answers.set(file, {
      previous: {
        import: { id: last.id, number: last.number },
        file: last.file,
      },
      previousColumn: last.identify,
      renamed: !proven && canConfirmRename(layout, its),
      listFiles: new Set(sameList.map((f) => f.name)),
      batch: history.numberOf(file.continues),
      fits: its.some((l) => sameSource(l, layout)),
      unproven: proven ? null : idHeading(last),
      files: new Set(
        sameList.flatMap((f) =>
          proven || sameIdColumn(layoutOf(f), layout) ? [f.name] : [],
        ),
      ),
    });
  }
  return {
    history,
    files: files.map((file) => {
      const from = fromOf(file);
      const system = systemOf(from);
      return {
        ...file,
        from: {
          ...from,
          near: history.near(from),
          links: new Map(
            importDependencies[file.mapping.kind].map((kind) => [
              kind,
              history.linked(
                file,
                from,
                kind,
                files.some(
                  (f) =>
                    f.mapping.kind === kind && systemOf(fromOf(f)) === system,
                ),
              ),
            ]),
          ),
        },
        answer: answers.get(file) ?? null,
      };
    }),
  };
}

/** The part of a mapped file that says what it was read as. */
type ReadFile = System &
  Pick<PlanSource, "name" | "continues" | "continues_file"> & {
    kind: ImportKind;
  };

/** What each file was read as, by name. `source` is blank for a system that starts with them. */
export function readAs(
  history: History,
  files: readonly ReadFile[],
): ImportReadAs[] {
  const read = new Map<string, ImportReadAs>();
  for (const file of [...files].sort(byName)) {
    const { name, kind, continues: id } = file;
    const has = read.get(name);
    if (has) {
      has.kinds = importKinds.filter(
        (k) => k === kind || has.kinds.includes(k),
      );
      continue;
    }
    const system = systemOf(file);
    read.set(name, {
      source: name,
      kinds: [kind],
      continues: id
        ? {
            import: { id, number: history.numberOf(id) },
            file: file.continues_file ?? null,
          }
        : null,
      files: id
        ? history.filesOf(file)
        : [
            ...new Set(
              files.flatMap((f) => (systemOf(f) === system ? f.name : [])),
            ),
          ].sort(),
    });
  }
  return [...read.values()];
}

/**
 * The old number each record at a site came in under, and the systems and
 * lists that gave it.
 */
export async function numbersAt(
  db: Db,
  siteId: string,
  history: History,
): Promise<
  (
    id: string,
  ) => Pick<
    SiteRecord,
    "source_ids" | "systems" | "lists" | "matched" | "batch"
  >
> {
  const { rows } = await db.query<{
    record_id: string;
    kind: ImportKind;
    origins: { source: string }[] | null;
    source_id: string | null;
    made: boolean;
    batch: ImportBatchName;
  }>(
    `SELECT r.record_id, coalesce(r.kind, b.kind) AS kind, r.source_id, r.origins,
       r.result = 'new' AS made, jsonb_build_object('id', b.id, 'number', b.number) AS batch
     FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id
     WHERE b.site_id = $1 AND r.record_id IS NOT NULL
       -- Even without a number, only the creating system can link by name.
       AND (r.source_id IS NOT NULL
         OR r.result = 'new' AND coalesce(r.kind, b.kind) IN ('location', 'asset', 'meter'))
       AND (r.result = 'new'
         -- Hum matched by number alone before it kept what a file continues.
         OR b.continues IS NULL AND r.result IN ('no_change', 'skipped'))
     ORDER BY made DESC`,
    [siteId],
  );
  const keyOf = (kind: ImportKind, batch: string, file: string | null) =>
    JSON.stringify([kind, batch, file]);
  const files = new Map(
    history.found.map((l) => [keyOf(l.kind, l.id, l.name), l] as const),
  );
  type Number = ReturnType<Awaited<ReturnType<typeof numbersAt>>>;
  const numbers = new Map<string, Number>();
  for (const { record_id, kind, origins, source_id, made, batch } of rows) {
    // The only file of an import that kept no list of them has no name.
    const its = [null, ...(origins ?? []).map((o) => o.source)].flatMap(
      (file) => {
        const at = files.get(keyOf(kind, batch.id, file));
        return at ? history.listsOf(at) : [];
      },
    );
    if (!made) {
      const record = numbers.get(record_id);
      if (record)
        record.matched = new Set([
          ...(record.matched ?? []),
          ...its.map(systemOf),
        ]);
      continue;
    }
    if (its.length === 0)
      its.push({ source: batch.id, first_system: null, first_file: null });
    numbers.set(record_id, {
      source_ids: source_id === null ? [] : [source_id],
      systems: new Set(its.map(systemOf)),
      lists: new Set(its.map(listOf)),
      batch,
    });
  }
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
       CASE WHEN ${
         kind === "part" || kind === "meter" || kind === "pm"
           ? "false"
           : `EXISTS (
         SELECT 1 FROM agent_proposal p, jsonb_each_text(p.saved_versions) v
         WHERE p.${kind}_id = t.id AND p.status = 'confirmed'
           AND v.value = e.after_value ->> 'version')`
       }
       THEN 'proposal' ELSE coalesce(e.source, 'person') END AS by
     FROM unnest($1::uuid[]) AS t (id)
     CROSS JOIN LATERAL (
       SELECT max(i.id) AS id FROM audit_entry i
       WHERE i.table_name = $2 AND i.record_id = t.id AND i.source = 'import'
         -- Hiding a record on undo writes none of its details.
         AND (i.before_value IS NULL OR i.before_value -> 'undone_at' <> 'null'
           OR i.after_value -> 'undone_at' = 'null' OR $2 IN ('part','meter','pm'))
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
             -- A scheduler sweep on an imported, still-off PM isn't an amendment.
             AND NOT ($2='pm' AND n.key IN ('schedule','next_due_on','next_due_reading',
                'next_check_on','cycle_index','meter_adjustment'))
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
  withPhotos = false,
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
  if (kinds.has("work_order")) await rows("work_order");
  if (kinds.has("asset")) {
    await tree("asset");
    // Archive clears a main photo in document-before-asset order. Take
    // these locks first when the import may compare document contents.
    if (withPhotos)
      await tx.client.query(
        `SELECT d.id FROM asset a
       JOIN document_version v ON v.id=(a.main_photo->>'id')::uuid
       JOIN document d ON d.id=v.document_id
       WHERE a.site_id=$1 AND a.main_photo->>'kind'='document_version'
         AND a.id IN (SELECT record_id FROM import_batch_row WHERE site_id=$1 AND result='new')
       ORDER BY d.id FOR SHARE OF d`,
        [siteId],
      );
    await rows("asset");
  }
  if (kinds.has("location")) {
    await rows("location");
    await tree("location");
  }
  if (kinds.has("part")) await rows("part");
}
