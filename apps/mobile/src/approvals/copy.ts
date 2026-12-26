import { t } from "@hum/i18n/mobile";
import {
  type ApprovalFact,
  type ApprovalFactChange,
  type ApprovalItem,
  dayLabel,
  estimatedCostText,
  readinessCheckLabels,
  roleName,
  siteToday,
  whenParts,
  workTypeLabels,
} from "@hum/session";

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

export function approvalEnd(
  ended: NonNullable<ApprovalItem["ended"]>,
  rule: string,
  zone: string,
  now = new Date(),
) {
  const { today, time } = whenParts(ended.at, now, zone);
  const when = today
    ? t("mobile.approvals.todayAt", { time })
    : t("mobile.approvals.dayAt", {
        day: dayLabel(siteToday(new Date(ended.at), zone)),
        time,
      });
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
