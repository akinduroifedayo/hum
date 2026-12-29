import { t } from "@hum/i18n/mobile";
import {
  type AutomationRule,
  type AutomationRulesView,
  intervalDay,
  type ReadinessCheckName,
  type RuleEventKind,
  type RulePreviewView,
  type RuleRefKind,
  readinessCheckLabels,
  readinessChecks,
  roleName,
  siteClock,
  siteDay,
  sitePhotoTime,
  type UnavailableRule,
  urgencyLabels,
  workTypeLabels,
} from "@hum/session";
import { andList } from "../agents/model.ts";
import { readingText } from "../meters/copy.ts";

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
    const name =
      kind === "meter" && ref.code
        ? t("mobile.automation.meterOn", { meter: ref.name, asset: ref.code })
        : [ref.code, ref.name].filter(Boolean).join(" · ");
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
      case "reading": {
        const name =
          "meter_id" in c.value
            ? named("meter", c.value.meter_id)
            : c.value.meter_kind === "hours"
              ? t("mobile.automation.anyHours")
              : t("mobile.automation.anyCounter");
        const past = { name, limit: readingText(c.value.limit, c.value.unit) };
        return c.value.is === "over"
          ? t("mobile.automation.if.over", past)
          : t("mobile.automation.if.under", past);
      }
    }
  }
  /** One phrase for each kind of action, in the web's order. */
  function doesPhrases(): string[] {
    const fills: Partial<Record<"lead" | "crew" | "subType", string>> = {};
    const checks = new Set<ReadinessCheckName>();
    const told: string[] = [];
    const called: string[] = [];
    let checklist: string | undefined;
    let raise: string | undefined;
    let purchase: string | undefined;
    for (const action of rule.actions)
      switch (action.kind) {
        case "fill_lead":
          fills.lead = t("mobile.automation.does.lead", {
            name: named("lead", action.value),
          });
          break;
        case "fill_crew":
          fills.crew = named("crew", action.value);
          break;
        case "fill_sub_type":
          fills.subType = t("mobile.automation.does.subType", {
            name: named("sub_type", action.value),
          });
          break;
        case "apply_readiness":
          for (const check of action.checks) checks.add(check);
          break;
        case "apply_checklist":
          checklist = t("mobile.automation.does.checklist", {
            name: named("checklist_template", action.value),
          });
          break;
        case "raise_work_order":
          raise = t("mobile.automation.does.raise", {
            title: action.title,
            type: workTypeLabels[action.work_type],
            urgency: urgencyLabels[action.urgency],
          });
          break;
        case "suggest_purchase":
          purchase = t("mobile.automation.does.purchase", {
            quantity: String(action.quantity),
            part: named("part", action.part),
          });
          break;
        case "notify":
          told.push(
            ...action.people.map((id) => named("person", id)),
            ...action.roles.map(roleName),
            ...action.crews.map((id) => named("crew", id)),
          );
          break;
        case "webhook":
          called.push(
            action.webhook
              ? named("webhook", action.webhook)
              : t("mobile.automation.unavailable"),
          );
          break;
        default:
          // A new kind of action needs its words here.
          action satisfies never;
      }
    const some = (phrase: string | undefined) => phrase !== undefined;
    const blanks = [fills.lead, fills.crew, fills.subType].filter(some);
    const chosen = readinessChecks.filter((check) => checks.has(check));
    return [
      blanks.length
        ? t("mobile.automation.does.fill", { names: andList(blanks) })
        : undefined,
      chosen.length
        ? t("mobile.automation.does.readiness", {
            count: chosen.length,
            checks: andList(chosen.map((check) => readinessCheckLabels[check])),
          })
        : undefined,
      checklist,
      raise,
      purchase,
      told.length
        ? t("mobile.automation.does.tell", { people: told.join(", ") })
        : undefined,
      called.length
        ? t("mobile.automation.does.call", { webhooks: andList(called) })
        : undefined,
    ].filter(some);
  }
  const conditions = rule.conditions.map(condition);
  const event = eventWords(rule.event);
  const does = andList(doesPhrases());
  return conditions.length
    ? t("mobile.automation.whenIfDoes", {
        event,
        conditions: conditions.join(", "),
        does,
      })
    : t("mobile.automation.whenDoes", { event, does });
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
