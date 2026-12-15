import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import {
  type IntervalEvidence,
  type IntervalEvidenceCheck,
  type IntervalEvidenceReading,
  type IntervalEvidenceRow,
  type IntervalEvidenceWorkOrder,
  type IntervalMeter,
  type IntervalProposalView,
  intervalDay,
  intervalEvidenceRows,
  intervalNumber,
  intervalSides,
  intervalTime,
  readIntervalChange,
  readIntervalMeter,
} from "./pm-interval-proposal.ts";
import type { PmMeterInfo } from "./pm-meter.ts";
import type { PmDuePoint } from "./pm-meter-preview.ts";
import { type PmAssetState, pmDay } from "./pm-schedule.ts";
import { pmControlText } from "./pm-state-text.ts";
import {
  type PmAnyOpenOrder,
  type PmPreview,
  type PmRow,
  type PmShownState,
  pmDraftOf,
  pmPreview,
} from "./pms.ts";
import { isDay } from "./schedule.ts";
import type { ReasonProblem } from "./work-order-lifecycle.ts";

const text = (v: unknown): v is string => typeof v === "string" && v !== "";
const textOrNull = (v: unknown): v is string | null =>
  v === null || typeof v === "string";
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const finiteOrNull = (v: unknown): v is number | null =>
  v === null || finite(v);
const count = (v: unknown): v is number =>
  finite(v) && Number.isInteger(v) && v >= 0;
const moment = (v: unknown): v is string =>
  typeof v === "string" && !Number.isNaN(Date.parse(v));

function listOf<T>(
  value: unknown,
  read: (item: Record<string, unknown>) => T | null,
): T[] | null {
  if (!Array.isArray(value)) return null;
  const list: T[] = [];
  for (const item of value) {
    const found = isObject(item) ? read(item) : null;
    if (found === null) return null;
    list.push(found);
  }
  return list;
}

function readResult(raw: Record<string, unknown>) {
  const { work_order_id, code, on } = raw;
  if (!text(work_order_id) || !textOrNull(code) || !isDay(on)) return null;
  return { work_order_id, code, on };
}

function readCheck(raw: unknown): IntervalEvidenceCheck | null {
  if (!isObject(raw)) return null;
  const { title, section, bad, total } = raw;
  const results = listOf(raw.results, (item) => {
    const result = readResult(item);
    const { outcome } = item;
    return result && (outcome === "pass" || outcome === "fail")
      ? { ...result, outcome: outcome as "pass" | "fail" }
      : null;
  });
  if (!text(title) || !textOrNull(section) || !count(bad) || !count(total))
    return null;
  return results && { title, section, bad, total, results };
}

function readReading(raw: unknown): IntervalEvidenceReading | null {
  if (!isObject(raw)) return null;
  const { title, unit, min, max, bad } = raw;
  const results = listOf(raw.results, (item) => {
    const { work_order_id, code, on, value, outside } = item;
    if (
      !text(work_order_id) ||
      !textOrNull(code) ||
      typeof outside !== "boolean"
    )
      return null;
    return {
      work_order_id,
      code,
      on: isDay(on) ? on : null,
      value: finite(value) ? value : null,
      outside,
    };
  });
  if (
    !text(title) ||
    !textOrNull(unit) ||
    !finiteOrNull(min) ||
    !finiteOrNull(max) ||
    !count(bad)
  )
    return null;
  return results && { title, unit, min, max, bad, results };
}

function readWorkOrder(
  raw: Record<string, unknown>,
): IntervalEvidenceWorkOrder | null {
  const { id, code, title, reported_on, problem } = raw;
  if (
    !text(id) ||
    !textOrNull(code) ||
    typeof title !== "string" ||
    !isDay(reported_on) ||
    !textOrNull(problem)
  )
    return null;
  return { id, code, title, reported_on, problem };
}

function readEvidence(raw: unknown): IntervalEvidence | null {
  if (!isObject(raw) || !isObject(raw.asset)) return null;
  const { cycles, since, until, breakdowns } = raw;
  const { id, name, code } = raw.asset;
  const meter = readIntervalMeter(raw.meter);
  const check = readCheck(raw.check);
  const reading = readReading(raw.reading);
  const work_orders = listOf(raw.work_orders, readWorkOrder);
  if (
    !count(cycles) ||
    !isDay(since) ||
    !isDay(until) ||
    !text(id) ||
    typeof name !== "string" ||
    !textOrNull(code) ||
    (raw.meter !== null && !meter) ||
    (raw.check !== null && !check) ||
    (raw.reading !== null && !reading) ||
    !work_orders ||
    !count(breakdowns)
  )
    return null;
  return {
    cycles,
    since,
    until,
    asset: { id, name, code },
    meter,
    check,
    reading,
    work_orders,
    breakdowns,
  };
}

function readProposal(raw: unknown): IntervalProposalView | null {
  if (!isObject(raw)) return null;
  const { id, pm_id, direction, evidence_count, visits_saved } = raw;
  const { proposed_at, time_zone, version, next_version, may_decide } = raw;
  const change = readIntervalChange(raw);
  const evidence = readEvidence(raw.evidence);
  if (
    !text(id) ||
    !text(pm_id) ||
    !change ||
    (direction !== "shorter" && direction !== "longer") ||
    !evidence ||
    !count(evidence_count) ||
    !finiteOrNull(visits_saved) ||
    !moment(proposed_at) ||
    !text(time_zone) ||
    !count(version) ||
    !count(next_version) ||
    typeof may_decide !== "boolean"
  )
    return null;
  return {
    ...change,
    id,
    pm_id,
    direction,
    evidence,
    evidence_count,
    visits_saved,
    proposed_at,
    time_zone,
    version,
    next_version,
    may_decide,
  };
}

/** `GET …/pms/:id/interval-proposal`; null when Hum's answer can't be read. */
export function readIntervalProposalAnswer(
  body: unknown,
): { proposal: IntervalProposalView | null } | null {
  if (!isObject(body)) return null;
  if (body.proposal === null) return { proposal: null };
  const proposal = readProposal(body.proposal);
  return proposal && { proposal };
}

export type IntervalNextDue =
  | {
      kind: "points";
      from: PmDuePoint;
      to: PmDuePoint;
      /** Approving opens the work order due at `to` at once. */
      opens: boolean;
    }
  /** The open work order keeps its due point; the new interval follows it. */
  | { kind: "open_order"; code: string; at: PmDuePoint };

function promised(
  preview: Extract<PmPreview, { kind: "ready" | "triggers" }>,
): PmDuePoint {
  if (preview.opens_order) return preview.opens_order;
  if (preview.kind === "ready")
    return {
      due_on:
        preview.current?.kind === "date"
          ? preview.current.due_on
          : preview.first.due_on,
      due_reading: null,
    };
  const now =
    preview.current?.kind === "points" ? preview.current.triggers : null;
  return {
    due_on: (now ?? preview).time?.due_on ?? null,
    due_reading: (now ?? preview).meter?.due ?? null,
  };
}

/**
 * What approving does to the PM's next due point, from the preview the PM
 * form shows, or null when there is nothing true to say.
 */
export function intervalNextDueOf(
  proposal: IntervalProposalView,
  at: {
    pm: PmRow;
    /** The site's day (`siteToday`). */
    today: string;
    siteShare: number;
    assetState: PmAssetState;
    state: PmShownState;
    open: PmAnyOpenOrder | null;
    /** The PM's meter with its confirmed readings; null without one. */
    meter: PmMeterInfo | null;
    /** The newest recorded cycle's due day. */
    lastDue: string | null;
  },
): IntervalNextDue | null {
  const { pm, open, state, ...facts } = at;
  if (state !== "on" || pm.switched_off || at.assetState !== "in_service")
    return null;
  if (pm.meter_id && !at.meter) return null;
  const { to_interval_days: days, to_meter_interval: reading } = proposal;
  if (days !== null && proposal.from_interval_days !== pm.interval_days)
    return null;
  if (reading !== null && proposal.from_meter_interval !== pm.meter_interval)
    return null;
  const preview = pmPreview(
    {
      ...pmDraftOf(pm),
      ...(days !== null && { interval_days: String(days) }),
      ...(reading !== null && { meter_interval: String(reading) }),
    },
    { ...facts, current: pm, open },
  );
  if (preview.kind !== "ready" && preview.kind !== "triggers") return null;
  const { current } = preview;
  if (current?.kind === "after_open_order") {
    const { due_on, due_reading } = { due_reading: null, ...current };
    return open?.code
      ? { kind: "open_order", code: open.code, at: { due_on, due_reading } }
      : null;
  }
  if (current?.kind === "after_completion") return null;
  const from: PmDuePoint = {
    due_on: pm.next_due_on,
    due_reading: pm.next_due_reading ?? null,
  };
  const to = promised(preview);
  if (
    (from.due_on === null) !== (to.due_on === null) ||
    (from.due_reading === null) !== (to.due_reading === null)
  )
    return null;
  return { kind: "points", from, to, opens: preview.opens_order !== null };
}

function dueWords(
  at: PmDuePoint,
  meter: IntervalMeter | null,
  { weekday }: { weekday: boolean },
): { day: string | null; reading: string | null } {
  return {
    day: at.due_on === null ? null : intervalDay(at.due_on, { weekday }),
    reading:
      at.due_reading === null
        ? null
        : [intervalNumber(at.due_reading), meter?.unit]
            .filter(Boolean)
            .join(" "),
  };
}

/**
 * The next due lines on the card. A move or a stay has no full stop, unless
 * approving opens the work order: the last line then says so.
 */
export function intervalNextDueLines(
  next: IntervalNextDue,
  meter: IntervalMeter | null,
): string[] {
  const lines = dueLines(next, meter);
  return next.kind === "points" && next.opens
    ? lines.map((line, i) =>
        i === lines.length - 1
          ? t("session.pm-interval-proposal.nextDue.opens", { line })
          : line,
      )
    : lines;
}

/** The same lines as sentences, for the approve dialog. */
function dueSentences(
  next: IntervalNextDue,
  meter: IntervalMeter | null,
): string[] {
  const lines = dueLines(next, meter);
  if (next.kind === "open_order") return lines;
  return lines.map((line, i) =>
    next.opens && i === lines.length - 1
      ? t("session.pm-interval-proposal.nextDue.opens", { line })
      : t("session.pm-interval-proposal.approveDialog.nextDue", { line }),
  );
}

function dueLines(
  next: IntervalNextDue,
  meter: IntervalMeter | null,
): string[] {
  if (next.kind === "open_order") {
    const { code } = next;
    const { day, reading } = dueWords(next.at, meter, { weekday: false });
    if (day && reading)
      return [
        t("session.pm-interval-proposal.nextDue.openPoint", {
          code,
          due: t("session.pm-interval-proposal.nextDue.either", {
            reading,
            day,
          }),
        }),
      ];
    if (reading)
      return [
        t("session.pm-interval-proposal.nextDue.openReading", {
          code,
          due: reading,
        }),
      ];
    return day
      ? [t("session.pm-interval-proposal.nextDue.openDate", { code, due: day })]
      : [];
  }
  const from = dueWords(next.from, meter, { weekday: true });
  const to = dueWords(next.to, meter, { weekday: true });
  const triggers = [
    { from: from.reading, to: to.reading },
    { from: from.day, to: to.day },
  ].flatMap((trigger) =>
    trigger.from && trigger.to ? [{ from: trigger.from, to: trigger.to }] : [],
  );
  const moved = triggers.filter((trigger) => trigger.from !== trigger.to);
  if (moved.length > 0)
    return moved.map((trigger) =>
      t("session.pm-interval-proposal.nextDue.moves", trigger),
    );
  const [only, other] = triggers;
  if (!only) return [];
  if (!other)
    return [t("session.pm-interval-proposal.nextDue.stays", { due: only.to })];
  const { day, reading } = dueWords(next.to, meter, { weekday: false });
  return [
    t("session.pm-interval-proposal.nextDue.stays", {
      due: t("session.pm-interval-proposal.nextDue.either", {
        reading: reading ?? "",
        day: day ?? "",
      }),
    }),
  ];
}

/** Below 768px: `Every 90 days now` above `Every 60 days proposed`. */
export function intervalHeading(proposal: IntervalProposalView): {
  now: string;
  proposed: string;
} {
  const { from, to } = intervalSides(proposal, proposal.evidence.meter, {
    inside: false,
  });
  return {
    now: t("session.pm-interval-proposal.headingNow", { interval: from }),
    proposed: t("session.pm-interval-proposal.headingProposed", {
      interval: to,
    }),
  };
}

export interface IntervalShortRow {
  kind: IntervalEvidenceRow["kind"];
  /** `Checklist results` */
  label: string;
  /** `Fail on 3 of 4` */
  short: string;
  count: number;
  /** The records the row opens, newest first. */
  records: IntervalEvidenceRow["records"];
  /** Web below 768px: `Checklist results · Fail on 3 of 4`. */
  narrow: string;
  /** Web below 768px: `Open 4`; null with nothing to open. */
  open: string | null;
}

function checkShort(evidence: IntervalEvidence) {
  const bad = evidence.check?.bad ?? 0;
  const total = evidence.cycles;
  const short =
    bad > 0
      ? t("session.pm-interval-proposal.short.checkFailed", { bad, total })
      : t("session.pm-interval-proposal.short.checkPassed", { total });
  return { short, inside: short };
}

function readingShort(reading: IntervalEvidenceReading) {
  const { min, max } = reading;
  const unit = reading.unit ? ` ${reading.unit}` : "";
  if (reading.bad === 0)
    return {
      short: t("session.pm-interval-proposal.short.readingWithin"),
      inside: t("session.pm-interval-proposal.narrow.readingWithin"),
    };
  const above =
    max !== null &&
    reading.results.some((r) => r.value !== null && r.value > max);
  const below =
    min !== null &&
    reading.results.some((r) => r.value !== null && r.value < min);
  if (above && !below) {
    const limit = { max: intervalNumber(max), unit };
    return {
      short: t("session.pm-interval-proposal.short.readingAbove", limit),
      inside: t("session.pm-interval-proposal.narrow.readingAbove", limit),
    };
  }
  if (below && !above) {
    const limit = { min: intervalNumber(min), unit };
    return {
      short: t("session.pm-interval-proposal.short.readingBelow", limit),
      inside: t("session.pm-interval-proposal.narrow.readingBelow", limit),
    };
  }
  if (above && below) {
    const limits = {
      min: intervalNumber(min),
      max: intervalNumber(max),
      unit,
    };
    return {
      short: t("session.pm-interval-proposal.short.readingOutside", limits),
      inside: t("session.pm-interval-proposal.narrow.readingOutside", limits),
    };
  }
  return {
    short: t("session.pm-interval-proposal.short.readingOutsideLimits"),
    inside: t("session.pm-interval-proposal.narrow.readingOutsideLimits"),
  };
}

export function intervalShortRows(
  evidence: IntervalEvidence,
): IntervalShortRow[] {
  return intervalEvidenceRows(evidence).map(({ kind, label, records }) => {
    const row = {
      kind,
      label,
      count: records.length,
      records,
      open:
        records.length > 0
          ? t("session.pm-interval-proposal.narrow.open", {
              count: records.length,
            })
          : null,
    };
    if (kind === "work_orders")
      return records.length > 0
        ? {
            ...row,
            short: t("session.pm-interval-proposal.short.breakdown"),
            narrow: t("session.pm-interval-proposal.narrow.breakdowns"),
          }
        : {
            ...row,
            short: t("session.pm-interval-proposal.short.noBreakdown"),
            narrow: t("session.pm-interval-proposal.narrow.noBreakdowns"),
          };
    const { short, inside } =
      kind === "reading" && evidence.reading
        ? readingShort(evidence.reading)
        : checkShort(evidence);
    return {
      ...row,
      short,
      narrow: t("session.pm-interval-proposal.narrow.row", {
        label,
        short: inside,
      }),
    };
  });
}

/** Below 768px: `Approve saves Version 4 in your name.` */
export function intervalNarrowFoot(
  proposal: Pick<IntervalProposalView, "next_version">,
): string {
  return t("session.pm-interval-proposal.narrow.foot", {
    version: proposal.next_version,
  });
}

export function intervalDecisionButtons(): {
  dismiss: string;
  approve: string;
} {
  return {
    dismiss: t("session.pm-interval-proposal.dismiss"),
    approve: t("session.pm-interval-proposal.approve"),
  };
}

export interface IntervalDialogWords {
  title: string;
  body: string;
  cancel: string;
  confirm: string;
}

/** `Save Version 4 of this PM?`, with the next due worked out as it opens. */
export function intervalApproveDialog(
  proposal: IntervalProposalView,
  next: IntervalNextDue | null,
): IntervalDialogWords {
  const { meter } = proposal.evidence;
  return {
    title: t("session.pm-interval-proposal.approveDialog.title", {
      version: proposal.next_version,
    }),
    body: [
      t(
        "session.pm-interval-proposal.approveDialog.change",
        intervalSides(proposal, meter, { inside: true }),
      ),
      ...(next ? dueSentences(next, meter) : []),
      t("session.pm-interval-proposal.approveDialog.saved", {
        next: proposal.next_version,
        version: proposal.version,
      }),
    ].join(" "),
    cancel: t("session.pm-interval-proposal.cancel"),
    confirm: t("session.pm-interval-proposal.approveDialog.confirm", {
      version: proposal.next_version,
    }),
  };
}

export function intervalApprovalComparison(
  proposal: IntervalProposalView,
  next: IntervalNextDue | null,
) {
  const { meter } = proposal.evidence;
  const sides = intervalSides(proposal, meter, { inside: true });
  const title = t("session.pm-interval-proposal.comparison.title", {
    interval: sides.to,
  });
  const days = (count: number) =>
    t("session.pm-interval-proposal.comparison.days", { count });
  const { from_interval_days: fromDays, to_interval_days: toDays } = proposal;
  const interval =
    fromDays !== null &&
    toDays !== null &&
    proposal.from_meter_interval === null &&
    proposal.to_meter_interval === null
      ? { from: days(fromDays), to: days(toDays) }
      : sides;
  const rows = [
    {
      label: t("session.pm-interval-proposal.comparison.interval"),
      ...interval,
    },
  ];
  let dueNote: string | null = null;
  if (next?.kind === "open_order") {
    dueNote = intervalNextDueLines(next, meter).join(" ");
  } else if (next?.kind === "points") {
    const from = dueWords(next.from, meter, { weekday: true });
    const to = dueWords(next.to, meter, { weekday: true });
    if (from.day && to.day && next.from.due_on && next.to.due_on) {
      const year = next.from.due_on.slice(0, 4);
      const sameYear = year === next.to.due_on.slice(0, 4);
      rows.push({
        label: sameYear
          ? t("session.pm-interval-proposal.comparison.dueYear", { year })
          : t("session.pm-interval-proposal.comparison.due"),
        from: sameYear
          ? intervalDay(next.from.due_on, { year: false, weekday: true })
          : from.day,
        to: sameYear
          ? intervalDay(next.to.due_on, { year: false, weekday: true })
          : to.day,
      });
      const days = pmDay(next.to.due_on) - pmDay(next.from.due_on);
      if (days !== 0)
        dueNote = t(
          days < 0
            ? "session.pm-interval-proposal.comparison.earlier"
            : "session.pm-interval-proposal.comparison.later",
          { count: Math.abs(days) },
        );
    }
    if (from.reading && to.reading)
      rows.push({
        label: t("session.pm-interval-proposal.comparison.dueReading"),
        from: from.reading,
        to: to.reading,
      });
    if (from.day === to.day && from.reading === to.reading)
      dueNote =
        intervalNextDueLines({ ...next, opens: false }, meter)[0] ?? null;
  }
  return {
    title,
    confirm: t("session.pm-interval-proposal.approveDialog.confirm", {
      version: proposal.next_version,
    }),
    rows,
    schedule: t("session.pm-interval-proposal.comparison.schedule"),
    current: t("session.pm-interval-proposal.comparison.current"),
    version: t("session.pm-interval-proposal.comparison.version", {
      version: proposal.next_version,
    }),
    dueNote,
    opens:
      next?.kind === "points" && next.opens
        ? t("session.pm-interval-proposal.comparison.opens")
        : null,
    keepsOrders: t("session.pm-interval-proposal.comparison.keepsOrders", {
      version: proposal.version,
    }),
    saved: t("session.pm-interval-proposal.comparison.saved", {
      version: proposal.next_version,
    }),
  };
}

export function intervalReadingDetails(
  reading: IntervalEvidenceReading | null,
) {
  if (!reading?.results.length) return null;
  const { max, min, results, unit } = reading;
  const unavailable = t("session.pm-interval-proposal.readings.unavailable");
  const shownValue = (value: number) =>
    [intervalNumber(value), unit].filter(Boolean).join(" ");
  const count = results.length;
  const summary =
    max !== null && min === null
      ? t("session.pm-interval-proposal.readings.aboveCount", {
          above: reading.bad,
          count,
          limit: shownValue(max),
        })
      : t("session.pm-interval-proposal.readings.outsideCount", {
          bad: reading.bad,
          count,
        });
  return {
    title: reading.title,
    summary,
    records: results.map(({ work_order_id, code, on, value }) => {
      const day = on === null ? unavailable : intervalDay(on, { year: false });
      const measurement = value === null ? unavailable : shownValue(value);
      const high = value !== null && max !== null && value > max;
      const low = value !== null && min !== null && value < min;
      const order = code ?? pmControlText.openOrder(null);
      return {
        id: work_order_id,
        day,
        value: high
          ? `${measurement} ↑`
          : low
            ? `${measurement} ↓`
            : measurement,
        order,
        outside: high || low,
        label: high
          ? t("session.pm-interval-proposal.readings.above", {
              day,
              measurement,
              order,
            })
          : low
            ? t("session.pm-interval-proposal.readings.below", {
                day,
                measurement,
                order,
              })
            : t("session.pm-interval-proposal.readings.record", {
                day,
                measurement,
                order,
              }),
      };
    }),
  };
}

export function intervalDismissDialog(
  proposal: IntervalProposalView,
): IntervalDialogWords & { reason: string } {
  const { from } = intervalSides(proposal, proposal.evidence.meter, {
    inside: true,
  });
  return {
    title: t("session.pm-interval-proposal.dismissDialog.title"),
    body: t("session.pm-interval-proposal.dismissDialog.body", {
      interval: from,
      version: proposal.version,
    }),
    reason: t("session.pm-interval-proposal.dismissDialog.reason"),
    cancel: t("session.pm-interval-proposal.cancel"),
    confirm: t("session.pm-interval-proposal.dismissDialog.confirm"),
  };
}

export function intervalOffline(): { title: string; body: string } {
  return {
    title: t("session.pm-interval-proposal.offline.title"),
    body: t("session.pm-interval-proposal.offline.body"),
  };
}

export function intervalLoadFailed(): {
  chip: string;
  title: string;
  retry: string;
} {
  return {
    chip: t("session.pm-interval-proposal.loadFailed.chip"),
    title: t("session.pm-interval-proposal.loadFailed.title"),
    retry: t("session.pm-interval-proposal.loadFailed.retry"),
  };
}

export type IntervalDecisionRefusal =
  | { kind: "pm_changed"; number: number; by: string | null; at: string }
  | {
      kind: "decided";
      state: "approved" | "dismissed";
      by: string | null;
      at: string | null;
    }
  /** The role is gone: the card stays without its buttons. */
  | { kind: "not_allowed" }
  /** No access, no such proposal, or AI or the feature was turned off. */
  | { kind: "gone" }
  | { kind: "reason"; problem: ReasonProblem }
  /** A refusal a PM save gives; the proposal still waits. */
  | {
      kind: "pm_refused";
      error: string;
      field?: string;
      problem?: string;
      index?: number;
    };

const SIGNED_OUT: readonly string[] = [
  "signed_out",
  "session_ended",
  "access_ended",
];

/** The refusal in an approve or dismiss answer, or null for any other failure. */
export function intervalDecisionRefusal(
  body: unknown,
  status: number,
): IntervalDecisionRefusal | null {
  const raw = isObject(body) ? body : {};
  const { error, field, problem, index } = raw;
  if (typeof error === "string" && SIGNED_OUT.includes(error)) return null;
  if (status === 403) return { kind: "not_allowed" };
  if (status === 404) return { kind: "gone" };
  if ((status !== 400 && status !== 409) || !text(error)) return null;
  const name = (v: unknown) => (text(v) ? v : null);
  if (error === "pm_changed" && isObject(raw.current_version)) {
    const { number, created_by_name, created_at } = raw.current_version;
    if (count(number) && moment(created_at))
      return {
        kind: "pm_changed",
        number,
        by: name(created_by_name),
        at: created_at,
      };
  }
  if (
    error === "pm_interval_proposal_decided" &&
    (raw.state === "approved" || raw.state === "dismissed")
  )
    return {
      kind: "decided",
      state: raw.state,
      by: name(raw.decided_by_name),
      at: moment(raw.decided_at) ? raw.decided_at : null,
    };
  if (
    error === "bad_request" &&
    field === "reason" &&
    (problem === "blank" || problem === "too_long")
  )
    return { kind: "reason", problem };
  return {
    kind: "pm_refused",
    error,
    ...(typeof field === "string" && { field }),
    ...(typeof problem === "string" && { problem }),
    ...(typeof index === "number" && { index }),
  };
}

/** `This proposal no longer applies.`, and who changed or decided it, and when. */
export function intervalNoLongerApplies(
  refusal: Extract<IntervalDecisionRefusal, { kind: "pm_changed" | "decided" }>,
  timeZone: string,
): { title: string; body: string } {
  const { by, at } = refusal;
  const when = at
    ? t("session.pm-interval-proposal.noLongerApplies.when", {
        day: intervalDay(at, { timeZone }),
        time: intervalTime(at, timeZone),
      })
    : "";
  const what = refusal.kind === "decided" ? refusal.state : "changed";
  return {
    title: t("session.pm-interval-proposal.noLongerApplies.title"),
    body: by
      ? t(`session.pm-interval-proposal.noLongerApplies.${what}By`, {
          name: by,
          when,
        })
      : t(`session.pm-interval-proposal.noLongerApplies.${what}`, { when }),
  };
}
