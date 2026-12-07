// Every word the audit trail shows (#74, DESIGN.md "Audit Trail (#56)").

const n = (value: number) => value.toLocaleString("en-US");
const plural = (value: number, one: string, many: string) =>
  `${n(value)} ${value === 1 ? one : many}`;

export const auditCopy = {
  auditTrail: "Audit trail",
  manage: "Manage",
  breadcrumb: "Breadcrumb",
  manageNav: "Manage",
  closeManageTray: "Close Manage",
  openManageTray: "Open Manage",
  subtitle: (site: string) =>
    `Every change at ${site}: who, when, and the value before and after. Entries are kept for good and can’t be edited.`,
  entries: (count: number) => plural(count, "entry", "entries"),
  matches: (count: number) => plural(count, "match", "matches"),
  asOf: (time: string) => `as of ${time}`,

  // Filter row.
  filters: "Filters",
  search: "Find by code or name",
  searchKey: "/",
  clearSearch: "Clear search",
  date: "Date",
  person: "Person",
  record: "Record",
  change: "Change",
  source: "Source",
  clear: (chip: string) => `Clear ${chip}`,
  dates: {
    any: "Any time",
    today: "Today",
    week: "Last 7 days",
    month: "Last 30 days",
  },
  anyone: "Anyone",
  anyRecord: "Any record",
  anyChange: "Any change",
  allSources: "All sources",
  sourceChip: (picked: readonly string[]) =>
    picked.length === 0
      ? "Source: All"
      : picked.length <= 2
        ? `Source: ${picked.join(", ")}`
        : `Source: ${picked.length} sources`,
  moreFilters: (count: number) => `More filters (${count})`,

  // Ledger.
  ledgerLabel: (site: string) => `Audit trail for ${site}`,
  columns: {
    when: "When",
    who: "Who",
    record: "Record",
    change: "Change",
    beforeAfter: "Before → After",
  },
  today: "Today",
  dayHeader: (today: boolean, day: string) => (today ? `Today · ${day}` : day),
  moreFields: (count: number, first: string) =>
    `+${plural(count, "more field", "more fields")} · ${first}`,
  showing: (shown: number, total: number) =>
    `Showing ${n(shown)} of ${n(total)} · newest first`,
  loadOlder: "Load older entries",
  loading: "Loading…",
  olderFailed: "Couldn’t load older entries.",
  tryAgain: "Try again",
  allShown: (total: number) =>
    `That’s all ${plural(total, "entry", "entries")} for these filters.`,
  lookFurther: "Look further back",
  olderOffline: "Older entries load when you’re back online.",

  // Marks and the Was/Now block.
  madeOffline: "Made offline",
  companyWide: "Company-wide",
  was: "Was",
  hum: "Hum",
  now: "Now",
  confirmedAsRead: "confirmed as read",
  edited: "edited",
  cleared: "cleared",
  typedNotRead: "typed, not read",
  alsoAdded: "Also added",
  alreadyInHum: "Already in Hum",
  entered: "Entered",
  noChangeValues: "—",
  empty: "Empty",
  showFull: "Show full value",
  companyRole: (role: string) => `${role} (company)`,

  // Entry rail.
  entry: "Entry",
  closeEntry: "Close entry",
  who: "Who",
  when: "When",
  roleThen: (role: string, site: string) =>
    `${role} at ${site} when this happened`,
  receivedBy: (time: string) => `Received by Hum ${time}`,
  clockAhead: "Device clock was ahead; showing when Hum received it.",
  reason: "Reason",
  open: (record: string) => `Open ${record}`,
  locked: "Entries can’t be edited or deleted. Every entry is in the export.",

  // Export.
  exportCsv: "Export CSV",
  exportTitle: "Export audit trail",
  exportBody:
    "A CSV file with every entry that matches your filters. Entries stay in Hum after you export.",
  exportBodyLarge:
    "This is a large export, so Hum prepares it in the background. You can keep working or leave this page; you’ll get a download link here when the file is ready. Entries stay in Hum after you export.",
  summarySite: "Site",
  summaryFilters: "Filters",
  summaryEntries: "Entries",
  noFilters: "None",
  rowHas: "Each row has",
  rowFields: (admin: boolean) =>
    [
      "When made (site time and UTC)",
      "Received by Hum",
      "Made offline",
      "Company-wide",
      "Source",
      "Run",
      "Who and their role at the time",
      ...(admin ? ["Email"] : []),
      "Record code and name",
      "Change",
      "Field",
      "Was",
      "Now",
      "AI decision",
      "Reason",
    ].join(", "),
  zoneNote: (site: string, zone: string) =>
    `Times are ${site} time, ${zone}. Nobody can edit or delete an entry.`,
  timeZoneNote: (zone: string) =>
    `Times are in ${zone}, the site’s time zone. Each row adds UTC.`,
  cancel: "Cancel",
  exportNow: (count: number) => `Export ${plural(count, "entry", "entries")}`,
  prepare: (count: number) => `Prepare ${plural(count, "entry", "entries")}`,
  exporting: "Exporting…",
  exportFailed: "Couldn’t export. Nothing was lost; every entry is still kept.",
  exportOffline: "Export comes back when you’re online.",
  exportRefused: "You can no longer export this site’s audit trail.",
  downloaded: "Audit trail exported",
  preparingChip: "Preparing export…",
  preparingTitle: (count: number) =>
    `Preparing your export of ${plural(count, "entry", "entries")}`,
  preparingBody: (time: string) =>
    `Started ${time}. You can keep working or leave this page; we’ll tell you when it’s ready.`,
  readyTitle: "Your export is ready",
  readyBody: (count: number, time: string) =>
    `${plural(count, "entry", "entries")} · CSV · ${time}`,
  downloadCsv: "Download CSV",
  downloadAgain: "Download again",
  downloadOffline: "Download when you’re back online",
  readyToast: "Audit trail export is ready",
  readyToastAction: "Download",
  failedTitle: "Couldn’t prepare the export",
  failedBody: "Nothing was lost; every entry is still kept.",
  expiredTitle: "This download has expired",
  expiredBody: "Prepare it again with the same filters.",
  prepareAgain: "Prepare again",

  // States.
  noMatchTitle: "No changes match these filters",
  clearFilters: "Clear filters",
  noHits: (query: string) => `No entries for “${query}”`,
  noHitsBody:
    "Search looks at record codes and names. To find a person, use the Person filter.",
  newTitle: "No changes yet",
  newBody: (site: string) =>
    `When someone adds or changes an asset, location, person’s roles or a setting at ${site}, it shows here with the value before and after. Company-wide changes show here too.`,
  failedLoadTitle: "Couldn’t load the audit trail",
  failedLoadBody:
    "Hum didn’t hear back from the server. Nothing was lost; every entry is still kept.",
  offlineTitle: "No connection",
  offlineBody: (time: string) =>
    `Showing entries loaded before ${time}. New entries and Export come back when you’re online.`,
  offlineNothing:
    "The audit trail loads when you’re back online. Nothing was lost; every entry is still kept.",
  refusedTitle: "Audit trail is for Managers and Admins",
  refusedBody: (site: string) =>
    `Your roles at ${site} changed, so this page closed. Ask an Admin if you need it back.`,

  // Filtered-empty sentences, built from the filters.
  filterSentence: {
    person: (name: string) => `${name} hasn’t made changes`,
    anyone: "No one has made changes",
    noSource: (sources: string, site: string) =>
      `No ${sources} has made changes at ${site}`,
    kind: (kind: string) => ` to ${kind.toLowerCase()}`,
    source: (sources: string) => ` from ${sources}`,
    record: (record: string) => ` on ${record}`,
    when: {
      any: "",
      today: " today",
      week: " in the last 7 days",
      month: " in the last 30 days",
    },
  },

  // Record Activity.
  activity: "Activity",
  activityCount: (count: number) => `Activity · ${n(count)}`,
  activityLabel: (record: string) => `Activity on ${record}`,
  activityLoading: "Loading activity",
  activityFailed: "Couldn’t load activity.",
  kind: "Kind",
  kindChip: (kind: string | null) => `Kind: ${kind ?? "All"}`,
  all: "All",
  emptyKindTitle: "No changes of this kind",
  emptyKind: (kind: string, record: string) =>
    `No ${kind.toLowerCase()} on ${record} yet. They show here when they are.`,
  showAll: "Show all activity",
  openInTrail: "Open in audit trail",
  noActivity: "No activity yet.",
  inHumAsOf: (time: string) => `In Hum · as of ${time}`,
} as const;
