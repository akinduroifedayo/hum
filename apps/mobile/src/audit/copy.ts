import { t } from "@hum/i18n/mobile";
import { auditSourceName } from "@hum/session";
import type { AuditKind, AuditSource } from "./types.ts";

const grouped = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many: string) =>
  `${grouped(n)} ${n === 1 ? one : many}`;

/** Every word the audit trail and record Activity show on the phone (DESIGN.md #56). */
export const trail = {
  title: t("mobile.audit.copy.trail.title"),
  gone: t("mobile.inbox.copy.notAppliedReason.gone"),
  back: t("mobile.audit.copy.trail.back"),
  subtitle: (site: string) => t("mobile.audit.copy.trail.subtitle", { site }),
  entries: (n: number) =>
    plural(
      n,
      t("mobile.audit.copy.trail.entries"),
      t("mobile.audit.copy.trail.entries.2"),
    ),
  asOf: (time: string) => t("mobile.audit.copy.trail.asOf", { time }),
  matches: (n: number) =>
    plural(
      n,
      t("mobile.audit.copy.trail.matches"),
      t("mobile.audit.copy.trail.matches.2"),
    ),
  search: t("mobile.audit.copy.trail.search"),
  clearSearch: t("mobile.audit.copy.trail.clearSearch"),
  loading: t("mobile.audit.copy.trail.loading"),
  loadingOlder: t("mobile.audit.copy.trail.loadingOlder"),
  olderFailed: t("mobile.audit.copy.trail.olderFailed"),
  tryAgain: t("mobile.audit.copy.trail.tryAgain"),
  end: (n: number) =>
    t("mobile.audit.copy.trail.end.3", {
      plural: plural(
        n,
        t("mobile.audit.copy.trail.end"),
        t("mobile.audit.copy.trail.end.2"),
      ),
    }),
  lookFurther: t("mobile.audit.copy.trail.lookFurther"),
  olderOffline: t("mobile.audit.copy.trail.olderOffline"),
  offlineLead: t("mobile.audit.copy.trail.offlineLead"),
  offlineBody: (time: string) =>
    t("mobile.audit.copy.trail.offlineBody", { time }),
  offlineNothing: t("mobile.audit.copy.trail.offlineNothing"),
  refreshFailed: t("mobile.audit.copy.trail.refreshFailed"),
  showingLoaded: (time: string) =>
    t("mobile.audit.copy.trail.showingLoaded", { time }),
  errorTitle: t("mobile.audit.copy.trail.errorTitle"),
  errorBody: t("mobile.audit.copy.trail.errorBody"),
  emptyTitle: t("mobile.audit.copy.trail.emptyTitle"),
  emptyBody: (site: string) => t("mobile.audit.copy.trail.emptyBody", { site }),
  noMatchTitle: t("mobile.audit.copy.trail.noMatchTitle"),
  clearFilters: t("mobile.audit.copy.trail.clearFilters"),
  noHitsTitle: (q: string) => t("mobile.audit.copy.trail.noHitsTitle", { q }),
  noHitsBody: t("mobile.audit.copy.trail.noHitsBody"),
  today: t("mobile.audit.copy.trail.today"),
};

export const filters = {
  date: t("mobile.audit.copy.filters.date"),
  person: t("mobile.audit.copy.filters.person"),
  record: t("mobile.audit.copy.filters.record"),
  change: t("mobile.audit.copy.filters.change"),
  source: t("mobile.audit.copy.filters.source"),
  all: t("mobile.audit.copy.filters.all"),
  anyone: t("mobile.audit.copy.filters.anyone"),
  allRecords: t("mobile.audit.copy.filters.allRecords"),
  allChanges: t("mobile.audit.copy.filters.allChanges"),
  allSources: t("mobile.audit.copy.filters.allSources"),
  done: t("mobile.audit.copy.filters.done"),
  clear: (label: string) => t("mobile.audit.copy.filters.clear", { label }),
  chip: (label: string, value: string) => `${label}: ${value}`,
  sources: (picked: readonly AuditSource[]) =>
    picked.length === 0
      ? t("mobile.audit.copy.filters.sources")
      : picked.length <= 2
        ? picked.map(auditSourceName).join(", ")
        : t("mobile.audit.copy.filters.sources.2", { length: picked.length }),
  ranges: {
    any: t("mobile.audit.copy.filters.ranges.any"),
    today: t("mobile.audit.copy.filters.ranges.today"),
    week: t("mobile.audit.copy.filters.ranges.week"),
    month: t("mobile.audit.copy.filters.ranges.month"),
  },
  rangePhrase: {
    any: "",
    today: t("mobile.audit.copy.filters.rangePhrase.today"),
    week: t("mobile.audit.copy.filters.rangePhrase.week"),
    month: t("mobile.audit.copy.filters.rangePhrase.month"),
  },
};

/** The plain sentence under `No changes match these filters`. */
export function noMatchSentence(parts: {
  site: string;
  person: string | null;
  record: string | null;
  kind: AuditKind | null;
  sources: readonly AuditSource[];
  range: keyof typeof filters.rangePhrase;
}): string {
  const when = filters.rangePhrase[parts.range];
  const auto = parts.sources.filter((s) => s !== "Person");
  if (
    auto.length > 0 &&
    auto.length === parts.sources.length &&
    !parts.person
  ) {
    const words = {
      join: auto
        .map((s) => s.toLowerCase())
        .join(t("mobile.audit.copy.noMatchSentence")),
      site: parts.site,
      value: when ? ` ${when}` : "",
    };
    return auto.every((s) => s === "Integration" || s === "Automation rule")
      ? t("mobile.audit.copy.noMatchSentence.program", words)
      : t("mobile.audit.copy.noMatchSentence.2", words);
  }
  const bits = [
    parts.person
      ? t("mobile.audit.copy.noMatchSentence.bits", { person: parts.person })
      : null,
    parts.kind
      ? t("mobile.audit.copy.noMatchSentence.bits.2", {
          toLowerCase: parts.kind.toLowerCase(),
        })
      : null,
    parts.record
      ? t("mobile.audit.copy.noMatchSentence.bits.3", { record: parts.record })
      : null,
    when || null,
  ].filter(Boolean);
  return bits.length === 0
    ? t("mobile.audit.copy.noMatchSentence.3", { site: parts.site })
    : t("mobile.audit.copy.noMatchSentence.4", { join: bits.join(" ") });
}

export const entry = {
  title: t("mobile.audit.copy.entry.title"),
  back: t("mobile.audit.copy.entry.back"),
  who: t("mobile.audit.copy.entry.who"),
  when: t("mobile.audit.copy.entry.when"),
  source: t("mobile.audit.copy.entry.source"),
  reason: t("mobile.audit.copy.entry.reason"),
  record: t("mobile.audit.copy.entry.record"),
  madeOffline: t("mobile.audit.copy.entry.madeOffline"),
  companyWide: t("mobile.audit.copy.entry.companyWide"),
  company: (role: string) => t("mobile.audit.copy.entry.company", { role }),
  roleThen: (role: string, site: string) =>
    t("mobile.audit.copy.entry.roleThen", { role, site }),
  received: (when: string) => t("mobile.audit.copy.entry.received", { when }),
  clockAhead: t("mobile.audit.copy.entry.clockAhead"),
  quoted: (reason: string) => `“${reason}”`,
  lock: t("mobile.audit.copy.entry.lock"),
  was: t("mobile.audit.copy.entry.was"),
  now: t("mobile.audit.copy.entry.now"),
  alreadyInHum: t("mobile.audit.copy.entry.alreadyInHum"),
  entered: t("mobile.audit.copy.entry.entered"),
  empty: t("mobile.audit.copy.entry.empty"),
  showFull: t("mobile.audit.copy.entry.showFull"),
  moreFields: (n: number, first: string) =>
    `+${plural(n, t("mobile.audit.copy.entry.moreFields"), t("mobile.audit.copy.entry.moreFields.2"))} · ${first}`,
  open: (name: string) => t("mobile.audit.copy.entry.open", { name }),
};

export const activity = {
  activity: t("mobile.audit.copy.activity.activity"),
  count: (n: number) =>
    t("mobile.audit.copy.activity.count", { grouped: grouped(n) }),
  all: t("mobile.audit.copy.activity.all"),
  chip: (label: string, n: number) => `${label} ${grouped(n)}`,
  kinds: t("mobile.audit.copy.activity.kinds"),
  /** The large-text menu chip: `Kind: Comments` shown, the full name spoken (#931). */
  kindMenu: (kind: string) => ({
    shown: t("mobile.audit.copy.activity.kindShort", { kind }),
    spoken: `${t("mobile.audit.copy.activity.kinds")}: ${kind}`,
  }),
  onPhone: t("mobile.audit.copy.activity.onPhone"),
  inHum: (time: string) => t("mobile.audit.copy.activity.inHum", { time }),
  queuedNote: t("mobile.audit.copy.activity.queuedNote"),
  review: t("mobile.audit.copy.activity.review"),
  reviewLater: t("mobile.audit.copy.activity.reviewLater"),
  openTrail: t("mobile.audit.copy.activity.openTrail"),
  noCache: t("mobile.audit.copy.activity.noCache"),
  noKindTitle: t("mobile.audit.copy.activity.noKindTitle"),
  noKind: (kind: string, name: string) => {
    switch (kind) {
      case "Field edits":
      case "Fields":
      case "Details":
        return t("mobile.audit.copy.activity.noKind", {
          toLowerCase: kind.toLowerCase(),
          name,
        });
      case "State and moves":
        return t("mobile.audit.copy.activity.noKind.2", { name });
      case "Flags":
        return t("mobile.audit.copy.activity.noKind.3", { name });
      case "Conflicts":
        return t("mobile.audit.copy.activity.noKind.4", { name });
      case "Roles and access":
        return t("mobile.audit.copy.activity.noKind.5", { name });
      default:
        return t("mobile.audit.copy.activity.noKind.6", {
          toLowerCase: kind.toLowerCase(),
          name,
        });
    }
  },
  showAll: t("mobile.audit.copy.activity.showAll"),
};

/** Words for this phone's own changes, before Hum has them. */
export const local = {
  added: t("mobile.audit.copy.local.added"),
  edited: t("mobile.audit.copy.local.edited"),
  removed: t("mobile.audit.copy.local.removed"),
  state: t("mobile.audit.copy.local.state"),
  moved: t("mobile.audit.copy.local.moved"),
  retired: t("mobile.audit.copy.local.retired"),
  restored: t("mobile.audit.copy.local.restored"),
  priority: t("mobile.audit.copy.local.priority"),
  skip: t("mobile.audit.copy.local.skip"),
  fields: {
    name: t("mobile.audit.copy.local.fields.name"),
    code: t("mobile.audit.copy.local.fields.code"),
    make: t("mobile.audit.copy.local.fields.make"),
    model: t("mobile.audit.copy.local.fields.model"),
    serial_number: t("mobile.audit.copy.local.fields.serial_number"),
    installed_on: t("mobile.audit.copy.local.fields.installed_on"),
    asset_type_id: t("mobile.audit.copy.local.fields.asset_type_id"),
    field_values: t("mobile.audit.copy.local.fields.field_values"),
    parent_id: t("mobile.audit.copy.local.fields.parent_id"),
    location_id: t("mobile.audit.copy.local.fields.location_id"),
    state: t("mobile.audit.copy.local.fields.state"),
    criticality: t("mobile.audit.copy.local.fields.criticality"),
    reason: t("mobile.audit.copy.local.fields.reason"),
    priority: t("mobile.audit.copy.local.fields.priority"),
  } as Record<string, string>,
  changedValues: t("mobile.audit.copy.local.changedValues"),
};

export const exporting = {
  action: t("mobile.audit.copy.exporting.action"),
  title: t("mobile.audit.copy.exporting.title"),
  body: t("mobile.audit.copy.exporting.body"),
  largeBody: t("mobile.audit.copy.exporting.largeBody"),
  summary: (site: string, filters: readonly string[], count: number) =>
    t("mobile.audit.copy.exporting.summary.2", {
      site,
      value: filters.join(" · ") || t("mobile.audit.copy.exporting.summary"),
      grouped: grouped(count),
    }),
  rowFields: (admin: boolean) =>
    t("mobile.audit.copy.exporting.rowFields.2", {
      value: admin ? t("mobile.audit.copy.exporting.rowFields") : "",
    }),
  timeZone: (zone: string) =>
    t("mobile.audit.copy.exporting.timeZone", { zone }),
  cancel: t("mobile.audit.copy.exporting.cancel"),
  now: (n: number) =>
    t("mobile.audit.copy.exporting.now.3", {
      plural: plural(
        n,
        t("mobile.audit.copy.exporting.now"),
        t("mobile.audit.copy.exporting.now.2"),
      ),
    }),
  prepare: (n: number) =>
    t("mobile.audit.copy.exporting.prepare.3", {
      plural: plural(
        n,
        t("mobile.audit.copy.exporting.prepare"),
        t("mobile.audit.copy.exporting.prepare.2"),
      ),
    }),
  fileTitle: "hum-audit.csv",
  preparingChip: t("mobile.audit.copy.exporting.preparingChip"),
  preparingTitle: (n: number) =>
    t("mobile.audit.copy.exporting.preparingTitle.3", {
      plural: plural(
        n,
        t("mobile.audit.copy.exporting.preparingTitle"),
        t("mobile.audit.copy.exporting.preparingTitle.2"),
      ),
    }),
  preparingBody: (time: string) =>
    t("mobile.audit.copy.exporting.preparingBody", { time }),
  readyTitle: t("mobile.audit.copy.exporting.readyTitle"),
  readyBody: (n: number, time: string) =>
    t("mobile.audit.copy.exporting.readyBody.3", {
      plural: plural(
        n,
        t("mobile.audit.copy.exporting.readyBody"),
        t("mobile.audit.copy.exporting.readyBody.2"),
      ),
      time,
    }),
  download: t("mobile.audit.copy.exporting.download"),
  downloadAgain: t("mobile.audit.copy.exporting.downloadAgain"),
  downloadOffline: t("mobile.audit.copy.exporting.downloadOffline"),
  readyBanner: t("mobile.audit.copy.exporting.readyBanner"),
  readyAction: t("mobile.audit.copy.exporting.readyAction"),
  dismiss: t("mobile.audit.copy.exporting.dismiss"),
  failedTitle: t("mobile.audit.copy.exporting.failedTitle"),
  failedBody: t("mobile.audit.copy.exporting.failedBody"),
  expiredTitle: t("mobile.audit.copy.exporting.expiredTitle"),
  expiredBody: t("mobile.audit.copy.exporting.expiredBody"),
  prepareAgain: t("mobile.audit.copy.exporting.prepareAgain"),
  couldNotStart: t("mobile.audit.copy.exporting.couldNotStart"),
  ok: t("mobile.audit.copy.exporting.ok"),
};
