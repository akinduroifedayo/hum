import { t } from "@hum/i18n/session";
import { criticalityOf, sameAnswers } from "./asset-criticality.ts";
import type { CriticalityAnswers } from "./asset-types.ts";
import {
  type AssetState,
  type AssetTree,
  assetStateLabels,
  isAssetState,
  type TreeAsset,
} from "./assets.ts";
import type { TreeLocation } from "./locations.ts";
import { isObject, role, SessionViewError, str } from "./parse.ts";
import type { Action, Role } from "./roles.ts";

/**
 * Asset states, moves, retiring and restoring (#71, Assets rules 2 and 3,
 * Foundation rule 11). Each is one command, judged whole by the server: the
 * web sends it to `POST /api/assets/:id/<kind>`, a phone queues it as one
 * sync change with op `command` and the command as its fields.
 */

export type LiveAssetState = Exclude<AssetState, "retired">;

/** The states Change state offers; Retire and Restore are their own commands. */
export const liveAssetStates: readonly LiveAssetState[] = [
  "in_service",
  "out_of_service",
  "in_storage",
];

/** Where an asset sits: directly in a location, or under a parent asset there. */
export interface AssetPlace {
  location_id: string;
  parent_id: string | null;
}

/** The asset's own fields that hold its place. */
export const assetPlaceFields = [
  "location_id",
  "parent_id",
] as const satisfies readonly (keyof AssetPlace)[];

/**
 * Each command names what the person saw (`from`, `child_ids`), so one that
 * arrives after the asset changed under it is refused instead of guessed at.
 */
export type AssetCommand =
  | {
      kind: "state";
      from: LiveAssetState;
      to: LiveAssetState;
      reason: string | null;
    }
  | { kind: "move"; from: AssetPlace; to: AssetPlace }
  | {
      kind: "retire";
      reason: string;
      /** What happens to the child assets in use: move up to its place, or retire too. */
      children: "move_up" | "retire";
      /** The child assets in use the confirm listed. */
      child_ids: string[];
    }
  | { kind: "restore"; reason: string }
  /**
   * Score criticality (#72): all four answers at once. `from` is the answers
   * the person saw (null: Not scored), so a score made on old answers is
   * refused unless the stored answers already match `to`.
   */
  | {
      kind: "score";
      from: CriticalityAnswers | null;
      to: CriticalityAnswers;
    };

export type AssetCommandKind = AssetCommand["kind"];

/** The role table row behind each command (Restore needs the Retire row). */
export const assetCommandAction = {
  state: "moveAsset",
  move: "moveAsset",
  retire: "retireAsset",
  restore: "retireAsset",
  score: "scoreCriticality",
} as const satisfies Record<AssetCommandKind, Action>;

export const assetCommandKinds = Object.keys(
  assetCommandAction,
) as AssetCommandKind[];

export const MAX_ASSET_REASON_LENGTH = 500;

export type AssetReasonProblem = "blank" | "too_long";

/** The reason a command carries, if its kind has one (Score and Move don't). */
export function commandReason(
  command: AssetCommand,
): { text: string | null; required: boolean } | null {
  switch (command.kind) {
    case "state":
      return { text: command.reason, required: false };
    case "retire":
    case "restore":
      return { text: command.reason, required: true };
    default:
      return null;
  }
}

/** Retire and Restore need a reason; a state change may have one. */
export function assetReasonProblem(
  text: string | null,
  required: boolean,
): AssetReasonProblem | null {
  const trimmed = (text ?? "").trim();
  if (trimmed === "") return required ? "blank" : null;
  return [...trimmed].length > MAX_ASSET_REASON_LENGTH ? "too_long" : null;
}

/** The stored reason: trimmed, null when blank. */
export function assetReasonValue(text: string | null): string | null {
  const trimmed = (text ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REASON_TEXT = 4 * MAX_ASSET_REASON_LENGTH;

const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isText = (v: unknown): v is string =>
  typeof v === "string" && v.length <= MAX_REASON_TEXT && !v.includes("\0");
const isLive = (v: unknown): v is LiveAssetState =>
  (liveAssetStates as readonly unknown[]).includes(v);

const COMMAND_KEYS: Record<AssetCommandKind, readonly string[]> = {
  state: ["kind", "from", "to", "reason"],
  move: ["kind", "from", "to"],
  retire: ["kind", "reason", "children", "child_ids"],
  restore: ["kind", "reason"],
  score: ["kind", "from", "to"],
};

function readPlace(value: unknown): AssetPlace | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !("location_id" in value) || !("parent_id" in value))
    return null;
  const { location_id, parent_id } = value;
  if (!isId(location_id) || (parent_id !== null && !isId(parent_id)))
    return null;
  return {
    location_id: location_id.toLowerCase(),
    parent_id: parent_id === null ? null : parent_id.toLowerCase(),
  };
}

/**
 * Reads a command from the wire (an API body with its route's kind, or a
 * sync change's fields), or null when it isn't exactly one. Reasons are
 * checked separately, so a person is told which problem it has.
 */
export function parseAssetCommand(value: unknown): AssetCommand | null {
  if (!isObject(value)) return null;
  const kind = value.kind;
  if (!(assetCommandKinds as unknown[]).includes(kind)) return null;
  const allowed = COMMAND_KEYS[kind as AssetCommandKind];
  if (Object.keys(value).some((k) => !allowed.includes(k))) return null;
  switch (kind as AssetCommandKind) {
    case "state": {
      const { from, to } = value;
      const reason = value.reason ?? null;
      if (!isLive(from) || !isLive(to) || from === to) return null;
      if (reason !== null && !isText(reason)) return null;
      return { kind: "state", from, to, reason };
    }
    case "move": {
      const from = readPlace(value.from);
      const to = readPlace(value.to);
      if (!from || !to) return null;
      return { kind: "move", from, to };
    }
    case "retire": {
      const { reason, children, child_ids } = value;
      if (!isText(reason)) return null;
      if (children !== "move_up" && children !== "retire") return null;
      if (!Array.isArray(child_ids) || !child_ids.every(isId)) return null;
      const ids = [...new Set(child_ids.map((id) => id.toLowerCase()))];
      return { kind: "retire", reason, children, child_ids: ids };
    }
    case "restore": {
      if (!isText(value.reason)) return null;
      return { kind: "restore", reason: value.reason };
    }
    case "score": {
      if (!("from" in value)) return null;
      const from = criticalityOf(value.from);
      const to = criticalityOf(value.to);
      if (!to || (value.from !== null && !from)) return null;
      return { kind: "score", from, to };
    }
  }
}

export type AssetEventKind =
  | "state"
  | "move"
  | "retire"
  | "restore"
  | "moved_with_parent"
  | "moved_up"
  | "retired_with_parent";

/**
 * One asset's part in a command, kept for good (`asset_event`). Places are
 * ids, so renames and later moves never change what it says.
 */
export interface AssetEvent {
  id: string;
  site_id: string;
  asset_id: string;
  kind: AssetEventKind;
  /** For a kind ending in `_with_parent` or `moved_up`: the asset the command was on. */
  cause_asset_id: string | null;
  from_state: AssetState;
  to_state: AssetState;
  from_location_id: string;
  from_parent_id: string | null;
  to_location_id: string;
  to_parent_id: string | null;
  reason: string | null;
  /** A retire: where the child assets in use went, and how many. */
  children: "moved_up" | "retired" | null;
  child_count: number | null;
  role: Role;
  company_role: boolean;
  actor_name: string;
  /** ISO 8601, server time. */
  created_at: string;
}

const EVENT_KINDS: readonly AssetEventKind[] = [
  "state",
  "move",
  "retire",
  "restore",
  "moved_with_parent",
  "moved_up",
  "retired_with_parent",
];

function nullableId(value: unknown, path: string): string | null {
  return value === null || value === undefined ? null : str(value, path);
}

function stateOf(value: unknown, path: string): AssetState {
  if (!isAssetState(value))
    throw new SessionViewError(`${path} is not an asset state`);
  return value;
}

/** Reads an event from JSON (an API answer or a phone's synced row), or throws SessionViewError. */
export function parseAssetEvent(body: unknown, path = "event"): AssetEvent {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  const kind = EVENT_KINDS.find((k) => k === body.kind);
  if (!kind) throw new SessionViewError(`${path}.kind is not an event kind`);
  const children =
    body.children === "moved_up" || body.children === "retired"
      ? body.children
      : null;
  const count = body.child_count;
  if (typeof body.company_role !== "boolean")
    throw new SessionViewError(`${path}.company_role is not true or false`);
  const createdAt = str(body.created_at, `${path}.created_at`);
  if (Number.isNaN(Date.parse(createdAt)))
    throw new SessionViewError(`${path}.created_at is not a time`);
  return {
    id: str(body.id, `${path}.id`),
    site_id: str(body.site_id, `${path}.site_id`),
    asset_id: str(body.asset_id, `${path}.asset_id`),
    kind,
    cause_asset_id: nullableId(body.cause_asset_id, `${path}.cause_asset_id`),
    from_state: stateOf(body.from_state, `${path}.from_state`),
    to_state: stateOf(body.to_state, `${path}.to_state`),
    from_location_id: str(body.from_location_id, `${path}.from_location_id`),
    from_parent_id: nullableId(body.from_parent_id, `${path}.from_parent_id`),
    to_location_id: str(body.to_location_id, `${path}.to_location_id`),
    to_parent_id: nullableId(body.to_parent_id, `${path}.to_parent_id`),
    reason: body.reason == null ? null : str(body.reason, `${path}.reason`),
    children,
    child_count:
      children !== null && typeof count === "number" && count > 0
        ? count
        : null,
    role: role(body.role, `${path}.role`),
    company_role: body.company_role,
    actor_name: str(body.actor_name, `${path}.actor_name`),
    created_at: new Date(createdAt).toISOString(),
  };
}

/** A synced row as an event, or null when it isn't one (a phone's store). */
export function assetEventOf(row: unknown): AssetEvent | null {
  try {
    return parseAssetEvent(row);
  } catch (err) {
    if (err instanceof SessionViewError) return null;
    throw err;
  }
}

/** A place an event names, as `GET .../activity` resolves it now. */
export interface ActivityName {
  name: string;
  code: string;
}

/** `GET /api/assets/:id/activity` and `GET /api/locations/:id/activity`. */
export interface AssetActivity {
  /** Newest first. */
  events: AssetEvent[];
  /** Every asset and location the events name, by id, as they are named now. */
  names: Record<string, ActivityName>;
}

export function parseAssetActivity(body: unknown): AssetActivity {
  if (!isObject(body) || !Array.isArray(body.events) || !isObject(body.names))
    throw new SessionViewError("activity is not an object of events");
  const names: Record<string, ActivityName> = {};
  for (const [id, value] of Object.entries(body.names)) {
    if (!isObject(value))
      throw new SessionViewError(`names.${id} is not an object`);
    names[id] = {
      name: str(value.name, `names.${id}.name`),
      code: str(value.code, `names.${id}.code`),
    };
  }
  return {
    events: body.events.map((e, i) => parseAssetEvent(e, `events[${i}]`)),
    names,
  };
}

/** A move shows in its old place's list for 7 days, then only in Activity (Foundation rule 11). */
export const MOVED_OUT_MS = 7 * 24 * 60 * 60 * 1000;

export function movedOutUntil(event: Pick<AssetEvent, "created_at">): Date {
  return new Date(Date.parse(event.created_at) + MOVED_OUT_MS);
}

/** Whether a move is inside its 7 days: shown up to, never at, the moment they end. */
export function movedOutShows(
  event: Pick<AssetEvent, "created_at">,
  now: Date,
): boolean {
  return now.getTime() < movedOutUntil(event).getTime();
}

const PLACE_KINDS: readonly AssetEventKind[] = ["move", "moved_up"];

/** A location's or a parent asset's place in a tree, as events name it. */
export type PlaceRef =
  | { kind: "location"; id: string }
  | { kind: "asset"; id: string };

/** Whether the event took its asset out of `place` (it changed place itself, not carried along). */
export function leftPlace(event: AssetEvent, place: PlaceRef): boolean {
  if (!PLACE_KINDS.includes(event.kind)) return false;
  return place.kind === "location"
    ? event.from_location_id === place.id &&
        (event.to_location_id !== place.id ||
          (event.from_parent_id === null && event.to_parent_id !== null))
    : event.from_parent_id === place.id && event.to_parent_id !== place.id;
}

/** Whether the event brought its asset into `place`. */
export function enteredPlace(event: AssetEvent, place: PlaceRef): boolean {
  if (!PLACE_KINDS.includes(event.kind)) return false;
  return place.kind === "location"
    ? event.to_location_id === place.id &&
        (event.from_location_id !== place.id ||
          (event.from_parent_id !== null && event.to_parent_id === null))
    : event.to_parent_id === place.id && event.from_parent_id !== place.id;
}

/**
 * The `Moved out` group of a place: the latest move out of it per asset,
 * within its 7 days, for assets not back in it now. Newest first.
 */
export function movedOutOf(
  events: readonly AssetEvent[],
  place: PlaceRef,
  now: Date,
  isHere: (event: AssetEvent) => boolean,
): AssetEvent[] {
  const latest = new Map<string, AssetEvent>();
  for (const event of events)
    if (leftPlace(event, place) && movedOutShows(event, now)) {
      const seen = latest.get(event.asset_id);
      if (!seen || seen.created_at < event.created_at)
        latest.set(event.asset_id, event);
    }
  return [...latest.values()]
    .filter((event) => !isHere(event))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

const MOVE_KINDS: readonly AssetEventKind[] = [
  "move",
  "moved_up",
  "moved_with_parent",
];

/** The asset's latest change of place, while it is inside its 7 days. */
export function recentArrival(
  events: readonly AssetEvent[],
  assetId: string,
  now: Date,
): AssetEvent | null {
  let latest: AssetEvent | null = null;
  for (const event of events)
    if (
      event.asset_id === assetId &&
      MOVE_KINDS.includes(event.kind) &&
      (!latest || latest.created_at < event.created_at)
    )
      latest = event;
  return latest && movedOutShows(latest, now) ? latest : null;
}

/** The event that retired the asset, when it is Retired; null for one retired before #71. */
export function retirement(
  events: readonly AssetEvent[],
  assetId: string,
): AssetEvent | null {
  let latest: AssetEvent | null = null;
  for (const event of events)
    if (
      event.asset_id === assetId &&
      (event.kind === "retire" || event.kind === "retired_with_parent") &&
      (!latest || latest.created_at < event.created_at)
    )
      latest = event;
  return latest;
}

/** Names direct child assets and deeper descendants distinctly in lifecycle confirmations. */
export function assetChildrenDescription(
  direct: number,
  total: number,
): string {
  const children = t(
    "session.asset-lifecycle.assetChildrenDescription.children",
    { count: direct },
  );
  const deeper = total - direct;
  return deeper > 0
    ? t(
        direct === 1
          ? "session.asset-lifecycle.assetChildrenDescription.underIt"
          : "session.asset-lifecycle.assetChildrenDescription.underThem",
        { children, count: deeper },
      )
    : children;
}

/** The assets a Retire confirm lists, and what each choice changes. */
export interface RetirePlan<A extends TreeAsset> {
  /** Direct child assets not already Retired: the ones `child_ids` names. */
  children: A[];
  /** Every child asset in use below it, at any depth: what Retire these too retires. */
  inUseBelow: number;
}

export function retirePlan<A extends TreeAsset>(
  childrenOf: (id: string) => readonly A[],
  assetId: string,
): RetirePlan<A> {
  const children = childrenOf(assetId).filter((a) => a.state !== "retired");
  let inUseBelow = 0;
  const stack = [...children];
  for (let next = stack.pop(); next; next = stack.pop()) {
    inUseBelow++;
    for (const child of childrenOf(next.id))
      if (child.state !== "retired") stack.push(child);
  }
  return { children, inUseBelow };
}

/**
 * What a phone shows before the server answers: each queued command applied
 * in order to its copy of the site's assets, the way the server will apply
 * it (children move with a moved parent; Retire moves up or retires them).
 * A command that no longer fits what the phone holds is skipped; the server
 * will refuse it, and the asset shows Needs review.
 */
export function applyAssetCommands<A extends TreeAsset>(
  assets: readonly A[],
  commands: readonly { asset_id: string; command: AssetCommand }[],
): A[] {
  if (commands.length === 0) return [...assets];
  const byId = new Map(assets.map((a) => [a.id, { ...a }]));
  const childrenOf = (id: string) =>
    [...byId.values()].filter((a) => a.parent_id === id);
  const below = (id: string): A[] => {
    const out: A[] = [];
    const stack = childrenOf(id);
    for (let next = stack.pop(); next; next = stack.pop()) {
      out.push(next);
      stack.push(...childrenOf(next.id));
    }
    return out;
  };
  for (const { asset_id, command } of commands) {
    const asset = byId.get(asset_id);
    if (!asset) continue;
    switch (command.kind) {
      case "state":
        if (asset.state !== command.from) break;
        asset.state = command.to;
        break;
      case "move": {
        if (
          asset.state === "retired" ||
          asset.location_id !== command.from.location_id ||
          asset.parent_id !== command.from.parent_id
        )
          break;
        const carried = below(asset.id);
        if (carried.some((a) => a.id === command.to.parent_id)) break;
        asset.location_id = command.to.location_id;
        asset.parent_id = command.to.parent_id;
        for (const child of carried) child.location_id = command.to.location_id;
        break;
      }
      case "retire": {
        if (asset.state === "retired") break;
        if (command.children === "move_up") {
          for (const child of childrenOf(asset.id))
            if (child.state !== "retired") child.parent_id = asset.parent_id;
        } else {
          for (const child of below(asset.id)) child.state = "retired";
        }
        asset.state = "retired";
        break;
      }
      case "restore": {
        const parent = asset.parent_id ? byId.get(asset.parent_id) : undefined;
        if (asset.state !== "retired" || parent?.state === "retired") break;
        asset.state = "in_storage";
        break;
      }
      case "score": {
        const now = asset.criticality ?? null;
        if (asset.state === "retired" || !sameAnswers(now, command.from)) break;
        asset.criticality = { ...command.to };
        break;
      }
    }
  }
  return assets.map((a) => byId.get(a.id) as A);
}

/** How an event's place reads: the parent asset it sat under, else its location. */
export function eventPlace(
  event: AssetEvent,
  side: "from" | "to",
): { kind: "location" | "asset"; id: string } {
  const parent =
    event.kind === "moved_with_parent"
      ? null
      : side === "from"
        ? event.from_parent_id
        : event.to_parent_id;
  if (parent) return { kind: "asset", id: parent };
  return {
    kind: "location",
    id: side === "from" ? event.from_location_id : event.to_location_id,
  };
}

/** `Dana Reyes, Manager` or, for a company-level role, `Dana Reyes, Manager (company)`. */
export function eventActor(event: AssetEvent): string {
  return `${event.actor_name}, ${event.role}${event.company_role ? t("session.asset-lifecycle.eventActor") : ""}`;
}

export interface EventLine {
  title: string;
  /** The reason in quotes, or what happened to child assets. */
  detail: string | null;
}

/**
 * The words for an event in an Activity list. `seenFrom` is the record the
 * list is on: the asset itself, or a place it left or entered. `nameOf`
 * names an asset or location as it is now.
 */
export function assetEventLine(
  event: AssetEvent,
  seenFrom: { kind: "asset" | "location"; id: string },
  nameOf: (id: string) => string,
): EventLine {
  const from = nameOf(eventPlace(event, "from").id);
  const to = nameOf(eventPlace(event, "to").id);
  const quoted = event.reason ? `“${event.reason}”` : null;
  const cause = event.cause_asset_id ? nameOf(event.cause_asset_id) : "";
  if (seenFrom.id !== event.asset_id) {
    const asset = nameOf(event.asset_id);
    const place = seenFrom as PlaceRef;
    if (leftPlace(event, place))
      return {
        title: t("session.asset-lifecycle.assetEventLine.title", { asset, to }),
        detail: null,
      };
    if (enteredPlace(event, place))
      return {
        title: t("session.asset-lifecycle.assetEventLine.title.2", {
          asset,
          from,
        }),
        detail: null,
      };
  }
  switch (event.kind) {
    case "state":
      return {
        title: `${assetStateLabels[event.from_state]} → ${assetStateLabels[event.to_state]}`,
        detail: quoted,
      };
    case "move":
      return {
        title: t("session.asset-lifecycle.assetEventLine.title.3", {
          from,
          to,
        }),
        detail: null,
      };
    case "moved_with_parent":
      return {
        title: t("session.asset-lifecycle.assetEventLine.title.4", {
          cause,
          to,
        }),
        detail: null,
      };
    case "moved_up":
      return {
        title: t("session.asset-lifecycle.assetEventLine.title.5", { to }),
        detail: t("session.asset-lifecycle.assetEventLine.detail", { cause }),
      };
    case "retire":
      return {
        title: t("session.asset-lifecycle.assetEventLine.title.6"),
        detail: [quoted, retiredChildrenLine(event, nameOf)]
          .filter(Boolean)
          .join(" "),
      };
    case "retired_with_parent":
      return {
        title: t("session.asset-lifecycle.assetEventLine.title.7", { cause }),
        detail: quoted,
      };
    case "restore":
      return {
        title: t("session.asset-lifecycle.assetEventLine.title.8"),
        detail: quoted,
      };
  }
}

/** `Its 2 child assets moved up to Line 3.` on a retire, or null with none. */
export function retiredChildrenLine(
  event: AssetEvent,
  nameOf: (id: string) => string,
): string | null {
  if (!event.children || !event.child_count) return null;
  const count = event.child_count;
  return event.children === "moved_up"
    ? t("session.asset-lifecycle.retiredChildrenLine", {
        count,
        nameOf: nameOf(eventPlace(event, "to").id),
      })
    : t("session.asset-lifecycle.retiredChildrenLine.2", { count });
}

/** One place the Move dialog offers: a location, or an asset to sit under. */
export interface AssetMoveTarget {
  kind: "location" | "asset";
  id: string;
  name: string;
  /** Null for a place made offline that hasn't uploaded yet. */
  code: string | null;
  /** Indent: locations by their depth, assets one more than their parent. */
  depth: number;
  place: AssetPlace;
  /** Where the asset is now. */
  here: boolean;
}

/**
 * Every place the asset can move to, in tree order: each location, then the
 * assets in it. The asset itself, its child assets and Retired assets aren't
 * offered (#53 Move). A query keeps the places whose name or code has every
 * word, with the place it is now.
 */
export function moveTargets<
  A extends TreeAsset,
  L extends TreeLocation & { code: string | null },
>(tree: AssetTree<A, L>, asset: A, query: string): AssetMoveTarget[] {
  const carried = new Set<string>([asset.id]);
  const stack = [...tree.children(asset.id)];
  for (let next = stack.pop(); next; next = stack.pop()) {
    carried.add(next.id);
    stack.push(...tree.children(next.id));
  }
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = (name: string, code: string | null) => {
    const text = `${name} ${code ?? ""}`.toLocaleLowerCase();
    return words.every((w) => text.includes(w));
  };
  const out: AssetMoveTarget[] = [];
  const places = [...tree.locations.children(null)]
    .reverse()
    .map((row) => ({ row, depth: 0 }));
  for (let next = places.pop(); next; next = places.pop()) {
    const { row, depth } = next;
    const here = asset.location_id === row.id && asset.parent_id === null;
    if (here || matches(row.name, row.code))
      out.push({
        kind: "location",
        id: row.id,
        name: row.name,
        code: row.code,
        depth,
        place: { location_id: row.id, parent_id: null },
        here,
      });
    for (const { asset: under, depth: below } of tree.parentChoices(row.id)) {
      if (carried.has(under.id) || under.state === "retired") continue;
      const isHere = asset.parent_id === under.id;
      if (!isHere && !matches(under.name, under.code)) continue;
      out.push({
        kind: "asset",
        id: under.id,
        name: under.name,
        code: under.code,
        depth: depth + below + 1,
        place: { location_id: row.id, parent_id: under.id },
        here: isHere,
      });
    }
    for (const child of [...tree.locations.children(row.id)].reverse())
      places.push({ row: child, depth: depth + 1 });
  }
  return out;
}

/** The name of where an asset sits: its parent asset, else its location. */
export function placeName<A extends TreeAsset, L extends TreeLocation>(
  tree: AssetTree<A, L>,
  place: AssetPlace,
): string {
  if (place.parent_id) return tree.get(place.parent_id)?.name ?? "";
  return tree.locations.get(place.location_id)?.name ?? "";
}

/**
 * The asset's `recentArrival`, with the name of where it came from; null when
 * that place has since been removed, and only Activity still names it.
 */
export function namedArrival<A extends TreeAsset, L extends TreeLocation>(
  tree: AssetTree<A, L>,
  events: readonly AssetEvent[],
  assetId: string,
  now: Date,
): { event: AssetEvent; from: string } | null {
  const event = recentArrival(events, assetId, now);
  if (!event) return null;
  const from = placeName(tree, {
    location_id: event.from_location_id,
    parent_id: event.from_parent_id,
  });
  return from ? { event, from } : null;
}

/**
 * The rows of a place's `Moved out` group. An asset since removed has none;
 * `to` is null when the place it went to has since been removed.
 */
export function movedOutRows<A extends TreeAsset, L extends TreeLocation>(
  tree: AssetTree<A, L>,
  events: readonly AssetEvent[],
  place: PlaceRef,
  now: Date,
): { event: AssetEvent; asset: A; to: string | null }[] {
  return movedOutOf(events, place, now, (event) => {
    const asset = tree.get(event.asset_id);
    return place.kind === "location"
      ? asset?.location_id === place.id &&
          (event.from_location_id !== event.to_location_id ||
            asset.parent_id === null)
      : asset?.parent_id === place.id;
  }).flatMap((event) => {
    const asset = tree.get(event.asset_id);
    if (!asset) return [];
    const to = placeName(tree, {
      location_id: event.to_location_id,
      parent_id: event.to_parent_id,
    });
    return [{ event, asset, to: to || null }];
  });
}

/** When something happened, in the site's time zone: the day (`2 Dec`), the time, and whether it was today. */
export function whenParts(
  iso: string,
  now: Date,
  timeZone: string,
): { today: boolean; day: string; time: string } {
  const at = new Date(iso);
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(d);
  return {
    today: day(at) === day(now),
    day: dayText(at, timeZone),
    time: new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(at),
  };
}

/** `9 Dec`: the day a Moved out row stops showing, in the site's time zone. */
export function dayText(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
  }).format(at);
}
