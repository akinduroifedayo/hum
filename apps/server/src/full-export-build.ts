import { createHash } from "node:crypto";
import type { FullExportGroup } from "@hum/session";
import { creditedWords, FULL_EXPORT_GROUPS, type WordsBy } from "@hum/session";
import { ZipWriter } from "@zip.js/zip.js";
import type { PoolClient } from "pg";
import { wordsOfOrders } from "./agent-fields.ts";
import { csvCell } from "./csv.ts";
import { doneByNow } from "./first-week.ts";
import {
  CSV_COPIES,
  csvQuery,
  EXPORT_RECORDS,
  type ExportColumn,
  exportFrom,
  exportQuery,
  LEFT_OUT,
} from "./full-export-records.ts";

/** Raised when the package's layout changes in a way a reader must know of. */
export const PACKAGE_FORMAT = 1;

/** How much text one fetch aims for, so a table of large rows stays small in memory. */
const FETCH_BYTES = 4 * 1024 * 1024;
const FETCH_ROWS = 2000;
/** Excel cuts a cell at 32,767 characters and spills the rest into other rows. */
const CELL_MAX = 32_000;

export interface ExportStep {
  group: FullExportGroup | null;
  done: number;
  total: number;
}

export interface PackageProgress {
  step: ExportStep;
  /** Of the whole, in bytes read. */
  done: number;
  total: number;
}

export interface PackageSource {
  /** In a repeatable read, read-only transaction, so every query sees one moment. */
  db: PoolClient;
  snapshotAt: Date;
  humVersion: string;
  /** The Admin who started it. */
  madeBy: string;
  /** Called often; throwing stops the build. */
  progress(at: PackageProgress): Promise<void>;
}

export interface PackageFile {
  path: string;
  bytes: number;
  sha256: string;
  /** The record whose bytes these are. */
  record?: { type: string; id: string; part_index?: number };
}

interface Table {
  name: string;
  columns: ExportColumn[];
  key: string[];
  rows: number;
  bytes: number;
}

interface StoredFile {
  id: string;
  path: string;
  bytes: string;
  whole: boolean;
}

const encoder = new TextEncoder();

/** What a CSV cell says: cut to fit Excel, with a program named after its own words. */
export function cellText(
  value: string | null,
  by: WordsBy | undefined,
): string | null {
  return value !== null && by
    ? creditedWords(value, by, CELL_MAX)
    : (value?.slice(0, CELL_MAX) ?? null);
}

/** Every stored table with its columns and key; refuses one nobody classified. */
async function storedTables(
  db: PoolClient,
  snapshotAt: Date,
): Promise<Table[]> {
  const { rows } = await db.query<{
    name: string;
    columns: ExportColumn[];
    key: string[] | null;
    bytes: string;
  }>(`SELECT c.relname AS name, pg_table_size(c.oid)::text AS bytes,
        (SELECT json_agg(json_build_object('name', i.column_name, 'type', i.data_type)
                         ORDER BY i.ordinal_position)
         FROM information_schema.columns i
         WHERE i.table_schema = 'public' AND i.table_name = c.relname) AS columns,
        (SELECT json_agg(a.attname ORDER BY k.place)
         FROM pg_index x, unnest(x.indkey) WITH ORDINALITY k (attnum, place)
         JOIN pg_attribute a ON a.attnum = k.attnum
         WHERE x.indrelid = c.oid AND x.indisprimary AND a.attrelid = c.oid) AS key
      FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'm')
      ORDER BY c.relname`);
  const unknown = rows.filter(
    ({ name }) => !(name in EXPORT_RECORDS) && !(name in LEFT_OUT),
  );
  if (unknown.length > 0)
    throw new Error(
      `full export: no rule for ${unknown.map((t) => t.name).join(", ")}`,
    );
  const kept = rows.filter(({ name }) => name in EXPORT_RECORDS);
  const missing = Object.keys(EXPORT_RECORDS).filter(
    (name) => !kept.some((t) => t.name === name),
  );
  if (missing.length > 0)
    throw new Error(`full export: no table ${missing.join(", ")}`);
  const tables: Table[] = [];
  for (const { name, columns, key, bytes } of kept) {
    if (!key) throw new Error(`full export: ${name} has no primary key`);
    const count = await db.query<{ rows: string }>(
      `SELECT count(*)::text AS rows ${exportFrom(name, snapshotAt)}`,
    );
    tables.push({
      name,
      columns,
      key,
      rows: Number(count.rows[0]?.rows),
      bytes: Number(bytes),
    });
  }
  return tables;
}

/** Rows of `sql` through a server-side cursor, a few megabytes at a time. */
async function* fetched<T extends Record<string, unknown>>(
  db: PoolClient,
  sql: string,
  size: (row: T) => number,
): AsyncGenerator<T[]> {
  await db.query(`DECLARE full_export_rows NO SCROLL CURSOR FOR ${sql}`);
  for (let count = 1; ; ) {
    const { rows } = await db.query<T>(`FETCH ${count} FROM full_export_rows`);
    if (rows.length === 0) break;
    const largest = rows.reduce((most, row) => Math.max(most, size(row)), 1);
    count = Math.max(
      1,
      Math.min(FETCH_ROWS, count * 4, Math.floor(FETCH_BYTES / largest)),
    );
    yield rows;
  }
  await db.query("CLOSE full_export_rows");
}

const MIME_ENDINGS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "audio/mp4": "m4a",
};

/** A file's own ending when it is plain, so a name can't steer where it unpacks. */
const documentEnding = `lower(coalesce(substring(v.file_name from '\\.([A-Za-z0-9]{1,8})$'), 'bin'))`;

/** What each kind of file is, and how to read its bytes. */
const FILES = [
  {
    record: "media",
    list: `SELECT m.id::text, m.byte_size::text AS bytes, m.verified_at IS NOT NULL AS whole,
        CASE m.kind WHEN 'photo' THEN 'files/photos/' ELSE 'files/recordings/' END
          || m.id || '.' || CASE m.mime_type ${Object.entries(MIME_ENDINGS)
            .map(([type, ending]) => `WHEN '${type}' THEN '${ending}'`)
            .join(" ")} ELSE 'bin' END AS path
      FROM media m
      WHERE EXISTS (SELECT 1 FROM media_part p WHERE p.media_id = m.id AND p.data IS NOT NULL)
      ORDER BY m.id`,
    part: `SELECT part_index, data FROM media_part
      WHERE media_id = $1 AND part_index > $2 AND data IS NOT NULL
      ORDER BY part_index LIMIT 1`,
  },
  {
    record: "document_version",
    list: `SELECT v.id::text, v.byte_size::text AS bytes, v.verified_at IS NOT NULL AS whole,
        'files/documents/' || v.id || '.' || ${documentEnding} AS path
      FROM document_version v
      WHERE EXISTS (SELECT 1 FROM document_part p WHERE p.version_id = v.id)
      ORDER BY v.id`,
    part: `SELECT part_index, data FROM document_part
      WHERE version_id = $1 AND part_index > $2 ORDER BY part_index LIMIT 1`,
  },
  {
    record: "equipment_flag_photo",
    list: `SELECT f.id::text, (length(f.data) * 3 / 4)::text AS bytes, true AS whole,
        'files/flag-photos/' || f.id || '.jpg' AS path
      FROM equipment_flag_photo f ORDER BY f.id`,
    part: `SELECT 0 AS part_index, decode(data, 'base64') AS data
      FROM equipment_flag_photo WHERE id = $1 AND $2 < 0`,
  },
] as const;

/**
 * Writes the whole package to `out` as one ZIP: a JSON Lines file per record
 * type, the stored files, the CSV copies, then `about.json`, which lists
 * every other file with its size and checksum.
 */
export async function writePackage(
  { db, snapshotAt, humVersion, madeBy, progress }: PackageSource,
  out: WritableStream<Uint8Array>,
): Promise<void> {
  const tables = await storedTables(db, snapshotAt);
  // The sessions that tell a phone's close from the web's are here to read
  // and aren't in the package, so the steps they decide are worked out now.
  const worked: Readonly<Record<string, Record<string, string>>> = {
    first_week_list: {
      done: `${db.escapeLiteral(JSON.stringify(await doneByNow(db)))}::jsonb -> r.id::text`,
    },
  };
  const stored: ((typeof FILES)[number] & { files: StoredFile[] })[] = [];
  for (const kind of FILES)
    stored.push({
      ...kind,
      files: (await db.query<StoredFile>(kind.list)).rows,
    });
  const fileCount = stored.reduce((sum, { files }) => sum + files.length, 0);

  const listed: PackageFile[] = [];
  const zip = new ZipWriter(out, {
    useWebWorkers: false,
    lastModDate: snapshotAt,
  });
  const at: PackageProgress = {
    step: { group: null, done: 0, total: 0 },
    done: 0,
    total: estimatedBytes(tables, stored),
  };

  async function add(
    path: string,
    source: AsyncIterable<Uint8Array>,
    { level, record }: { level: 0 | 6; record?: PackageFile["record"] },
  ) {
    const hash = createHash("sha256");
    let bytes = 0;
    async function* measured() {
      for await (const chunk of source) {
        hash.update(chunk);
        bytes += chunk.length;
        yield chunk;
      }
    }
    await zip.add(path, ReadableStream.from(measured()), { level });
    listed.push({
      path,
      bytes,
      sha256: hash.digest("hex"),
      ...(record && { record }),
    });
  }

  /** The program whose words a cell still is: a work order's title or description (#1475). */
  async function programsIn(
    table: string,
    headings: readonly string[],
    batch: readonly { cells: (string | null)[] }[],
  ): Promise<(cells: (string | null)[], at: number) => WordsBy | undefined> {
    if (table !== "work_order") return () => undefined;
    const id = headings.indexOf("id");
    const words = await wordsOfOrders(
      db,
      batch.flatMap(({ cells }) => cells[id] ?? []),
    );
    return (cells, at) => {
      const heading = headings[at];
      const order = cells[id];
      const text = cells[at];
      return order && text && (heading === "title" || heading === "description")
        ? words[heading](order, text)
        : undefined;
    };
  }

  async function* lines(table: Table): AsyncGenerator<Uint8Array> {
    const sql = exportQuery(
      table.name,
      table.columns,
      table.key,
      snapshotAt,
      worked[table.name],
    );
    let written = 0;
    for await (const rows of fetched<{ line: string }>(
      db,
      sql,
      (row) => row.line.length,
    )) {
      yield encoder.encode(`${rows.map((r) => r.line).join("\n")}\n`);
      written += rows.length;
      at.step.done += rows.length;
      at.done += (rowWeight(table) * rows.length) / Math.max(1, table.rows);
      await progress(at);
    }
    if (written !== table.rows)
      throw new Error(`full export: ${table.name} changed under the export`);
  }

  async function* bytesOf(
    part: string,
    id: string,
    only?: number,
  ): AsyncGenerator<Uint8Array> {
    for (let index = (only ?? 0) - 1; ; ) {
      const { rows } = await db.query<{ part_index: number; data: Buffer }>(
        part,
        [id, index],
      );
      const next = rows[0];
      if (!next || (only !== undefined && next.part_index !== only)) return;
      index = next.part_index;
      yield next.data;
      at.done += next.data.length;
      await progress(at);
      if (only !== undefined) return;
    }
  }

  async function addFiles() {
    at.step = { group: "files", done: 0, total: fileCount };
    await progress(at);
    for (const { record, part, files } of stored)
      for (const file of files) {
        if (file.whole) {
          await add(file.path, bytesOf(part, file.id), {
            level: 0,
            record: { type: record, id: file.id },
          });
        } else {
          // Still arriving from a phone or browser: what has come so far.
          const parts = await db.query<{ part_index: number }>(
            `SELECT part_index FROM ${record === "media" ? "media_part WHERE media_id" : "document_part WHERE version_id"} = $1
             ORDER BY part_index`,
            [file.id],
          );
          for (const { part_index } of parts.rows)
            await add(
              `${file.path}.part-${part_index}`,
              bytesOf(part, file.id, part_index),
              { level: 0, record: { type: record, id: file.id, part_index } },
            );
        }
        at.step.done++;
      }
    await progress(at);
  }

  for (const group of [null, ...FULL_EXPORT_GROUPS]) {
    const members = tables.filter(
      ({ name }) => EXPORT_RECORDS[name]?.group === group,
    );
    at.step = {
      group,
      done: 0,
      total: members.reduce((sum, { rows }) => sum + rows, 0),
    };
    // The words beside the bar count files, not the rows that describe them.
    if (group === "files") at.step.group = null;
    await progress(at);
    for (const table of members)
      await add(`records/${table.name}.jsonl`, lines(table), { level: 6 });
    if (group === "files") await addFiles();
  }

  at.step = { group: null, done: 0, total: 0 };
  const copies = [];
  for (const copy of CSV_COPIES) {
    const path = `csv/${copy.name}.csv`;
    const headings = Object.keys(copy.columns);
    let rows = 0;
    async function* table(): AsyncGenerator<Uint8Array> {
      // Excel reads a CSV as UTF-8 only when it starts with this mark.
      yield encoder.encode(`\uFEFF${headings.map(csvCell).join(",")}\r\n`);
      for await (const batch of fetched<{ cells: (string | null)[] }>(
        db,
        csvQuery(copy),
        (row) => row.cells.reduce((sum, cell) => sum + (cell?.length ?? 0), 0),
      )) {
        rows += batch.length;
        const program = await programsIn(copy.table, headings, batch);
        yield encoder.encode(
          batch
            .map(
              ({ cells }) =>
                `${cells
                  .map((cell, at) =>
                    csvCell(cellText(cell, program(cells, at))),
                  )
                  .join(",")}\r\n`,
            )
            .join(""),
        );
        await progress(at);
      }
    }
    await add(path, table(), { level: 6 });
    copies.push({ path, record: copy.table, rows });
  }

  const { rows: about } = await db.query<{
    source_install: string;
    migrations: string[];
    organisation: { id: string; name: string };
  }>(`SELECT (SELECT json_agg(name ORDER BY name COLLATE "C") FROM schema_migration) AS migrations,
        (SELECT encode(sha256(convert_to(id::text,'UTF8')), 'hex') FROM sync_epoch) AS source_install,
        (SELECT json_build_object('id', id, 'name', name) FROM organisation
         WHERE deleted_at IS NULL) AS organisation`);
  const { rows: maker } = await db.query(
    "SELECT id::text, name FROM person WHERE id = $1",
    [madeBy],
  );
  const text = JSON.stringify(
    {
      format: "hum-full-export",
      format_version: PACKAGE_FORMAT,
      source_install: about[0]?.source_install,
      hum: { version: humVersion, migrations: about[0]?.migrations },
      made_at: snapshotAt.toISOString(),
      made_by: maker[0],
      organisation: about[0]?.organisation,
      records: Object.fromEntries(
        tables.map(({ name, rows }) => {
          const { withheld, inFiles } = EXPORT_RECORDS[name] ?? {};
          return [
            name,
            {
              path: `records/${name}.jsonl`,
              count: rows,
              ...(withheld && { withheld }),
              ...(inFiles && { in_files: inFiles }),
            },
          ];
        }),
      ),
      copies,
      left_out: Object.fromEntries(
        Object.entries(LEFT_OUT).map(([table, { why }]) => [table, why]),
      ),
      files: listed,
    },
    null,
    2,
  );
  await zip.add(
    "about.json",
    ReadableStream.from([encoder.encode(`${text}\n`)]),
    { level: 6 },
  );
  await zip.close();
}

/** What a table adds to the work: its bytes, except those written as files. */
function rowWeight({ name, bytes }: Table): number {
  return EXPORT_RECORDS[name]?.inFiles ? 0 : bytes;
}

function estimatedBytes(
  tables: readonly Table[],
  stored: ReadonlyArray<{ files: readonly StoredFile[] }>,
): number {
  return (
    tables.reduce((sum, table) => sum + rowWeight(table), 0) +
    stored
      .flatMap(({ files }) => files)
      .reduce((sum, { bytes }) => sum + Number(bytes), 0)
  );
}
