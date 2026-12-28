import { isObject, str } from "./parse.ts";
import {
  type PartKitCommand,
  parsePartKitCommand,
} from "./part-reservation-command.ts";
import {
  reservationLines,
  reservationReadiness,
} from "./reservation-client.ts";
import { titleByOf } from "./words-by.ts";
import { isWorkOrderStatus } from "./work-order-lifecycle.ts";

type PickCommand = Extract<PartKitCommand, { kind: "pick_part_reservation" }>;
type ReadyCommand = Extract<PartKitCommand, { kind: "mark_part_kit_ready" }>;
type KitBody = Omit<PickCommand, "kind"> | Omit<ReadyCommand, "kind">;
type Failure =
  | "bad_request"
  | "not_found"
  | "role_refused"
  | "id_taken"
  | "part_reservation_unpicked_quantity"
  | "part_kit_incomplete"
  | "part_kit_staging_spot_required"
  | "work_order_locked";

export function parsePartKitError(body: unknown): { error: Failure } | null {
  if (!isObject(body)) return null;
  switch (body.error) {
    case "bad_request":
    case "not_found":
    case "role_refused":
    case "id_taken":
    case "part_reservation_unpicked_quantity":
    case "part_kit_incomplete":
    case "part_kit_staging_spot_required":
    case "work_order_locked":
      return { error: body.error };
    case "signed_out":
    case "session_ended":
    case "guest_access_ended":
    case "paused":
      return { error: "not_found" };
    default:
      return null;
  }
}

export type KitRequest = (
  path: string,
  signal?: AbortSignal,
  body?: KitBody,
) => Promise<{ value: unknown } | { error: Failure | "unreachable" }>;

function nullable(value: unknown, field: string) {
  return value === null ? null : str(value, field);
}

function timestamp(value: unknown, field: string) {
  const instant = str(value, field);
  if (!Number.isFinite(Date.parse(instant))) throw Error("kit_timestamp");
  return instant;
}

function policyOf(value: unknown) {
  if (
    !isObject(value) ||
    typeof value.allow_reserved_as_kitted !== "boolean" ||
    typeof value.has_storekeeper !== "boolean"
  )
    throw Error("kit_policy");
  return {
    allow_reserved_as_kitted: value.allow_reserved_as_kitted,
    has_storekeeper: value.has_storekeeper,
  };
}

export function parsePartKit(body: unknown, id: string) {
  if (
    !isObject(body) ||
    body.work_order_id !== id ||
    !Array.isArray(body.picks) ||
    typeof body.kit_marked_ready !== "boolean" ||
    typeof body.non_stock_pending !== "boolean"
  )
    throw Error("kit_work_order");
  const seen = new Set<string>();
  return {
    work_order_id: id,
    staging_spot: nullable(body.staging_spot, "kit.staging_spot"),
    kit_marked_ready: body.kit_marked_ready,
    kit_ready_at:
      body.kit_ready_at === null
        ? null
        : timestamp(body.kit_ready_at, "kit.ready_at"),
    kit_ready_by: nullable(body.kit_ready_by, "kit.ready_by"),
    non_stock_pending: body.non_stock_pending,
    policy: policyOf(body.policy),
    readiness: reservationReadiness(body.readiness),
    reservations: reservationLines(body, id),
    picks: body.picks.map((row: unknown) => {
      if (!isObject(row) || row.work_order_id !== id)
        throw Error("kit_pick_order");
      const pick = parsePartKitCommand({
        kind: "pick_part_reservation",
        pick_id: row.id,
        reservation_id: row.reservation_id,
        quantity: row.quantity,
        staging_spot: row.staging_spot,
      });
      if (pick?.kind !== "pick_part_reservation" || seen.has(pick.pick_id))
        throw Error("kit_pick");
      seen.add(pick.pick_id);
      return {
        id: pick.pick_id,
        work_order_id: id,
        reservation_id: pick.reservation_id,
        part_bin_id: str(row.part_bin_id, "pick.part_bin_id"),
        quantity: pick.quantity,
        staging_spot: pick.staging_spot,
        picked_by: str(row.picked_by, "pick.picked_by"),
        picked_at: timestamp(row.picked_at, "pick.picked_at"),
      };
    }),
  };
}

export type PartKit = ReturnType<typeof parsePartKit>;
type AcceptKit = (kit: PartKit) => void;
export type KitRead = { kit: PartKit } | { error: "unavailable" | "failed" };

export type KitScope = { siteId: string; orderId: string; viewerId: string };

export type KitAttempt =
  | "saved"
  | "uncertain"
  | "retry"
  | "stale"
  | "locked"
  | "consolidate"
  | "invalid"
  | "denied"
  | "unavailable"
  | "collision";

type Intent = {
  command: PartKitCommand;
  spot: string | null;
  phase: "sending" | "checking" | "check" | "retry" | "collision";
};

function confirmed(kit: PartKit, intent: Intent, viewerId: string) {
  const { command } = intent;
  if (command.kind === "mark_part_kit_ready")
    return kit.kit_marked_ready && kit.staging_spot === intent.spot;
  return kit.picks.some(
    (pick) =>
      pick.id === command.pick_id &&
      pick.picked_by === viewerId &&
      pick.reservation_id === command.reservation_id &&
      pick.quantity === command.quantity &&
      pick.staging_spot === command.staging_spot,
  );
}

export interface KitJournal {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function partKitClient(request: KitRequest, journal?: KitJournal) {
  const keyOf = ({ siteId, orderId, viewerId }: KitScope) =>
    `hum:part-kit:${JSON.stringify([siteId, orderId, viewerId])}`;
  const pathOf = (id: string) =>
    `/api/work-orders/${encodeURIComponent(id)}/part-kit`;
  const intents = new Map<string, Intent>();
  function pending(scope: KitScope): Intent | undefined {
    const key = keyOf(scope);
    const current = intents.get(key);
    if (current || !journal) return current;
    try {
      const entry: unknown = JSON.parse(journal.getItem(key) ?? "null");
      if (!isObject(entry)) return undefined;
      const command = parsePartKitCommand(entry.command);
      if (!command || (entry.spot !== null && typeof entry.spot !== "string"))
        return undefined;
      // A restarted client checks Hum first, including if it stopped while sending.
      const recovered: Intent = {
        command,
        spot: entry.spot,
        phase: entry.phase === "collision" ? "collision" : "check",
      };
      intents.set(key, recovered);
      return recovered;
    } catch {
      return undefined;
    }
  }

  function remember(key: string, intent: Intent) {
    intents.set(key, intent);
    try {
      journal?.setItem(key, JSON.stringify(intent));
    } catch {
      // This session can still reconcile when local storage is unavailable.
    }
  }

  function forget(scope: KitScope) {
    const key = keyOf(scope);
    intents.delete(key);
    try {
      journal?.removeItem(key);
    } catch {
      // A kept journal will be checked again before sending anything.
    }
  }

  const read = async (id: string, signal?: AbortSignal): Promise<KitRead> => {
    try {
      const answer = await request(pathOf(id), signal);
      if ("value" in answer) return { kit: parsePartKit(answer.value, id) };
      if (answer.error === "not_found" || answer.error === "role_refused")
        return { error: "unavailable" };
    } catch {
      return { error: "failed" };
    }
    return { error: "failed" };
  };

  async function reconcile(
    scope: KitScope,
    accept?: AcceptKit,
  ): Promise<KitAttempt> {
    const intent = pending(scope);
    if (!intent || intent.phase === "sending" || intent.phase === "checking")
      return "uncertain";
    const phase = intent.phase;
    intent.phase = "checking";
    const result = await read(scope.orderId);
    if (intents.get(keyOf(scope)) !== intent) return "unavailable";
    if ("error" in result) {
      intent.phase = phase;
      if (result.error === "unavailable") {
        forget(scope);
        return "unavailable";
      }
      return "uncertain";
    }
    if (confirmed(result.kit, intent, scope.viewerId)) {
      forget(scope);
      accept?.(result.kit);
      return "saved";
    }
    if (phase === "collision") {
      forget(scope);
      return "collision";
    }
    if (
      intent.command.kind === "mark_part_kit_ready" &&
      (result.kit.kit_marked_ready ||
        (intent.command.staging_spot === undefined &&
          result.kit.staging_spot !== intent.spot))
    ) {
      // Sign-off with an empty body now refers to a different shared spot.
      forget(scope);
      return "stale";
    }
    intent.phase = "retry";
    return "retry";
  }

  async function submit(
    scope: KitScope,
    command: PartKitCommand,
    spot: string | null,
    accept?: AcceptKit,
  ): Promise<KitAttempt> {
    const key = keyOf(scope);
    const prior = pending(scope);
    if (prior && prior.phase !== "retry") return "uncertain";
    const intended = prior ?? { command, spot, phase: "sending" };
    intended.phase = "sending";
    remember(key, intended);
    const { kind, ...body } = intended.command;
    try {
      const endpoint = kind === "pick_part_reservation" ? "picks" : "ready";
      const result = await request(
        `${pathOf(scope.orderId)}/${endpoint}`,
        undefined,
        body,
      );
      if (intents.get(key) !== intended) return "unavailable";
      if ("value" in result) {
        const kit = parsePartKit(result.value, scope.orderId);
        if (confirmed(kit, intended, scope.viewerId)) {
          forget(scope);
          accept?.(kit);
          return "saved";
        }
      } else if (result.error === "id_taken") {
        intended.phase = "collision";
        remember(key, intended);
        return reconcile(scope, accept);
      } else if (result.error !== "unreachable") {
        forget(scope);
        switch (result.error) {
          case "role_refused":
            return "denied";
          case "not_found":
            return "unavailable";
          case "bad_request":
            return "invalid";
          case "work_order_locked":
            return "locked";
          case "part_kit_staging_spot_required":
            return "consolidate";
          default:
            return "stale";
        }
      }
    } catch {
      // A malformed success answer also leaves delivery uncertain.
    }
    intended.phase = "check";
    return "uncertain";
  }

  return {
    read,
    pending,
    forget,
    submit,
    reconcile,
    async sitePickList(siteId: string, signal?: AbortSignal) {
      const answer = await request(
        `/api/sites/${encodeURIComponent(siteId)}/pick-list`,
        signal,
      );
      if ("error" in answer) return answer;
      const body = answer.value;
      if (!isObject(body) || !Array.isArray(body.items))
        throw Error("site_pick_list");
      const policy = policyOf(body.policy);
      return {
        policy,
        items: body.items.map((item: unknown) => {
          if (!isObject(item) || !isWorkOrderStatus(item.status))
            throw Error("pick_list_status");
          return {
            ...parsePartKit(
              { ...item, policy },
              str(item.work_order_id, "kit.order"),
            ),
            code: nullable(item.code, "kit.code"),
            title: str(item.title, "kit.title"),
            ...titleByOf(item),
            status: item.status,
          };
        }),
      };
    },
  };
}

export type PartKitClient = ReturnType<typeof partKitClient>;
