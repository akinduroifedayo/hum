import type { ReservationHost } from "../src/reservation-panel.ts";
import { readinessOf } from "../src/work-order-readiness.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";
import { partsBody } from "./reservation-http.ts";

const SHORT = id(4);
export const HELD = "00000000-0000-4000-8000-0000000000a1";
const FILLS = `/api/work-orders/${id(1)}/part-shortage-fills`;

const MOVES = `/api/work-orders/${id(1)}/part-reservations`;

/**
 * A Hum over fetch that keeps a receipt for each fill (#1704). The pump repair
 * (1) needs `need` filters and holds none; the vent repair (3) holds one.
 */
export function shortageHum(need = 1) {
  const base = reservationFixture();
  const at = {
    pump: 0,
    vent: 1,
    receipts: new Set<unknown>(),
    /** Moves that were saved, by the id of the line each made. */
    moved: new Set<string>(),
    /** Fills Hum said weren't saved, so they never can be (#1766). */
    retired: new Set<unknown>(),
    /** What happens to the next fill's answer. */
    answer: "arrives" as "arrives" | "lost" | "hangs" | "never sent",
    sourcesDown: false,
    /** A check of a saved fill waits until its connection goes. */
    checkHangs: false,
    /** Hum won't say what came of a change: the asker's role went (#1766). */
    checkRefused: false,
    /** A Hum from before #1766 has no way to ask what came of a change. */
    noCheckRoute: false,
    /** The next fill or move is refused for the sender's role. */
    saveRefused: false,
    /** Each look-up of who can give waits here for the test to answer it. */
    held: null as null | ((as: "found" | "down" | "none") => void)[],
  };
  const calls: {
    method: string;
    path: string;
    body?: { fill_id: string; reservation_id?: string };
  }[] = [];
  const line = (of: string, job: string, requested: number, held: number) => ({
    id: of,
    work_order_id: job,
    part_bin_id: id(5),
    requested,
    picked: 0,
    reserved: held,
    shortage: requested - held,
  });
  const jobs = (pump: number, vent: number) => ({
    work_orders: [
      {
        id: id(3),
        readiness: readinessOf({ parts_kitted: { met: vent > 0 } }),
        reservations: [line(HELD, id(3), 1, vent)],
      },
      {
        id: id(1),
        readiness: readinessOf({ parts_kitted: { met: pump === need } }),
        reservations: [line(SHORT, id(1), need, pump)],
      },
    ],
  });
  const refused = () =>
    Response.json(
      { error: "part_reservation_review_required" },
      { status: 409 },
    );
  const roleRefused = () =>
    Response.json({ error: "role_refused" }, { status: 403 });
  const untilAborted = (signal: AbortSignal | null | undefined) =>
    new Promise<Response>((_, reject) =>
      signal?.addEventListener("abort", () => reject(signal.reason)),
    );
  const resolved = (changeId: unknown) => {
    if (at.noCheckRoute) return new Response("404 Not Found", { status: 404 });
    if (at.checkRefused) return roleRefused();
    const saved = at.receipts.has(changeId);
    if (!saved) at.retired.add(changeId);
    return Response.json({ outcome: saved ? "saved" : "not_saved" });
  };
  const answer: typeof fetch = async (url, init) => {
    const path = new URL(String(url), "https://hum.invalid").pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", path, ...(body && { body }) });
    if (init?.signal?.aborted) throw init.signal.reason;
    if (path.endsWith("/parts")) return Response.json(partsBody(base));
    if (path.startsWith(MOVES) && body) {
      const { reservation_id } = body;
      if (path.endsWith("/resolve")) return resolved(reservation_id);
      if (at.retired.has(reservation_id) || at.pump < 1) return refused();
      const [vent, pump] = jobs(0, at.vent).work_orders;
      const added = line(String(reservation_id), id(3), 1, 1);
      const after = {
        work_orders: [
          pump,
          { ...vent, reservations: [...(vent?.reservations ?? []), added] },
        ],
      };
      if (path.endsWith("/preview"))
        return Response.json({
          ...after,
          before: jobs(at.pump, at.vent),
          review_token: "a".repeat(64),
        });
      if (at.saveRefused) return roleRefused();
      if (at.answer === "never sent") throw TypeError("no connection");
      at.receipts.add(reservation_id);
      at.moved.add(reservation_id);
      at.pump = 0;
      if (at.answer === "lost") throw TypeError("the connection dropped");
      return Response.json(after);
    }
    if (path.endsWith(`${id(3)}/part-reservations`))
      return Response.json({
        reservations: [
          ...(jobs(at.pump, at.vent).work_orders[0]?.reservations ?? []),
          ...[...at.moved].map((of) => ({
            ...line(of, id(3), 1, 1),
            moved_from_id: SHORT,
          })),
        ],
      });
    if (path.endsWith("/part-reservations"))
      return Response.json({
        reservations: [line(SHORT, id(1), need, at.pump)],
      });
    if (!path.startsWith(FILLS))
      return Response.json({ error: "not_found" }, { status: 404 });
    if (!body) {
      const as = at.held
        ? await new Promise<string>((answer) => at.held?.push(answer))
        : null;
      if (as === "none") return Response.json({ sources: [] });
      if (as === "down" || (!as && at.sourcesDown))
        return Response.json({ error: "internal" }, { status: 500 });
      return Response.json({
        sources:
          at.vent > 0 && at.pump < need
            ? [
                {
                  demand_id: SHORT,
                  source_id: HELD,
                  part_bin_id: id(5),
                  reserved: 1,
                  quantity: 1,
                  work_order: { id: id(3), code: "WO-2", title: "Repair vent" },
                },
              ]
            : [],
      });
    }
    const now = jobs(at.pump, at.vent);
    if (at.receipts.has(body.fill_id) && at.checkHangs)
      return untilAborted(init?.signal);
    if (path.endsWith("/resolve")) return resolved(body.fill_id);
    if (at.receipts.has(body.fill_id))
      return Response.json(
        path.endsWith("/preview") ? { ...now, before: now } : now,
      );
    if (at.vent < 1 || at.retired.has(body.fill_id)) return refused();
    if (path.endsWith("/preview"))
      return Response.json({
        ...jobs(at.pump + 1, 0),
        before: now,
        review_token: "a".repeat(64),
      });
    if (at.saveRefused) return roleRefused();
    if (at.answer === "never sent") throw TypeError("no connection");
    at.receipts.add(body.fill_id);
    at.pump += 1;
    at.vent = 0;
    if (at.answer === "lost") throw TypeError("the connection dropped");
    if (at.answer === "hangs") return untilAborted(init?.signal);
    return Response.json(jobs(at.pump, at.vent));
  };
  const host: ReservationHost = base;
  return {
    at,
    host,
    fetch: answer,
    /** The fills sent, the reviews, and the asks after what came of one. */
    fills: () => calls.filter((c) => c.path === FILLS && c.body),
    previews: () => calls.filter((c) => c.path === `${FILLS}/preview`),
    checks: () => calls.filter((c) => c.path === `${FILLS}/resolve`),
    /** Every change sent about these jobs' parts, of either kind, in order. */
    posts: () =>
      calls
        .filter((c) => c.body)
        .map((c) => ({
          step: c.path.split("/").at(-1),
          id: c.body?.fill_id ?? c.body?.reservation_id,
        })),
    lookups: () => calls.filter((c) => c.path === FILLS && !c.body),
  };
}
