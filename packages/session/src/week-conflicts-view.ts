import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import type { PartConflict, TimeConflict } from "./schedule-conflicts.ts";
import { siteClock, siteDateTimeInput, siteDayTime } from "./sites.ts";
import { creditedWords, type TitleBy, titleByOf } from "./words-by.ts";
import type { WorkOrder } from "./work-orders.ts";

/** A week's competing people and parts, with every job and person they name (#1704). */
export interface WeekConflicts {
  /** People planned on two jobs at once, or who may be. */
  time: TimeConflict[];
  /** Parts more than one job wants, with a job of this week among them. */
  parts: (PartConflict & {
    code: string | null;
    name: string;
    stock_unit: string;
  })[];
  /** Every job named above, so each conflict can link to its source. */
  work_orders: (Pick<
    WorkOrder,
    "id" | "code" | "title" | "status" | "scheduled_day"
  > &
    TitleBy)[];
  people: { id: string; name: string }[];
}

const amount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v !== "";
const instant = (v: unknown): v is string =>
  text(v) && Number.isFinite(Date.parse(v));

/**
 * The server's answer, or null when it isn't one. A conflict that names a job
 * or person the answer leaves out is refused: it couldn't be explained.
 */
export function weekConflictsAnswerOf(body: unknown): WeekConflicts | null {
  if (
    !isObject(body) ||
    !Array.isArray(body.time) ||
    !Array.isArray(body.parts) ||
    !Array.isArray(body.work_orders) ||
    !Array.isArray(body.people)
  )
    return null;
  const jobs = body.work_orders.every(
    (j) =>
      isObject(j) &&
      text(j.id) &&
      text(j.title) &&
      (j.code === null || text(j.code)),
  );
  const people = body.people.every(
    (p) => isObject(p) && text(p.id) && text(p.name),
  );
  if (!jobs || !people) return null;
  const answer = body as unknown as WeekConflicts;
  const job = new Set<unknown>(answer.work_orders.map(({ id }) => id));
  const person = new Set<unknown>(answer.people.map(({ id }) => id));
  const time = answer.time.every(
    (c) =>
      isObject(c) &&
      person.has(c.person_id) &&
      Array.isArray(c.work_order_ids) &&
      c.work_order_ids.length > 1 &&
      c.work_order_ids.every((id) => job.has(id)) &&
      (c.kind === "overlap"
        ? instant(c.from) && (c.to === null || instant(c.to))
        : c.kind === "uncertain" &&
          Array.isArray(c.unknown) &&
          c.unknown.every(
            (u) =>
              isObject(u) &&
              job.has(u.work_order_id) &&
              typeof u.start === "boolean" &&
              typeof u.estimate === "boolean",
          )),
  );
  const parts = answer.parts.every(
    (p) =>
      isObject(p) &&
      text(p.part_id) &&
      text(p.name) &&
      text(p.stock_unit) &&
      (p.code === null || text(p.code)) &&
      amount(p.short) &&
      amount(p.available) &&
      Array.isArray(p.claims) &&
      p.claims.every(
        (c) =>
          isObject(c) &&
          job.has(c.work_order_id) &&
          amount(c.reserved) &&
          amount(c.shortage),
      ),
  );
  if (!time || !parts) return null;
  return {
    ...answer,
    work_orders: answer.work_orders.map(({ title_by, ...row }) => ({
      ...row,
      ...titleByOf({ title_by }),
    })),
  };
}

/** In the order a compact row picks its one word (DESIGN.md, *Planner's week*). */
const KINDS = ["overlap", "contested", "uncertain"] as const;
export type ConflictKind = (typeof KINDS)[number];

export function conflictWord(kind: ConflictKind): string {
  return kind === "overlap"
    ? t("session.week-conflicts.overlap")
    : kind === "contested"
      ? t("session.week-conflicts.contested")
      : t("session.week-conflicts.uncertain");
}

/** One conflict as a job's tile, row or sheet explains it. */
export interface JobConflict {
  key: string;
  kind: ConflictKind;
  reason: string;
  /** What this job holds and lacks of a contested part. */
  own: string | null;
  /** The affected jobs to open, with what each holds and lacks. */
  jobs: { id: string; label: string; detail: string | null }[];
}

const codeFor = (answer: WeekConflicts, id: string) =>
  answer.work_orders.find((job) => job.id === id)?.code ?? id;

function timeReason(
  answer: WeekConflicts,
  conflict: TimeConflict,
  timeZone: string,
) {
  const name =
    answer.people.find(({ id }) => id === conflict.person_id)?.name ?? "";
  if (conflict.kind === "overlap") {
    const from = siteDayTime(conflict.from, timeZone);
    if (conflict.to === null)
      return t("session.week-conflicts.overlapOpen", { name, from });
    const day = (at: string) => siteDateTimeInput(at, timeZone).slice(0, 10);
    const sameDay = day(conflict.from) === day(conflict.to);
    return t("session.week-conflicts.overlapReason", {
      name,
      from,
      to: (sameDay ? siteClock : siteDayTime)(conflict.to, timeZone),
    });
  }
  const unknown = conflict.unknown
    .map((u) => ({ ...u, code: codeFor(answer, u.work_order_id) }))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const missing = unknown.map(({ code, start, estimate }) => {
    return start && estimate
      ? t("session.week-conflicts.noStartOrEstimate", { code })
      : start
        ? t("session.week-conflicts.noStart", { code })
        : t("session.week-conflicts.noEstimate", { code });
  });
  return [
    t("session.week-conflicts.uncertainReason", { name }),
    ...(missing.length ? missing : [t("session.week-conflicts.pastShift")]),
  ].join(" ");
}

function claimText(claims: WeekConflicts["parts"][number]["claims"]) {
  const sum = (key: "reserved" | "shortage") =>
    claims.reduce((n, c) => n + Math.round(c[key] * 1000), 0) / 1000;
  return [
    t("session.reservations.held", { count: sum("reserved") }),
    t("session.reservations.short", { count: sum("shortage") }),
  ].join(" · ");
}

/**
 * Every conflict that touches `ids`: one job, or the members of a PM group.
 * One job links to the others. A group links to all of them, because its own
 * members can be the ones that clash.
 */
export function conflictsFor(
  answer: WeekConflicts | null,
  ids: readonly string[],
  timeZone: string,
): JobConflict[] {
  if (!answer) return [];
  const touches = (involved: readonly string[]) =>
    ids.some((id) => involved.includes(id));
  const linked = (
    involved: readonly string[],
    detail: (id: string) => string | null,
  ) =>
    answer.work_orders
      .filter(
        ({ id }) =>
          involved.includes(id) && !(ids.length === 1 && ids[0] === id),
      )
      .map((job) => ({
        id: job.id,
        label: [
          job.code ?? job.id,
          creditedWords(job.title, job.title_by),
        ].join(" · "),
        detail: detail(job.id),
      }));
  const found: JobConflict[] = [];
  // By who and which jobs, never by place: a refresh must not turn a link that
  // has focus into a link to another job.
  const seen = new Map<string, number>();
  const timeKey = ({ person_id, work_order_ids }: TimeConflict) => {
    const key = ["time", person_id, ...[...work_order_ids].sort()].join(":");
    const again = seen.get(key) ?? 0;
    seen.set(key, again + 1);
    return again ? `${key}:${again}` : key;
  };
  for (const conflict of answer.time)
    if (touches(conflict.work_order_ids))
      found.push({
        key: timeKey(conflict),
        kind: conflict.kind,
        reason: timeReason(answer, conflict, timeZone),
        own: null,
        jobs: linked(conflict.work_order_ids, () => null),
      });
  for (const part of answer.parts) {
    const involved = part.claims.map((c) => c.work_order_id);
    if (!touches(involved)) continue;
    const of = (id: string) =>
      claimText(part.claims.filter((c) => c.work_order_id === id));
    const [own] = ids;
    found.push({
      key: `part-${part.part_id}`,
      kind: "contested",
      reason: t("session.week-conflicts.contestedReason", {
        part: [part.name, part.code].filter(Boolean).join(" · "),
        short: part.short,
        unit: part.stock_unit,
        available: part.available,
      }),
      own:
        ids.length === 1 && own
          ? t("session.week-conflicts.own", { claim: of(own) })
          : null,
      jobs: linked(involved, of),
    });
  }
  return found.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/** Each conflict's word and reason in one breath, for a control's description. */
export const conflictsSpoken = (conflicts: readonly JobConflict[]) =>
  conflicts.map((c) => `${conflictWord(c.kind)}: ${c.reason}`).join(" ");

/**
 * The shown week's answer as a screen holds it. A failed check keeps the last
 * answer for the same week and says so: a week that couldn't be checked must
 * never read as one with no conflicts.
 */
export interface WeekConflictsHeld {
  key: string;
  answer: WeekConflicts | null;
  failed: boolean;
  /** A later check was cut off before it answered. */
  cutOff?: boolean;
  /** The check under way has taken long enough to say so. */
  slow?: boolean;
  /** The answer came after the week had been in use without it. */
  late?: boolean;
  /** The answer is worth saying: it was waited for, or it changed. */
  tell?: boolean;
}

/** A check this quick settles with the rest of the week, unsaid. */
export const WEEK_CONFLICTS_SLOW_MS = 200;

export const weekConflictsStart = (key: string): WeekConflictsHeld => ({
  key,
  answer: null,
  failed: false,
});

const changed = (was: WeekConflicts, now: WeekConflicts) =>
  JSON.stringify([was.time, was.parts]) !==
  JSON.stringify([now.time, now.parts]);

/** Takes an answer asked for `askedKey`. A late one for another week changes nothing. */
export function weekConflictsAnswered(
  held: WeekConflictsHeld,
  shownKey: string,
  askedKey: string,
  answer: WeekConflicts | null,
): WeekConflictsHeld {
  if (askedKey !== shownKey) return held;
  const mine = held.key === shownKey ? held : weekConflictsStart(shownKey);
  const waited = !!(mine.slow || mine.tell || mine.failed || mine.cutOff);
  return {
    key: shownKey,
    answer: answer ?? mine.answer,
    failed: !answer,
    // Late once is late until another week, and so is every later answer.
    late: !!(mine.answer || waited),
    tell: waited || (!!mine.answer && !!answer && changed(mine.answer, answer)),
  };
}

/** The check for `askedKey` is still out after `WEEK_CONFLICTS_SLOW_MS`. */
export const weekConflictsSlow = (
  held: WeekConflictsHeld,
  askedKey: string,
): WeekConflictsHeld => ({
  ...(held.key === askedKey ? held : weekConflictsStart(askedKey)),
  slow: true,
});

/** The check for `askedKey` stopped before it answered, by going offline say. */
export function weekConflictsCutOff(
  held: WeekConflictsHeld,
  askedKey: string,
): WeekConflictsHeld {
  return held.key === askedKey && !(held.cutOff && !held.slow)
    ? { ...held, cutOff: true, slow: false }
    : held;
}

export interface WeekConflictsShown {
  answer: WeekConflicts | null;
  note: "failed" | "offline" | null;
  /** Nothing is known of this week yet, and it is being asked. */
  pending: boolean;
  /** A check, the first or a refresh, is slow enough to be said. */
  checking: boolean;
  /** Keep what is on screen where it is: the week was in use before this. */
  late: boolean;
  tell: boolean;
}

/** What a screen reader hears of a slow check: that it runs, then what it found. */
export function weekConflictsSaid(
  shown: Pick<WeekConflictsShown, "answer" | "note" | "checking" | "tell">,
): string {
  if (shown.checking) return weekConflictWords.checking();
  if (!shown.tell || shown.note || !shown.answer) return "";
  const count = shown.answer.time.length + shown.answer.parts.length;
  return count
    ? t("session.week-conflicts.found", { count })
    : weekConflictWords.none();
}

/** What the shown week can say: its conflicts, and why they may be missing. */
export function weekConflictsShown(
  held: WeekConflictsHeld,
  shownKey: string,
  online: boolean,
): WeekConflictsShown {
  const mine = held.key === shownKey ? held : weekConflictsStart(shownKey);
  return {
    answer: mine.answer,
    pending: online && !mine.answer && !mine.failed,
    checking: online && !!mine.slow,
    late: !!mine.late,
    tell: !!mine.tell,
    note: !online
      ? mine.answer && !mine.failed && !mine.cutOff
        ? null
        : "offline"
      : mine.failed
        ? "failed"
        : null,
  };
}

export const weekConflictWords = {
  unchecked: (note: "failed" | "offline") =>
    note === "failed"
      ? t("session.week-conflicts.checkFailed")
      : t("session.week-conflicts.checkOffline"),
  checking: () => t("session.week-conflicts.checking"),
  checkingTile: () => t("session.week-conflicts.checkingTile"),
  checkingMark: () => t("session.week-conflicts.checkingMark"),
  none: () => t("session.week-conflicts.none"),
  tryAgain: () => t("session.week-conflicts.tryAgain"),
  open: (job: string) => t("session.week-conflicts.open", { job }),
  show: (count: number) => t("session.week-conflicts.show", { count }),
  hide: (count: number) => t("session.week-conflicts.hide", { count }),
  list: () => t("session.week-conflicts.list"),
};
