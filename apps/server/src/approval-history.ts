import {
  type ApprovalAsksOn,
  type ApprovalRule,
  type ApprovalWork,
  approvalRuleAsked,
  approvalRuleMatches,
} from "@hum/session";
import type { RuledWork } from "./approval-rules.ts";

/**
 * Whether a rule applied to a work order at the time, read from the audit
 * trail (Approval rule 1). It serves work made while Hum had rules but asked
 * nobody (`approval-upgrade.ts`). The trail says whether a rule asks. The rule
 * as it is now says whom.
 */

/** One audit entry, with only the fields asked for. */
export interface TrailEntry<T> {
  /** Its place in the trail. One record's entries are in the order they committed. */
  seq: number;
  action: string;
  source: string | null;
  txid: string;
  before: T | null;
  after: T;
}
/** A record as it is, and its entries that made it or changed those fields, oldest first. */
export interface Trail<T> {
  now: T;
  entries: readonly TrailEntry<T>[];
}

export interface SiteThen {
  on: boolean;
}
export interface RuleThen {
  on: boolean;
  work_type: ApprovalRule["work_type"];
  cost_over: number | null;
  asset_id: string | null;
  location_id: string | null;
}

const same = <T extends object>(a: T, b: T) =>
  (Object.keys(b) as (keyof T)[]).every((key) => a[key] === b[key]);

/**
 * The entry from which it has been on without a break. `shown` is false when
 * the trail misses a change, so it may have been on before that entry too.
 */
function onSince<T extends SiteThen>({
  now,
  entries,
}: Trail<T>): {
  from: number;
  shown: boolean;
} {
  let later = now;
  let from = Number.POSITIVE_INFINITY;
  for (const { seq, before, after } of entries.toReversed()) {
    if (!same(after, later)) return { from, shown: false };
    from = seq;
    if (!before?.on) return { from, shown: true };
    later = before;
  }
  return { from, shown: false };
}

/** When the work was made, or changed in what the rules read. */
export interface Moment {
  seq: number;
  before: RuledWork | null;
  work: RuledWork;
}

/** The moments at which a rule could ask. An import asks nobody (rule 4). */
export function momentsOf({ now, entries }: Trail<RuledWork>): {
  moments: Moment[];
  shown: boolean;
} {
  let shown = entries[0]?.before === null;
  const moments: (Moment & { source: string | null; txid: string })[] = [];
  for (const { seq, source, txid, before, after } of entries) {
    const last = moments.at(-1);
    if (last && (!before || !same(last.work, before))) shown = false;
    // Rules read the work once its transaction has written all of it.
    if (last?.txid === txid) Object.assign(last, { seq, work: after });
    else moments.push({ seq, source, txid, before, work: after });
  }
  const last = moments.at(-1);
  if (!last || !same(last.work, now)) shown = false;
  return { moments: moments.filter((m) => m.source !== "import"), shown };
}

/** The work's asset and location then, and all they sat under. Null: the trail doesn't show it. */
export type PlacesThen = (
  moment: Moment,
  work: RuledWork,
) => ReadonlySet<string> | null;

export interface AskedBefore {
  site: Trail<SiteThen>;
  /** The site's rules in its order as they are now, each with its trail. */
  rules: readonly { rule: ApprovalRule; trail: Trail<RuleThen> }[];
  work: { now: ApprovalWork; trail: Trail<RuledWork> };
  asksOn: ApprovalAsksOn;
  placesThen: PlacesThen;
}

/**
 * The rule that should have asked about this work and still would: it was on
 * and matched when the work was made or changed, has stayed on since, and
 * matches now. With several, the first in the site's list. "unknown": the
 * trail misses something that could decide it.
 */
export function ruleThatApplied({
  site,
  rules,
  work,
  asksOn,
  placesThen,
}: AskedBefore): ApprovalRule | "unknown" | null {
  const candidates = rules.filter(
    ({ rule }) => rule.enabled && approvalRuleMatches(rule, work.now),
  );
  if (candidates.length === 0) return null;
  const siteOn = onSince(site);
  const { moments, shown } = momentsOf(work.trail);
  let unknown = !shown;
  const applied = new Set<string>();
  for (const moment of moments) {
    const then = candidates.flatMap(({ rule, trail }) => {
      const on = onSince(trail);
      if (moment.seq < Math.max(on.from, siteOn.from)) {
        const [first] = trail.entries;
        const existed = !first || first.before || first.seq <= moment.seq;
        if (
          existed &&
          ((!on.shown && moment.seq < on.from) ||
            (!siteOn.shown && moment.seq < siteOn.from))
        )
          unknown = true;
        return [];
      }
      const state = trail.entries.findLast(({ seq }) => seq <= moment.seq);
      if (!state) return [];
      const { work_type, cost_over, asset_id, location_id } = state.after;
      const id = asset_id ?? location_id;
      const kind = asset_id ? ("asset" as const) : ("location" as const);
      return [
        {
          id: rule.id,
          enabled: true,
          work_type,
          cost_over,
          place: id === null ? null : { kind, id, code: "", name: "" },
        },
      ];
    });
    const placed = then.some(({ place }) => place);
    const facts = [moment.work, ...(moment.before ? [moment.before] : [])];
    const places = facts.map((work) =>
      placed ? placesThen(moment, work) : null,
    );
    const hidden = placed && places.includes(null);
    if (hidden) unknown = true;
    const [now, before] = facts.map((work, i): ApprovalWork => {
      const own = [work.location_id, ...(work.asset_id ? [work.asset_id] : [])];
      return { ...work, within: (!hidden && places[i]) || new Set(own) };
    });
    const read = hidden ? then.filter(({ place }) => !place) : then;
    if (
      now &&
      approvalRuleAsked(read, now, before && { before, asks_on: asksOn })
    )
      for (const rule of read)
        if (approvalRuleMatches(rule, now)) applied.add(rule.id);
  }
  return (
    candidates.find(({ rule }) => applied.has(rule.id))?.rule ??
    (unknown ? "unknown" : null)
  );
}
