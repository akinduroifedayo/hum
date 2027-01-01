// Every word the audit trail shows (#74, DESIGN.md "Audit Trail (#56)").
import { t } from "@hum/i18n/web";

/** A record that isn't available any more, in the words its screens use. */
export function recordGoneText(table: string): string {
  if (table === "work_order")
    return t("web.work-orders-copy.workOrdersCopy.gone");
  if (table === "request") return t("web.triage-copy.triageCopy.gone");
  return t("web.conflicts-copy.conflictsCopy.refusedMissing");
}

const n = (value: number) => value.toLocaleString("en-US");
const plural = (value: number, one: string, many: string) =>
  `${n(value)} ${value === 1 ? one : many}`;

export const auditCopy = {
  auditTrail: t("web.audit-copy.auditCopy.auditTrail"),
  manage: t("web.audit-copy.auditCopy.manage"),
  breadcrumb: t("web.audit-copy.auditCopy.breadcrumb"),
  manageNav: t("web.audit-copy.auditCopy.manageNav"),
  closeManageTray: t("web.audit-copy.auditCopy.closeManageTray"),
  openManageTray: t("web.audit-copy.auditCopy.openManageTray"),
  subtitle: (site: string) => t("web.audit-copy.auditCopy.subtitle", { site }),
  entries: (count: number) =>
    plural(
      count,
      t("web.audit-copy.auditCopy.entries"),
      t("web.audit-copy.auditCopy.entries.2"),
    ),
  matches: (count: number) =>
    plural(
      count,
      t("web.audit-copy.auditCopy.matches"),
      t("web.audit-copy.auditCopy.matches.2"),
    ),
  asOf: (time: string) => t("web.audit-copy.auditCopy.asOf", { time }),

  // Filter row.
  filters: t("web.audit-copy.auditCopy.filters"),
  search: t("web.audit-copy.auditCopy.search"),
  searchKey: "/",
  clearSearch: t("web.audit-copy.auditCopy.clearSearch"),
  date: t("web.audit-copy.auditCopy.date"),
  person: t("web.audit-copy.auditCopy.person"),
  record: t("web.audit-copy.auditCopy.record"),
  change: t("web.audit-copy.auditCopy.change"),
  source: t("web.audit-copy.auditCopy.source"),
  clear: (chip: string) => t("web.audit-copy.auditCopy.clear", { chip }),
  dates: {
    any: t("web.audit-copy.auditCopy.dates.any"),
    today: t("web.audit-copy.auditCopy.dates.today"),
    week: t("web.audit-copy.auditCopy.dates.week"),
    month: t("web.audit-copy.auditCopy.dates.month"),
  },
  anyone: t("web.audit-copy.auditCopy.anyone"),
  anyRecord: t("web.audit-copy.auditCopy.anyRecord"),
  anyChange: t("web.audit-copy.auditCopy.anyChange"),
  allSources: t("web.audit-copy.auditCopy.allSources"),
  sourceChip: (picked: readonly string[]) =>
    picked.length === 0
      ? t("web.audit-copy.auditCopy.sourceChip")
      : picked.length <= 2
        ? t("web.audit-copy.auditCopy.sourceChip.2", {
            join: picked.join(", "),
          })
        : t("web.audit-copy.auditCopy.sourceChip.3", { length: picked.length }),
  moreFilters: (count: number) =>
    t("web.audit-copy.auditCopy.moreFilters", { countText: count }),

  // Ledger.
  ledgerLabel: (site: string) =>
    t("web.audit-copy.auditCopy.ledgerLabel", { site }),
  columns: {
    when: t("web.audit-copy.auditCopy.columns.when"),
    who: t("web.audit-copy.auditCopy.columns.who"),
    record: t("web.audit-copy.auditCopy.columns.record"),
    change: t("web.audit-copy.auditCopy.columns.change"),
    beforeAfter: t("web.audit-copy.auditCopy.columns.beforeAfter"),
    beforeAfterSpoken: t("web.audit-copy.auditCopy.columns.beforeAfterSpoken"),
  },
  today: t("web.audit-copy.auditCopy.today"),
  dayHeader: (today: boolean, day: string) =>
    today ? t("web.audit-copy.auditCopy.dayHeader", { day }) : day,
  moreFields: (count: number, first: string) =>
    `+${plural(count, t("web.audit-copy.auditCopy.moreFields"), t("web.audit-copy.auditCopy.moreFields.2"))} · ${first}`,
  showing: (shown: number, total: number) =>
    t("web.audit-copy.auditCopy.showing", { n: n(shown), n2: n(total) }),
  loadOlder: t("web.audit-copy.auditCopy.loadOlder"),
  loading: t("web.audit-copy.auditCopy.loading"),
  olderFailed: t("web.audit-copy.auditCopy.olderFailed"),
  tryAgain: t("web.audit-copy.auditCopy.tryAgain"),
  allShown: (total: number) =>
    t("web.audit-copy.auditCopy.allShown.3", {
      plural: plural(
        total,
        t("web.audit-copy.auditCopy.allShown"),
        t("web.audit-copy.auditCopy.allShown.2"),
      ),
    }),
  lookFurther: t("web.audit-copy.auditCopy.lookFurther"),
  olderOffline: t("web.audit-copy.auditCopy.olderOffline"),

  // Marks and the Was/Now block.
  madeOffline: t("web.audit-copy.auditCopy.madeOffline"),
  companyWide: t("web.audit-copy.auditCopy.companyWide"),
  was: t("web.audit-copy.auditCopy.was"),
  hum: t("web.audit-copy.auditCopy.hum"),
  now: t("web.audit-copy.auditCopy.now"),
  confirmedAsRead: t("web.audit-copy.auditCopy.confirmedAsRead"),
  edited: t("web.audit-copy.auditCopy.edited"),
  cleared: t("web.audit-copy.auditCopy.cleared"),
  typedNotRead: t("web.audit-copy.auditCopy.typedNotRead"),
  alsoAdded: t("web.audit-copy.auditCopy.alsoAdded"),
  alreadyInHum: t("web.audit-copy.auditCopy.alreadyInHum"),
  entered: t("web.audit-copy.auditCopy.entered"),
  noChangeValues: "—",
  empty: t("web.audit-copy.auditCopy.empty"),
  showFull: t("web.audit-copy.auditCopy.showFull"),
  companyRole: (role: string) =>
    t("web.audit-copy.auditCopy.companyRole", { role }),

  // Entry rail.
  entry: t("web.audit-copy.auditCopy.entry"),
  proposedBy: t("web.audit-copy.auditCopy.proposedBy"),
  closeEntry: t("web.audit-copy.auditCopy.closeEntry"),
  who: t("web.audit-copy.auditCopy.who"),
  when: t("web.audit-copy.auditCopy.when"),
  roleThen: (role: string, site: string) =>
    t("web.audit-copy.auditCopy.roleThen", { role, site }),
  receivedBy: (time: string) =>
    t("web.audit-copy.auditCopy.receivedBy", { time }),
  clockAhead: t("web.audit-copy.auditCopy.clockAhead"),
  reason: t("web.audit-copy.auditCopy.reason"),
  open: (record: string) => t("web.audit-copy.auditCopy.open", { record }),
  locked: t("web.audit-copy.auditCopy.locked"),

  // Export.
  exportCsv: t("web.audit-copy.auditCopy.exportCsv"),
  exportTitle: t("web.audit-copy.auditCopy.exportTitle"),
  exportBody: t("web.audit-copy.auditCopy.exportBody"),
  exportBodyLarge: t("web.audit-copy.auditCopy.exportBodyLarge"),
  summarySite: t("web.audit-copy.auditCopy.summarySite"),
  summaryFilters: t("web.audit-copy.auditCopy.summaryFilters"),
  summaryEntries: t("web.audit-copy.auditCopy.summaryEntries"),
  noFilters: t("web.audit-copy.auditCopy.noFilters"),
  rowHas: t("web.audit-copy.auditCopy.rowHas"),
  rowFields: (admin: boolean) =>
    [
      t("web.audit-copy.auditCopy.rowFields"),
      t("web.audit-copy.auditCopy.rowFields.2"),
      t("web.audit-copy.auditCopy.rowFields.3"),
      t("web.audit-copy.auditCopy.rowFields.4"),
      t("web.audit-copy.auditCopy.rowFields.5"),
      t("web.audit-copy.auditCopy.rowFields.6"),
      t("web.audit-copy.auditCopy.rowFields.7"),
      ...(admin ? [t("web.audit-copy.auditCopy.rowFields.8")] : []),
      t("web.audit-copy.auditCopy.rowFields.9"),
      t("web.audit-copy.auditCopy.rowFields.10"),
      t("web.audit-copy.auditCopy.rowFields.11"),
      t("web.audit-copy.auditCopy.rowFields.12"),
      t("web.audit-copy.auditCopy.rowFields.13"),
      t("web.audit-copy.auditCopy.rowFields.14"),
      t("web.audit-copy.auditCopy.rowFields.15"),
    ].join(", "),
  zoneNote: (site: string, zone: string) =>
    t("web.audit-copy.auditCopy.zoneNote", { site, zone }),
  timeZoneNote: (zone: string) =>
    t("web.audit-copy.auditCopy.timeZoneNote", { zone }),
  cancel: t("web.audit-copy.auditCopy.cancel"),
  exportNow: (count: number) =>
    t("web.audit-copy.auditCopy.exportNow.3", {
      plural: plural(
        count,
        t("web.audit-copy.auditCopy.exportNow"),
        t("web.audit-copy.auditCopy.exportNow.2"),
      ),
    }),
  prepare: (count: number) =>
    t("web.audit-copy.auditCopy.prepare.3", {
      plural: plural(
        count,
        t("web.audit-copy.auditCopy.prepare"),
        t("web.audit-copy.auditCopy.prepare.2"),
      ),
    }),
  exporting: t("web.audit-copy.auditCopy.exporting"),
  exportFailed: t("web.audit-copy.auditCopy.exportFailed"),
  exportOffline: t("web.audit-copy.auditCopy.exportOffline"),
  exportRefused: t("web.audit-copy.auditCopy.exportRefused"),
  downloaded: t("web.audit-copy.auditCopy.downloaded"),
  preparingChip: t("web.audit-copy.auditCopy.preparingChip"),
  preparingTitle: (count: number) =>
    t("web.audit-copy.auditCopy.preparingTitle.3", {
      plural: plural(
        count,
        t("web.audit-copy.auditCopy.preparingTitle"),
        t("web.audit-copy.auditCopy.preparingTitle.2"),
      ),
    }),
  preparingBody: (time: string) =>
    t("web.audit-copy.auditCopy.preparingBody", { time }),
  readyTitle: t("web.audit-copy.auditCopy.readyTitle"),
  readyBody: (count: number, time: string) =>
    t("web.audit-copy.auditCopy.readyBody.3", {
      plural: plural(
        count,
        t("web.audit-copy.auditCopy.readyBody"),
        t("web.audit-copy.auditCopy.readyBody.2"),
      ),
      time,
    }),
  downloadCsv: t("web.audit-copy.auditCopy.downloadCsv"),
  downloadAgain: t("web.audit-copy.auditCopy.downloadAgain"),
  downloadOffline: t("web.audit-copy.auditCopy.downloadOffline"),
  readyToast: t("web.audit-copy.auditCopy.readyToast"),
  readyToastAction: t("web.audit-copy.auditCopy.readyToastAction"),
  failedTitle: t("web.audit-copy.auditCopy.failedTitle"),
  failedBody: t("web.audit-copy.auditCopy.failedBody"),
  expiredTitle: t("web.audit-copy.auditCopy.expiredTitle"),
  expiredBody: t("web.audit-copy.auditCopy.expiredBody"),
  prepareAgain: t("web.audit-copy.auditCopy.prepareAgain"),

  // States.
  noMatchTitle: t("web.audit-copy.auditCopy.noMatchTitle"),
  clearFilters: t("web.audit-copy.auditCopy.clearFilters"),
  noHits: (query: string) => t("web.audit-copy.auditCopy.noHits", { query }),
  noHitsBody: t("web.audit-copy.auditCopy.noHitsBody"),
  newTitle: t("web.audit-copy.auditCopy.newTitle"),
  newBody: (site: string) => t("web.audit-copy.auditCopy.newBody", { site }),
  failedLoadTitle: t("web.audit-copy.auditCopy.failedLoadTitle"),
  failedLoadBody: t("web.audit-copy.auditCopy.failedLoadBody"),
  offlineTitle: t("web.audit-copy.auditCopy.offlineTitle"),
  offlineBody: (time: string) =>
    t("web.audit-copy.auditCopy.offlineBody", { time }),
  offlineNothing: t("web.audit-copy.auditCopy.offlineNothing"),
  refusedTitle: t("web.audit-copy.auditCopy.refusedTitle"),
  refusedBody: (site: string) =>
    t("web.audit-copy.auditCopy.refusedBody", { site }),

  // Filtered-empty sentences, built from the filters.
  filterSentence: {
    person: (name: string) =>
      t("web.audit-copy.auditCopy.filterSentence.person", { name }),
    anyone: t("web.audit-copy.auditCopy.filterSentence.anyone"),
    noProgram: (source: string, site: string) =>
      t("web.audit-copy.auditCopy.filterSentence.noProgram", { source, site }),
    noSource: (sources: string, site: string) =>
      t("web.audit-copy.auditCopy.filterSentence.noSource", { sources, site }),
    kind: (kind: string) =>
      t("web.audit-copy.auditCopy.filterSentence.kind", {
        toLowerCase: kind.toLowerCase(),
      }),
    source: (sources: string) =>
      t("web.audit-copy.auditCopy.filterSentence.source", { sources }),
    record: (record: string) =>
      t("web.audit-copy.auditCopy.filterSentence.record", { record }),
    when: {
      any: "",
      today: t("web.audit-copy.auditCopy.filterSentence.when.today"),
      week: t("web.audit-copy.auditCopy.filterSentence.when.week"),
      month: t("web.audit-copy.auditCopy.filterSentence.when.month"),
    },
  },

  // Record Activity.
  activity: t("web.audit-copy.auditCopy.activity"),
  activityCount: (count: number) =>
    t("web.audit-copy.auditCopy.activityCount", { n: n(count) }),
  activityLabel: (record: string) =>
    t("web.audit-copy.auditCopy.activityLabel", { record }),
  activityLoading: t("web.audit-copy.auditCopy.activityLoading"),
  activityFailed: t("web.audit-copy.auditCopy.activityFailed"),
  kind: t("web.audit-copy.auditCopy.kind"),
  kindChip: (kind: string | null) =>
    t("web.audit-copy.auditCopy.kindChip.2", {
      value: kind ?? t("web.audit-copy.auditCopy.kindChip"),
    }),
  all: t("web.audit-copy.auditCopy.all"),
  emptyKindTitle: t("web.audit-copy.auditCopy.emptyKindTitle"),
  emptyKind: (kind: string, record: string) =>
    t("web.audit-copy.auditCopy.emptyKind", {
      toLowerCase: kind.toLowerCase(),
      record,
    }),
  showAll: t("web.audit-copy.auditCopy.showAll"),
  openInTrail: t("web.audit-copy.auditCopy.openInTrail"),
  noActivity: t("web.audit-copy.auditCopy.noActivity"),
  inHumAsOf: (time: string) =>
    t("web.audit-copy.auditCopy.inHumAsOf", { time }),
} as const;
