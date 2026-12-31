import { isObject, str } from "./parse.ts";
import type { PartKitClient } from "./part-kit-client.ts";
import type {
  PartReservationCommand,
  PartShortageFill,
  PartShortageSource,
  ReviewedShortageFill,
} from "./part-reservation-command.ts";
import { parsePartsError, parsePartsList } from "./parts.ts";
import type { ReservationSource, ShortageFills } from "./reservation-panel.ts";
import { partsRequired } from "./reservation-view.ts";
import { titleByOf } from "./words-by.ts";
import { isReadinessCheck, readinessOf } from "./work-order-readiness.ts";

function amount(value: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    !Number.isSafeInteger(Math.round(value * 1000))
  )
    throw Error("reservation_quantity");
  return value;
}
export function reservationLines(body: unknown, orderId: string) {
  if (!isObject(body) || !Array.isArray(body.reservations))
    throw Error("missing_reservations");
  const seen = new Set<string>();
  return body.reservations.map((r: unknown) => {
    if (!isObject(r) || r.work_order_id !== orderId)
      throw Error("reservation_order");
    const id = str(r.id, "reservation.id");
    const requested = amount(r.requested),
      reserved = amount(r.reserved),
      picked = amount(r.picked),
      shortage = amount(r.shortage);
    if (
      !id ||
      seen.has(id) ||
      Math.round(requested * 1000) !==
        Math.round(reserved * 1000) +
          Math.round(picked * 1000) +
          Math.round(shortage * 1000)
    )
      throw Error("invalid_reservation");
    seen.add(id);
    return {
      id,
      work_order_id: orderId,
      moved_from_id: r.moved_from_id,
      queue_position: r.queue_position,
      part_bin_id: str(r.part_bin_id, "part_bin_id"),
      requested,
      reserved,
      picked,
      shortage,
    };
  });
}
export function reservationReadiness(value: unknown) {
  if (
    !Array.isArray(value) ||
    !value.every(
      (check: unknown) =>
        isObject(check) &&
        isReadinessCheck(check.check) &&
        typeof check.met === "boolean",
    )
  )
    throw Error("reservation_readiness");
  const readiness = readinessOf(value);
  if (readiness.length !== value.length) throw Error("duplicate_check");
  return readiness;
}
function snapshot(body: unknown, ids: string[]) {
  if (
    !isObject(body) ||
    !Array.isArray(body.work_orders) ||
    body.work_orders.length !== ids.length
  )
    throw Error("reservation_snapshot");
  const jobs: unknown[] = body.work_orders;
  return {
    work_orders: ids.map((id) => {
      const row = jobs.find((j) => isObject(j) && j.id === id);
      if (!isObject(row)) throw Error("reservation_snapshot");
      return {
        id,
        readiness: reservationReadiness(row.readiness),
        reservations: reservationLines(row, id),
      };
    }),
  };
}
/** Who holds, unpicked, what this job lacks. */
function shortageSources(body: unknown): PartShortageSource[] {
  if (!isObject(body) || !Array.isArray(body.sources))
    throw Error("shortage_sources");
  return body.sources.map((s: unknown) => {
    if (!isObject(s) || !isObject(s.work_order)) throw Error("shortage_source");
    const reserved = amount(s.reserved);
    const quantity = amount(s.quantity);
    if (quantity <= 0 || quantity > reserved) throw Error("shortage_source");
    const job = s.work_order;
    return {
      demand_id: str(s.demand_id, "demand_id"),
      source_id: str(s.source_id, "source_id"),
      part_bin_id: str(s.part_bin_id, "part_bin_id"),
      reserved,
      quantity,
      work_order: {
        id: str(job.id, "work_order.id"),
        code: job.code === null ? null : str(job.code, "work_order.code"),
        title: str(job.title, "work_order.title"),
        ...titleByOf(job),
      },
    };
  });
}
/**
 * What came of a fill or move already sent, by its own id (#1766). `stale`
 * only once Hum has made sure no copy of it can be saved later. The change
 * itself is never sent again. `null` when Hum answered neither.
 */
function resolved(answer: unknown): "saved" | "stale" | null {
  if (!isObject(answer)) return null;
  if (answer.outcome === "saved") return "saved";
  return answer.outcome === "not_saved" ? "stale" : null;
}
/** Filling a shortage (#1704). */
function shortageFills(
  orderId: string,
  read: { sources: readonly PartShortageSource[]; failed: boolean },
  send: (path: string, body: PartShortageFill) => Promise<unknown>,
  current: () => boolean,
  reread: () => Promise<ShortageFills>,
): ShortageFills {
  const path = `/api/work-orders/${encodeURIComponent(orderId)}/part-shortage-fills`;
  const wire = (c: ReviewedShortageFill): PartShortageFill => ({
    fill_id: c.reservation_id,
    demand_id: c.demand_id,
    source_id: c.source_id,
    quantity: c.quantity,
  });
  const both = (c: ReviewedShortageFill) => [c.source_work_order_id, orderId];
  let reviewed: { token: string; command: string } | undefined;
  const outcome: ShortageFills["outcome"] = async (command) => {
    if (!current()) return "unknown";
    const answer = await send(`${path}/resolve`, wire(command));
    if (!current()) return "unknown";
    return resolved(answer) ?? "refused";
  };
  return {
    ...read,
    reread,
    async preview(command) {
      reviewed = undefined;
      if (!current()) return null;
      const result = await send(`${path}/preview`, wire(command));
      if (!current() || !isObject(result)) return null;
      const token = result.review_token;
      if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token))
        return null;
      const preview = {
        review_token: token,
        ...snapshot(result, both(command)),
        before: snapshot(result.before, both(command)),
      };
      reviewed = { token, command: JSON.stringify(wire(command)) };
      return preview;
    },
    async commit(command, token) {
      const prior = reviewed;
      reviewed = undefined;
      const body = wire(command);
      if (
        !current() ||
        !prior ||
        prior.token !== token ||
        prior.command !== JSON.stringify(body)
      )
        return "stale";
      const result = await send(path, { ...body, review_token: prior.token });
      // Another copy could still be saved once the figures are as they were.
      if (result === null) return outcome(command);
      snapshot(result, both(command));
      return "saved";
    },
    outcome,
  };
}
export function parseReservationError(body: unknown) {
  if (isObject(body) && body.error === "part_reservation_review_required")
    return { error: "part_reservation_review_required" } as const;
  return parsePartsError(body);
}
type WireCommand =
  | (PartReservationCommand & { review_token?: string })
  | (PartShortageFill & { kind?: undefined });
export type ReservationRequest = (
  path: string,
  signal: AbortSignal,
  body?: WireCommand,
) => Promise<unknown>;
export type ReservationClient = ((
  siteId: string,
  orderId: string,
  signal: AbortSignal,
  refresh: () => void,
  viewerId?: string,
  /** The reader may fill a shortage, so ask who can give the part. */
  mayFill?: boolean,
  /** The catalog denied access after a sibling had already failed the load. */
  onLateSiteLoss?: (source: ReservationSource) => void,
) => Promise<ReservationSource>) & {
  cached?: (
    siteId: string,
    orderId: string,
    viewerId: string,
  ) => ReservationSource | undefined;
};
export function reservationClient(
  request: ReservationRequest,
  newId: () => string,
  kitApi?: PartKitClient,
): ReservationClient {
  const cache = new Map<string, ReservationSource>();
  const latest = new Map<string, symbol>();
  const cacheKey = (siteId: string, orderId: string, viewerId?: string) =>
    JSON.stringify([siteId, orderId, viewerId]);
  const load: ReservationClient = async (
    siteId: string,
    orderId: string,
    signal: AbortSignal,
    refresh: () => void,
    viewerId?: string,
    mayFill = false,
    onLateSiteLoss?: (source: ReservationSource) => void,
  ): Promise<ReservationSource> => {
    const path = `/api/work-orders/${encodeURIComponent(orderId)}/part-reservations`;
    const key = cacheKey(siteId, orderId, viewerId);
    // A retry can supersede a still-running read of the same job. Only the
    // latest read for this viewer may evict or refill the offline copy.
    const mine = Symbol();
    if (!signal.aborted) latest.set(key, mine);
    const active = () => !signal.aborted && latest.get(key) === mine;
    const release = () => {
      if (latest.get(key) === mine) latest.delete(key);
      signal.removeEventListener("abort", release);
    };
    signal.addEventListener("abort", release, { once: true });
    const forget = () => {
      cache.delete(key);
      if (viewerId) kitApi?.forget({ siteId, orderId, viewerId });
    };
    // Never wait for siblings to establish loss of access. Conversely, a
    // failed reservation read must surface even if the catalog never answers.
    let failed = false;
    let lost: ReservationSource | undefined;
    const readCatalog = async () => {
      const parts = await request(
        `/api/sites/${encodeURIComponent(siteId)}/parts`,
        signal,
      );
      if (parsePartsError(parts)?.error !== "not_found") return parts;
      lost = {
        ...pendingReservations(siteId, orderId, refresh),
        failed: true,
        lostSite: active(),
      };
      if (active()) {
        forget();
        if (failed) onLateSiteLoss?.(lost);
      }
      throw Error("reservation_site_lost");
    };
    const catalogRead = readCatalog();
    const answers = await Promise.all([
      request(path, signal),
      catalogRead,
      kitApi?.read(orderId, signal),
    ]).catch((error: unknown) => {
      // A sibling may have rejected in the same turn as the catalog.
      if (lost) return lost;
      failed = true;
      void catalogRead.then(release, release);
      throw error;
    });
    if (!Array.isArray(answers)) {
      release();
      return answers;
    }
    const [raw, parts, kit] = answers;
    if (
      active() &&
      (raw === null || (kit && "error" in kit && kit.error === "unavailable"))
    )
      forget();
    const catalog = parsePartsList(parts).parts.filter(
      (p) => p.site_id === null || p.site_id === siteId,
    );
    const reserved = reservationLines(raw, orderId);
    const rows = kit && "kit" in kit ? kit.kit.reservations : reserved;
    if (!partsRequired(rows, catalog)) throw Error("missing_placement");
    const current = () => !signal.aborted;
    const send = async (endpoint: string, body?: WireCommand) => {
      const response = await request(endpoint, signal, body);
      if (!current()) return null;
      if (
        response === null &&
        endpoint === path &&
        body?.kind !== "move_part_reservation"
      )
        refresh();
      return response;
    };
    // The parts, stock and kit stand on their own: this look-up fails alone.
    const readFills = async (): Promise<ShortageFills> => {
      let sources: PartShortageSource[] = [];
      let failed = false;
      if (rows.some((r) => r.shortage > 0))
        try {
          // Null from a server that can't fill a shortage: nothing is offered.
          const held = await request(
            `/api/work-orders/${encodeURIComponent(orderId)}/part-shortage-fills`,
            signal,
          );
          if (held !== null) sources = shortageSources(held);
        } catch {
          failed = true;
        }
      return shortageFills(
        orderId,
        { sources, failed },
        send,
        current,
        readFills,
      );
    };
    const confirmed = (command: PartReservationCommand, body: unknown) =>
      reservationLines(body, orderId).some(
        (r) =>
          command.kind === "reserve_part" &&
          r.id === command.reservation_id &&
          r.part_bin_id === command.part_bin_id &&
          r.requested === command.quantity,
      );
    let reviewed:
      | { token: string; command: PartReservationCommand }
      | undefined;
    const moved = (
      command: Extract<
        PartReservationCommand,
        { kind: "move_part_reservation" }
      >,
      job: unknown,
    ) => {
      return reservationLines(job, command.destination_work_order_id).some(
        (r) =>
          r.id === command.reservation_id &&
          r.requested === command.quantity &&
          r.moved_from_id === command.source_id,
      );
    };
    const source: ReservationSource = {
      siteId,
      orderId,
      ...(kitApi && kit && { kit: { api: kitApi, result: kit } }),
      revision: newId(),
      lines: rows,
      catalog,
      accessibleOrders: [],
      // Someone who may not fill one is offered none, but one they sent before
      // can still be asked after.
      fills: mayFill
        ? await readFills()
        : shortageFills(
            orderId,
            { sources: [], failed: false },
            send,
            current,
            readFills,
          ),
      current,
      newId,
      refresh,
      async preview(command) {
        reviewed = undefined;
        if (!current()) return null;
        const result = await send(`${path}/preview`, command);
        if (!current() || !isObject(result)) return null;
        const token = result.review_token;
        if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token))
          return null;
        const ids = [orderId, command.destination_work_order_id];
        const preview = {
          review_token: token,
          ...snapshot(result, ids),
          before: snapshot(result.before, ids),
        };
        reviewed = { token, command: { ...command } };
        return preview;
      },
      async commit(command, token) {
        if (!current()) return "stale";
        if (command.kind === "move_part_reservation") {
          const prior = reviewed;
          reviewed = undefined;
          if (
            !prior ||
            prior.token !== token ||
            prior.command.kind !== command.kind ||
            prior.command.source_id !== command.source_id ||
            prior.command.destination_work_order_id !==
              command.destination_work_order_id ||
            prior.command.quantity !== command.quantity ||
            prior.command.reservation_id !== command.reservation_id
          )
            return "stale";
          const result = await send(path, {
            ...command,
            review_token: prior.token,
          });
          if (result === null) return source.outcome(command);
          const [, target] = snapshot(result, [
            orderId,
            command.destination_work_order_id,
          ]).work_orders;
          return moved(command, target) ? "saved" : "unknown";
        }
        const result = await send(path, command);
        if (result === null) return "stale";
        const [job] = snapshot(result, [orderId]).work_orders;
        return confirmed(command, job) ? "saved" : "unknown";
      },
      async outcome(command) {
        if (command.kind === "move_part_reservation") {
          if (!current()) return "unknown";
          // No answer there may be a Hum from before #1766, which can still show
          // that it was saved. If it is the connection, this read says so too.
          const answer = resolved(
            await send(`${path}/resolve`, command).catch(() => null),
          );
          if (!current()) return "unknown";
          if (answer) return answer;
          const target = await send(
            `/api/work-orders/${encodeURIComponent(command.destination_work_order_id)}/part-reservations`,
          );
          if (!current()) return "unknown";
          return target !== null && moved(command, target)
            ? "saved"
            : "refused";
        }
        if (!current()) return "stale";
        const result = await send(path);
        if (result === null) return "stale";
        return confirmed(command, result) ? "saved" : "unknown";
      },
    };
    if (active() && viewerId && kit && "kit" in kit)
      cache.set(key, {
        ...pendingReservations(siteId, orderId, () => {}),
        revision: source.revision,
        lines: rows,
        catalog,
        newId,
        ...(source.kit && { kit: source.kit }),
      });
    release();
    return source;
  };
  load.cached = (siteId, orderId, viewerId) =>
    cache.get(cacheKey(siteId, orderId, viewerId));
  return load;
}

export function pendingReservations(
  siteId: string,
  orderId: string,
  refresh: () => void,
): ReservationSource {
  return {
    siteId,
    orderId,
    refresh,
    revision: "loading",
    lines: null,
    catalog: [],
    accessibleOrders: [],
    current: () => false,
    newId: () => {
      throw Error("unloaded");
    },
    preview: async () => null,
    commit: async () => "stale",
    outcome: async () => "unknown",
  };
}
