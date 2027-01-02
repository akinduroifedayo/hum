import { type ActorTx, withActor } from "@hum/db";
import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import {
  type AlternativeGap,
  buildPlannerWeek,
  draftPmPlacements,
  type HeldPm,
  isClock,
  isDay,
  leadProblem,
  type Proposal,
  placementProblem,
  previewPlacement,
  proposeWeekDraft,
  type RejectedPlacements,
  readWeekDraft,
  type WorkOrder,
  weekDaysOf,
  weekDraftPayload,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { type AiGateway, stillUsable } from "./ai.ts";
import {
  type AlternativeChange,
  alreadyPlaced,
  alternativeRefusal,
  isAlternativeToken,
  isOpeningHours,
  lockOpening,
} from "./ready-alternatives.ts";
import { crewsOf, shiftsOf } from "./schedule.ts";
import { weekPmsAt } from "./week-pms.ts";
import {
  applyWorkOrderCommand,
  applyWorkOrderUpdate,
  refusal,
  workOrdersAt,
} from "./work-orders.ts";

const feature = "week_drafts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One placement the Planner confirms, with the version of the work order they saw. */
export interface ConfirmPlacement {
  work_order_id: string;
  version: number;
  day: string;
  shift_id: string;
  crew_id: string | null;
  /** The accountable Lead and `HH:MM` start; absent keeps the work order's. */
  lead_id?: string | null;
  scheduled_start_time?: string | null;
  /**
   * The opening it was offered for (#1705), as it was asked about: once that
   * has begun, the placement starts later than it does. Then it is scheduled
   * only while it is ready and nothing it was offered on has changed. Absent,
   * readiness only warns, as it always has.
   */
  opening?: { start_time: string; hours: number; review_token: string };
}

export interface DraftRowRefusal {
  work_order_id: string;
  reason: string;
  /** What changed since the opening was reviewed, and what the job lacks now (#1705). */
  changed?: AlternativeChange[];
  missing?: AlternativeGap[];
}

type Refused = { error: "not_found" } | { error: "role_refused" };

const LEAD_WORDS = perLanguage(() => ({
  notWorker: t("server.week-draft.LEAD_WORDS.notWorker"),
  twice: t("server.week-draft.LEAD_WORDS.twice"),
}));

/** What a database refusal means for one row of the draft. */
export const REFUSAL_WORDS: Partial<Record<string, string>> = perLanguage(
  () => ({
    work_order_status_changed: t(
      "server.week-draft.REFUSAL_WORDS.work_order_status_changed",
    ),
    work_order_locked: t("server.week-draft.REFUSAL_WORDS.work_order_locked"),
    work_order_shift_off: t(
      "server.week-draft.REFUSAL_WORDS.work_order_shift_off",
    ),
    work_order_shift_invalid: t(
      "server.week-draft.REFUSAL_WORDS.work_order_shift_invalid",
    ),
    work_order_crew_invalid: t(
      "server.week-draft.REFUSAL_WORDS.work_order_crew_invalid",
    ),
    work_order_needs_schedule: t(
      "server.week-draft.REFUSAL_WORDS.work_order_needs_schedule",
    ),
    work_order_schedule_incomplete: t(
      "server.week-draft.REFUSAL_WORDS.work_order_schedule_incomplete",
    ),
    work_order_person_invalid: LEAD_WORDS.notWorker,
    work_order_lead_twice: LEAD_WORDS.twice,
  }),
);

const uuidOrNull = (v: unknown) =>
  v === null || (typeof v === "string" && UUID.test(v));

/** `leadProblem` in words, for `workers` from `workersAmong`. */
export function leadRefusal(
  ...given: Parameters<typeof leadProblem>
): string | null {
  const problem = leadProblem(...given);
  return problem && LEAD_WORDS[problem];
}

/** Those of `people` who can be given work at the site (`hum_site_worker`). */
export async function workersAmong(
  db: PoolClient,
  site: string,
  people: readonly string[],
): Promise<Set<string>> {
  const found = await db.query<{ id: string }>(
    `SELECT who AS id FROM unnest($2::text[]) who
     WHERE hum_site_worker($1, who)`,
    [site, people],
  );
  return new Set(found.rows.map((r) => r.id));
}

export class DraftRefused extends Error {
  row: DraftRowRefusal;
  constructor(row: DraftRowRefusal) {
    super(row.reason);
    this.row = row;
  }
}

/** Saves each checked placement and moves it to Scheduled; throws `DraftRefused` so the caller's transaction keeps none. */
export async function schedulePlacements(
  tx: ActorTx,
  person: string,
  site: string,
  placements: readonly ConfirmPlacement[],
  /** Why each placement changes a locked week, by work order. */
  reasons: ReadonlyMap<string, string> = new Map(),
): Promise<void> {
  for (const p of placements) {
    const reason = reasons.get(p.work_order_id);
    const refuse = (code: string): never => {
      throw new DraftRefused({
        work_order_id: p.work_order_id,
        reason:
          REFUSAL_WORDS[code] ??
          t("server.week-draft.createWeekDrafts.confirm.refuse.reason"),
      });
    };
    try {
      const saved = await applyWorkOrderUpdate(
        tx,
        person,
        p.work_order_id,
        {
          crew_id: p.crew_id,
          scheduled_day: p.day,
          scheduled_shift_id: p.shift_id,
          ...(p.lead_id === undefined ? {} : { lead_id: p.lead_id }),
          ...(p.scheduled_start_time === undefined
            ? {}
            : { scheduled_start_time: p.scheduled_start_time }),
        },
        reason,
      );
      if ("error" in saved) refuse(saved.error);
      const moved = await applyWorkOrderCommand(
        tx,
        person,
        p.work_order_id,
        { kind: "schedule", from: "planned" },
        site,
      );
      if ("error" in moved) refuse(moved.error);
      if (reason)
        await tx.client.query("SELECT set_config('hum.reason', '', true)");
    } catch (err) {
      const refused = refusal(err);
      if (refused) refuse(refused.error);
      throw err;
    }
  }
}

function offeredFor(value: unknown): ConfirmPlacement["opening"] | null {
  if (typeof value !== "object" || value === null) return null;
  const { start_time, hours, review_token } = value as Record<string, unknown>;
  return isClock(start_time) &&
    isOpeningHours(hours) &&
    isAlternativeToken(review_token)
    ? { start_time, hours, review_token }
    : null;
}

/** The confirm body: every placement well formed and each work order once. */
export function readDraftConfirm(body: unknown): ConfirmPlacement[] | null {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return null;
  const { placements } = body as Record<string, unknown>;
  if (!Array.isArray(placements)) return null;
  const out: ConfirmPlacement[] = [];
  for (const row of placements) {
    if (typeof row !== "object" || row === null) return null;
    const {
      work_order_id,
      version,
      day,
      shift_id,
      crew_id,
      lead_id,
      scheduled_start_time,
      opening,
    } = row as Record<string, unknown>;
    if (
      typeof work_order_id !== "string" ||
      !UUID.test(work_order_id) ||
      !Number.isInteger(version) ||
      (version as number) < 0 ||
      !isDay(day) ||
      typeof shift_id !== "string" ||
      !UUID.test(shift_id) ||
      !uuidOrNull(crew_id) ||
      (lead_id !== undefined && !uuidOrNull(lead_id)) ||
      (scheduled_start_time !== undefined &&
        scheduled_start_time !== null &&
        !isClock(scheduled_start_time))
    )
      return null;
    const offered = opening === undefined ? undefined : offeredFor(opening);
    // An offer names its start and its lead, and there is one for each opening.
    if (
      offered === null ||
      (offered &&
        (placements.length > 1 ||
          !scheduled_start_time ||
          lead_id === undefined ||
          (!crew_id && !lead_id)))
    )
      return null;
    const lower = (v: unknown) => (v as string | null)?.toLowerCase() ?? null;
    out.push({
      work_order_id: work_order_id.toLowerCase(),
      version: version as number,
      day,
      shift_id: shift_id.toLowerCase(),
      crew_id: lower(crew_id),
      ...(lead_id === undefined ? {} : { lead_id: lower(lead_id) }),
      ...(scheduled_start_time === undefined
        ? {}
        : { scheduled_start_time: scheduled_start_time as string | null }),
      ...(offered && { opening: offered }),
    });
  }
  const ids = new Set(out.map((p) => p.work_order_id));
  return ids.size === out.length ? out : null;
}

export type WeekDraftsService = ReturnType<typeof createWeekDrafts>;

export function createWeekDrafts({
  pool,
  gateway,
  now = Date.now,
}: {
  pool: Pool;
  gateway: AiGateway;
  /** The server's clock, for today at the site and the meter forecasts (#533). */
  now?: () => number;
}) {
  /** Whether the person may plan at the site, or why they can't see it. */
  async function planner(
    person: string,
    site: string,
  ): Promise<{ plans: boolean } | { error: "not_found" }> {
    const visible = await pool.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    if (!visible.rowCount) return { error: "not_found" };
    const held = await rolesAt(pool, person, site);
    if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
    return { plans: mayDo(held, "planWorkOrders") };
  }

  /**
   * Checks an offered job against its opening as both stand now (#1705):
   * "placed" when this repeats a saved confirmation, the refusal when it can't
   * go in, or null when it can.
   */
  async function answerOffer(
    tx: ActorTx,
    site: string,
    p: ConfirmPlacement,
  ): Promise<"placed" | DraftRowRefusal | null> {
    const { work_order_id, day, shift_id, crew_id, scheduled_start_time } = p;
    const lead_id = p.lead_id ?? null;
    if (!p.opening || !scheduled_start_time) return null;
    const placement = { day, shift_id, scheduled_start_time, crew_id, lead_id };
    await lockOpening(tx, site, work_order_id, placement);
    const placed = await alreadyPlaced(
      tx,
      site,
      work_order_id,
      p.version,
      placement,
    );
    if (placed) return "placed";
    const refused = await alternativeRefusal(
      tx,
      site,
      work_order_id,
      placement,
      p.opening,
      // Read once nothing it waits for can move the time on.
      now(),
    );
    return refused && { work_order_id, ...refused };
  }

  return {
    /** Draft week is offered only to a Planner while the site's AI and the feature are on. */
    async available(
      person: string,
      site: string,
    ): Promise<{ available: boolean } | Refused> {
      const who = await planner(person, site);
      if ("error" in who) return who;
      return {
        available: who.plans && (await gateway.ready(site, feature)),
      };
    },

    /**
     * A proposal from the provider, every PM in it inside its window, the PMs
     * it leaves in the backlog with why, and the rows Hum couldn't use;
     * nothing is stored. An answer with rows but none usable is
     * `all_rejected`, never an empty proposal.
     */
    async draft(
      person: string,
      site: string,
      weekStart: string,
    ): Promise<
      | {
          proposal: Proposal;
          held_pms: HeldPm[];
          rejected_placements: RejectedPlacements;
        }
      | { proposal: null; reason: "ai_off" | "unavailable" }
      | {
          proposal: null;
          reason: "all_rejected";
          rejected_placements: RejectedPlacements;
        }
      | Refused
    > {
      const who = await planner(person, site);
      if ("error" in who) return who;
      if (!who.plans) return { error: "role_refused" };
      if (!(await gateway.ready(site, feature)))
        return { proposal: null, reason: "ai_off" };
      const ctx = {
        weekStart,
        orders: await workOrdersAt(pool, site),
        shifts: await shiftsOf(pool, site),
        crews: await crewsOf(pool, site),
      };
      const pms = await weekPmsAt(
        pool,
        site,
        weekStart,
        ctx.orders,
        new Date(now()),
      );
      const answered = await gateway.send(site, feature, {
        ...weekDraftPayload(ctx, pms),
      });
      const current = await planner(person, site);
      if ("error" in current) return current;
      if (!current.plans) return { error: "role_refused" };
      const answer = await stillUsable(answered);
      if (!answer.sent)
        return {
          proposal: null,
          reason:
            answer.reason === "site_off" ||
            answer.reason === "feature_off" ||
            answer.reason === "site_missing"
              ? "ai_off"
              : "unavailable",
        };
      const read =
        answer.status >= 200 && answer.status < 300
          ? readWeekDraft({ ...ctx, pms, body: answer.body })
          : null;
      if (!read) return { proposal: null, reason: "unavailable" };
      const { placements, rejected } = read;
      if (placements.length === 0 && rejected.total > 0)
        return {
          proposal: null,
          reason: "all_rejected",
          rejected_placements: rejected,
        };
      const drafted = draftPmPlacements({
        weekStart,
        orders: ctx.orders,
        pms,
        placements,
      });
      return {
        proposal: proposeWeekDraft({ ...ctx, placements: drafted.placements }),
        held_pms: drafted.held,
        rejected_placements: rejected,
      };
    },

    /**
     * Schedules every placement as the Planner, or none: each is checked
     * against the work order, shift and crew now, then saved and moved to
     * Scheduled through the same path as the work order routes.
     */
    async confirm(
      person: string,
      site: string,
      weekStart: string,
      placements: readonly ConfirmPlacement[],
    ): Promise<
      | { scheduled: number; left_in_backlog: number }
      | { error: "draft_invalid"; rows: DraftRowRefusal[] }
      | Refused
    > {
      const who = await planner(person, site);
      if ("error" in who) return who;
      if (!who.plans) return { error: "role_refused" };
      const days = new Set(weekDaysOf(weekStart));
      try {
        return await withActor(pool, person, async (tx) => {
          const [first] = placements;
          const offered =
            first?.opening && (await answerOffer(tx, site, first));
          if (offered && offered !== "placed")
            return { error: "draft_invalid" as const, rows: [offered] };
          await tx.client.query(
            `SELECT 1 FROM work_order WHERE site_id = $1 AND id = ANY($2::uuid[])
             ORDER BY id FOR NO KEY UPDATE`,
            [site, placements.map((p) => p.work_order_id)],
          );
          const orders = await workOrdersAt(tx.client, site);
          const shifts = await shiftsOf(tx.client, site);
          const crews = await crewsOf(tx.client, site);
          const workers = await workersAmong(
            tx.client,
            site,
            placements.flatMap((p) => p.lead_id ?? []),
          );
          const answer = (orders: WorkOrder[]) => ({
            scheduled: placements.length,
            left_in_backlog: buildPlannerWeek({
              weekStart,
              orders,
              shifts,
              crews,
            }).backlogAll.length,
          });
          if (offered === "placed") return answer(orders);
          const rows = placements.flatMap((p): DraftRowRefusal[] => {
            const order = orders.find((o) => o.id === p.work_order_id);
            const reason = !order
              ? t("server.week-draft.createWeekDrafts.confirm.rows.reason")
              : order.version !== p.version
                ? t("server.week-draft.createWeekDrafts.confirm.rows.reason.2")
                : !days.has(p.day)
                  ? t(
                      "server.week-draft.createWeekDrafts.confirm.rows.reason.3",
                    )
                  : (placementProblem(
                      { order, crew_id: p.crew_id },
                      previewPlacement({
                        order,
                        day: p.day,
                        shiftId: p.shift_id,
                        crewId: p.crew_id,
                        shifts,
                        crews,
                        orders,
                      }),
                      crews,
                    ) ?? leadRefusal(p.lead_id, order, workers));
            return reason ? [{ work_order_id: p.work_order_id, reason }] : [];
          });
          if (rows.length > 0) return { error: "draft_invalid" as const, rows };

          await schedulePlacements(tx, person, site, placements);
          return answer(await workOrdersAt(tx.client, site));
        });
      } catch (err) {
        if (err instanceof DraftRefused)
          return { error: "draft_invalid", rows: [err.row] };
        throw err;
      }
    },
  };
}
