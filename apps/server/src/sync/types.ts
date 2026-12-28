import type { ActorTx, RecordFields } from "@hum/db";
import type { Action } from "@hum/session";
import type { Change, Json, SyncedTableName } from "@hum/sync";
import type { DowntimeError } from "../asset-downtime.ts";
import type { AssetCommandError, SeenOnDevice } from "../assets.ts";
import type { CloseOutDrafting } from "../close-out.ts";
import type { TransferError } from "../part-transfers.ts";
import type { PmError } from "../pms.ts";
import type { TriageCommandError } from "../triage.ts";
import type { WorkOrderCommandError } from "../work-orders.ts";
import { lockLateChoice } from "./shared.ts";

/** One command a change carries, parsed, applied whole or refused whole. */
export interface RecordCommand {
  kind: string;
  apply(
    tx: ActorTx,
    personId: string,
    recordId: string,
    siteId: string,
    madeAt: Date | null,
    now: () => number,
  ): Promise<
    | {
        row: Pick<RecordFields, "version" | "field_versions"> & { id?: string };
      }
    | AssetCommandError
    | DowntimeError
    | WorkOrderCommandError
    | PmError
    | TriageCommandError
    | TransferError
  >;
}

/**
 * The placeholders a site reader's pull is built from, and the Conflict
 * Inbox's own SQL, which reads every table's adapter.
 */
export interface PullSql {
  person: string;
  seesAll: string;
  seesDetails: string;
  handles: string;
  photos: string;
  commentHistory: string;
  purchaseOrders: string;
  /** `conflictViewSql` on row `x` for `viewer`. */
  conflictView(viewer: string): string;
  /** `reviewPurchaseVisibleSql` on row `x`. */
  reviewPurchaseVisible: string;
}

/** What a guest's or Requester's phone pulls of a table: `$1` is the site and `$5` the person. */
export interface RestrictedPull {
  where: string;
  /** Added to the row. */
  row?: string;
  /** The row in place of the stored one less its hidden columns. */
  base?: string;
}

export interface PullRules {
  /** Shown only to its raiser and to whoever handles flags (#98). */
  raisedBy?: boolean;
  /** More of a site reader's filter, after the site, the cursor and `raisedBy`. */
  where?(sql: PullSql): string;
  /** The row a site reader pulls in place of `stored`, the row less its hidden columns. */
  row?(sql: PullSql, stored: string): string;
  /** Added to the row a site reader pulls. */
  more?(sql: PullSql): string;
  /** What a contractor guest pulls (#176). Nothing without it. */
  guest?: RestrictedPull;
  /** What a Requester pulls (#287). Nothing without it. */
  requester?: RestrictedPull;
}

export interface AccessRules {
  /**
   * The work order a change acts on, where a guest assigned to it may make
   * the change (#176). Null by default, so a guest's grant never reaches it.
   */
  guestWorkOrder?(
    tx: ActorTx,
    change: Change,
    person: string,
  ): Promise<string | null> | string | null;
  /** For a guest whose access ended (#177), the work order when `guestWorkOrder` finds none. */
  endedGuestWorkOrder?(
    tx: ActorTx,
    change: Change,
    who: { person_id: string; site_id: string },
  ): Promise<string | null>;
}

export interface PushRules {
  /** The command a change carries, parsed, or null when the table takes none like it. */
  command?(
    fields: Record<string, Json>,
    context: {
      drafting: CloseOutDrafting;
      changeId: string;
      seen: SeenOnDevice;
    },
  ): RecordCommand | null;
  /** What a change needs instead of its registry row. */
  needs?(change: Change): Action | undefined;
  /** A replay must be the very change Hum stored, not only from the same device. */
  exactReplay?(change: Change): boolean;
}

export interface ReviewRules {
  /** Its changes can arrive late and wait in the review queue (#77, WO rule 18). */
  late?: boolean;
  /** The work order an entry belongs to (#177): judged by its status and its asset. */
  entryWorkOrder?(change: Change): string | null;
  /** The work order a late entry is judged by, when not `entryWorkOrder`. */
  reviewOrder?(tx: ActorTx, change: Change): Promise<string | null>;
  /** A Complete command, judged by its own work order when that is a PM's. */
  completion?(change: Change): boolean;
  /** What a late command shows as it was. */
  commandShows?: readonly string[];
  /** A late create may find its record already there. */
  createMayExist?: boolean;
  /**
   * The locks an accept takes before the record's, in the order every
   * writer takes them. By default only a late clash choice's clash.
   */
  lockBeforeAccept?(
    tx: ActorTx,
    conflict: { site_id: string; late_choice: Json },
    sent: Change,
  ): Promise<void>;
}

export interface InboxRules {
  /** The record a clash or review entry shows: SQL on the sync_conflict row `c`. */
  recordSql?: string;
  /**
   * The record a refused change shows, which lists the author's refused
   * changes (WO rule 21): SQL on the sync_change row `ch`.
   */
  refusalSql?: string;
  /** Added to a review entry's `hum_conflict_view` (`visible.item`), on the row named `row`. */
  view?(row: string): { when: string; shows: string };
  /** The record shows only with the entry's details. */
  recordWithDetailOnly?: boolean;
  /** The record's fields a detailed entry shows besides the ones sent. */
  detailFields?: readonly string[];
  /** The work order the entry shows on, from its record. */
  workOrderOf?(record: Record<string, unknown>): string | null;
  /** The purchase order a late entry belongs to: SQL on its sync_change row `sent`. */
  purchaseOrderSql?: string;
}

export interface TableRules {
  pull?: PullRules;
  access?: AccessRules;
  push?: PushRules;
  review?: ReviewRules;
  inbox?: InboxRules;
}

/** A table's sync and Conflict Inbox rules, each missing one filled fail-closed. */
export interface TableAdapter<T extends string = SyncedTableName> {
  readonly table: T;
  readonly pull: PullRules;
  readonly access: Required<AccessRules>;
  readonly push: Required<PushRules>;
  readonly review: Required<ReviewRules>;
  readonly inbox: InboxRules;
}

/** Every synced table's adapter: a table added to `SYNC_REGISTRY` doesn't compile until it has one. */
export type TableAdapterMap = {
  readonly [K in SyncedTableName]: TableAdapter<K>;
};

/**
 * A table's adapter. What a rule leaves out is closed: no guest or
 * Requester pull, no guest grant, no command, no late entry, no work order,
 * and nothing more in the Conflict Inbox.
 */
export function defineTableAdapter<T extends string>(
  table: T,
  {
    pull = {},
    access = {},
    push = {},
    review = {},
    inbox = {},
  }: TableRules = {},
): TableAdapter<T> {
  const entryWorkOrder = review.entryWorkOrder ?? (() => null);
  return {
    table,
    pull,
    access: {
      guestWorkOrder: access.guestWorkOrder ?? (() => null),
      endedGuestWorkOrder: access.endedGuestWorkOrder ?? (async () => null),
    },
    push: {
      command: push.command ?? (() => null),
      needs: push.needs ?? (() => undefined),
      exactReplay: push.exactReplay ?? (() => false),
    },
    review: {
      late: review.late ?? false,
      entryWorkOrder,
      reviewOrder:
        review.reviewOrder ?? (async (_tx, change) => entryWorkOrder(change)),
      completion: review.completion ?? (() => false),
      commandShows: review.commandShows ?? [],
      createMayExist: review.createMayExist ?? false,
      lockBeforeAccept:
        review.lockBeforeAccept ??
        (async (tx, conflict, sent) => {
          await lockLateChoice(tx, conflict, sent);
        }),
    },
    inbox,
  };
}
