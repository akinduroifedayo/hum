import { PACKAGE_FORMAT, type PackageFile } from "./full-export-build.ts";
import { CSV_COPIES, EXPORT_RECORDS, LEFT_OUT } from "./full-export-records.ts";

export interface HumBuild {
  version: string;
  migrations: readonly string[];
}

interface Named {
  id: string;
  name: string;
}

export interface RestoreManifest {
  format: "hum-full-export";
  /** Fingerprint only. A restored Hum always makes a fresh install identity. */
  source_install?: string;
  format_version: typeof PACKAGE_FORMAT;
  hum: { version: string; migrations: string[] };
  made_at: string;
  made_by: Named;
  organisation: Named;
  records: Record<
    string,
    {
      path: string;
      count: number;
      withheld?: Record<string, string>;
      in_files?: Record<string, string>;
    }
  >;
  copies: { path: string; record: string; rows: number }[];
  left_out: Record<string, string>;
  files: PackageFile[];
}

export interface DamagedFile {
  path: string;
  problem: "missing" | "changed";
}
export function damage(
  path: string,
  problem: DamagedFile["problem"],
): RestoreFailure {
  return { kind: "damaged", files: [{ path, problem }] };
}
export type RestoreFailure =
  | { kind: "invalid" | "limit" }
  | { kind: "damaged"; files: DamagedFile[] }
  | { kind: "newer"; field: "migrations"; unknown: string[] }
  | {
      kind: "newer";
      field: "version" | "format_version";
      found: string;
      supported: string;
    };

export class Refusal extends Error {
  readonly failure: RestoreFailure;
  constructor(failure: RestoreFailure) {
    super(failure.kind);
    this.failure = failure;
  }
}

export function requireValid(
  ok: unknown,
  failure: RestoreFailure = { kind: "invalid" },
): asserts ok {
  if (!ok) throw new Refusal(failure);
}

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function uuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)
  );
}

function named(value: unknown): value is Named {
  return (
    object(value) &&
    uuid(value.id) &&
    typeof value.name === "string" &&
    value.name.length > 0
  );
}

export const JOINED_TABLES = new Set([
  "organisation",
  "site",
  "person",
  "login",
  "media",
  "media_part",
  "document_version",
  "document_part",
  "equipment_flag_photo",
]);
const identifier = /^[a-z][a-z0-9_]*$/;
function columns(
  value: unknown,
  expected: Readonly<Record<string, unknown>> | undefined,
  usePackageLayout: boolean,
) {
  if (value === undefined) return usePackageLayout || !expected;
  return (
    object(value) &&
    Object.entries(value).every(
      ([k, v]) => identifier.test(k) && typeof v === "string" && v.length > 0,
    ) &&
    (usePackageLayout ||
      (expected !== undefined &&
        Object.keys(value).length === Object.keys(expected).length &&
        Object.keys(expected).every((k) => Object.hasOwn(value, k))))
  );
}

function release(version: string) {
  requireValid(version.length <= 256);
  const match =
    /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?(?:-([\w.-]+))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/.exec(
      version,
    );
  requireValid(match);
  const pre = match[4]?.split(".");
  requireValid(
    !pre || pre.every((p) => /^[a-zA-Z0-9-]+$/.test(p) && !/^0\d+$/.test(p)),
  );
  return {
    numbers: [match[1], match[2], match[3] ?? "0"].map((n) => BigInt(n ?? "0")),
    pre,
  };
}

function compareVersion(a: string, b: string) {
  const left = release(a),
    right = release(b);
  if (a === "0.0.0" || b === "0.0.0") return undefined;
  for (const [i, n] of left.numbers.entries()) {
    const other = right.numbers[i];
    if (other !== undefined && n !== other) return n > other ? 1 : -1;
  }
  if (!left.pre || !right.pre) return left.pre ? -1 : right.pre ? 1 : 0;
  for (const [i, x] of left.pre.entries()) {
    const y = right.pre[i];
    if (y === undefined) return 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x),
      yn = /^\d+$/.test(y);
    if (xn !== yn) return xn ? -1 : 1;
    return (xn ? BigInt(x) > BigInt(y) : x > y) ? 1 : -1;
  }
  return left.pre.length - right.pre.length;
}

function migrationSet(names: unknown) {
  requireValid(Array.isArray(names) && names.length > 0);
  const applied = new Set<string>();
  for (const name of names) {
    requireValid(
      typeof name === "string" &&
        /^\d{4}_[a-z0-9_]+\.sql$/.test(name) &&
        !applied.has(name),
    );
    applied.add(name);
  }
  return applied;
}

// JSON.parse silently takes the last duplicate. Count member names before
// and after parsing, including escaped spellings of the same key.
export function parseObject(text: string) {
  let keys = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === ":") keys++;
  }
  const value: unknown = JSON.parse(text, (_, v: unknown) => {
    if (object(v)) keys -= Object.keys(v).length;
    return v;
  });
  requireValid(keys === 0 && object(value));
  return value;
}

export function readManifest(text: string, server: HumBuild) {
  const m = parseObject(text);
  requireValid(m.format === "hum-full-export" && count(m.format_version));
  requireValid(m.format_version <= PACKAGE_FORMAT, {
    kind: "newer",
    field: "format_version",
    found: String(m.format_version),
    supported: String(PACKAGE_FORMAT),
  });
  requireValid(m.format_version === PACKAGE_FORMAT && object(m.hum));
  requireValid(
    m.source_install === undefined ||
      (typeof m.source_install === "string" &&
        /^[a-f0-9]{64}$/.test(m.source_install)),
  );
  const { version, migrations } = m.hum;
  requireValid(typeof version === "string");
  const packaged = migrationSet(migrations);
  const applied = new Set(server.migrations);
  const unknown = [...packaged].filter((name) => !applied.has(name));
  requireValid(!unknown.length, {
    kind: "newer",
    field: "migrations",
    unknown,
  });
  const order = compareVersion(version, server.version);
  requireValid(order === undefined || order <= 0, {
    kind: "newer",
    field: "version",
    found: version,
    supported: server.version,
  });
  const older =
    (order !== undefined && order < 0) || packaged.size < applied.size;
  const usePackageLayout = older || order === undefined;
  requireValid(
    named(m.made_by) &&
      named(m.organisation) &&
      typeof m.made_at === "string" &&
      new Date(m.made_at).toISOString() === m.made_at,
  );
  const { records, files, copies } = m;
  requireValid(
    object(records) && Array.isArray(files) && Array.isArray(copies),
  );
  requireValid(
    object(m.left_out) && columns(m.left_out, LEFT_OUT, usePackageLayout),
  );
  const expected = new Set<string>();
  const missingTables = Object.keys(EXPORT_RECORDS).filter(
    (name) => !Object.hasOwn(records, name),
  );
  requireValid(usePackageLayout || !missingTables.length);
  for (const name of JOINED_TABLES) requireValid(Object.hasOwn(records, name));
  for (const [name, r] of Object.entries(records)) {
    const path = `records/${name}.jsonl`;
    requireValid(
      identifier.test(name) &&
        !Object.hasOwn(m.left_out, name) &&
        object(r) &&
        r.path === path &&
        count(r.count),
    );
    requireValid(usePackageLayout || Object.hasOwn(EXPORT_RECORDS, name));
    const rule = EXPORT_RECORDS[name];
    requireValid(
      columns(r.withheld, rule?.withheld, usePackageLayout) &&
        columns(r.in_files, rule?.inFiles, usePackageLayout),
    );
    expected.add(path);
  }
  requireValid(usePackageLayout || copies.length === CSV_COPIES.length);
  for (const c of copies as unknown[]) {
    requireValid(
      object(c) &&
        typeof c.path === "string" &&
        /^csv\/[a-z][a-z0-9_-]*\.csv$/.test(c.path) &&
        !expected.has(c.path),
    );
    requireValid(
      typeof c.record === "string" && Object.hasOwn(records, c.record),
    );
    const r = records[c.record];
    requireValid(object(r) && c.rows === r.count);
    requireValid(
      usePackageLayout ||
        CSV_COPIES.some(
          (copy) =>
            c.path === `csv/${copy.name}.csv` && c.record === copy.table,
        ),
    );
    expected.add(c.path);
  }
  const paths = new Set<string>();
  for (const f of files as unknown[]) {
    requireValid(
      object(f) &&
        typeof f.path === "string" &&
        !paths.has(f.path) &&
        count(f.bytes) &&
        typeof f.sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(f.sha256),
    );
    paths.add(f.path);
    if (expected.delete(f.path)) requireValid(f.record === undefined);
    else {
      const r = f.record;
      requireValid(
        object(r) &&
          uuid(r.id) &&
          (r.part_index === undefined || count(r.part_index)),
      );
      const match =
        /^files\/(photos|recordings|documents|flag-photos)\/([a-f0-9-]+)\.[a-z0-9]{1,8}(?:\.part-(0|[1-9]\d*))?$/.exec(
          f.path,
        );
      requireValid(
        match && match[2] === r.id && match[3] === r.part_index?.toString(),
      );
      const type =
        match[1] === "documents"
          ? "document_version"
          : match[1] === "flag-photos"
            ? "equipment_flag_photo"
            : "media";
      requireValid(r.type === type);
    }
  }
  requireValid(!expected.size, {
    kind: "damaged",
    files: Array.from(expected, (path) => ({ path, problem: "missing" })),
  });
  return {
    manifest: m as unknown as RestoreManifest,
    older,
    usePackageLayout,
    missingTables,
  };
}
