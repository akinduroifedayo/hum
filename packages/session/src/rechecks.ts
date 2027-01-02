import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { ChecklistStep } from "./checklist.ts";
import {
  type ChecklistFinding,
  microseconds,
  parseFindingRecheckInput,
} from "./findings.ts";
import { siteDayTime } from "./sites.ts";
import {
  isWorkOrderStatus,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";
export const recheckWords = perLanguage(() => ({
  acceptReading: t("session.rechecks.acceptReading"),
  acceptLink: t("session.rechecks.acceptLink"),
  acceptWaiver: t("session.rechecks.acceptWaiver"),
  rejectEffect: t("session.rechecks.rejectEffect"),
  privateEntry: t("session.rechecks.private"),
  needed: t("session.rechecks.needed"),
  action: t("session.rechecks.action"),
  waiting: t("session.rechecks.waiting"),
  again: t("session.rechecks.again"),
  verified: t("session.rechecks.verified"),
  waived: t("session.rechecks.waived"),
  outside: t("session.rechecks.outside"),
  cancelled: t("session.rechecks.cancelled"),
  late: t("session.rechecks.late"),
  reading: t("session.rechecks.reading"),
  save: t("session.rechecks.save"),
  record: t("session.rechecks.record"),
  waive: t("session.rechecks.waive"),
  why: t("session.rechecks.why"),
  cancel: t("session.rechecks.cancel"),
  empty: t("session.rechecks.empty"),
  blank: t("session.rechecks.blank"),
  invalid: t("session.rechecks.invalid"),
  offline: t("session.rechecks.offline"),
  lost: t("session.rechecks.lost"),
  race: t("session.rechecks.race"),
  unassigned: t("session.rechecks.unassigned"),
  linked: t("session.rechecks.linked"),
  offlineLink: t("session.rechecks.offlineLink"),
  finished: t("session.rechecks.finished"),
  cancelWork: t("session.rechecks.cancelWork"),
  saved: t("session.rechecks.saved"),
  pending: t("session.rechecks.pending"),
  held: t("session.rechecks.held"),
  reviewer: t("session.rechecks.reviewer"),
  refused: t("session.rechecks.refused"),
  inbox: t("session.rechecks.inbox"),
  first: t("session.rechecks.first"),
  repair: t("session.rechecks.repair"),
  proposed: t("session.rechecks.proposed"),
  sent: t("session.rechecks.sent"),
  now: t("session.rechecks.now"),
  decision: t("session.rechecks.decision"),
  entered: t("session.rechecks.entered"),
  current: t("session.rechecks.current"),
  heldText: t("session.rechecks.heldText"),
  audit: t("session.rechecks.audit"),
  reject: t("session.rechecks.reject"),
  rejectEntry: t("session.rechecks.rejectEntry"),
  reason: t("session.rechecks.reason"),
  accepted: t("session.rechecks.accepted"),
  timeline: t("session.rechecks.timeline"),
  notApplied: t("session.rechecks.notApplied"),
  responsible: (value: string | number) =>
    t("session.rechecks.responsible", { value }),
  after: (value: string | number) => t("session.rechecks.after", { value }),
  max: (value: string | number) => t("session.rechecks.max", { value }),
  min: (value: string | number) => t("session.rechecks.min", { value }),
  over: (value: string | number) => t("session.rechecks.over", { value }),
  under: (value: string | number) => t("session.rechecks.under", { value }),
  title: (value: string | number) => t("session.rechecks.title", { value }),
  waiveTitle: (value: string | number) =>
    t("session.rechecks.waiveTitle", { value }),
  intro: (value: string | number) => t("session.rechecks.intro", { value }),
  step: (value: string | number) => t("session.rechecks.step", { value }),
  review: (value: string | number) => t("session.rechecks.review", { value }),
  linkReview: (value: string | number) =>
    t("session.rechecks.linkReview", { value }),
  waiverReview: (value: string | number) =>
    t("session.rechecks.waiverReview", { value }),
  sees: (value: string | number) => t("session.rechecks.sees", { value }),
}));
export function recheckDraft(waive: boolean, draft: string) {
  const value = draft.trim().replace(",", ".");
  if (!value) return waive ? recheckWords.blank : recheckWords.empty;
  const input = waive
    ? { kind: "waiver", reason: draft }
    : {
        kind: "reading",
        reading: /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)
          ? Number(value)
          : NaN,
      };
  return parseFindingRecheckInput(input) ?? recheckWords.invalid;
}
export function recheckView(
  f: ChecklistFinding,
  step: Pick<ChecklistStep, "reading_min" | "reading_max" | "reading_unit">,
  zone: string,
  code: (id: string) => string | undefined | null,
) {
  const w = recheckWords;
  const measure = (value: number | null) =>
    value === null
      ? ""
      : [value, step.reading_unit].filter((x) => x !== null).join(" ");
  const difference = (outside: ChecklistFinding["outside"]) =>
    outside ? w[outside.side](measure(outside.by)) : "";
  const repairs = f.repairs ?? [];
  const last = f.rechecks.at(-1);
  const cancelled = repairs.length > 0 && !f.work_order_id;
  const waiting = f.status === "linked";
  const again =
    f.open &&
    !last?.outside &&
    f.rechecks.some(
      (r) =>
        r.kind === "reading" &&
        !r.outside &&
        repairs.some(
          (l) =>
            (l.accepted || l.at) &&
            microseconds(l.accepted ?? l.at) >= microseconds(r.recorded_at),
        ),
    );
  const decisive =
    f.rechecks.find((r) => r.id === f.settled_by) ??
    (last?.outside ? last : null);
  const detail = decisive
    ? [
        decisive.reason ?? measure(decisive.reading),
        difference(decisive.outside),
        decisive.recorded_by_name,
        siteDayTime(decisive.recorded_at, zone),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const status =
    f.status === "verified"
      ? w.verified
      : f.status === "waived"
        ? w.waived
        : cancelled
          ? w.action
          : again
            ? w.again
            : waiting
              ? w.waiting
              : last?.outside
                ? w.outside
                : f.status === "work_done"
                  ? w.needed
                  : w.action;
  const history: { at: string; text: string }[] = [];
  const add = (at: string | null, ...parts: (string | null | undefined)[]) => {
    if (at) history.push({ at, text: parts.filter(Boolean).join(" · ") });
  };
  for (const r of repairs) {
    const name = r.id ? code(r.id) : null;
    add(r.at, r.by, r.offline ? w.offlineLink : w.linked, name);
    add(r.accepted ?? null, w.accepted, name);
    add(r.finished, w.finished, name);
    add(r.cancelled, w.cancelWork, name);
  }
  for (const r of f.rechecks)
    add(
      r.recorded_at,
      r.recorded_by_name,
      r.reason ? w.waived : w.reading,
      r.reason ?? measure(r.reading),
      difference(r.outside),
    );
  const work = f.work_order_id && code(f.work_order_id);
  return {
    detail,
    status,
    again,
    waiting,
    measure,
    difference,
    canRead: f.open && !cancelled && !waiting,
    explanation: [
      again ? w.late : null,
      cancelled ? w.cancelled : waiting && work ? w.after(work) : null,
    ]
      .filter(Boolean)
      .join(" "),
    bounds: [
      step.reading_min !== null ? w.min(measure(step.reading_min)) : null,
      step.reading_max !== null ? w.max(measure(step.reading_max)) : null,
    ]
      .filter(Boolean)
      .join(" · "),
    history: history
      .sort((a, b) => microseconds(a.at) - microseconds(b.at))
      .map((e) => ({ ...e, time: siteDayTime(e.at, zone) })),
  };
}

export function recheckReview(
  fields: Record<string, unknown>,
  context: unknown,
) {
  if (
    fields.kind !== "reading" &&
    fields.kind !== "waiver" &&
    fields.kind !== "link"
  )
    return null;
  if (!context || typeof context !== "object") return null;
  const c = context as Record<string, unknown>;
  if (typeof c.step !== "string" || typeof c.number !== "number" || !c.number)
    return null;
  const w = recheckWords;
  const measure = (value: unknown) =>
    [value, c.unit].filter((x) => x != null).join(" ");
  const submitted =
    fields.kind === "link"
      ? typeof c.proposed === "string"
        ? c.proposed
        : null
      : (fields.reason ??
        (typeof fields.reading === "number" ? measure(fields.reading) : null));
  const repairState = isWorkOrderStatus(c.status)
    ? workOrderStatusLabels[c.status]
    : null;
  const current = [
    c.current == null
      ? null
      : typeof c.current === "number"
        ? measure(c.current)
        : c.current,
    c.by,
    c.at,
  ]
    .filter(Boolean)
    .join(" · ");
  const title =
    fields.kind === "link"
      ? w.linkReview(c.number)
      : fields.kind === "waiver"
        ? w.waiverReview(c.number)
        : w.review(c.number);
  return {
    current:
      current ||
      [measure(c.first), c.firstBy, c.firstAt].filter(Boolean).join(" · "),
    submitted: [submitted, fields.recorded_at].filter(Boolean).join(" · "),
    accept:
      fields.kind === "link"
        ? w.acceptLink
        : fields.kind === "waiver"
          ? w.acceptWaiver
          : w.acceptReading,
    step: c.step,
    number: c.number,
    title: [
      title,
      typeof fields.reading === "number" ? measure(fields.reading) : null,
    ]
      .filter(Boolean)
      .join(", "),
    lines: [
      [w.title(c.number), c.title],
      [w.first, c.first == null ? null : measure(c.first)],
      [w.repair, [c.repair, repairState].filter(Boolean).join(" ")],
      [fields.kind === "link" ? w.proposed : w.sent, submitted],
      [
        w.now,
        [
          c.settled_kind === "waiver"
            ? w.waived
            : c.settled_kind === "reading"
              ? w.verified
              : c.status === "complete" || c.status === "closed"
                ? w.needed
                : repairState
                  ? w.waiting
                  : w.action,
          current,
        ]
          .filter(Boolean)
          .join(" · "),
      ],
    ]
      .filter((pair) => pair[1])
      .map((pair) => pair.join(" · ")),
  };
}
