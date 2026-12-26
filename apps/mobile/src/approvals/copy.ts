import { t } from "@hum/i18n/mobile";
import {
  type ApprovalFact,
  type ApprovalFactChange,
  type ApprovalItem,
  dayLabel,
  type EvidenceCost,
  type EvidenceSource,
  estimatedCostText,
  readinessCheckLabels,
  roleName,
  type SimilarWork,
  siteToday,
  whenParts,
  workTypeLabels,
} from "@hum/session";
import { formatPhoneDuration } from "../work-orders/hold-model.ts";
import type { PhoneFix } from "../work-orders/similar-fixes.ts";
import type { FetchedBrief } from "./evidence.ts";

export function decisionText(item: ApprovalItem, personId: string) {
  if (item.started)
    return {
      foot: t("mobile.approvals.late"),
      reject: t("mobile.approvals.rejectLate"),
    };
  // Someone else is named only while they can decide it.
  const { approver, backup } = item.asked;
  let other: string | undefined;
  if (item.you.as === "backup") {
    if (approver.can_decide)
      other =
        approver.kind === "role"
          ? t("mobile.approvals.any", { role: roleName(approver.role) })
          : approver.name;
  } else if (backup.can_decide && backup.id !== personId) other = backup.name;
  const decide = other
    ? t("mobile.approvals.decidePair", { other })
    : t("mobile.approvals.decideAlone");
  const held = other
    ? t("mobile.approvals.heldPair", { other })
    : t("mobile.approvals.heldAlone");
  return {
    foot:
      item.emergency && item.state === "waiting"
        ? `${t("mobile.approvals.emergencyWaits")} ${decide}`
        : held,
    // A rejection before the start holds emergency work too.
    reject: other
      ? t("mobile.approvals.rejectPair", { other })
      : t("mobile.approvals.rejectAlone"),
  };
}

export function reassignmentText(item: ApprovalItem, site: string) {
  const { approver, backup } = item.asked;
  const rule = item.reassign?.rule;
  const keep =
    approver.kind === "role"
      ? t("mobile.approvals.roleGroup", { role: roleName(approver.role) })
      : approver.name;
  return {
    keep,
    notice:
      approver.kind === "role"
        ? t("mobile.approvals.replaceRole", { group: keep, site })
        : t("mobile.approvals.replacePerson", { name: keep }),
    next: [
      backup.can_decide &&
        t("mobile.approvals.staysBackup", { backup: backup.name }),
      // The rule as it is now, not the name it had when it asked.
      rule &&
        t("mobile.approvals.nextRule", {
          rule: rule.name,
          who:
            rule.approver.kind === "role"
              ? t("mobile.approvals.any", {
                  role: roleName(rule.approver.role),
                })
              : rule.approver.name,
        }),
    ]
      .filter(Boolean)
      .join(" "),
  };
}

export function approvalChange(
  change: ApprovalFactChange,
  item: ApprovalItem,
  zone: string,
) {
  const { time } = whenParts(change.at, new Date(), zone);
  const name = change.by?.name;
  if (change.field === "estimated_cost") {
    const cost = item.facts.estimated_cost;
    const amount =
      cost === null
        ? t("mobile.approvals.none")
        : estimatedCostText(item.currency, cost);
    return name
      ? t("mobile.approvals.costBy", { name, amount, time })
      : t("mobile.approvals.costAt", { amount, time });
  }
  const fields: Record<Exclude<ApprovalFact, "estimated_cost">, string> = {
    title: t("mobile.approvals.fieldTitle"),
    description: t("mobile.approvals.description"),
    work_type: t("mobile.approvals.workType"),
    asset: t("mobile.approvals.machine"),
    location: t("mobile.approvals.location"),
    priority: t("mobile.approvals.priorityLabel"),
    urgency: t("mobile.approvals.urgency"),
    finish_by: t("mobile.approvals.finish"),
    labour_hours: t("mobile.approvals.labour"),
    reserved_parts: t("mobile.approvals.parts"),
  };
  const field = fields[change.field].toLocaleLowerCase();
  return name
    ? t("mobile.approvals.fieldBy", { name, field, time })
    : t("mobile.approvals.fieldAt", { field, time });
}

/** `today, 08:30`, or `on Wed 23 Dec, 14:40`. */
function whenText(at: string, zone: string, now: Date) {
  const { today, time } = whenParts(at, now, zone);
  return today
    ? t("mobile.approvals.todayAt", { time })
    : t("mobile.approvals.dayAt", {
        day: dayLabel(siteToday(new Date(at), zone)),
        time,
      });
}

export function fetchedText(at: string, zone: string, now = new Date()) {
  return t("mobile.approvals.fetched", { when: whenText(at, zone, now) });
}

/** With no signal it also says when this phone fetched it. */
export function writtenText(
  brief: FetchedBrief,
  zone: string,
  online: boolean,
  now = new Date(),
) {
  const written = whenText(brief.written_at, zone, now);
  if (online) return t("mobile.approvals.written", { when: written });
  const fetched = whenText(brief.fetched_at, zone, now);
  return written === fetched
    ? t("mobile.approvals.writtenFetched", { when: written })
    : t("mobile.approvals.writtenThenFetched", { written, fetched });
}

/** Each record the brief was read from, once, in the order its lines name them. */
export const briefSources = ({ lines }: FetchedBrief): EvidenceSource[] => [
  ...new Map(
    lines
      .flatMap((line) => line.sources)
      .map((source) => [`${source.kind}:${source.id}`, source]),
  ).values(),
];

export function sourceName({ kind, code }: EvidenceSource) {
  if (code) return code;
  switch (kind) {
    case "approval":
      return t("mobile.approvals.sourceApproval");
    case "request":
      return t("mobile.approvals.sourceRequest");
    case "pm":
      return t("mobile.approvals.sourcePm");
    case "work_order":
      return t("mobile.approvals.sourceOrder");
  }
}

/**
 * What similar work cost, as far as the words are true: `in all` only with
 * nothing left out, and `in parts` only when nothing but parts is in it. Null
 * when nothing has a price, which isn't the same as costing 0.
 */
export function similarCost(cost: EvidenceCost) {
  if (cost.total === null) return null;
  const amount = estimatedCostText(cost.currency, Number(cost.total));
  const missing = cost.unpriced.length > 0;
  const onlyParts =
    cost.parts !== null && cost.services === null && cost.other === null;
  const said = !cost.excludes_labour
    ? missing
      ? amount
      : t("mobile.approvals.costAll", { amount })
    : onlyParts
      ? t("mobile.approvals.costParts", { amount })
      : t("mobile.approvals.costNoLabour", { amount });
  return missing ? t("mobile.approvals.costMissing", { cost: said }) : said;
}

/** `Conveyor` as `conveyor`; an abbreviation such as `AHU` stays as it is. */
const inSentence = (name: string) =>
  name.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLocaleLowerCase());

/** One earlier work order in words. `type` is the asset type of the open one, if it has one. */
export function similarText(
  work: SimilarWork,
  item: ApprovalItem,
  type: string | undefined,
  zone: string,
) {
  const other = work.other_asset;
  const where = other
    ? t("mobile.approvals.sameType", { asset: other.code ?? other.name })
    : t("mobile.approvals.here", {
        type: type
          ? inSentence(type)
          : item.asset
            ? t("mobile.approvals.assetWord")
            : t("mobile.approvals.locationWord"),
      });
  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: zone,
  }).format(new Date(work.completed_at));
  const time = work.worked_ms ? formatPhoneDuration(work.worked_ms) : null;
  const cost = similarCost(work.cost);
  const fields = [
    { label: t("mobile.approvals.cause"), value: work.cause },
    { label: t("mobile.approvals.remedy"), value: work.remedy },
    {
      label: t("mobile.approvals.partsUsed"),
      value: work.parts
        .map(({ name, quantity }) =>
          t("mobile.approvals.partUsed", { name, quantity }),
        )
        .join(", "),
    },
    {
      label: t("mobile.approvals.time"),
      value:
        time && cost ? t("mobile.approvals.timeCost", { time, cost }) : time,
    },
    { label: t("mobile.approvals.costLabel"), value: time ? null : cost },
  ].filter((row): row is { label: string; value: string } => !!row.value);
  const note =
    !work.cause && !work.remedy && !work.parts.length
      ? t("mobile.approvals.noNotes")
      : null;
  const spoken = [
    work.problem,
    work.code,
    where,
    date,
    note,
    ...fields.map((row) => `${row.label} ${row.value}`),
  ]
    .filter(Boolean)
    .join(". ");
  return { where, date, fields, note, spoken };
}

/** What this phone holds of its own, never as all there is: others like it need signal. */
export function heldWords(
  fixes: readonly PhoneFix[],
  item: ApprovalItem,
  type: string | undefined,
) {
  const noun = type
    ? inSentence(type)
    : item.asset
      ? t("mobile.similar.asset")
      : t("mobile.similar.location");
  return {
    here: t("mobile.similar.here", { type: noun }),
    limit: t(
      !fixes.length
        ? "mobile.similar.missing"
        : type
          ? "mobile.similar.held"
          : "mobile.similar.local",
      { type: noun },
    ),
  };
}

export function noSimilar(type: string | undefined) {
  return type
    ? t("mobile.approvals.noneOfType", { type: inSentence(type) })
    : t("mobile.approvals.noneHere");
}

export function approvalEnd(
  ended: NonNullable<ApprovalItem["ended"]>,
  rule: string,
  zone: string,
  now = new Date(),
) {
  const when = whenText(ended.at, zone, now);
  const name = ended.by?.name;
  switch (ended.cause) {
    case "cancelled":
      return name
        ? t("mobile.approvals.cancelBy", { name, when })
        : t("mobile.approvals.cancelAt", { when });
    case "rule_off":
      return name
        ? t("mobile.approvals.offBy", { name, rule, when })
        : t("mobile.approvals.offAt", { rule, when });
    case "rule_removed":
      return name
        ? t("mobile.approvals.removeBy", { name, rule, when })
        : t("mobile.approvals.removeAt", { rule, when });
    case "site_off":
      return name
        ? t("mobile.approvals.siteBy", { name, when })
        : t("mobile.approvals.siteAt", { when });
    case "replaced":
      return name
        ? t("mobile.approvals.replaceBy", { name, when })
        : t("mobile.approvals.replaceAt", { rule, when });
    case "no_longer_needed":
      return name
        ? t("mobile.approvals.unneededBy", { name, when })
        : t("mobile.approvals.unneededAt", { when });
  }
}

export function matchedText({ matched, currency }: ApprovalItem) {
  if (!matched) return null;
  const { place, work_type, cost_over, work } = matched;
  const lines: string[] = [];
  if (work_type) lines.push(workTypeLabels[work_type]);
  if (place) {
    const source = place.kind === "asset" ? work.asset : work.location;
    lines.push(
      [
        place.code,
        place.name,
        source && source.id !== place.id ? source.name : null,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (cost_over !== null) {
    const limit = estimatedCostText(currency, cost_over);
    lines.push(
      work.estimated_cost === null
        ? t("mobile.approvals.over", { limit })
        : t("mobile.approvals.matchedCost", {
            amount: estimatedCostText(currency, work.estimated_cost),
            limit,
          }),
    );
  }
  return lines.length ? lines.join(" · ") : t("mobile.approvals.allWork");
}
export function readinessText({
  check,
  met,
}: ApprovalItem["readiness"][number]) {
  return [
    readinessCheckLabels[check],
    met
      ? t("mobile.work-orders.copy.workOrderCopy.met")
      : t("mobile.work-orders.copy.workOrderCopy.notMet"),
  ].join(" · ");
}
