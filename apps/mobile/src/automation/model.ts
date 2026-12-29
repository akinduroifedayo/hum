import { t } from "@hum/i18n/mobile";
import {
  type AutomationRule,
  type AutomationRulesView,
  intervalDay,
  type RuleEventKind,
  type RulePreviewView,
  type RuleRefKind,
  roleName,
  siteClock,
  siteDay,
  sitePhotoTime,
  type UnavailableRule,
  urgencyLabels,
  workTypeLabels,
} from "@hum/session";

/** Whether a rule runs, and why not, in the web's words. Days are the site's. */
export function ruleState(
  { state, author }: AutomationRule,
  timeZone: string,
  now: Date,
): string {
  const today = (at: string) => siteDay(at, timeZone, now).kind === "today";
  const day = (at: string) => intervalDay(at, { year: false, timeZone });
  switch (state.kind) {
    case "on":
      return t("mobile.automation.on");
    case "new":
      return t("mobile.automation.off");
    case "restored":
      return state.at
        ? t("mobile.automation.restoredOn", { day: day(state.at) })
        : t("mobile.automation.restored");
    case "paused":
      return t("mobile.automation.person", {
        by: state.by,
        at: today(state.at) ? siteClock(state.at, timeZone) : day(state.at),
      });
    case "paused_by_hum": {
      const { at } = state;
      const when = !at
        ? t("mobile.automation.hum")
        : today(at)
          ? t("mobile.automation.humAt", { time: siteClock(at, timeZone) })
          : t("mobile.automation.humOn", { day: day(at) });
      const reason =
        state.reason === "author_gone"
          ? t("mobile.automation.gone", { author: author.name })
          : t("mobile.automation.limit");
      return `${when}. ${reason}`;
    }
  }
}

/** Every rule in the order they run, with one Hum can't read kept in its place. */
export function listedRules({
  rules,
  unavailable = [],
}: AutomationRulesView): (AutomationRule | UnavailableRule)[] {
  const rows: (AutomationRule | UnavailableRule)[] = [...rules];
  for (const row of unavailable) rows.splice(row.position - 1, 0, row);
  return rows;
}

/** The rows under a rule's sentence, in order. */
export function ruleFacts(
  { author, runs }: AutomationRule,
  timeZone: string,
): { label: string; value: string }[] {
  return [
    { label: t("mobile.automation.author"), value: author.name },
    {
      label: t("mobile.automation.lastRan"),
      value: runs.last
        ? sitePhotoTime(runs.last, timeZone)
        : t("mobile.automation.notYet"),
    },
    {
      label: t("mobile.automation.week"),
      value: t("mobile.automation.times", { count: runs.week }),
    },
  ];
}

function eventWords(event: RuleEventKind): string {
  switch (event) {
    case "work_order_created":
      return t("mobile.automation.event.work_order_created");
    case "work_order_status_moved":
      return t("mobile.automation.event.work_order_status_moved");
    case "asset_created":
      return t("mobile.automation.event.asset_created");
    case "asset_changed":
      return t("mobile.automation.event.asset_changed");
    case "location_created":
      return t("mobile.automation.event.location_created");
    case "location_changed":
      return t("mobile.automation.event.location_changed");
    case "pm_created":
      return t("mobile.automation.event.pm_created");
    case "pm_changed":
      return t("mobile.automation.event.pm_changed");
    case "approval_waiting":
      return t("mobile.automation.event.approval_waiting");
    case "approval_approved":
      return t("mobile.automation.event.approval_approved");
    case "approval_rejected":
      return t("mobile.automation.event.approval_rejected");
    case "approval_reassigned":
      return t("mobile.automation.event.approval_reassigned");
    case "work_on_hold":
      return t("mobile.automation.event.work_on_hold");
    case "work_moved_back":
      return t("mobile.automation.event.work_moved_back");
    case "work_cancelled":
      return t("mobile.automation.event.work_cancelled");
    case "work_reopened":
      return t("mobile.automation.event.work_reopened");
    case "breakdown_on_the_spot":
      return t("mobile.automation.event.breakdown_on_the_spot");
    case "safety_on_the_spot":
      return t("mobile.automation.event.safety_on_the_spot");
    case "priority_one_created":
      return t("mobile.automation.event.priority_one_created");
    case "work_commented":
      return t("mobile.automation.event.work_commented");
    case "pm_work_order_created":
      return t("mobile.automation.event.pm_work_order_created");
    case "pm_cycle_outcome_recorded":
      return t("mobile.automation.event.pm_cycle_outcome_recorded");
    case "work_assigned":
      return t("mobile.automation.event.work_assigned");
    case "work_rescheduled":
      return t("mobile.automation.event.work_rescheduled");
    case "work_due":
      return t("mobile.automation.event.work_due");
    case "work_parts_moved":
      return t("mobile.automation.event.work_parts_moved");
    case "work_parts_short":
      return t("mobile.automation.event.work_parts_short");
    case "work_parts_issued":
      return t("mobile.automation.event.work_parts_issued");
    case "work_parts_returned":
      return t("mobile.automation.event.work_parts_returned");
    case "work_parts_picked":
      return t("mobile.automation.event.work_parts_picked");
    case "work_parts_kit_ready":
      return t("mobile.automation.event.work_parts_kit_ready");
    case "meter_reading_confirmed":
      return t("mobile.automation.event.meter_reading_confirmed");
  }
}

export function ruleSentence(rule: AutomationRule) {
  function named(kind: RuleRefKind, id: string) {
    const ref = rule.refs.find((r) => r.kind === kind && r.id === id);
    if (!ref?.name) return t("mobile.automation.unavailable");
    const name = [ref.code, ref.name].filter(Boolean).join(" · ");
    return ref.gone ? t("mobile.automation.missing", { name }) : name;
  }
  function condition(c: AutomationRule["conditions"][number]): string {
    switch (c.kind) {
      case "work_type":
        return t("mobile.automation.if.workType", {
          value: workTypeLabels[c.value],
        });
      case "title_words":
        return t("mobile.automation.if.words", { value: c.value });
      case "criticality":
        return t("mobile.automation.if.criticality", { value: c.value });
      case "priority":
        return t("mobile.automation.if.priority", { value: c.value });
      case "urgency":
        return t("mobile.automation.if.urgency", {
          value: urgencyLabels[c.value],
        });
      case "location":
        return t("mobile.automation.if.location", {
          value: named(c.kind, c.value),
        });
      case "raised_by":
        return t("mobile.automation.if.raised", {
          value: named(c.kind, c.value),
        });
      case "asset":
        return t("mobile.automation.if.asset", {
          value: named(c.kind, c.value),
        });
      case "asset_type":
        return t("mobile.automation.if.assetType", {
          value: named(c.kind, c.value),
        });
      case "sub_type":
        return t("mobile.automation.if.subType", {
          value: named(c.kind, c.value),
        });
      case "crew":
        return t("mobile.automation.if.crew", {
          value: named(c.kind, c.value),
        });
      case "shift":
        return t("mobile.automation.if.shift", {
          value: named(c.kind, c.value),
        });
    }
  }
  const conditions = rule.conditions.map(condition);
  const recipients = rule.actions.flatMap((action) => [
    ...action.people.map((id) => named("person", id)),
    ...action.roles.map(roleName),
    ...action.crews.map((id) => named("crew", id)),
  ]);
  const event = eventWords(rule.event);
  const people = recipients.join(", ");
  return conditions.length
    ? t("mobile.automation.whenIfTell", {
        event,
        conditions: conditions.join(", "),
        people,
      })
    : t("mobile.automation.whenTell", { event, people });
}

export function resumeReview(
  rule: AutomationRule,
  zone: string,
  now: Date,
  preview?: RulePreviewView,
) {
  const lines = [ruleState(rule, zone, now)];
  if (
    rule.state.kind === "paused_by_hum" &&
    rule.state.reason === "author_gone"
  )
    lines.push(t("mobile.automation.takeOver"));
  if (preview) {
    lines.push(
      t("mobile.automation.matches", {
        days: preview.days,
        total: preview.matches.length,
      }),
    );
    if (preview.unknown)
      lines.push(t("mobile.automation.unknown", { total: preview.unknown }));
    for (const match of preview.matches.slice(0, 5))
      lines.push(
        [match.code, match.title, sitePhotoTime(match.at, zone)]
          .filter(Boolean)
          .join(" · "),
      );
  }
  return lines.join("\n");
}
