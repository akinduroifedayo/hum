import type { ActorTx } from "@hum/db";
import {
  type ImportBatchName,
  type ImportEdit,
  type ImportField,
  type ImportKind,
  type ImportRefusal,
  importDependencies,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { PlanSource, SiteRecord } from "./import-plan.ts";

type Db = Pool | PoolClient;

/** One file an earlier import read records of a kind from. */
interface Loaded {
  id: string;
  number: number;
  /** Whether it made or refreshed any that are still in Hum. */
  holds: boolean;
  /** Null for an import from before sources were kept: its columns say whose it is. */
  continues: string[] | null;
  headers: string[];
  columns: (ImportField | null)[];
  identify: number | null;
}

/** Which earlier imports the files of one kind come from the same source as. */
export interface ImportRegister {
  /** The first import of each source they continue; none for a source of its own. */
  first: string[];
  batches: ReadonlySet<string>;
  /** Whether the Admin said which source it is, so an old number of another one is only that. */
  said: boolean;
}

export interface ImportRegisters {
  /** By each kind in the files. */
  registers: ReadonlyMap<ImportKind, ImportRegister>;
  /**
   * For a kind the files only link to, the imports of the source that came in
   * together with theirs: its old numbers are the ones they mean.
   */
  linked: ReadonlyMap<ImportKind, ReadonlySet<string>>;
}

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

/** One undone with nothing kept left nothing to match, so its file can come in again with other columns (rule 27). */
async function loadedAt(
  db: Db,
  siteId: string,
  kind: ImportKind,
): Promise<Loaded[]> {
  const { rows } = await db.query<Loaded>(
    `SELECT b.id, b.number, b.continues -> $2::text AS continues,
       coalesce(s -> 'headers', b.headers) AS headers,
       coalesce(s -> 'mapping' -> 'columns', b.columns) AS columns,
       CASE WHEN b.sources IS NULL THEN b.identify
         ELSE (s -> 'mapping' ->> 'identify')::int END AS identify,
       EXISTS (
         SELECT 1 FROM import_batch_row r
         WHERE r.batch_id = b.id AND r.result IN ('new', 'refreshed')
           AND coalesce(r.kind, b.kind) = $2
           AND (b.sources IS NULL OR r.origins @> jsonb_build_array(
             jsonb_build_object('source', s ->> 'name')))
           AND (b.undone_at IS NULL OR EXISTS (
             SELECT 1 FROM import_batch_kept k
             WHERE k.batch_id = b.id AND k.record_id = r.record_id))) AS holds
     FROM import_batch b
     LEFT JOIN LATERAL jsonb_array_elements(b.sources) s ON true
     WHERE b.site_id = $1 AND coalesce(s -> 'mapping' ->> 'kind', b.kind) = $2
     ORDER BY b.number`,
    [siteId, kind],
  );
  return rows;
}

/**
 * The first import of the source each one belongs to, by batch id. One with
 * nothing in Hum says nothing of its own: it only names the source it continued.
 */
function sourcesOf(loaded: readonly Loaded[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const { id, continues } of loaded) {
    if (first.has(id)) continue;
    const layouts = loaded.filter((l) => l.id === id && l.holds);
    const from = new Set(
      continues
        ? continues.flatMap((c) => first.get(c) ?? [])
        : loaded.flatMap((l) =>
            l.holds && layouts.some((own) => sameSource(own, l))
              ? (first.get(l.id) ?? [])
              : [],
          ),
    );
    const [root = layouts.length > 0 ? id : undefined] = from;
    if (root === undefined) continue;
    first.set(id, root);
    // Files of two sources in one import make them one.
    if (layouts.length > 0)
      for (const [batch, at] of first) if (from.has(at)) first.set(batch, root);
  }
  return first;
}

/** What one file's columns don't allow, judged from the imports of its kind before it (rule 14). */
function refusalOf(
  source: PlanSource,
  loaded: readonly Loaded[],
  said: boolean,
): ImportRefusal | null {
  const layout = layoutOf(source);
  if (layout.identify === null)
    return loaded.length > 0 ? { error: "needs_identifying_column" } : null;
  if (said || loaded.some((l) => sameSource(l, layout))) return null;
  const other = loaded.findLast((l) => sameHeaders(l, layout));
  if (!other) return null;
  return other.identify === null
    ? { error: "imported_without_ids", batch: other.number }
    : {
        error: "identified_by_other_column",
        batch: other.number,
        column: other.identify,
      };
}

/**
 * Which source each kind in the files is from: as the Admin said, or by the
 * files' columns. Or why they can't come in here at all.
 */
export async function registersOf(
  db: Db,
  siteId: string,
  files: readonly PlanSource[],
): Promise<ImportRegisters | ImportRefusal | { error: "bad_request" }> {
  const registers = new Map<ImportKind, ImportRegister>();
  const named = new Set(files.flatMap((f) => f.continues ?? []));
  for (const kind of new Set(files.map((f) => f.mapping.kind))) {
    const group = files.filter((f) => f.mapping.kind === kind);
    const all = await loadedAt(db, siteId, kind);
    const firstOf = sourcesOf(all);
    const loaded = all.filter((l) => l.holds);
    const said = new Set(
      group.flatMap(({ continues }) => {
        if (!continues) return continues === null ? [null] : [];
        const first = firstOf.get(continues);
        if (first) named.delete(continues);
        return first ?? [];
      }),
    );
    if (said.has(null) && said.size > 1) return { error: "bad_request" };
    const first = new Set([...said].filter((id) => id !== null));
    for (const source of group) {
      const where = source.name ? { source: source.name, kind } : {};
      if (source.mapping.identify === null && group.length > 1)
        return { error: "needs_identifying_column", ...where };
      const refusal = refusalOf(source, loaded, said.size > 0);
      if (refusal) return { ...refusal, ...where };
      if (said.size > 0) continue;
      const fits = new Map(
        loaded.flatMap((l) =>
          sameSource(l, layoutOf(source))
            ? [[firstOf.get(l.id) ?? l.id, { id: l.id, number: l.number }]]
            : [],
        ),
      );
      if (fits.size > 1)
        return {
          error: "source_unclear",
          batches: [...fits.values()],
          ...where,
        };
      for (const id of fits.keys()) first.add(id);
    }
    registers.set(kind, {
      first: [...first],
      batches: new Set(
        loaded.flatMap(({ id }) =>
          first.has(firstOf.get(id) ?? id) ? [id] : [],
        ),
      ),
      said: said.size > 0,
    });
  }
  if (named.size > 0) return { error: "bad_request" };

  const linked = new Map<ImportKind, ReadonlySet<string>>();
  for (const [kind, { batches }] of registers)
    for (const target of importDependencies[kind]) {
      if (registers.has(target)) continue;
      const loaded = await loadedAt(db, siteId, target);
      const firstOf = sourcesOf(loaded);
      const beside = new Set(
        loaded.flatMap(({ id }) =>
          batches.has(id) ? (firstOf.get(id) ?? []) : [],
        ),
      );
      if (beside.size > 0)
        linked.set(
          target,
          new Set(
            loaded.flatMap(({ id }) =>
              beside.has(firstOf.get(id) ?? id) ? [id] : [],
            ),
          ),
        );
    }
  return { registers, linked };
}

/**
 * The old numbers each record at a site came in under: those of the files' own
 * source, and apart from them those that only another source gave it.
 */
export async function numbersAt(
  db: Db,
  siteId: string,
  { registers, linked }: ImportRegisters,
): Promise<
  (id: string) => Required<Pick<SiteRecord, "source_ids" | "unconfirmed">>
> {
  const { rows } = await db.query<{
    record_id: string;
    kind: ImportKind;
    source_id: string;
    batch: ImportBatchName;
  }>(
    `SELECT r.record_id, coalesce(r.kind, b.kind) AS kind, r.source_id,
       jsonb_build_object('id', b.id, 'number', b.number) AS batch
     FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id
     WHERE b.site_id = $1 AND r.result = 'new' AND r.source_id IS NOT NULL
     ORDER BY b.number, r.position`,
    [siteId],
  );
  const numbers = new Map<string, typeof rows>();
  for (const row of rows)
    numbers.set(row.record_id, [...(numbers.get(row.record_id) ?? []), row]);
  return (id) => {
    const source_ids: string[] = [];
    const unconfirmed: { source_id: string; batch: ImportBatchName }[] = [];
    for (const { kind, source_id, batch } of numbers.get(id) ?? []) {
      const register = registers.get(kind);
      const batches = register?.batches ?? linked.get(kind);
      if (!batches || batches.has(batch.id)) source_ids.push(source_id);
      else if (!register?.said) unconfirmed.push({ source_id, batch });
    }
    return { source_ids, unconfirmed };
  };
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
