import {
  type Action,
  assetCommandAction,
  conflictCommandAction,
  flagCommandAction,
  workOrderMoveAction,
} from "@hum/session";
import type { Op } from "./protocol.ts";

interface TableBase {
  table: string;
  /** "self": the row is a site (its id is the site). "site_id": a site table. */
  scope: "self" | "site_id";
}

/**
 * Devices only read it. `addOnly`: an add-only table, whose rows never
 * change. A company-wide table (scope "organisation") reaches every site's
 * pull from its organisation, and the device keeps it apart from any site.
 */
interface ReadOnlyTable extends Omit<TableBase, "scope"> {
  scope: TableBase["scope"] | "organisation";
  ops: readonly [];
  writable: readonly [];
  addOnly?: true;
}

interface WritableTable extends TableBase {
  /** The operations a device may send. */
  ops: readonly [Op, ...Op[]];
  /** The fields a device may set on create or update. */
  writable: readonly string[];
  /** Fields a device may set on create only; an update sending one is refused. */
  createOnly?: readonly string[];
  updateOnly?: readonly string[];
  /**
   * What one of the person's roles at the site must allow, checked when the
   * change arrives. "membership": any member may write (test registries).
   */
  needs: Action | "membership";
  /** The role table row a create needs, when it isn't `needs`. */
  creates?: Action;
  /**
   * With op `command`: each command kind a device may send, and the role
   * table row it needs (instead of `needs`).
   */
  commands?: Readonly<Record<string, Action>>;
}

export type SyncedTable = ReadOnlyTable | WritableTable;

export const SYNC_REGISTRY: readonly SyncedTable[] = [
  // Sites change online only, through the sites API (Foundation rule 6).
  { table: "site", scope: "self", ops: [], writable: [] },
  // A choice on a conflict comes only as a whole command (#76). Pull shows
  // each person the rows Foundation rule 14 lets them see.
  {
    table: "sync_conflict",
    scope: "site_id",
    ops: ["command"],
    writable: [],
    needs: "settleOwnConflict",
    commands: conflictCommandAction,
  },
  // No remove: nothing deletes a location yet, so none is deleted with
  // locations inside.
  {
    table: "location",
    scope: "site_id",
    ops: ["create", "update"],
    writable: ["name", "parent_id"],
    updateOnly: ["code"],
    needs: "editAssetsAndLocations",
  },
  {
    table: "asset",
    scope: "site_id",
    ops: ["create", "update", "command"],
    writable: [
      "name",
      "make",
      "model",
      "serial_number",
      "installed_on",
      "asset_type_id",
      "field_values",
    ],
    createOnly: ["location_id", "parent_id", "state"],
    updateOnly: ["code"],
    needs: "editAssetsAndLocations",
    // State, move, retire and restore come only as whole commands (#71).
    commands: assetCommandAction,
  },
  // Each label PDF a phone handed off, recorded once it uploads (#73). Add
  // only: printing is its own role table row and writes no record.
  {
    table: "label_print",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "handoff",
      "size",
      "stock",
      "cut_guides",
      "label_count",
      "entries",
    ],
    needs: "printQrLabels",
  },
  // A flag's photo, made before the flag that names it (#98). Never changes.
  // Pull shows it, like its flag, to its taker and to handlers.
  {
    table: "equipment_flag_photo",
    scope: "site_id",
    ops: ["create"],
    writable: ["data"],
    needs: "flagEquipment",
  },
  // Equipment flags (#98, Foundation rule 9): raised as a create; edit,
  // withdraw, add, attach and dismiss come only as whole commands. Pull shows
  // each flag to its raiser and to anyone who may handle flags at the site.
  {
    table: "equipment_flag",
    scope: "site_id",
    ops: ["create", "command"],
    writable: ["name", "location_id", "near_asset_id", "note", "photo_id"],
    needs: "flagEquipment",
    commands: flagCommandAction,
  },
  // What each command did to each asset, for Activity and Moved out (#71).
  {
    table: "asset_event",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  // The company's work order sub-types (WO rule 5). Changed online only.
  {
    table: "work_sub_type",
    scope: "organisation",
    ops: [],
    writable: [],
  },
  // Work orders (#155): made by a Planner, fields edited by field (WO rule
  // 19), and every status move only as a whole command with its role row.
  {
    table: "work_order",
    scope: "site_id",
    ops: ["create", "update", "command"],
    writable: [
      "title",
      "work_type",
      "sub_type_id",
      "description",
      "estimated_hours",
    ],
    createOnly: ["asset_id", "location_id", "status"],
    needs: "editWorkOrders",
    creates: "planWorkOrders",
    commands: workOrderMoveAction,
  },
  // Each status a work order entered, with its date, author and reason.
  {
    table: "work_order_event",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
];

/** The role table row a change needs on a writable table, before any command's own. */
export function needsFor(
  entry: Extract<SyncedTable, { needs: unknown }>,
  op: Op,
): Action | "membership" {
  return op === "create" && entry.creates ? entry.creates : entry.needs;
}
