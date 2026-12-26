import { t } from "@hum/i18n/mobile";
import {
  type AutomationRule,
  type RuleEventKind,
  type RulePreviewView,
  type RuleRefKind,
  roleName,
  sitePhotoTime,
  urgencyLabels,
  workTypeLabels,
} from "@hum/session";

export function ruleState({ state, author }: AutomationRule, zone: string) {
  switch (state.kind) {
    case "on":
      return t("mobile.automation.on");
    case "new":
      return t("mobile.automation.off");
    case "restored":
      return t("mobile.automation.restored");
    case "paused":
      return t("mobile.automation.person", {
        by: state.by,
        at: sitePhotoTime(state.at, zone),
      });
    case "paused_by_hum": {
      const when = state.at
        ? t("mobile.automation.when", { at: sitePhotoTime(state.at, zone) })
        : t("mobile.automation.hum");
      const reason =
        state.reason === "author_gone"
          ? t("mobile.automation.gone", { author: author.name })
          : t("mobile.automation.limit");
      return `${when}. ${reason}`;
    }
  }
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
  preview?: RulePreviewView,
) {
  const lines = [ruleState(rule, zone)];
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
