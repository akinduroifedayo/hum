import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import { t as sessionText } from "@hum/i18n/session";
import { t as webText } from "@hum/i18n/web";
import {
  AI_MODE_LABELS,
  approvalRoles,
  auditDisplayWords,
  checkList,
  checklistStepKindLabels,
  commandFields,
  confirmReasonLabels,
  criticalityOf,
  criticalityText,
  cycleSummary,
  dayWithYear,
  drawingName,
  durationText,
  type FirstWeekStep,
  failedChoices,
  failedLabel,
  failedQuestion,
  fieldKindLabels,
  fileSizeText,
  formatLocale,
  type HoldReason,
  hoursText,
  isDay,
  isFieldKind,
  isFirstWeekStep,
  isNotificationKind,
  isPriority,
  isWeekStart,
  type MachineWord,
  mainPhotoOf,
  notificationEventLabel,
  type RuleAction,
  type RuleCondition,
  type RuleEventKind,
  readinessCheckLabels,
  readinessOf,
  readinessStateWords,
  readRuleActions,
  readRuleConditions,
  roleName,
  roles,
  ruleEventConditions,
  ruleEventLabel,
  siteClock,
  siteDayTime,
  siteLanguageLabels,
  sitePhotoTime,
  stopReasonLabel,
  urgencyLabels,
  WEEKDAY_SHORT,
  weekRangeLabel,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";
import { costTargetText } from "@hum/session/site-targets";

/**
 * How the audit trail puts each stored column into words (#238, #255).
 * Every column of every table the trail shows has an entry: a field name and
 * how its value reads, or "hidden". A column or value this file doesn't know
 * is never shown as stored: it reads `Not available`, and under `node --test`
 * it throws, naming the column, so a new column gets its words before it
 * ships. `apps/server/test/audit-columns.test.ts` checks this file against
 * the database's columns and their fixed value sets.
 */

export const notAvailable = (): string =>
  t("server.audit-columns.NOT_AVAILABLE");

/** A name for an id an entry holds: a record, place, type, person, type field or option. */
export type AuditName = {
  name: string;
  code: string | null;
  typeField?: { order: number; choice: boolean };
  /** A work photo's place among its work order's photos, so two read apart (#298). */
  photo?: number;
};

export interface ShowContext {
  names: ReadonlyMap<string, AuditName>;
  timeZone: string;
  /** The entry's stored row after the change, for values read with their record and field. A site's earlier values come with its row before the change. */
  entry: Readonly<Record<string, unknown>>;
  /** Who made the change, as the entry names them. */
  actor: { id: string; name: string };
  /** The site's hold reasons as they were at the entry. */
  holdReasons?: readonly HoldReason[];
}

/** A value its column can't put into words. */
const UNSHOWN = Symbol("unshown");
type Words = string | null | typeof UNSHOWN;

export interface Shown {
  /** The field's name in an entry. */
  name: string;
  /** Words for a stored value that isn't null. */
  show(value: unknown, context: ShowContext): Words;
  /** Its value holds ids the trail names (records, people, type fields). */
  names?: true;
  /** A fixed set: every stored value and its words. */
  words?: Readonly<Record<string, string>>;
}

export type AuditColumn = Shown | "hidden";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRICT = process.env.NODE_TEST_CONTEXT !== undefined;

function unshowable(problem: string): string | null {
  if (STRICT) throw new Error(problem);
  return notAvailable();
}

// The ways a column reads.

/** What a person typed (names, codes, serial numbers, notes): shown as entered. */
const literal = (name: string): Shown => ({
  name,
  show: (v) => (typeof v === "string" ? v : UNSHOWN),
});

function recordName(id: unknown, names: ShowContext["names"]): Words {
  if (typeof id !== "string") return UNSHOWN;
  const record = names.get(id);
  return record
    ? [record.code, record.name].filter(Boolean).join(" ")
    : notAvailable();
}

/** An id of a record at the site or in the organisation: its code and name. */
const reference = (name: string): Shown => ({
  name,
  names: true,
  show: (v, { names }) => recordName(v, names),
});

/** An import's id: `Import 3`, as the site counts them. */
const importNumber = (name: string): Shown => ({
  name,
  names: true,
  show: (v, { names }) => {
    const batch = typeof v === "string" && names.get(v);
    return batch
      ? t("server.audit.importProposal.number", { number: batch.name })
      : notAvailable();
  },
});

/** A person's id: their name, the entry's actor as the entry names them. */
const person = (name: string): Shown => ({
  name,
  names: true,
  show: (v, { names, actor }) => {
    if (typeof v !== "string") return UNSHOWN;
    if (v === actor.id) return actor.name;
    if (v.startsWith("system:")) return t("server.audit-columns.person.show");
    return names.get(v)?.name ?? t("server.audit-columns.person.show.2");
  },
});

/** A list of people's ids: their names, comma separated, in the order kept. */
const people = (name: string): Shown => {
  const one = person(name);
  return {
    name,
    names: true,
    show: (v, context) => {
      if (!Array.isArray(v)) return UNSHOWN;
      if (v.length === 0) return t("server.audit-columns.people.show");
      const named = v.map((id) => one.show(id, context));
      return named.every((n) => typeof n === "string")
        ? named.join(", ")
        : UNSHOWN;
    },
  };
};

const sharePercent = (name: string): Shown => ({
  name,
  show: (value) =>
    typeof value === "number"
      ? t("server.pm.share_percent", {
          value: Number((value * 100).toFixed(6)),
        })
      : UNSHOWN,
});

const toleranceShare = (): Shown => ({
  name: t("server.pm.tolerance"),
  show: (value) =>
    typeof value === "number"
      ? t("server.pm.tolerance_percent", {
          value: Number((value * 100).toFixed(6)),
        })
      : UNSHOWN,
});

const complianceTarget = (): Shown => ({
  name: t("server.pm.compliance_target"),
  show: (value) =>
    typeof value === "number"
      ? t("server.pm.compliance_target_value", { value })
      : UNSHOWN,
});

const backlogCountLimit = (): Shown => ({
  name: t("server.backlog.countLimit"),
  show: (value) =>
    typeof value === "number"
      ? t("server.backlog.countLimitValue", { value })
      : UNSHOWN,
});

const backlogHoursLimit = (): Shown => ({
  name: t("server.backlog.hoursLimit"),
  show: (value) =>
    typeof value === "number"
      ? t("server.backlog.hoursLimitValue", { value: value.toFixed(1) })
      : UNSHOWN,
});

const hoursTarget = (name: string, say: (value: string) => string): Shown => ({
  name,
  show: (value) =>
    typeof value === "number" ? say(value.toFixed(1)) : UNSHOWN,
});

/** The site's monthly cost target; `audit.ts` hides it from whoever may not see labour cost. */
const costTarget = (): Shown => ({
  name: t("server.targets.cost"),
  show: (value, { entry }) =>
    typeof value === "number" && typeof entry.currency === "string"
      ? t("server.targets.costValue", {
          value: costTargetText(value, entry.currency),
        })
      : UNSHOWN,
});

/** A work order's estimated cost, or a limit on it, without the currency. */
const jobCost = (name: string): Shown => ({
  name,
  show: (v) => (typeof v === "number" ? v.toFixed(2) : UNSHOWN),
});

/** A calendar day (`2026-12-03`): `Thu 3 Dec 2026`. */
const calendarDay = (name: string): Shown => ({
  name,
  show: (v) => (isDay(v) ? dayWithYear(v) : UNSHOWN),
});

/** A time of day a person picked, already `HH:MM`. */
const clock = (name: string): Shown => ({
  name,
  show: (v) =>
    typeof v === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v)
      ? v
      : UNSHOWN,
});

/** A moment: the site's clock. */
const siteTime = (name: string): Shown => ({
  name,
  show: (v, { timeZone }) =>
    typeof v === "string" && Number.isFinite(Date.parse(v))
      ? siteClock(v, timeZone)
      : UNSHOWN,
});

const yesNo = (name: string): Shown => ({
  name,
  show: (v) =>
    typeof v === "boolean"
      ? v
        ? t("server.audit-columns.yesNo.show")
        : t("server.audit-columns.yesNo.show.2")
      : UNSHOWN,
});

const switchOffReason = (name: string): Shown => ({
  name,
  show: (v, { entry }) =>
    v === "import" && entry.switched_off_by_import === true
      ? t("server.pm.imported")
      : typeof v === "string"
        ? v
        : UNSHOWN,
});

const count = (name: string): Shown => ({
  name,
  show: (v) => (typeof v === "number" ? String(v) : UNSHOWN),
});

const firstWeekStepNames = (): Record<FirstWeekStep, string> => ({
  data: t("server.first-week.step.data"),
  labels: t("server.first-week.step.labels"),
  people: t("server.first-week.step.people"),
  pms: t("server.first-week.step.pms"),
  close: t("server.first-week.step.close"),
  report: t("server.first-week.step.report"),
});

/** A file's size in bytes, as people read it. */
const fileSize = (name: string): Shown => ({
  name,
  show: (v) =>
    typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))
      ? fileSizeText(Number(v))
      : UNSHOWN,
});

/** A column with a fixed set of values, each with its words. */
const oneOf = (
  name: string,
  words: Readonly<Record<string, string>>,
): Shown => ({
  name,
  words,
  show: (v) =>
    typeof v === "string" && Object.hasOwn(words, v)
      ? (words[v] ?? UNSHOWN)
      : UNSHOWN,
});

/** Why a machine stopped and whether it failed (#1736). Who answered is the entry's own. */
const stopAnswers = (): Record<string, Shown | "hidden"> => ({
  stop_reason: pick(stopReasonLabel()),
  failed: oneOf(
    failedQuestion(),
    Object.fromEntries(failedChoices.map((c) => [c, failedLabel(c)])),
  ),
  component: pick(sessionText("session.failedComponent.label")),
  ...hidden("answered"),
});

const plannedStop = (): Shown =>
  oneOf(t("server.stops.planned"), {
    planned: t("server.stops.planned.planned"),
    unplanned: t("server.stops.planned.unplanned"),
    unknown: t("server.stops.planned.unknown"),
  });

/** A fixed set whose words name something else its row holds. */
const oneOfNaming = (
  name: string,
  wordsFor: (entry: ShowContext["entry"]) => Record<string, string>,
): Shown => ({
  ...oneOf(name, wordsFor({})),
  show: (v, context) => oneOf(name, wordsFor(context.entry)).show(v, context),
});

const conditionLabels: Record<RuleCondition["kind"], string> = perLanguage(
  () => ({
    work_type: t("server.automationRules.condition.work_type"),
    sub_type: t("server.automationRules.condition.sub_type"),
    priority: t("server.automationRules.condition.priority"),
    urgency: t("server.automationRules.condition.urgency"),
    asset: t("server.automationRules.condition.asset"),
    asset_type: t("server.automationRules.condition.asset_type"),
    location: t("server.automationRules.condition.location"),
    criticality: t("server.automationRules.condition.criticality"),
    crew: t("server.automationRules.condition.crew"),
    shift: t("server.automationRules.condition.shift"),
    raised_by: t("server.automationRules.condition.raised_by"),
    title_words: t("server.automationRules.condition.title_words"),
    reading: t("server.automationRules.condition.reading"),
  }),
);

function conditionValue(
  { kind, value }: RuleCondition,
  names: ShowContext["names"],
): Words {
  switch (kind) {
    case "work_type":
      return workTypeLabels[value];
    case "urgency":
      return urgencyLabels[value];
    case "priority":
    case "criticality":
    case "title_words":
      return String(value);
    case "reading": {
      const words = {
        meter:
          "meter_id" in value
            ? String(recordName(value.meter_id, names))
            : value.meter_kind === "hours"
              ? t("server.automationRules.anyHours")
              : t("server.automationRules.anyCounter"),
        limit: value.limit.toLocaleString(formatLocale(), {
          maximumFractionDigits: 20,
        }),
        unit: value.unit,
      };
      return value.is === "over"
        ? t("server.automationRules.over", words)
        : t("server.automationRules.under", words);
    }
    default:
      return recordName(value, names);
  }
}

/** The events a rule starts from, in words. */
const ruleEvents = () =>
  Object.fromEntries(
    (Object.keys(ruleEventConditions) as RuleEventKind[]).map((e) => [
      e,
      ruleEventLabel(e),
    ]),
  );

/** What an automation rule asks for, each condition with what it names. */
const ruleConditions = (name: string): Shown => ({
  name,
  names: true,
  show: (v, { names }) => {
    const conditions = readRuleConditions(v);
    if (!conditions) return UNSHOWN;
    if (conditions.length === 0) return t("server.automationRules.everyTime");
    return conditions
      .map((condition) =>
        t("server.automationRules.condition", {
          label: conditionLabels[condition.kind],
          value: String(conditionValue(condition, names)),
        }),
      )
      .join(" · ");
  },
});

function actionText(action: RuleAction, names: ShowContext["names"]): string {
  switch (action.kind) {
    case "webhook": {
      const name = names.get(action.webhook)?.name;
      return name
        ? t("server.automationRules.call", { name })
        : t("server.automationRules.callUnnamed");
    }
    case "notify": {
      const named = (id: string) => String(recordName(id, names));
      return t("server.automationRules.tell", {
        who: [
          ...action.crews.map(named),
          ...action.roles.map((role) =>
            t("server.automationRules.every", { role: roleName(role) }),
          ),
          ...action.people.map(named),
        ].join(", "),
      });
    }
    case "fill_lead":
      return t("server.automationRules.fillLead", {
        name: String(recordName(action.value, names)),
      });
    case "fill_crew":
      return t("server.automationRules.fillCrew", {
        name: String(recordName(action.value, names)),
      });
    case "fill_sub_type":
      return t("server.automationRules.fillSubType", {
        name: String(recordName(action.value, names)),
      });
    case "apply_readiness":
      return t("server.automationRules.chooseReadiness", {
        checks: checkList(action.checks),
      });
    case "apply_checklist":
      return t("server.automationRules.useChecklist", {
        name: String(recordName(action.value, names)),
      });
    case "raise_work_order":
      return t("server.automationRules.raise", {
        title: action.title,
        type: workTypeLabels[action.work_type],
        urgency: urgencyLabels[action.urgency],
      });
    case "suggest_purchase":
      return t("server.automationRules.suggestPurchase", {
        quantity: action.quantity,
        part: String(recordName(action.part, names)),
      });
  }
}

/** What an automation rule does, in the order it does it. */
const ruleActions = (name: string): Shown => ({
  name,
  names: true,
  show: (v, { names }) =>
    readRuleActions(v)
      ?.map((action) => actionText(action, names))
      .join(" · ") ?? UNSHOWN,
});

/** The parts of a rule in a list of their names, or of items that each have a `field`. */
const ruleParts = (name: string): Shown => ({
  name,
  show: (v) => {
    if (!Array.isArray(v)) return UNSHOWN;
    const words: Record<string, string> = {
      name: t("server.automationRules.name"),
      event: t("server.automationRules.event"),
      conditions: t("server.automationRules.conditions"),
      actions: t("server.automationRules.actions"),
      request: t("server.ruleDrafts.words"),
    };
    const parts = v.map((part) => String(part?.field ?? part));
    return (
      [...new Set(parts)].map((part) => words[part] ?? UNSHOWN).join(", ") ||
      null
    );
  },
});

/** A value a dedicated builder in `audit.ts` words from more than one column. */
const composed = (name: string): Shown => ({ name, show: () => UNSHOWN });

const hidden = (...columns: string[]): Record<string, "hidden"> =>
  Object.fromEntries(columns.map((c) => [c, "hidden"]));

/** A pick from a Problem, Cause or Remedy list: its name as given, or Other with its words (#162). A failed component reads the same (#1725). */
const pick = (name: string): Shown => ({
  name,
  show: (v) => {
    if (typeof v !== "object" || v === null) return UNSHOWN;
    const { key, text } = v as Record<string, unknown>;
    if (typeof text !== "string") return UNSHOWN;
    return key === "other"
      ? t("server.audit-columns.pick.show", { text })
      : text;
  },
});

/** Parts with a quantity, as typed or linked to a catalogue item, or the words for none. */
const partsList = (name: string, none: string): Shown => ({
  name,
  show: (v) => {
    if (!Array.isArray(v)) return UNSHOWN;
    if (v.length === 0) return none;
    const named = v.map((p) => {
      if (
        typeof p !== "object" ||
        p === null ||
        typeof p.name !== "string" ||
        typeof p.quantity !== "number"
      )
        return null;
      if (typeof p.part_code === "string" && typeof p.stock_unit === "string")
        return `${p.name} (${p.part_code}) × ${p.quantity} ${p.stock_unit}`;
      return `${p.name} × ${p.quantity}`;
    });
    return named.every((n) => n !== null) ? named.join(", ") : UNSHOWN;
  },
});

/** Parts typed with a quantity, as typed; none is "No parts used" (Q11). */
const partsUsed: Shown = perLanguage(() =>
  partsList(
    t("server.audit-columns.partsUsed.name"),
    t("server.audit-columns.partsUsed.show"),
  ),
);

/** The parts a PM plans for each work order it makes (#521). */
const plannedParts: Shown = perLanguage(() =>
  partsList(t("server.pm.parts"), t("server.pm.no_parts")),
);

/** Sync and audit fields every record table carries. */
const RECORD = hidden(
  "id",
  "version",
  "field_versions",
  "sync_seq",
  "sync_txid",
  "deleted_at",
  "created_at",
  "created_by",
  "updated_at",
  "updated_by",
);

// Column-specific words.

const lines = (items: readonly (string | null)[]): string | null => {
  const kept = items.filter((item) => item !== null && item !== "");
  return kept.length ? kept.join("\n") : null;
};

/** An asset's type values: each field by name, a choice by its option's label. */
const typeValues: Shown = perLanguage(() => ({
  name: t("server.audit-columns.typeValues.name"),
  names: true,
  show: (value, { names }) => {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      return UNSHOWN;
    const order = (id: string) =>
      names.get(id)?.typeField?.order ?? Number.MAX_VALUE;
    return lines(
      Object.entries(value)
        .sort(([a], [b]) => order(a) - order(b))
        .map(([id, entry]) => {
          const definition = names.get(id);
          const text =
            typeof entry === "boolean"
              ? entry
                ? t("server.audit-columns.typeValues.show.text")
                : t("server.audit-columns.typeValues.show.text.2")
              : typeof entry === "number"
                ? String(entry)
                : typeof entry !== "string"
                  ? null
                  : (definition?.typeField?.choice ?? true) && UUID.test(entry)
                    ? (names.get(entry)?.name ?? notAvailable())
                    : entry;
          return text === null
            ? null
            : `${definition?.name ?? t("server.audit-columns.typeValues.show")}: ${text}`;
        }),
    );
  },
}));

const criticality = (name: string): Shown => ({
  name,
  show: (v) => {
    const answers = criticalityOf(v);
    return answers ? criticalityText(answers) : UNSHOWN;
  },
});

/** An asset type's live extra fields: kind, name, unit, live options, required. */
const extraFields: Shown = perLanguage(() => ({
  name: t("server.audit-columns.extraFields.name"),
  show: (value) => {
    if (!Array.isArray(value)) return UNSHOWN;
    return lines(
      value.map((field) => {
        if (typeof field !== "object" || field === null) return null;
        const f = field as Record<string, unknown>;
        if (f.removedAt) return null;
        const options = Array.isArray(f.options)
          ? f.options
              .filter((o) => o && !o.removedAt && typeof o.label === "string")
              .map((o) => o.label as string)
          : [];
        return lines([
          isFieldKind(f.kind)
            ? t("server.audit-columns.extraFields.show", {
                fieldKindLabels: fieldKindLabels[f.kind],
              })
            : null,
          typeof f.name === "string"
            ? t("server.audit-columns.extraFields.show.2", { name: f.name })
            : null,
          typeof f.unit === "string"
            ? t("server.audit-columns.extraFields.show.3", { unit: f.unit })
            : null,
          options.length
            ? t("server.audit-columns.extraFields.show.4", {
                join: options.join(", "),
              })
            : null,
          typeof f.required === "boolean"
            ? t("server.audit-columns.extraFields.show.7", {
                value: f.required
                  ? t("server.audit-columns.extraFields.show.5")
                  : t("server.audit-columns.extraFields.show.6"),
              })
            : null,
        ]);
      }),
    );
  },
}));

/** The photo picked (#298): the work order it was taken on, or the document and version. */
const mainPhoto: Shown = perLanguage(() => ({
  name: t("server.audit-columns.mainPhoto.name"),
  names: true,
  show: (v, { names }) => {
    const photo = mainPhotoOf(v);
    if (!photo) return UNSHOWN;
    const source = names.get(photo.id);
    if (photo.kind === "document_version")
      return source?.name ?? t("server.audit-columns.mainPhoto.show");
    if (!source) return t("server.audit-columns.mainPhoto.show.2");
    const on = [source.code, source.name].filter(Boolean).join(" ");
    if (source.photo === undefined)
      return t("server.audit-columns.mainPhoto.show.3", { on });
    return t("server.audit-columns.mainPhoto.show.4", { n: source.photo, on });
  },
}));

const drawing: Shown = perLanguage(() => ({
  name: t("server.audit-columns.drawing.name"),
  show: (v) => (typeof v === "string" ? drawingName(v) : undefined) ?? UNSHOWN,
}));

const hours: Shown = perLanguage(() => ({
  name: t("server.audit-columns.hours.name"),
  show: (v) => (Number.isFinite(Number(v)) ? hoursText(Number(v)) : UNSHOWN),
}));

const roleWords = perLanguage(() =>
  Object.fromEntries(roles.map((r) => [r, roleName(r)])),
);

const siteRoles: Shown = perLanguage(() => ({
  name: t("server.audit-columns.siteRoles.name"),
  show: (v) => {
    if (!Array.isArray(v)) return UNSHOWN;
    if (!v.every((r) => typeof r === "string" && Object.hasOwn(roleWords, r)))
      return UNSHOWN;
    return v.length ? v.join(", ") : null;
  },
}));

/** A clash's or settlement's value: read as the clashed record's field reads. */
const clashValue = (name: string): Shown => ({
  name,
  names: true,
  show: (v, context) => {
    const { table_name: table, field } = context.entry;
    if (typeof table !== "string" || typeof field !== "string") return UNSHOWN;
    return showValue(table, field, v, context);
  },
});

/**
 * The fields of a change Hum didn't apply, as its record reads them. A
 * command shows the fields it would set; a choice or a flag's handling sets
 * none, and a discard of a change Hum never had names only that change.
 */
const entered: Shown = perLanguage(() => ({
  name: t("server.audit-columns.entered.name"),
  names: true,
  show: (value, context) => {
    const table = context.entry.table_name;
    if (typeof table !== "string") return UNSHOWN;
    if (typeof value !== "object" || value === null) return UNSHOWN;
    const sent = value as Record<string, unknown>;
    const keys = Object.keys(sent);
    if (keys.length === 1 && keys[0] === "change_id") return null;
    const fields =
      typeof sent.kind === "string" ? commandFields(table, sent) : sent;
    if (!fields) return null;
    return lines(
      Object.entries(fields).map(([column, v]) => {
        const shown = auditColumn(table, column);
        if (shown === null || shown === "hidden") return null;
        const text = showValue(table, column, v, context);
        return text === null ? null : `${shown.name}: ${text}`;
      }),
    );
  },
}));

const REFUSALS = perLanguage(() => ({
  not_a_member: t("server.audit-columns.REFUSALS.not_a_member"),
  unknown_table: t("server.audit-columns.REFUSALS.unknown_table"),
  op_not_allowed: t("server.audit-columns.REFUSALS.op_not_allowed"),
  not_allowed: t("server.audit-columns.REFUSALS.not_allowed"),
  field_not_writable: t("server.audit-columns.REFUSALS.field_not_writable"),
  unknown_record: t("server.audit-columns.REFUSALS.unknown_record"),
  wrong_site: t("server.audit-columns.REFUSALS.wrong_site"),
  invalid: t("server.audit-columns.REFUSALS.invalid"),
  change_id_taken: t("server.audit-columns.REFUSALS.change_id_taken"),
  settled_first: t("server.audit-columns.REFUSALS.settled_first"),
}));

/** Every table the audit trail shows, and how it shows each column. */
export const AUDIT_COLUMNS = perLanguage(
  () =>
    ({
      // Read-only reads as its action (`audit.ts`): no time or id shows.
      agent: {
        ...RECORD,
        ...hidden("organisation_id", "kind", "read_only_at", "read_only_by"),
        acts_for_id: person(
          t("server.audit-columns.AUDIT_COLUMNS.agent.acts_for_id"),
        ),
      },
      // Its entries read as their action (`audit.ts`): the hash, the key's
      // use and its rate window never show.
      agent_key: {
        ...RECORD,
        ...hidden(
          "organisation_id",
          "agent_id",
          "key_hash",
          "fixed_reading_only",
          "last_four",
          "revoked_at",
          "revoked_by",
          "last_used_at",
          "window_started_at",
          "window_calls",
        ),
      },
      // Its entries read as their action, the grant's row in words (`audit.ts`).
      agent_grant: {
        ...RECORD,
        ...hidden("site_id", "agent_id", "action"),
      },
      // Its entries read as their action and the fields it proposed, each
      // worded as its work order column (`audit.ts`, proposalFields).
      agent_proposal: {
        ...RECORD,
        ...hidden(
          "site_id",
          "agent_key_id",
          "acting_role",
          "acting_company",
          "kind",
          "work_order_id",
          "asset_id",
          "location_id",
          "request_id",
          "meter_id",
          "comment_id",
          "confirm_reached_at",
          "returned_as",
          "base_versions",
          "sources",
          "status",
          "pending",
          "decided_by",
          "decided_at",
          "closed_as",
          "undo_until",
          "undo_held_until",
          "saved_versions",
        ),
        agent_id: person(
          t("server.audit-columns.AUDIT_COLUMNS.agent_proposal.agent_id"),
        ),
        proposed: {
          ...composed(
            t("server.audit-columns.AUDIT_COLUMNS.agent_proposal.proposed"),
          ),
          names: true,
        },
        base: {
          ...composed(
            t("server.audit-columns.AUDIT_COLUMNS.agent_proposal.base"),
          ),
          names: true,
        },
        decision: {
          ...composed(
            t("server.audit-columns.AUDIT_COLUMNS.agent_proposal.decision"),
          ),
          names: true,
        },
        reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.agent_proposal.reason"),
        ),
        decision_reason: literal(
          t(
            "server.audit-columns.AUDIT_COLUMNS.agent_proposal.decision_reason",
          ),
        ),
      },
      asset: {
        ...RECORD,
        ...hidden(
          "site_id",
          "criticality_source",
          "criticality_by",
          "nameplate_ai",
        ),
        asset_type_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset.asset_type_id"),
        ),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.asset.name")),
        code: literal(t("server.audit-columns.AUDIT_COLUMNS.asset.code")),
        state: oneOf(t("server.audit-columns.AUDIT_COLUMNS.asset.state"), {
          in_service: t(
            "server.audit-columns.AUDIT_COLUMNS.asset.state.in_service",
          ),
          out_of_service: t(
            "server.audit-columns.AUDIT_COLUMNS.asset.state.out_of_service",
          ),
          in_storage: t(
            "server.audit-columns.AUDIT_COLUMNS.asset.state.in_storage",
          ),
          retired: t("server.audit-columns.AUDIT_COLUMNS.asset.state.retired"),
        }),
        field_values: typeValues,
        location_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset.location_id"),
        ),
        parent_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset.parent_id"),
        ),
        make: literal(t("server.audit-columns.AUDIT_COLUMNS.asset.make")),
        model: literal(t("server.audit-columns.AUDIT_COLUMNS.asset.model")),
        serial_number: literal(
          t("server.audit-columns.AUDIT_COLUMNS.asset.serial_number"),
        ),
        installed_on: literal(auditDisplayWords.installedOn),
        criticality: criticality(
          t("server.audit-columns.AUDIT_COLUMNS.asset.criticality"),
        ),
        requests_paused: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.asset.requests_paused"),
        ),
        main_photo: mainPhoto,
        undone_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.asset.undone_at"),
        ),
      },
      asset_type: {
        ...RECORD,
        ...hidden("organisation_id", "starter_key", "default_pms"),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.asset_type.name")),
        drawing,
        defaults: criticality(
          t("server.audit-columns.AUDIT_COLUMNS.asset_type.defaults"),
        ),
        fields: extraFields,
      },
      // The first Admin's own (#1493): the trail's lists leave the table out.
      first_week_list: {
        ...RECORD,
        ...hidden("organisation_id", "site_id", "person_id", "done"),
        skipped: {
          name: t("server.first-week.skipped"),
          show: (value) =>
            Array.isArray(value) && value.every(isFirstWeekStep)
              ? value.map((step) => firstWeekStepNames()[step]).join(", ")
              : UNSHOWN,
        },
        hidden: yesNo(t("server.first-week.hidden")),
        completion_seen: yesNo(t("server.first-week.completion_seen")),
      },
      equipment_flag: {
        ...RECORD,
        ...hidden(
          "site_id",
          "added_new",
          "raised_by_name",
          "handled_by",
          "handled_by_name",
          "handled_role",
          "handled_at",
        ),
        name: literal(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.name"),
        ),
        location_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.location_id"),
        ),
        near_asset_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.near_asset_id"),
        ),
        note: literal(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.note"),
        ),
        photo_id: composed(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.photo_id"),
        ),
        status: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.status"),
          {
            waiting: t(
              "server.audit-columns.AUDIT_COLUMNS.equipment_flag.status.waiting",
            ),
            added: t(
              "server.audit-columns.AUDIT_COLUMNS.equipment_flag.status.added",
            ),
            dismissed: t(
              "server.audit-columns.AUDIT_COLUMNS.equipment_flag.status.dismissed",
            ),
          },
        ),
        asset_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.asset_id"),
        ),
        photo_on_asset: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.photo_on_asset"),
        ),
        reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.reason"),
        ),
        withdrawn: composed(
          t("server.audit-columns.AUDIT_COLUMNS.equipment_flag.withdrawn"),
        ),
      },
      label_print: {
        ...RECORD,
        ...hidden("site_id", "handoff", "cut_guides", "entries"),
        size: oneOf(t("server.audit-columns.AUDIT_COLUMNS.label_print.size"), {
          small: t("server.audit-columns.AUDIT_COLUMNS.label_print.size.small"),
          standard: t(
            "server.audit-columns.AUDIT_COLUMNS.label_print.size.standard",
          ),
          sheet: t("server.audit-columns.AUDIT_COLUMNS.label_print.size.sheet"),
        }),
        stock: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.label_print.stock"),
          {
            avery_5163: t(
              "server.audit-columns.AUDIT_COLUMNS.label_print.stock.avery_5163",
            ),
            avery_l7173: t(
              "server.audit-columns.AUDIT_COLUMNS.label_print.stock.avery_l7173",
            ),
          },
        ),
        label_count: count(
          t("server.audit-columns.AUDIT_COLUMNS.label_print.label_count"),
        ),
      },
      location: {
        ...RECORD,
        undone_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.asset.undone_at"),
        ),
        ...hidden("site_id", "name_message_key"),
        parent_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.location.parent_id"),
        ),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.location.name")),
        code: literal(t("server.audit-columns.AUDIT_COLUMNS.location.code")),
        requests_paused: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.location.requests_paused"),
        ),
      },
      login: {
        ...RECORD,
        ...hidden(
          "organisation_id",
          "person_id",
          "password_hash",
          "link_hash",
          "link_kind",
          "link_expires_at",
          "link_emailed_at",
          "failures_cleared_at",
          "failures_cleared_reason",
        ),
        email: literal(t("server.audit-columns.AUDIT_COLUMNS.login.email")),
        kind: oneOf(t("server.audit-columns.AUDIT_COLUMNS.login.kind"), {
          staff: t("server.audit-columns.AUDIT_COLUMNS.login.kind.staff"),
          guest: t("server.audit-columns.AUDIT_COLUMNS.login.kind.guest"),
        }),
      },
      restore_completion: {
        ...hidden(
          "restore_id",
          "restored_at",
          "package_version",
          "restored_sync_seq",
          "restored_audit_id",
          "undo_cutoff",
          "records",
          "files",
          "closed_at",
        ),
        package_at: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.restore_completion.package_at",
          ),
          show: (v, { timeZone }) =>
            typeof v === "string" && Number.isFinite(Date.parse(v))
              ? sitePhotoTime(v, timeZone)
              : UNSHOWN,
        },
      },
      full_export: {
        ...hidden(
          "id",
          "organisation_id",
          "person_id",
          "site_id",
          "state",
          "started_at",
          "snapshot_at",
          "contents",
          "step",
          "step_done",
          "step_total",
          "done",
          "total",
          "needed_bytes",
          "finished_at",
          "failure",
          "part_count",
          "expires_at",
          "file_deleted_at",
        ),
        byte_size: fileSize(
          t("server.audit-columns.AUDIT_COLUMNS.full_export.byte_size"),
        ),
      },
      organisation: {
        ...RECORD,
        ...hidden("organisation_id"),
        name: literal(
          t("server.audit-columns.AUDIT_COLUMNS.organisation.name"),
        ),
        units: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.organisation.units"),
          {
            us: t("server.audit-columns.AUDIT_COLUMNS.organisation.units.us"),
            metric: t(
              "server.audit-columns.AUDIT_COLUMNS.organisation.units.metric",
            ),
          },
        ),
        push_from_server: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server"),
          {
            fetch: t(
              "server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server.fetch",
            ),
            sealed: t(
              "server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server.sealed",
            ),
            off: t(
              "server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server.off",
            ),
          },
        ),
      },
      person: {
        ...RECORD,
        ...hidden(
          "organisation_id",
          "access_ended_at",
          "access_ended_by",
          "access_generation",
        ),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.person.name")),
        company_role: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.person.company_role"),
          roleWords,
        ),
      },
      sign_in_failure: hidden(
        "id",
        "organisation_id",
        "email",
        "person_id",
        "device_id",
        "reason",
        "starts_lock",
        "sync_seq",
        "sync_txid",
        "created_at",
        "created_by",
      ),
      site: {
        count_approval_threshold: "hidden",
        ...RECORD,
        allow_reserved_as_kitted: yesNo(
          t("server.audit.partReservation.reserveOnly"),
        ),
        pm_tolerance_share: toleranceShare(),
        pm_compliance_target: complianceTarget(),
        backlog_count_limit: backlogCountLimit(),
        backlog_hours_limit: backlogHoursLimit(),
        downtime_target_hours: hoursTarget(
          t("server.targets.downtime"),
          (value) => t("server.targets.downtimeValue", { value }),
        ),
        time_to_repair_target_hours: hoursTarget(
          t("server.targets.timeToRepair"),
          (value) => t("server.targets.timeToRepairValue", { value }),
        ),
        time_between_stops_target_hours: hoursTarget(
          t("server.targets.timeBetweenStops"),
          (value) => t("server.targets.timeBetweenStopsValue", { value }),
        ),
        cost_target_monthly: costTarget(),
        approval_rules_on: yesNo(t("server.approvalRules.on")),
        ...hidden("organisation_id"),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.site.name")),
        time_zone: literal(
          t("server.audit-columns.AUDIT_COLUMNS.site.time_zone"),
        ),
        currency: literal(
          t("server.audit-columns.AUDIT_COLUMNS.site.currency"),
        ),
        code: literal(t("server.audit-columns.AUDIT_COLUMNS.site.code")),
        max_file_bytes: fileSize(
          t("server.audit-columns.AUDIT_COLUMNS.site.max_file_bytes"),
        ),
        recording_keep: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.site.recording_keep"),
          {
            days: t(
              "server.audit-columns.AUDIT_COLUMNS.site.recording_keep.days",
            ),
            forever: t(
              "server.audit-columns.AUDIT_COLUMNS.site.recording_keep.forever",
            ),
            until_confirmed: t(
              "server.audit-columns.AUDIT_COLUMNS.site.recording_keep.until_confirmed",
            ),
          },
        ),
        recording_keep_days: count(
          t("server.audit-columns.AUDIT_COLUMNS.site.recording_keep_days"),
        ),
        request_sign_in_required: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.site.request_sign_in_required"),
        ),
        request_limit_per_code: count(
          t("server.audit-columns.AUDIT_COLUMNS.site.request_limit_per_code"),
        ),
        request_limit_per_device: count(
          t("server.audit-columns.AUDIT_COLUMNS.site.request_limit_per_device"),
        ),
        request_photo_limit: count(
          t("server.audit-columns.AUDIT_COLUMNS.site.request_photo_limit"),
        ),
        language: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.site.language"),
          siteLanguageLabels,
        ),
      },
      site_ai_setting: {
        ...RECORD,
        ...hidden(
          "site_id",
          "resume_mode",
          "slot_mode",
          "profile_id",
          "secret",
          "secret_last4",
        ),
        mode: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.site_ai_setting.mode"),
          AI_MODE_LABELS,
        ),
        profile_label: literal(
          t("server.audit-columns.AUDIT_COLUMNS.site_ai_setting.profile_label"),
        ),
        secret_replaced_at: composed(
          t(
            "server.audit-columns.AUDIT_COLUMNS.site_ai_setting.secret_replaced_at",
          ),
        ),
        features: composed(
          t("server.audit-columns.AUDIT_COLUMNS.site_ai_setting.features"),
        ),
      },
      machine_feed: {
        ...RECORD,
        ...hidden("site_id", "state_since", "state_by"),
        name: literal(webText("web.machineFeeds.field.name")),
        sender_id: person(webText("web.machineFeeds.field.sender")),
        state: oneOf(webText("web.machineFeeds.audit.state"), {
          testing: webText("web.machineFeeds.state.testing"),
          on: webText("web.machineFeeds.state.on"),
          off: webText("web.machineFeeds.state.off"),
          restored: webText("web.machineFeeds.state.restored"),
        }),
        heartbeat_seconds: count(webText("web.machineFeeds.audit.heartbeat")),
      },
      machine_signal: {
        ...RECORD,
        ...hidden("site_id", "feed_id"),
        name: literal(webText("web.machineFeeds.signal.name")),
        asset_id: reference(webText("web.machineFeeds.signal.machine")),
        meaning: oneOf(webText("web.machineFeeds.signal.meaning"), {
          state: webText("web.machineFeeds.meaning.state"),
          fault: webText("web.machineFeeds.meaning.fault"),
          hours: webText("web.machineFeeds.meaning.hours"),
          cycles: webText("web.machineFeeds.meaning.cycles"),
          condition: webText("web.machineFeeds.meaning.condition"),
        }),
        measures: literal(webText("web.machineFeeds.signal.measures")),
        unit: literal(webText("web.machineFeeds.signal.unit")),
        words: {
          name: webText("web.machineFeeds.audit.words"),
          show: (value: unknown) =>
            Array.isArray(value)
              ? lines(
                  (value as MachineWord[]).map((word) =>
                    "means" in word
                      ? webText("web.machineFeeds.wordState", {
                          value: word.value,
                          state:
                            word.means === "running"
                              ? webText("web.machineFeeds.running")
                              : webText("web.machineFeeds.stopped"),
                        })
                      : `${word.value} ${word.text}`,
                  ),
                )
              : notAvailable(),
        },
        mapping: count(webText("web.machineFeeds.audit.version")),
        approved: count(webText("web.machineFeeds.audit.approved")),
      },
      webhook: {
        ...RECORD,
        ...hidden(
          "site_id",
          "last_intent",
          "address",
          "address_host",
          "address_needs",
          "paused_by",
          "off_since",
        ),
        name: literal(webText("web.webhookLog.column.webhook")),
        account_id: person(webText("web.webhooks.field.runsAs")),
        events: {
          name: webText("web.webhooks.field.events"),
          show: (value: unknown) =>
            Array.isArray(value) && value.every(isNotificationKind)
              ? lines(value.map((kind) => notificationEventLabel(kind)))
              : notAvailable(),
        },
        off_reason: oneOf(sessionText("session.review.COMMAND_LABELS.state"), {
          paused: t("server.pm.paused"),
          failures: webText("web.webhooks.state.switchedOff"),
          restore: t("server.audit.onOff"),
        }),
      },
      webhook_secret: {
        ...RECORD,
        ...hidden("site_id", "webhook_id", "secret_ciphertext"),
        works_until: {
          name: webText("web.webhooks.secret.title"),
          show: (v, { timeZone }) =>
            typeof v === "string" && Number.isFinite(Date.parse(v))
              ? webText("web.webhooks.oldSecret", {
                  time: siteDayTime(v, timeZone),
                })
              : UNSHOWN,
        },
      },
      site_webhook_setting: {
        ...RECORD,
        ...hidden("site_id", "last_intent"),
        private_addresses: oneOf(webText("web.webhooks.private.title"), {
          refused: t("server.audit.onOff"),
          https: webText("web.webhooks.private.allow"),
          http: [
            webText("web.webhooks.private.allow"),
            webText("web.webhooks.private.http"),
          ].join("\n"),
        }),
      },
      site_mail_setting: {
        ...RECORD,
        ...hidden("site_id", "password_ciphertext", "password_generation"),
        host: literal(t("server.audit.mail.host")),
        port: count(t("server.audit.mail.port")),
        security: oneOf(t("server.audit.mail.security"), {
          tls: t("server.audit.mail.tls"),
          starttls: t("server.audit.mail.starttls"),
          none: t("server.audit.mail.noSecurity"),
        }),
        username: literal(t("server.audit.mail.username")),
        from_name: literal(t("server.audit.mail.fromName")),
        from_address: literal(t("server.audit.mail.fromAddress")),
      },
      /** Each cell and target is worded by `priorityFields` in `audit.ts`. */
      site_priority_setting: {
        ...RECORD,
        ...hidden("site_id"),
        priority_table: composed(
          t(
            "server.audit-columns.AUDIT_COLUMNS.site_priority_setting.priority_table",
          ),
        ),
        targets: composed(
          t("server.audit-columns.AUDIT_COLUMNS.site_priority_setting.targets"),
        ),
      },
      /** Each reason is worded by `holdReasonFields` in `audit.ts` (#158). */
      site_hold_reasons: {
        ...RECORD,
        ...hidden("site_id", "name_keys"),
        reasons: composed(
          t("server.audit-columns.AUDIT_COLUMNS.site_hold_reasons.reasons"),
        ),
      },
      /** Each reason is worded by `stopReasonFields` in `audit.ts` (#1736). */
      site_stop_reasons: {
        ...RECORD,
        ...hidden("site_id"),
        reasons: composed(t("server.stops.reasonList")),
      },
      /** Each work type's fields and lists are worded by `closeOutSettingFields` in `audit.ts` (#162). */
      site_closeout_setting: {
        ...RECORD,
        ...hidden("site_id", "name_keys"),
        rules: composed(
          t("server.audit-columns.AUDIT_COLUMNS.site_closeout_setting.rules"),
        ),
        lists: composed(
          t("server.audit-columns.AUDIT_COLUMNS.site_closeout_setting.lists"),
        ),
        components: composed(t("server.failedComponent.list")),
      },
      approval_rule: {
        ...RECORD,
        ...hidden("site_id"),
        name: literal(t("server.approvalRules.name")),
        position: count(t("server.approvalRules.position")),
        enabled: yesNo(t("server.approvalRules.enabled")),
        work_type: oneOf(t("server.approvalRules.workType"), workTypeLabels),
        cost_over: jobCost(t("server.approvalRules.costOver")),
        location_id: reference(t("server.approvalRules.location")),
        asset_id: reference(t("server.approvalRules.asset")),
        approver_person_id: person(t("server.approvalRules.approver")),
        approver_role: oneOf(
          t("server.approvalRules.approverRole"),
          Object.fromEntries(approvalRoles.map((r) => [r, roleName(r)])),
        ),
        backup_person_id: person(t("server.approvalRules.backup")),
        forbid_own_request: yesNo(t("server.approvalRules.forbidOwn")),
      },
      work_order_approval: {
        ...RECORD,
        ...hidden(
          "site_id",
          "work_order_id",
          "rule_id",
          "forbid_own_request",
          "state",
          "started_event_id",
          "asked_order",
          "resubmitted_from",
          "matched",
        ),
        rule_name: literal(t("server.workOrderApproval.rule")),
        approver_person_id: person(t("server.workOrderApproval.approver")),
        approver_role: oneOf(
          t("server.workOrderApproval.approverRole"),
          Object.fromEntries(approvalRoles.map((r) => [r, roleName(r)])),
        ),
        backup_person_id: person(t("server.workOrderApproval.backup")),
        end_cause: oneOfNaming(
          t("server.workOrderApproval.endCause"),
          ({ rule_name }) => {
            const rule = String(rule_name);
            return {
              cancelled: t("server.workOrderApproval.endCause.cancelled"),
              rule_off: t("server.workOrderApproval.endCause.rule_off", {
                rule,
              }),
              rule_removed: t(
                "server.workOrderApproval.endCause.rule_removed",
                { rule },
              ),
              site_off: t("server.workOrderApproval.endCause.site_off"),
              replaced: t("server.workOrderApproval.endCause.replaced", {
                rule,
              }),
              no_longer_needed: t(
                "server.workOrderApproval.endCause.no_longer_needed",
              ),
            };
          },
        ),
      },
      // Its words say the decision and whose request it was; its reason is the entry's.
      work_order_approval_decision: {
        ...hidden(
          "id",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
          "site_id",
          "work_order_id",
          "approval_id",
          "rule_id",
          "decision",
          "reason",
          "decided_as",
          "own_request",
          "decided_on",
        ),
        rule_name: literal(t("server.workOrderApproval.rule")),
        estimated_cost: jobCost(t("server.workOrderApproval.estimatedCost")),
      },
      // An entry's action says what happened to `state`; the rest of these are Hum's own.
      automation_rule: {
        ...RECORD,
        ...hidden(
          "site_id",
          "state",
          "state_at",
          "state_by",
          "switch_id",
          "state_seq",
          "previewed",
        ),
        name: literal(t("server.automationRules.name")),
        position: count(t("server.automationRules.position")),
        event: oneOf(t("server.automationRules.event"), ruleEvents()),
        conditions: ruleConditions(t("server.automationRules.conditions")),
        actions: ruleActions(t("server.automationRules.actions")),
        author_id: person(t("server.automationRules.author")),
        hum_reason: oneOf(t("server.automationRules.why"), {
          too_many_runs: t("server.automationRules.why.too_many_runs"),
          author_gone: t("server.automationRules.why.author_gone"),
        }),
      },
      // Its action says how it was decided, and its actor who did.
      automation_rule_draft_decision: {
        ...RECORD,
        ...hidden("site_id", "draft_id", "person_id", "decision"),
        rule_id: reference(t("server.ruleDrafts.rule")),
        edited: ruleParts(t("server.ruleDrafts.edited")),
        unsettled: ruleParts(t("server.ruleDrafts.unsettled")),
        drafted_name: literal(t("server.ruleDrafts.name")),
        drafted_event: oneOf(t("server.ruleDrafts.event"), ruleEvents()),
        drafted_conditions: ruleConditions(t("server.ruleDrafts.conditions")),
        drafted_actions: ruleActions(t("server.ruleDrafts.actions")),
      },
      // Its entry says what it did in its action (`automation-did.ts`).
      automation_rule_run: {
        ...RECORD,
        ...hidden(
          "site_id",
          "rule_id",
          "rule_version",
          "event_id",
          "event",
          "record_table",
          "record_id",
          "did",
        ),
      },
      site_guest: {
        ...RECORD,
        ...hidden("site_id", "person_id"),
        ends_on: calendarDay(
          t("server.audit-columns.AUDIT_COLUMNS.site_guest.ends_on"),
        ),
        ended_reason: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.site_guest.ended_reason"),
          {
            end_date: t(
              "server.audit-columns.AUDIT_COLUMNS.site_guest.ended_reason.end_date",
            ),
            last_work_closed: t(
              "server.audit-columns.AUDIT_COLUMNS.site_guest.ended_reason.last_work_closed",
            ),
          },
        ),
      },
      site_member: {
        ...RECORD,
        ...hidden("site_id", "person_id"),
        roles: siteRoles,
        may_record_stops: yesNo(t("server.stops.mayRecord")),
      },
      site_shift: {
        ...RECORD,
        ...hidden("site_id"),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.site_shift.name")),
        start_time: clock(
          t("server.audit-columns.AUDIT_COLUMNS.site_shift.start_time"),
        ),
        end_time: clock(
          t("server.audit-columns.AUDIT_COLUMNS.site_shift.end_time"),
        ),
        rotation_kind: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.site_shift.rotation_kind"),
          {
            weekly: t(
              "server.audit-columns.AUDIT_COLUMNS.site_shift.rotation_kind.weekly",
            ),
            cycle: t(
              "server.audit-columns.AUDIT_COLUMNS.site_shift.rotation_kind.cycle",
            ),
          },
        ),
        days_of_week: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.site_shift.days_of_week.name",
          ),
          show: (v) =>
            Array.isArray(v) &&
            v.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)
              ? v.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")
              : UNSHOWN,
        },
        cycle_pattern: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.site_shift.cycle_pattern.name",
          ),
          show: (v) =>
            Array.isArray(v) && v.every((d) => typeof d === "boolean")
              ? cycleSummary(v)
              : UNSHOWN,
        },
        effective_on: calendarDay(
          t("server.audit-columns.AUDIT_COLUMNS.site_shift.effective_on"),
        ),
        archived_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.site_shift.archived_at"),
        ),
      },
      /** Lock and unlock are worded in `audit.ts`: the week, and the reason to unlock (#175). */
      planner_week: {
        ...RECORD,
        ...hidden(
          "site_id",
          "baseline_id",
          "locked_by_name",
          "unlocked_by_name",
        ),
        week_start: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.planner_week.week_start.name",
          ),
          show: (v) => (isWeekStart(v) ? weekRangeLabel(v) : UNSHOWN),
        },
        locked: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.planner_week.locked"),
        ),
        locked_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.planner_week.locked_at"),
        ),
        locked_by: person(
          t("server.audit-columns.AUDIT_COLUMNS.planner_week.locked_by"),
        ),
        unlocked_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.planner_week.unlocked_at"),
        ),
        unlocked_by: person(
          t("server.audit-columns.AUDIT_COLUMNS.planner_week.unlocked_by"),
        ),
        unlock_reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.planner_week.unlock_reason"),
        ),
      },
      site_crew: {
        ...RECORD,
        ...hidden("site_id"),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.site_crew.name")),
        shift_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.site_crew.shift_id"),
        ),
        member_ids: people(
          t("server.audit-columns.AUDIT_COLUMNS.site_crew.member_ids"),
        ),
        lead_ids: people(
          t("server.audit-columns.AUDIT_COLUMNS.site_crew.lead_ids"),
        ),
        archived_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.site_crew.archived_at"),
        ),
      },
      /** Its entries are the keys `hum_sync_change_audit()` writes, not its columns. */
      sync_change: {
        ...hidden(
          "change_id",
          "table_name",
          "record_id",
          "person_id",
          "device_id",
          "op",
          "outcome",
          "resends",
          "detail",
        ),
        fields: entered,
        original_reason: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.sync_change.original_reason"),
          REFUSALS,
        ),
        reason: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.sync_change.reason"),
          REFUSALS,
        ),
      },
      sync_conflict: {
        ...RECORD,
        ...hidden(
          "site_id",
          "table_name",
          "record_id",
          "field",
          "base_field_version",
          "server_field_version",
          "server_updated_by",
          "client_person_id",
          "client_device_id",
          "change_id",
          "route",
          "resolved_change_id",
          "undo_until",
          "undo_held_until",
          "late_at",
          "late_choice",
        ),
        base_value: clashValue(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.base_value"),
        ),
        server_value: clashValue(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.server_value"),
        ),
        client_value: clashValue(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.client_value"),
        ),
        status: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.status"),
          {
            open: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.status.open",
            ),
            resolved: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.status.resolved",
            ),
          },
        ),
        resolution: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution"),
          {
            server: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.server",
            ),
            device: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.device",
            ),
            corrected: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.corrected",
            ),
            accepted: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.accepted",
            ),
            noted: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.noted",
            ),
            rejected: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.rejected",
            ),
          },
        ),
        resolved_value: clashValue(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolved_value"),
        ),
        resolved_by: person(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolved_by"),
        ),
        resolved_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolved_at"),
        ),
        late_reason: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason"),
          {
            retired: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.retired",
            ),
            access_ended: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.access_ended",
            ),
            closed: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.closed",
            ),
            cancelled: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.cancelled",
            ),
            completed: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.completed",
            ),
            signed_off: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.signed_off",
            ),
            count_replayed: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.count_replayed",
            ),
            count_timing: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.count_timing",
            ),
            count_discrepancy: t(
              "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.over_approval_limit",
            ),
          },
        ),
        reject_reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.sync_conflict.reject_reason"),
        ),
        /** Read by `notedFields` in `audit.ts`, never as its own field. */
        late_was: {
          ...entered,
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_was.name",
          ),
        },
      },
      media: {
        ...RECORD,
        ...hidden(
          "site_id",
          "work_order_id",
          "request_id",
          "comment_id",
          "mime_type",
          "part_size",
          "part_count",
          "digest",
          "verified_at",
          "purged_at",
          "missing_at",
          "missing_by",
          "missing_by_name",
          "missing_by_role",
          "peaks",
        ),
        kind: oneOf(t("server.audit-columns.AUDIT_COLUMNS.media.kind"), {
          photo: t("server.audit-columns.AUDIT_COLUMNS.media.kind.photo"),
          recording: t(
            "server.audit-columns.AUDIT_COLUMNS.media.kind.recording",
          ),
        }),
        byte_size: fileSize(
          t("server.audit-columns.AUDIT_COLUMNS.media.byte_size"),
        ),
        duration_ms: {
          name: t("server.audit-columns.AUDIT_COLUMNS.media.duration_ms.name"),
          show: (v) => (typeof v === "number" ? durationText(v) : UNSHOWN),
        },
        purge_reason: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.media.purge_reason"),
          {
            retention: t(
              "server.audit-columns.AUDIT_COLUMNS.media.purge_reason.retention",
            ),
            deleted: t(
              "server.audit-columns.AUDIT_COLUMNS.media.purge_reason.deleted",
            ),
          },
        ),
        missing_reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.media.missing_reason"),
        ),
      },
      // Comments (#415): the thread entry and each version of its words.
      // Who sees these entries is the trail's rule (Comments rule 6).
      comment: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "request_id",
          "asset_id",
          "purchase_order_id",
          "author_name",
          "author_role",
          "made_at",
          "made_offline",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        to_requester: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.comment.to_requester"),
        ),
      },
      comment_version: {
        ...hidden(
          "id",
          "site_id",
          "comment_id",
          "number",
          "mentions",
          "author_name",
          "made_at",
          "made_offline",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        kind: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.comment_version.kind"),
          {
            post: t(
              "server.audit-columns.AUDIT_COLUMNS.comment_version.kind.post",
            ),
            edit: t(
              "server.audit-columns.AUDIT_COLUMNS.comment_version.kind.edit",
            ),
            withdraw: t(
              "server.audit-columns.AUDIT_COLUMNS.comment_version.kind.withdraw",
            ),
          },
        ),
        body: literal(
          t("server.audit-columns.AUDIT_COLUMNS.comment_version.body"),
        ),
      },
      document: {
        ...RECORD,
        ...hidden(
          "title_message_key",
          "organisation_id",
          "site_id",
          "asset_id",
          "location_id",
          "asset_type_id",
          "work_order_id",
          "pm_id",
          "part_id",
          "archived_at",
          "archived_by",
        ),
        kind: oneOf(t("server.audit-columns.AUDIT_COLUMNS.document.kind"), {
          technical: t(
            "server.audit-columns.AUDIT_COLUMNS.document.kind.technical",
          ),
          instruction: t(
            "server.audit-columns.AUDIT_COLUMNS.document.kind.instruction",
          ),
        }),
        title: literal(t("server.audit-columns.AUDIT_COLUMNS.document.title")),
        safety: yesNo(t("server.audit-columns.AUDIT_COLUMNS.document.safety")),
        issued_version_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.document.issued_version_id"),
        ),
        keep_on_phones: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.document.keep_on_phones"),
        ),
      },
      document_version: {
        ...RECORD,
        ...hidden(
          "organisation_id",
          "site_id",
          "document_id",
          "copied_from_id",
          "mime_type",
          "part_size",
          "part_count",
          "digest",
          "verified_at",
          "approved_by",
          "approved_by_name",
          "approved_role",
        ),
        approved_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.document_version.approved_at"),
        ),
        number: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.document_version.number.name",
          ),
          show: (value) => (typeof value === "number" ? `v${value}` : UNSHOWN),
        },
        file_name: literal(
          t("server.audit-columns.AUDIT_COLUMNS.document_version.file_name"),
        ),
        byte_size: fileSize(
          t("server.audit-columns.AUDIT_COLUMNS.document_version.byte_size"),
        ),
      },
      document_note: {
        ...RECORD,
        ...hidden(
          "organisation_id",
          "site_id",
          "document_id",
          "version_id",
          "settled_at",
          "settled_by_version_id",
        ),
        note: literal(
          t("server.audit-columns.AUDIT_COLUMNS.document_note.note"),
        ),
      },
      asset_downtime: {
        ...RECORD,
        ...hidden("site_id", "asset_id", "work_order_id"),
        stopped_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.asset_downtime.stopped_at"),
        ),
        restarted_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.asset_downtime.restarted_at"),
        ),
        correction_reason: literal(
          t(
            "server.audit-columns.AUDIT_COLUMNS.asset_downtime.correction_reason",
          ),
        ),
        planned: plannedStop(),
        start_uncertain: yesNo(t("server.stops.startUncertain")),
        ...stopAnswers(),
        ...hidden("failed_evidence", "failed_correction_version"),
      },
      stop_observation: {
        ...RECORD,
        ...hidden("site_id", "asset_id", "downtime_id", "work_order_id"),
        stopped_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.asset_downtime.stopped_at"),
        ),
        planned: plannedStop(),
        start_uncertain: yesNo(t("server.stops.startUncertain")),
        ...stopAnswers(),
      },
      stop_answer: {
        ...hidden(
          "id",
          "site_id",
          "asset_id",
          "report_id",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        ...stopAnswers(),
      },
      pm_coverage_exception: {
        ...RECORD,
        // The entry says who and when itself.
        ...hidden("site_id", "asset_id", "reason_by_name", "reason_at"),
        reason: literal(t("server.audit.pmCoverageException.reason")),
      },
      work_order_closeout: {
        ...RECORD,
        ...hidden(
          "site_id",
          "confirmed_by_name",
          "confirmed_for_name",
          "pick_message_keys",
        ),
        problem: pick(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_closeout.problem"),
        ),
        cause: pick(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_closeout.cause"),
        ),
        remedy: pick(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_closeout.remedy"),
        ),
        parts_used: partsUsed,
        note: literal(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_closeout.note"),
        ),
        component: pick(sessionText("session.failedComponent.label")),
        confirmed_at: siteTime(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirmed_at",
          ),
        ),
        confirmed_by: person(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirmed_by",
          ),
        ),
        confirmed_for: person(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirmed_for",
          ),
        ),
        confirm_reason: oneOf(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirm_reason",
          ),
          confirmReasonLabels,
        ),
        confirm_note: literal(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirm_note",
          ),
        ),
      },
      // AI close-out drafts (#165). The draft shows only when a person
      // dismisses it; each decision on a drafted field is worded by
      // `aiDraftFields` in `audit.ts`, with the person who decided as the actor.
      closeout_draft: {
        ...RECORD,
        ...hidden(
          "site_id",
          "source_media_id",
          "source_digest",
          "language",
          "transcript",
          "spoken_language",
          "proposal",
          "failed_reason",
          "attempts",
          "decided_by",
          "decided_by_name",
          "decided_at",
          "confirmed_at",
        ),
        state: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.closeout_draft.state"),
          {
            drafting: t(
              "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.drafting",
            ),
            ready: t(
              "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.ready",
            ),
            failed: t(
              "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.failed",
            ),
            dismissed: t(
              "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.dismissed",
            ),
            confirmed: t(
              "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.confirmed",
            ),
          },
        ),
      },
      closeout_ai_field: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "field",
          "decision",
          "decided_by_name",
          "decided_for_name",
          "follow_up_id",
          "created_at",
          "created_by",
          "sync_seq",
          "sync_txid",
        ),
        ai_value: composed(
          t("server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.ai_value"),
        ),
        saved_value: composed(
          t("server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.saved_value"),
        ),
        decided_for: person(
          t("server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.decided_for"),
        ),
        confirm_reason: oneOf(
          t(
            "server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.confirm_reason",
          ),
          confirmReasonLabels,
        ),
        confirm_note: literal(
          t(
            "server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.confirm_note",
          ),
        ),
      },
      // Checklists (#171): steps a Planner builds, results and the sign-off
      // a phone adds, and the site's templates.
      checklist_step: {
        ...RECORD,
        ...hidden(
          "site_id",
          "work_order_id",
          "position",
          "from_pm_version_id",
          "checkpoint_id",
        ),
        section: literal(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_step.section"),
        ),
        kind: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_step.kind"),
          checklistStepKindLabels,
        ),
        title: literal(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_step.title"),
        ),
        required: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_step.required"),
        ),
        reading_min: count(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_step.reading_min"),
        ),
        reading_max: count(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_step.reading_max"),
        ),
        reading_unit: literal(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_step.reading_unit"),
        ),
        from_template_id: reference(
          t(
            "server.audit-columns.AUDIT_COLUMNS.checklist_step.from_template_id",
          ),
        ),
      },
      pm: {
        ...RECORD,
        work_type: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.work_type"),
          workTypeLabels,
        ),
        ...hidden(
          "site_id",
          "schedule",
          "next_check_on",
          "cycle_index",
          "kind",
          "copied_from_type_id",
          "copied_from_type_name",
          "copied_position",
          "not_switched_on_yet",
          "start_on_chosen",
          "meter_adjustment",
          "last_completed_at",
        ),
        code: literal(t("server.pm.code")),
        location_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset.location_id"),
        ),
        checkpoints: {
          name: t("server.audit-columns.AUDIT_COLUMNS.pm.checkpoints"),
          show: (v) =>
            Array.isArray(v)
              ? t("server.audit-columns.AUDIT_COLUMNS.pm.checkpoints.count", {
                  count: v.length,
                })
              : UNSHOWN,
        },
        asset_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.asset_id"),
        ),
        title: literal(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.title"),
        ),
        sub_type_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.sub_type_id"),
        ),
        mode: oneOf(t("server.pm.mode"), {
          fixed: t("server.pm.fixed"),
          floating: t("server.pm.floating"),
        }),
        interval_days: count(t("server.pm.interval_days")),
        start_on: calendarDay(t("server.pm.start_on")),
        lead_days: count(t("server.pm.lead_days")),
        estimated_hours: hours,
        default_crew_id: reference(t("server.pm.default_crew")),
        urgency: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.urgency"),
          urgencyLabels,
        ),
        tolerance_share: toleranceShare(),
        switched_off: yesNo(t("server.pm.switch")),
        switched_off_reason: switchOffReason(
          t("server.pm.switched_off_reason"),
        ),
        ...hidden("switched_off_by_name", "switched_off_by_import"),
        switched_off_by: person(t("server.pm.switched_off_by")),
        switched_off_at: siteTime(t("server.pm.switched_off_at")),
        checklist: {
          name: t("server.pm.checklist"),
          show: (v) =>
            Array.isArray(v)
              ? t("server.pm.checklist_steps", { count: v.length })
              : UNSHOWN,
        },
        parts: plannedParts,
        next_due_on: calendarDay(t("server.pm.next_due")),
        meter_id: reference(t("server.pm.meter")),
        meter_interval: count(t("server.pm.meter_interval")),
        start_reading: count(t("server.pm.start_reading")),
        meter_lead_percent: {
          name: t("server.pm.meter_lead_percent"),
          show: (v) =>
            typeof v === "number"
              ? t("server.pm.share_percent", { value: v })
              : UNSHOWN,
        },
        next_due_reading: count(t("server.pm.next_due_reading")),
      },
      // PMs drafted by Hum (#525): only a person's decisions show, worded by
      // `pmDraftFieldRows` in `audit.ts`.
      pm_ai_draft: {
        ...RECORD,
        ...hidden(
          "site_id",
          "asset_id",
          "start_on",
          "language",
          "proposal",
          "cited_pages",
          "pages_read",
          "pages_total",
          "procedure_id",
          "requested_by",
          "requested_by_name",
          "state",
          "pm_id",
          "decided_by",
          "decided_by_name",
          "decided_at",
        ),
        source_version_id: reference(t("server.audit.pmDraft.from")),
        description: literal(t("server.audit.pmDraft.from")),
        reject_reason: literal(t("server.pm.reason")),
      },
      pm_interval_proposal: {
        ...RECORD,
        ...hidden(
          "site_id",
          "pm_id",
          "pm_version_id",
          "evidence",
          "visits_saved",
          "state",
          "result_version_id",
          "decided_by",
          "decided_by_name",
          "decided_at",
        ),
        from_interval_days: count(t("server.pm.interval_days")),
        to_interval_days: count(t("server.pm.interval_days")),
        from_meter_interval: count(t("server.pm.meter_interval")),
        to_meter_interval: count(t("server.pm.meter_interval")),
        evidence_count: count(t("server.audit.intervalProposal.evidence")),
        dismiss_reason: literal(t("server.pm.reason")),
      },
      import_proposal_decision: {
        ...hidden(
          "id",
          "site_id",
          "set_id",
          "target",
          "about",
          "heading",
          "proposed",
          "used",
          "decision",
          "created_at",
          "created_by",
          "sync_seq",
          "sync_txid",
        ),
        row_count: count(t("server.audit.importProposal.rows")),
        batch_id: importNumber(t("server.audit.importProposal.import")),
      },
      pm_ai_field: hidden(
        "id",
        "site_id",
        "draft_id",
        "seq",
        "field",
        "decision",
        "ai_value",
        "source",
        "saved_value",
        "decided_by_name",
        "created_at",
        "created_by",
        "sync_seq",
        "sync_txid",
      ),
      pm_procedure: {
        ...RECORD,
        ...hidden("site_id", "pm_id"),
        document_id: reference(t("server.audit.pmDraft.procedure")),
      },
      pm_cycle_outcome: {
        ...hidden(
          "id",
          "site_id",
          "pm_id",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
          "switched_off_by_name",
          "checkpoints",
        ),
        switched_off_by: person(t("server.pm.switched_off_by")),
        switched_off_at: siteTime(t("server.pm.switched_off_at")),
        cycle_index: count(t("server.pm.cycle")),
        due_on: calendarDay(t("server.pm.due")),
        ended_on: calendarDay(t("server.pm.ended_on")),
        due_reading: count(t("server.pm.due_reading")),
        ended_reading: count(t("server.pm.ended_reading")),
        governing: oneOf(t("server.pm.governing"), {
          time: t("server.pm.governing_time"),
          meter: t("server.pm.governing_meter"),
        }),
        time_share: sharePercent(t("server.pm.time_share")),
        meter_share: sharePercent(t("server.pm.meter_share")),
        time_interval_days: count(t("server.pm.interval_days")),
        meter_interval: count(t("server.pm.meter_interval")),
        work_order_id: reference(t("server.pm.order")),
        outcome: oneOf(t("server.pm.outcome"), {
          on_time: t("server.pm.on_time"),
          early: t("server.pm.early"),
          late: t("server.pm.late"),
          overdue: t("server.pm.overdue"),
          skipped: t("server.pm.skipped"),
          paused: t("server.pm.paused"),
          switched_off: t("server.pm.switched_off"),
        }),
        reason: switchOffReason(t("server.pm.reason")),
      },
      meter: {
        ...RECORD,
        ...hidden("site_id", "asset_id"),
        name: literal(t("server.meter.name")),
        unit: {
          ...literal(t("server.meter.unit")),
          words: { hr: t("server.meter.hours") },
          show: (value: unknown) =>
            value === "hr"
              ? t("server.meter.hours")
              : typeof value === "string"
                ? value
                : UNSHOWN,
        },
        kind: oneOf(t("server.meter.kind"), {
          hours: t("server.meter.hours"),
          counter: t("server.meter.counter"),
        }),
        flag_multiple: count(t("server.meter.flag_multiple")),
      },
      meter_reading: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
          "flag_multiple",
          "flag_rate",
          "held",
          "recorded_owed",
        ),
        meter_id: reference(t("server.meter.name")),
        value: count(t("server.meter.value")),
        source: oneOf(t("server.meter.source"), {
          typed: t("server.meter.typed"),
          scanned: t("server.meter.scanned"),
          route_checkpoint: t("server.meter.route_checkpoint"),
          sensor: t("server.meter.sensor"),
          api: t("server.meter.api"),
        }),
        recorded_at: siteTime(t("server.meter.recorded_at")),
        flag: oneOf(t("server.meter.flag"), {
          lower: t("server.meter.lower"),
          high_use: t("server.meter.high_use"),
          hours_per_day: t("server.meter.hours_per_day"),
        }),
      },
      meter_decision: {
        ...hidden(
          "id",
          "site_id",
          "kind",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
          "flag_multiple",
          "flag_rate",
        ),
        flag: oneOf(t("server.meter.flag"), {
          lower: t("server.meter.lower"),
          high_use: t("server.meter.high_use"),
          hours_per_day: t("server.meter.hours_per_day"),
        }),
        meter_id: reference(t("server.meter.name")),
        reading_id: reference(t("server.meter.value")),
        reason: literal(t("server.meter.reason")),
        effective_at: siteTime(t("server.meter.effective_at")),
        old_final: count(t("server.meter.old_final")),
        new_start: count(t("server.meter.new_start")),
      },
      checklist_result: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "recorded_by_name",
          "made_offline",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        step_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_result.step_id"),
        ),
        outcome: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome"),
          {
            pass: t(
              "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome.pass",
            ),
            fail: t(
              "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome.fail",
            ),
          },
        ),
        reading: count(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_result.reading"),
        ),
        note: literal(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_result.note"),
        ),
        recorded_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_result.recorded_at"),
        ),
      },
      checklist_finding_response: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "result_id",
          "kind",
          "decided_by_name",
          "made_offline",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        step_id: reference(auditDisplayWords.step),
        linked_work_order_id: reference(auditDisplayWords.linkedWorkOrder),
        reason: literal(auditDisplayWords.whyNoAction),
        decided_at: siteTime(
          t(
            "server.audit-columns.AUDIT_COLUMNS.checklist_finding_response.decided_at",
          ),
        ),
      },
      temporary_fix_record: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "round",
          // The entry's title says what was said.
          "kind",
          "answer",
          "repair_round",
          "replaces",
          "decided_by_name",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        repair_id: reference(auditDisplayWords.linkedWorkOrder),
        reason: literal(auditDisplayWords.temporaryFixReason),
        decided_at: siteTime(
          t(
            "server.audit-columns.AUDIT_COLUMNS.temporary_fix_record.decided_at",
          ),
        ),
      },
      checkpoint_result: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "recorded_by_name",
          "recorded_by_role",
          "made_offline",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        checkpoint_id: reference(
          t(
            "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.checkpoint_id",
          ),
        ),
        status: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.checkpoint_result.status"),
          {
            done: t(
              "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.status.done",
            ),
            skipped: t(
              "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.status.skipped",
            ),
          },
        ),
        reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.checkpoint_result.reason"),
        ),
        recorded_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.checkpoint_result.recorded_at"),
        ),
      },
      checklist_signoff: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "signed_by_name",
          "made_offline",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        signed_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_signoff.signed_at"),
        ),
      },
      checklist_template: {
        ...RECORD,
        ...hidden("site_id", "source_work_order_id", "retired_by"),
        name: literal(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_template.name"),
        ),
        steps: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.checklist_template.steps.name",
          ),
          show: (v) =>
            Array.isArray(v)
              ? v.length === 1
                ? "1 step"
                : t(
                    "server.audit-columns.AUDIT_COLUMNS.checklist_template.steps.show",
                    { length: v.length },
                  )
              : UNSHOWN,
        },
        retired_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_template.retired_at"),
        ),
      },
      /** A hold's own entries aren't shown: a proposed hold takes its words here (#1474). */
      work_order_hold: {
        ...RECORD,
        ...hidden(
          "site_id",
          "work_order_id",
          "reason",
          "reason_message_key",
          "from_status",
          "started_at",
          "held_by_name",
          "ended_at",
          "end_kind",
          "ended_by",
          "ended_by_name",
        ),
        reason_key: {
          name: sessionText("session.statusMove.reason_key"),
          show: (key, { holdReasons }) =>
            holdReasons?.find((r) => r.key === key)?.name ?? UNSHOWN,
        },
        note: literal(sessionText("session.statusMove.note")),
      },
      work_order_time: {
        ...RECORD,
        ...hidden("site_id", "work_order_id", "hold_id"),
        person_id: person(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time.person_id"),
        ),
        kind: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time.kind"),
          {
            start: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time.kind.start",
            ),
            stop: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time.kind.stop",
            ),
            manual: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time.kind.manual",
            ),
          },
        ),
        started_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time.started_at"),
        ),
        ended_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time.ended_at"),
        ),
        stop_reason: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason"),
          {
            stopped_by_me: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.stopped_by_me",
            ),
            switched: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.switched",
            ),
            hold: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.hold",
            ),
            completed: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.completed",
            ),
          },
        ),
      },
      // Labour cost (#416). Rates show only to those rule 7 lets see them:
      // `labourFields` in `audit.ts` words these entries for each reader.
      site_labour_setting: {
        ...RECORD,
        ...hidden("site_id", "name_keys"),
        labour_cost_open: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.site_labour_setting.open"),
        ),
        categories: composed(
          t(
            "server.audit-columns.AUDIT_COLUMNS.site_labour_setting.categories",
          ),
        ),
      },
      labour_rate: {
        ...hidden(
          "id",
          "site_id",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
          "set_by_name",
        ),
        kind: oneOf(t("server.audit-columns.AUDIT_COLUMNS.labour_rate.kind"), {
          person: t(
            "server.audit-columns.AUDIT_COLUMNS.labour_rate.kind.person",
          ),
          site_default: t(
            "server.audit-columns.AUDIT_COLUMNS.labour_rate.kind.site_default",
          ),
          guest_default: t(
            "server.audit-columns.AUDIT_COLUMNS.labour_rate.kind.guest_default",
          ),
        }),
        person_id: person(
          t("server.audit-columns.AUDIT_COLUMNS.labour_rate.person_id"),
        ),
        rate: composed(
          t("server.audit-columns.AUDIT_COLUMNS.labour_rate.rate"),
        ),
        effective_from: calendarDay(
          t("server.audit-columns.AUDIT_COLUMNS.labour_rate.effective_from"),
        ),
      },
      // Only a Supervisor's correction is in the trail (0054).
      work_order_time_cost: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "time_id",
          "replaces_id",
          "worked_at",
          "multiplier",
          "actor_name",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        person_id: person(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.person_id",
          ),
        ),
        kind: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.kind"),
          {
            recorded: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.kind.recorded",
            ),
            corrected: t(
              "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.kind.corrected",
            ),
          },
        ),
        rate: composed(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.rate"),
        ),
        rate_source: "hidden",
        category_key: composed(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.category"),
        ),
        reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.reason"),
        ),
      },
      // Other cost (#416): `otherCostCategoryFields` and `otherCostFields`
      // in `audit.ts` word these entries.
      site_other_cost_setting: {
        ...RECORD,
        ...hidden("site_id", "name_keys"),
        categories: composed(
          t(
            "server.audit-columns.AUDIT_COLUMNS.site_other_cost_setting.categories",
          ),
        ),
      },
      work_order_other_cost: {
        ...hidden(
          "id",
          "site_id",
          "work_order_id",
          "kind",
          "replaces_id",
          "category_name",
          "category_message_key",
          "recorded_at",
          "made_offline",
          "actor_name",
          "sync_seq",
          "sync_txid",
          "created_at",
          "created_by",
        ),
        description: literal(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.description",
          ),
        ),
        amount: composed(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.amount"),
        ),
        category_key: composed(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.category",
          ),
        ),
        receipt_media_id: composed(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.receipt"),
        ),
        reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.reason"),
        ),
      },
      // Triage decisions (#168), and the create of one a program raised (#1475).
      request: {
        ...RECORD,
        ...hidden(
          "site_id",
          "asset_id",
          "location_id",
          "work_order_id",
          "decided_at",
          "decided_by",
          "decided_by_name",
          "decided_role",
          "token_hash",
          "device_hash",
          "ip_hash",
          "from_staff",
        ),
        description: literal(
          t("server.audit-columns.AUDIT_COLUMNS.request.description"),
        ),
        state: oneOf(t("server.audit-columns.AUDIT_COLUMNS.request.state"), {
          sent: t("server.audit-columns.AUDIT_COLUMNS.request.state.sent"),
          approved: t(
            "server.audit-columns.AUDIT_COLUMNS.request.state.approved",
          ),
          merged: t("server.audit-columns.AUDIT_COLUMNS.request.state.merged"),
          rejected: t(
            "server.audit-columns.AUDIT_COLUMNS.request.state.rejected",
          ),
        }),
        reject_reason: literal(
          t("server.audit-columns.AUDIT_COLUMNS.request.reject_reason"),
        ),
        decided_suggestion_id: "hidden",
        suggestion_urgency_decision: oneOf(
          t(
            "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision",
          ),
          {
            accepted: t(
              "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision.accepted",
            ),
            edited: t(
              "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision.edited",
            ),
            rejected: t(
              "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision.rejected",
            ),
          },
        ),
        suggestion_duplicate_decision: oneOf(
          t(
            "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision",
          ),
          {
            accepted: t(
              "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision.accepted",
            ),
            edited: t(
              "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision.edited",
            ),
            rejected: t(
              "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision.rejected",
            ),
          },
        ),
      },
      work_order: {
        ...RECORD,
        ...hidden(
          "pm_cycle_ended",
          "pm_tolerance_days",
          "pm_tolerance_reading",
          "pm_version_id",
        ),
        planned_parts: plannedParts,
        pm_unplaced_parts: partsList(
          t("server.audit.partReservation.unplacedPlannedParts"),
          t("server.pm.no_parts"),
        ),
        parts_kitted_stock_met: yesNo(
          t("server.audit.partReservation.stockReadiness"),
        ),
        parts_kit_marked_ready: yesNo(
          t("server.audit.partReservation.kitReady"),
        ),
        parts_kit_staging_spot: literal(t("server.audit.partKit.stagingSpot")),
        parts_kit_ready_at: siteTime(t("server.audit.partKit.readyAt")),
        parts_kit_ready_by: person(t("server.audit.partKit.readyBy")),
        parts_non_stock_pending: yesNo(
          t("server.audit.partReservation.nonStockPending"),
        ),
        parts_direct_purchase_required: "hidden",
        purchase_services_booked: yesNo(
          t("server.audit.purchases.servicesBooked"),
        ),
        pm_id: reference(t("server.pm.record")),
        pm_cycle_index: count(t("server.pm.cycle")),
        pm_due_on: calendarDay(t("server.pm.due")),
        pm_due_reading: count(t("server.pm.due_reading")),
        pm_version: count(t("server.pm.version")),
        unplanned: yesNo(t("server.audit-columns.workOrder.unplanned")),
        follow_up_of: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.follow_up_of"),
        ),
        undone_at: siteTime(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.undone_at"),
        ),
        follow_up_step_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.follow_up_step_id"),
        ),
        ...hidden(
          "site_id",
          "status_since",
          "priority_overridden",
          "target_from",
        ),
        code: literal(t("server.audit-columns.AUDIT_COLUMNS.work_order.code")),
        asset_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.asset_id"),
        ),
        location_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.location_id"),
        ),
        title: literal(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.title"),
        ),
        work_type: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.work_type"),
          workTypeLabels,
        ),
        sub_type_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.sub_type_id"),
        ),
        description: literal(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.description"),
        ),
        estimated_hours: hours,
        estimated_cost: jobCost(
          t("server.audit-columns.work_order.estimatedCost"),
        ),
        planned_headcount: count(sessionText("session.labour.crewSize")),
        labour_hours_override: {
          name: sessionText("session.labour.override"),
          show: hours.show,
        },
        status: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.status"),
          workOrderStatusLabels,
        ),
        urgency: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.urgency"),
          urgencyLabels,
        ),
        priority: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.work_order.priority.name",
          ),
          show: (v) =>
            isPriority(v)
              ? t(
                  "server.audit-columns.AUDIT_COLUMNS.work_order.priority.show",
                  { v },
                )
              : UNSHOWN,
        },
        readiness: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.work_order.readiness.name",
          ),
          show: (v) => {
            if (typeof v !== "object" || v === null || Array.isArray(v))
              return UNSHOWN;
            const checks = readinessOf(v);
            return checks.length === 0
              ? t(
                  "server.audit-columns.AUDIT_COLUMNS.work_order.readiness.show",
                )
              : lines(
                  checks.map(
                    (c) =>
                      `${readinessCheckLabels[c.check]}: ${readinessStateWords(c)}`,
                  ),
                );
          },
        },
        finish_by: {
          name: auditDisplayWords.finishBy,
          // Imported finished work has only the day its file gave (`audit.ts`).
          show: (v, { timeZone }) =>
            isDay(v)
              ? dayWithYear(v)
              : typeof v === "string" && Number.isFinite(Date.parse(v))
                ? siteDayTime(v, timeZone)
                : UNSHOWN,
        },
        lead_id: person(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.lead_id"),
        ),
        assignee_ids: people(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.assignee_ids"),
        ),
        crew_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.crew_id"),
        ),
        scheduled_day: calendarDay(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.scheduled_day"),
        ),
        scheduled_shift_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.work_order.scheduled_shift_id"),
        ),
        scheduled_start_time: clock(
          t(
            "server.audit-columns.AUDIT_COLUMNS.work_order.scheduled_start_time",
          ),
        ),
      },
      part: {
        ...RECORD,
        organisation_id: "hidden",
        site_id: "hidden",
        code: literal(t("server.audit-columns.AUDIT_COLUMNS.part.code")),
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.part.name")),
        description: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part.description"),
        ),
        manufacturer: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part.manufacturer"),
        ),
        manufacturer_part_number: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part.manufacturer_part_number"),
        ),
        tracks_serial_spares: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.part.tracks_serial_spares"),
        ),
        stock_unit: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part.stock_unit"),
        ),
      },
      storeroom: {
        ...RECORD,
        site_id: "hidden",
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.storeroom.name")),
        description: literal(
          t("server.audit-columns.AUDIT_COLUMNS.storeroom.description"),
        ),
      },
      storeroom_bin: {
        count_priority: "hidden",
        ...RECORD,
        site_id: "hidden",
        storeroom_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.storeroom_bin.storeroom_id"),
        ),
        name: literal(
          t("server.audit-columns.AUDIT_COLUMNS.storeroom_bin.name"),
        ),
      },
      part_stock_target: {
        ...RECORD,
        site_id: "hidden",
        part_id: "hidden",
        storeroom_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_bin.storeroom_id"),
        ),
        minimum: {
          name: t("server.audit.stockTargets.minimum"),
          show: (v) => (typeof v === "number" ? String(v) : UNSHOWN),
        },
        maximum: {
          name: t("server.audit.stockTargets.maximum"),
          show: (v) => (typeof v === "number" ? String(v) : UNSHOWN),
        },
      },
      part_bin: {
        last_completed_count_at: "hidden",
        ...RECORD,
        needs_count: yesNo(sessionText("session.part-issue.count")),
        site_id: "hidden",
        storeroom_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_bin.storeroom_id"),
        ),
        bin_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_bin.bin_id"),
        ),
        part_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_bin.part_id"),
        ),
        on_hand: {
          name: t("server.audit-columns.AUDIT_COLUMNS.part_bin.on_hand"),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        reserved: {
          name: t("server.audit-columns.AUDIT_COLUMNS.part_bin.reserved"),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        on_order: {
          name: t("server.audit-columns.AUDIT_COLUMNS.part_bin.on_order"),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
      },
      asset_part: {
        ...RECORD,
        site_id: "hidden",
        asset_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset_part.asset_id"),
        ),
        part_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset_part.part_id"),
        ),
        notes: literal(
          t("server.audit-columns.AUDIT_COLUMNS.asset_part.notes"),
        ),
      },
      asset_type_part: {
        ...RECORD,
        organisation_id: "hidden",
        asset_type_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset_type_part.asset_type_id"),
        ),
        part_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset_type_part.part_id"),
        ),
        notes: literal(
          t("server.audit-columns.AUDIT_COLUMNS.asset_type_part.notes"),
        ),
      },
      vendor: {
        ...RECORD,
        organisation_id: "hidden",
        site_id: "hidden",
        name: literal(t("server.audit-columns.AUDIT_COLUMNS.vendor.name")),
        contact_name: literal(
          t("server.audit-columns.AUDIT_COLUMNS.vendor.contact_name"),
        ),
        contact_email: literal(
          t("server.audit-columns.AUDIT_COLUMNS.vendor.contact_email"),
        ),
        contact_phone: literal(
          t("server.audit-columns.AUDIT_COLUMNS.vendor.contact_phone"),
        ),
        website: literal(
          t("server.audit-columns.AUDIT_COLUMNS.vendor.website"),
        ),
        notes: literal(t("server.audit-columns.AUDIT_COLUMNS.vendor.notes")),
      },
      part_vendor: {
        ...RECORD,
        site_id: "hidden",
        part_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_vendor.part_id"),
        ),
        vendor_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_vendor.vendor_id"),
        ),
        vendor_part_number: literal(
          t(
            "server.audit-columns.AUDIT_COLUMNS.part_vendor.vendor_part_number",
          ),
        ),
        is_preferred: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.part_vendor.is_preferred"),
        ),
        pack_size: {
          name: t("server.audit-columns.AUDIT_COLUMNS.part_vendor.pack_size"),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        pack_unit: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part_vendor.pack_unit"),
        ),
        whole_pack_only: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.part_vendor.whole_pack_only"),
        ),
        last_price: {
          name: t("server.audit-columns.AUDIT_COLUMNS.part_vendor.last_price"),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        lead_time_days: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.part_vendor.lead_time_days",
          ),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
      },
      part_site_cost: {
        ...RECORD,
        variance: "hidden",
        site_id: "hidden",
        part_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_site_cost.part_id"),
        ),
        currency: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part_site_cost.currency"),
        ),
        on_hand: {
          name: t("server.audit-columns.AUDIT_COLUMNS.part_site_cost.on_hand"),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        stock_value: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.part_site_cost.stock_value",
          ),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        average_cost: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.part_site_cost.average_cost",
          ),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        opening_value: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.part_site_cost.opening_value",
          ),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        has_cost_basis: yesNo(
          t("server.audit-columns.AUDIT_COLUMNS.part_site_cost.has_cost_basis"),
        ),
      },
      work_order_part_reservation: {
        ...RECORD,
        ...hidden("site_id", "work_order_id", "queue_position"),
        part_bin_id: reference(t("server.audit.partReservation.bin")),
        moved_from_id: reference(t("server.audit.partReservation.movedFrom")),
        requested: count(t("server.audit.partReservation.requested")),
        picked: count(t("server.audit.partReservation.picked")),
        reserved: count(t("server.audit.partReservation.reserved")),
        shortage: count(t("server.audit.partReservation.shortage")),
        issued: count(sessionText("session.part-issue.issued")),
        issued_from_picks: count(sessionText("session.part-issue.picked")),
      },
      work_order_part_pick: {
        ...RECORD,
        ...hidden("site_id", "work_order_id", "reservation_id"),
        part_bin_id: reference(t("server.audit.partReservation.bin")),
        quantity: count(t("server.audit.partKit.pickedQuantity")),
        staging_spot: literal(t("server.audit.partKit.stagingSpot")),
      },
      work_order_part_fill: {
        ...RECORD,
        ...hidden("site_id", "work_order_id", "demand_id"),
        source_id: reference(t("server.audit.partReservation.movedFrom")),
        quantity: count(t("server.audit.partFill.quantity")),
      },
      serial_spare_repair_cycle: {
        ...RECORD,
        ...hidden(
          "site_id",
          "part_id",
          "part_bin_id",
          "repair_work_order_id",
          "repair_cost_id",
          "original_issue_id",
          "superseded_at",
        ),
        serial_number: literal(
          t("server.audit-columns.AUDIT_COLUMNS.asset.serial_number"),
        ),
      },
      serial_spare_action: {
        ...RECORD,
        ...hidden(
          "site_id",
          "cycle_id",
          "kind",
          "passing_inspection_id",
          "passing_kind",
          "passing_outcome",
        ),
        outcome: oneOf(
          t("server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome"),
          {
            pass: t(
              "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome.pass",
            ),
            fail: t(
              "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome.fail",
            ),
          },
        ),
      },
      part_movement: {
        counted_in_id: "hidden",
        ...RECORD,
        variance: "hidden",
        receipt_unit_cost: count(
          t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.unit_cost",
          ),
        ),
        ...hidden("site_id", "recharged_location_id"),
        part_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_opening_balance.part_id"),
        ),
        part_bin_id: reference(t("server.audit.partReservation.bin")),
        issue_id: "hidden",
        serial_number: literal(
          t("server.audit-columns.AUDIT_COLUMNS.asset.serial_number"),
        ),
        work_order_id: reference(t("server.pm.order")),
        checkpoint_id: reference(sessionText("session.part-issue.checkpoint")),
        asset_id: reference(sessionText("session.part-issue.asset")),
        location_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.asset.location_id"),
        ),
        cost_centre: literal(sessionText("session.part-issue.centre")),
        reason: literal(sessionText("session.part-issue.reason")),
        quantity: count(sessionText("session.part-issue.quantity")),
        unit_cost: count(
          t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.unit_cost",
          ),
        ),
        amount: count(
          t("server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.amount"),
        ),
        currency: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part_opening_balance.currency"),
        ),
        no_cost: yesNo(sessionText("session.part-issue.noCost")),
        pending: yesNo(sessionText("session.part-issue.pending")),
        made_at: siteTime(t("server.meter.recorded_at")),
        recharged_asset_id: reference(sessionText("session.part-issue.asset")),
        recharged_cost_centre: literal(
          sessionText("session.part-issue.centre"),
        ),
      },
      part_opening_balance: {
        ...RECORD,
        serial_number: literal(sessionText("session.serial-spare.number")),
        site_id: "hidden",
        storeroom_id: reference(
          t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.storeroom_id",
          ),
        ),
        bin_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_opening_balance.bin_id"),
        ),
        part_id: reference(
          t("server.audit-columns.AUDIT_COLUMNS.part_opening_balance.part_id"),
        ),
        part_bin_id: reference(
          t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.part_bin_id",
          ),
        ),
        batch_id: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part_opening_balance.batch_id"),
        ),
        source_ref: literal(
          t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.source_ref",
          ),
        ),
        quantity: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.quantity",
          ),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        unit_cost: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.unit_cost",
          ),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        total_value: {
          name: t(
            "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.total_value",
          ),
          show: (v) =>
            typeof v === "number" || typeof v === "string"
              ? String(v)
              : UNSHOWN,
        },
        currency: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part_opening_balance.currency"),
        ),
        note: literal(
          t("server.audit-columns.AUDIT_COLUMNS.part_opening_balance.note"),
        ),
      },
    }) satisfies Record<string, Record<string, AuditColumn>>,
);

/** What a count sends or holds for review: not the columns it's stored in. */
const SENT_COUNT = perLanguage((): Record<string, AuditColumn> => {
  const amount = (name: string): Shown => ({
    name,
    show: (v) =>
      typeof v === "number" || typeof v === "string" ? String(v) : UNSHOWN,
  });
  const counted = amount(
    sessionText(
      "session.conflicts.FIELD_LABELS.part_bin_count.counted_quantity",
    ),
  );
  return {
    ...hidden("bin", "part_bin_id", "balance_version", "expected_quantity"),
    quantity: counted,
    counted_quantity: counted,
    counted_at: siteTime(
      sessionText("session.conflicts.FIELD_LABELS.part_bin_count.counted_at"),
    ),
    movement_quantity: amount(
      sessionText(
        "session.conflicts.FIELD_LABELS.part_bin_count.movement_quantity",
      ),
    ),
    proposed_adjustment: amount(
      sessionText(
        "session.conflicts.FIELD_LABELS.part_bin_count.proposed_adjustment",
      ),
    ),
    reason: literal(
      sessionText("session.conflicts.FIELD_LABELS.part_bin_count.reason"),
    ),
  };
});

export type AuditColumnTable = keyof typeof AUDIT_COLUMNS;

const COLUMNS: Readonly<
  Record<string, Readonly<Record<string, AuditColumn>> | undefined>
> = AUDIT_COLUMNS;

// i18n-ignore: a developer diagnostic, thrown under node --test; never shown
const ADD_ONE =
  'add { name, show } with literal(), reference(), person(), siteTime(), yesNo(), count() or oneOf(), or "hidden"';

/** How the trail shows `table.column`; null (or a throw under test) when it has no entry. */
export function auditColumn(table: string, column: string): AuditColumn | null {
  const columns =
    table === "part_bin_count"
      ? SENT_COUNT
      : Object.hasOwn(COLUMNS, table)
        ? COLUMNS[table]
        : undefined;
  if (columns && Object.hasOwn(columns, column))
    return columns[column] as AuditColumn;
  // i18n-ignore: a developer diagnostic, thrown under node --test; never shown
  unshowable(
    `${table}.${column} has no entry in AUDIT_COLUMNS (apps/server/src/audit-columns.ts): ${ADD_ONE}`,
  );
  return null;
}

/** The name `table.column` has in an entry. */
export function columnName(table: string, column: string): string {
  const shown = auditColumn(table, column);
  return shown === null || shown === "hidden" ? notAvailable() : shown.name;
}

/** A stored value in words, or null when there is none. Never the value as stored. */
export function showValue(
  table: string,
  column: string,
  value: unknown,
  context: ShowContext,
): string | null {
  if (value === null || value === undefined) return null;
  const shown = auditColumn(table, column);
  if (shown === null) return notAvailable();
  if (shown === "hidden")
    // i18n-ignore: a developer diagnostic, thrown under node --test; never shown
    return unshowable(`${table}.${column} is hidden in AUDIT_COLUMNS`);
  const words = shown.show(value, context);
  if (words !== UNSHOWN) return words;
  // i18n-ignore: a developer diagnostic, thrown under node --test; never shown
  return unshowable(
    `${table}.${column} can't show ${JSON.stringify(value)?.slice(0, 80)}: give it words in AUDIT_COLUMNS (apps/server/src/audit-columns.ts)`,
  );
}

/** Whether `table.column`'s value holds ids the trail looks up names for. */
export function readsNames(table: string, column: string): boolean {
  const shown = Object.hasOwn(COLUMNS, table)
    ? COLUMNS[table]?.[column]
    : undefined;
  return typeof shown === "object" && shown.names === true;
}
