import type { SetupProblem } from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";

/**
 * First run › Restore from an export (#1487), over `/api/setup/restore`. The
 * server knows this browser by a cookie no script can read, so nothing here
 * holds a token, and the file's name is never sent.
 */

export interface RestoreUpload {
  state: "accepting" | "finalized" | "claimed";
  size: number;
  /** The size of every part but the last. */
  partBytes: number;
  /** Bytes stored, and so the offset of the next part. */
  received: number;
  expiresAt: string;
}

export interface RestoreAdmin {
  id: string;
  name: string;
  email: string;
}

/** What a checked export says about itself. */
export interface RestoreExport {
  organisation: string;
  sites: string[];
  made_at: string;
  made_by: string;
  records: number;
  files: number;
  bytes: number;
  version: string;
  current_version: string;
  /** Hum brings it up to date as it restores it. */
  older: boolean;
  admins: RestoreAdmin[];
}

export interface RestoreCount {
  completed: number;
  total: number;
}

export type RestoreProgress =
  | { state: "idle" }
  | ({
      state: "restoring";
      remaining_seconds?: number;
      /** Only for the browser that started it. */
      details?: {
        organisation: string;
        groups: ({ name: string } & RestoreCount)[];
      };
    } & RestoreCount)
  | {
      state: "stopped";
      reason: "no_room" | "interrupted" | "failed";
      /** The server still has the file. */
      can_retry: boolean;
      needed_bytes?: number;
    }
  | { state: "complete" };

const ERRORS = [
  "already_set_up",
  "restoring",
  "no_room",
  "unknown",
  "stopped",
  "expired",
  "conflict",
  "offset",
  /** From a check: this isn't a full export from Hum. */
  "invalid",
  "incomplete",
  "invalid_password",
  "admin_not_eligible",
  "damaged",
  "newer",
  "limit",
  "failed",
  "unavailable",
] as const;

const PASSWORD_PROBLEMS = [
  "password_too_short",
  "password_too_long",
  "password_leaked",
] as const satisfies readonly SetupProblem[];

export interface DamagedFile {
  path: string;
  problem: "changed" | "missing";
}

export interface RestoreError {
  error: (typeof ERRORS)[number];
  files?: DamagedFile[];
  /** With `invalid_password`. */
  problem?: (typeof PASSWORD_PROBLEMS)[number];
  /** The Hum that made the export, and the one this server runs. */
  found?: string;
  supported?: string;
  needed_bytes?: number;
  free_bytes?: number;
  received?: number;
}

export type RestoreResult<T> = Result<T, RestoreError>;

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function object(v: unknown): Fields {
  if (!isObject(v)) throw new Error("expected an object");
  return v;
}
function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("expected text");
  return v;
}
function number(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v))
    throw new Error("expected a number");
  return v;
}
function flag(v: unknown): boolean {
  if (typeof v !== "boolean") throw new Error("expected true or false");
  return v;
}
function list<T>(v: unknown, parse: (v: unknown) => T): T[] {
  if (!Array.isArray(v)) throw new Error("expected a list");
  return v.map(parse);
}
function oneOf<T extends string>(all: readonly T[], v: unknown): T {
  if (!all.includes(v as T)) throw new Error("unexpected word");
  return v as T;
}

function parseUpload(body: unknown): RestoreUpload {
  const v = object(body);
  const partBytes = number(v.partBytes);
  if (partBytes < 1) throw new Error("a part holds something");
  return {
    state: oneOf(["accepting", "finalized", "claimed"], v.state),
    size: number(v.size),
    partBytes,
    received: number(v.received),
    expiresAt: text(v.expiresAt),
  };
}

function parseExport(body: unknown): RestoreExport {
  const v = object(body);
  return {
    organisation: text(v.organisation),
    sites: list(v.sites, text),
    made_at: text(v.made_at),
    made_by: text(v.made_by),
    records: number(v.records),
    files: number(v.files),
    bytes: number(v.bytes),
    version: text(v.version),
    current_version: text(v.current_version),
    older: flag(v.older),
    admins: list(v.admins, (admin) => {
      const { id, name, email } = object(admin);
      return { id: text(id), name: text(name), email: text(email) };
    }),
  };
}

const parseCount = (v: Fields): RestoreCount => ({
  completed: number(v.completed),
  total: number(v.total),
});

function parseProgress(body: unknown): RestoreProgress {
  const v = object(body);
  const state = oneOf(["idle", "restoring", "stopped", "complete"], v.state);
  switch (state) {
    case "restoring": {
      const details = v.details === undefined ? null : object(v.details);
      return {
        state,
        ...parseCount(v),
        ...(v.remaining_seconds === undefined
          ? {}
          : { remaining_seconds: number(v.remaining_seconds) }),
        ...(details
          ? {
              details: {
                organisation: text(details.organisation),
                groups: list(details.groups, (group) => {
                  const fields = object(group);
                  return { name: text(fields.name), ...parseCount(fields) };
                }),
              },
            }
          : {}),
      };
    }
    case "stopped":
      return {
        state,
        reason: oneOf(["no_room", "interrupted", "failed"], v.reason),
        can_retry: flag(v.can_retry),
        ...(v.needed_bytes === undefined
          ? {}
          : { needed_bytes: number(v.needed_bytes) }),
      };
    default:
      return { state };
  }
}

/** The refusal, or null for a body that isn't one. A detail that isn't as agreed is left out. */
function parseError(body: unknown): RestoreError | null {
  if (!isObject(body)) return null;
  const error = ERRORS.find((e) => e === body.error);
  if (!error) return null;
  const known: RestoreError = { error };
  if (Array.isArray(body.files))
    known.files = body.files.flatMap((file) =>
      isObject(file) &&
      typeof file.path === "string" &&
      (file.problem === "changed" || file.problem === "missing")
        ? [{ path: file.path, problem: file.problem }]
        : [],
    );
  const problem = PASSWORD_PROBLEMS.find((p) => p === body.problem);
  if (problem) known.problem = problem;
  for (const name of ["found", "supported"] as const) {
    const value = body[name];
    if (typeof value === "string") known[name] = value;
  }
  for (const name of ["needed_bytes", "free_bytes", "received"] as const) {
    const value = body[name];
    if (typeof value === "number") known[name] = value;
  }
  return known;
}

const done = () => null;

/** How long to wait before a stalled connection counts as lost. A check has no limit: it reads the whole file. */
const LIMITS_MS = { ask: 60_000, part: 120_000 };

export interface RestoreApi {
  /** Gives this browser its cookie, or keeps the one a live upload has. */
  prepare(): Promise<RestoreResult<null>>;
  /** Reserves the room, or answers with the live upload of this size. */
  start(size: number): Promise<RestoreResult<RestoreUpload>>;
  part(
    offset: number,
    bytes: ArrayBuffer,
    signal: AbortSignal,
  ): Promise<RestoreResult<RestoreUpload>>;
  upload(): Promise<RestoreResult<RestoreUpload>>;
  /** Deletes the file from the server. */
  stop(): Promise<RestoreResult<null>>;
  check(): Promise<RestoreResult<RestoreExport>>;
  confirm(request: {
    person_id: string;
    password: string;
  }): Promise<RestoreResult<null>>;
  progress(): Promise<RestoreResult<RestoreProgress>>;
  /** Signs in the browser that started a restore, once it is complete. */
  finish(): Promise<RestoreResult<null>>;
}

export function createRestoreApi(fetchImpl: Fetch = humFetch): RestoreApi {
  const root = "/api/setup/restore";
  const call = createCaller(fetchImpl, parseError);
  const soon = () => AbortSignal.timeout(LIMITS_MS.ask);
  const post = <T>(name: string, parse: (v: unknown) => T, body?: unknown) =>
    call(`${root}/${name}`, { method: "POST", body, signal: soon() }, parse);
  const get = <T>(name: string, parse: (v: unknown) => T) =>
    call(`${root}/${name}`, { method: "GET", signal: soon() }, parse);
  return {
    prepare: () => post("prepare", done),
    start: (size) => post("start", parseUpload, { size }),
    part: (offset, bytes, signal) =>
      createCaller(
        (path, init) =>
          fetchImpl(path, {
            ...init,
            headers: { "content-type": "application/octet-stream" },
            body: bytes,
          }),
        parseError,
      )(
        `${root}/part?offset=${offset}`,
        {
          method: "PUT",
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(LIMITS_MS.part),
          ]),
        },
        parseUpload,
      ),
    upload: () => get("upload", parseUpload),
    stop: () => post("stop", done),
    check: () => call(`${root}/check`, { method: "POST" }, parseExport),
    confirm: (request) => post("confirm", done, request),
    progress: () => get("progress", parseProgress),
    finish: () => post("finish", done),
  };
}
