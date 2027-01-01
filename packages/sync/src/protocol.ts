import {
  moveReasonProblem,
  type NameplateInput,
  parseNameplateInput,
  placementFields,
} from "@hum/session";

export type Json =
  | string
  | number
  | boolean
  | null
  | Json[]
  | { [key: string]: Json };

/**
 * command: one whole intent on a record, judged by the server at once (an
 * asset's state, move, retire or restore, #71; settling a conflict, #76). Its
 * fields are the command; they never become the record's fields.
 * discard: the person drops one of their changes Hum did not apply (WO rule
 * 21). Its fields are `{ change_id }`; table, record and site are that
 * change's.
 */
export type Op = "create" | "update" | "remove" | "command" | "discard";

export interface OnTheSpotStart {
  person_id: string;
  machine_stopped: boolean;
  /** Stable stop IDs for the running intervals shown on this phone. */
  timer_snapshot: { work_order_id: string; since: string; stop_id: string }[];
}

export interface Change {
  /** Queued before an export restore. Field versions no longer share a history. */
  before_restore?: true | undefined;
  /** Install of the displayed copy when queued. Null means unknown on an
   * updated phone. Older phones omit this field altogether. */
  queued_install?: string | null;
  on_the_spot?: OnTheSpotStart;
  /** Made on the device; the server applies a change_id once. */
  change_id: string;
  table: string;
  record_id: string;
  site_id: string;
  op: Op;
  /** create: initial values. update: only the changed fields. remove: {}. command: the command. */
  fields: Record<string, Json>;
  /** A reviewed asset create references the reading separately from the record fields. */
  nameplate?: NameplateInput;
  /**
   * update: per changed field, the field version this device last saw. An
   * asset's move names its place's two fields the same way (WO rule 19).
   */
  base: Record<string, number>;
  /** Install that supplied an asset move's base or a start's seen_status.
   * Older moves may carry a cursor or `unknown` instead. */
  move_origin?: string;
  made_at: string;
  made_offline?: boolean;
  /** The refused change this one corrects and sends again (WO rule 21). */
  resends?: string;
  /**
   * The author's access generation the device last pulled when the change
   * was made (`PullResponse.access`). A mismatch in either direction
   * sends eligible work to review, including after an export restore.
   */
  access?: number;
  /**
   * For an entry on a work order, the field version of its `status` the
   * device showed when the change was made (#177). A different version while
   * someone else marked it Complete: the author hadn't seen Complete, so the
   * entry arrives late (WO rule 18). A pre-restore entry cannot have seen this Complete.
   * Otherwise, absent means seen.
   */
  seen_status?: number;
  /**
   * Why a work order moves in a locked week (#175): on an update of its
   * placement only, 1 to 500 characters after trimming. The week's change
   * record keeps it, as `PATCH /api/work-orders/:id` does online.
   */
  reason?: string;
}

/**
 * Why a change's `reason` is refused, or null: only an update of a work
 * order's placement carries one, so a reason never reaches another audit
 * entry.
 */
export function reasonProblem(
  change: Pick<Change, "op" | "table" | "fields" | "reason">,
): string | null {
  if (change.reason === undefined) return null;
  if (
    change.op !== "update" ||
    change.table !== "work_order" ||
    !placementFields.some((field) => field in change.fields)
  )
    return "reason_not_allowed";
  const problem = moveReasonProblem(change.reason);
  return problem && `reason_${problem}`;
}

export interface ConflictRef {
  id: string;
  field: string;
}

export type RefusalReason =
  | "not_a_member"
  | "unknown_table"
  | "op_not_allowed"
  /** The person's roles at that site don't allow this write. */
  | "not_allowed"
  | "field_not_writable"
  | "unknown_record"
  | "wrong_site"
  | "invalid"
  /** The change_id is already stored for another person or device. */
  | "change_id_taken"
  /** A choice on a conflict someone settled first (Foundation rule 14). */
  | "settled_first";

/**
 * applied: every field written (or already equal). merged: some fields
 * written, some became conflicts. conflict: every field became a conflict.
 * late: the whole change waits for review as `review_id`. The record is unchanged.
 * refused: the server keeps the change without applying it.
 */
export type Receipt = (
  | {
      change_id: string;
      outcome: "applied" | "merged" | "conflict";
      /** The asset stop Hum already held, which took this one: an on-the-spot create, a recorded stop, or a restart or an answer sent under the ID of either. An answer always names its stop, its own ID too, so nothing has to guess it. */
      downtime_id?: string;
      record_version: number;
      field_versions: Record<string, number>;
      conflicts: ConflictRef[];
    }
  | {
      change_id: string;
      outcome: "late";
      review_id: string;
      record_version: number;
      field_versions: Record<string, number>;
      conflicts: [];
    }
  | {
      change_id: string;
      outcome: "refused";
      reason: RefusalReason;
      detail?: string;
      /**
       * On a second follow-up from one finding (#1701): the work order Hum
       * kept, while the sender may read it. Worked out for each answer and
       * never stored, so a repeat after they lose it names nothing.
       */
      accepted_id?: string;
    }
) & { replayed?: true };

export interface PushRequest {
  changes: Change[];
}

export interface PushResponse {
  receipts: Receipt[];
}

export interface ServerRow {
  id: string;
  version: number;
  field_versions: Record<string, number>;
  [field: string]: Json;
}

export interface SyncedRow {
  table: string;
  row: ServerRow;
}

export interface PullRequest {
  /** One opaque cursor per site the device already holds. */
  cursors: Record<string, string>;
}

export interface PullPage {
  site_id: string;
  cursor: string;
  rows: SyncedRow[];
  more: boolean;
}

export interface PullResponse {
  /** Stable across changes to which records the person can see. */
  install_id?: string;
  /** Every site the person belongs to now. */
  sites: string[];
  pages: PullPage[];
  /** The person's access generation: the device stamps it on each change it makes (`Change.access`). */
  access?: number;
  /**
   * Which of `sites` draft close-outs from a recording now (#165): AI on
   * and Structured close-out on. The phone lets Complete go without the
   * typed fields there while a draft is pending; Hum decides again when the
   * move arrives.
   */
  close_out_drafting?: string[];
}

export const MAX_CHANGES_PER_PUSH = 500;

/** The commands a person may send again after Hum refused them, by table (#1725). */
const RESENDABLE: Readonly<Record<string, readonly string[]>> = {
  work_order: ["complete", "close"],
  work_order_closeout: ["confirm", "confirm_for"],
};
const PERSON_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Whether `again` is the refused command sent again, so it may answer for it
 * (WO rule 21): the same kind and, for a confirm in someone's place, the
 * same technician. One that names nobody, or not a person, answers nothing.
 */
export function sameCommandAgain(
  table: string,
  refused: Readonly<Record<string, unknown>>,
  again: Readonly<Record<string, unknown>>,
): boolean {
  if (
    refused.kind !== again.kind ||
    !RESENDABLE[table]?.includes(String(again.kind))
  )
    return false;
  if (again.kind !== "confirm_for")
    return refused.for === undefined && again.for === undefined;
  return (
    typeof refused.for === "string" &&
    typeof again.for === "string" &&
    PERSON_ID.test(again.for) &&
    refused.for.toLowerCase() === again.for.toLowerCase()
  );
}

export class ProtocolError extends Error {
  override name = "ProtocolError";
}

/**
 * Pull cursors this server did not give out: malformed, or from another
 * server or install. The answer is 400
 * `{ "error": "cursor_refused", "sites": [...] }`.
 */
export class CursorRefused extends Error {
  override name = "CursorRefused";
  readonly sites: readonly string[];

  constructor(sites: readonly string[]) {
    super(
      `cursors for ${sites.join(", ")} are not cursors this server gave out`,
    );
    this.sites = sites;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
const OPS: ReadonlySet<string> = new Set<Op>([
  "create",
  "update",
  "remove",
  "command",
  "discard",
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(path: string, problem: string): never {
  throw new ProtocolError(`${path} ${problem}`);
}

function text(value: unknown, path: string, max = 200): string {
  if (typeof value !== "string" || value.length === 0 || value.length > max)
    fail(path, `must be a string of 1 to ${max} characters`);
  return value;
}

function uuid(value: unknown, path: string): string {
  if (typeof value !== "string" || !UUID.test(value))
    fail(path, "must be a uuid");
  return value.toLowerCase();
}

function parseChange(value: unknown, path: string): Change {
  if (!isObject(value)) fail(path, "must be an object");
  const op = value.op;
  if (typeof op !== "string" || !OPS.has(op))
    fail(`${path}.op`, "must be create, update, remove, command or discard");
  const table = text(value.table, `${path}.table`, 63);
  if (!IDENTIFIER.test(table)) fail(`${path}.table`, "is not a table name");
  const fields = value.fields;
  if (!isObject(fields)) fail(`${path}.fields`, "must be an object");
  for (const key of Object.keys(fields))
    if (!IDENTIFIER.test(key)) fail(`${path}.fields`, `has a bad name ${key}`);
  const base = value.base;
  if (!isObject(base)) fail(`${path}.base`, "must be an object");
  for (const [key, version] of Object.entries(base))
    if (!Number.isSafeInteger(version) || (version as number) < 0)
      fail(`${path}.base.${key}`, "must be a whole number, 0 or more");
  const madeAt = text(value.made_at, `${path}.made_at`, 40);
  if (Number.isNaN(Date.parse(madeAt)))
    fail(`${path}.made_at`, "must be a timestamp");
  if (
    value.made_offline !== undefined &&
    typeof value.made_offline !== "boolean"
  )
    fail(`${path}.made_offline`, "must be a boolean");
  const resends =
    value.resends === undefined
      ? undefined
      : text(value.resends, `${path}.resends`);
  const nameplate =
    value.nameplate === undefined
      ? undefined
      : parseNameplateInput(value.nameplate);
  if (
    nameplate === null ||
    (nameplate && (table !== "asset" || op !== "create"))
  )
    fail(`${path}.nameplate`, "must reference a reading on an asset create");
  let onTheSpot: OnTheSpotStart | undefined;
  if (value.on_the_spot !== undefined) {
    const start = value.on_the_spot;
    if (
      table !== "work_order" ||
      op !== "create" ||
      !isObject(start) ||
      typeof start.machine_stopped !== "boolean" ||
      !Array.isArray(start.timer_snapshot) ||
      start.timer_snapshot.length > MAX_CHANGES_PER_PUSH
    )
      fail(path, "invalid on-the-spot create");
    onTheSpot = {
      person_id: uuid(start.person_id, path),
      machine_stopped: start.machine_stopped,
      timer_snapshot: start.timer_snapshot.map((pause) => {
        if (
          !isObject(pause) ||
          typeof pause.since !== "string" ||
          !Number.isFinite(Date.parse(pause.since))
        )
          fail(path, "invalid timer to pause");
        return {
          work_order_id: uuid(pause.work_order_id, path),
          since: new Date(pause.since).toISOString(),
          stop_id: uuid(pause.stop_id, path),
        };
      }),
    };
  }
  const reason = value.reason;
  if (reason !== undefined && typeof reason !== "string")
    fail(`${path}.reason`, "must be a string");
  const access = value.access;
  if (
    access !== undefined &&
    (!Number.isSafeInteger(access) || (access as number) < 0)
  )
    fail(`${path}.access`, "must be a whole number, 0 or more");
  const seenStatus = value.seen_status;
  if (
    seenStatus !== undefined &&
    (!Number.isSafeInteger(seenStatus) || (seenStatus as number) < 0)
  )
    fail(`${path}.seen_status`, "must be a whole number, 0 or more");
  return {
    ...(value.queued_install === undefined
      ? {}
      : {
          queued_install:
            value.queued_install === null
              ? null
              : uuid(value.queued_install, `${path}.queued_install`),
        }),
    ...(value.before_restore === true ? { before_restore: true as const } : {}),
    change_id: text(value.change_id, `${path}.change_id`),
    table,
    record_id: uuid(value.record_id, `${path}.record_id`),
    site_id: uuid(value.site_id, `${path}.site_id`),
    op: op as Op,
    fields: fields as Record<string, Json>,
    ...(nameplate ? { nameplate } : {}),
    ...(onTheSpot ? { on_the_spot: onTheSpot } : {}),
    base: base as Record<string, number>,
    ...(value.move_origin === undefined
      ? {}
      : { move_origin: text(value.move_origin, `${path}.move_origin`) }),
    made_at: madeAt,
    ...(typeof value.made_offline === "boolean"
      ? { made_offline: value.made_offline }
      : {}),
    ...(resends === undefined ? {} : { resends }),
    ...(access === undefined ? {} : { access: access as number }),
    ...(seenStatus === undefined ? {} : { seen_status: seenStatus as number }),
    ...(reason === undefined ? {} : { reason }),
  };
}

export function parsePushRequest(body: unknown): PushRequest {
  if (!isObject(body) || !Array.isArray(body.changes))
    fail("body.changes", "must be a list");
  if (body.changes.length > MAX_CHANGES_PER_PUSH)
    fail("body.changes", `must hold at most ${MAX_CHANGES_PER_PUSH} changes`);
  return {
    changes: body.changes.map((c, i) => parseChange(c, `changes[${i}]`)),
  };
}

export function parsePullRequest(body: unknown): PullRequest {
  if (!isObject(body) || !isObject(body.cursors))
    fail("body.cursors", "must be an object");
  const cursors: Record<string, string> = {};
  for (const [site, cursor] of Object.entries(body.cursors)) {
    if (typeof cursor !== "string" || cursor.length > 200)
      fail(`cursors.${site}`, "must be a cursor string");
    cursors[uuid(site, "cursors key")] = cursor;
  }
  return { cursors };
}
