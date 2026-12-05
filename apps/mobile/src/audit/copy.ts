import type { AuditKind, AuditSource } from "./types.ts";

const grouped = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many: string) =>
  `${grouped(n)} ${n === 1 ? one : many}`;

/** Every word the audit trail and record Activity show on the phone (DESIGN.md #56). */
export const trail = {
  title: "Audit trail",
  back: "Manage",
  subtitle: (site: string) =>
    `Every change at ${site}: who, when, and the value before and after. Entries are kept for good and can’t be edited.`,
  entries: (n: number) => plural(n, "entry", "entries"),
  asOf: (time: string) => ` · as of ${time}`,
  matches: (n: number) => plural(n, "match", "matches"),
  search: "Find by code or name",
  clearSearch: "Clear search",
  loading: "Loading the audit trail",
  loadingOlder: "Loading older entries",
  olderFailed: "Couldn’t load older entries.",
  tryAgain: "Try again",
  end: (n: number) =>
    `That’s all ${plural(n, "entry", "entries")} for these filters.`,
  lookFurther: "Look further back",
  olderOffline: "Older entries load when you’re back online.",
  offlineLead: "No connection",
  offlineBody: (time: string) =>
    `Showing entries loaded before ${time}. New entries and Export come back when you’re online.`,
  offlineNothing:
    "The audit trail loads when you’re back online. Nothing was lost; every entry is still kept.",
  refreshFailed: "Couldn’t refresh activity.",
  showingLoaded: (time: string) => `Showing what was loaded at ${time}.`,
  errorTitle: "Couldn’t load the audit trail",
  errorBody:
    "Hum didn’t hear back from the server. Nothing was lost; every entry is still kept.",
  emptyTitle: "No changes yet",
  emptyBody: (site: string) =>
    `When someone adds or changes an asset, location, person’s roles or a setting at ${site}, it shows here with the value before and after. Company-wide changes show here too.`,
  noMatchTitle: "No changes match these filters",
  clearFilters: "Clear filters",
  noHitsTitle: (q: string) => `No entries for “${q}”`,
  noHitsBody:
    "Search looks at record codes and names. To find a person, use the Person filter.",
  today: "Today",
};

export const filters = {
  date: "Date",
  person: "Person",
  record: "Record",
  change: "Change",
  source: "Source",
  all: "All",
  anyone: "Anyone",
  allRecords: "All records",
  allChanges: "All changes",
  allSources: "All sources",
  done: "Done",
  clear: (label: string) => `Clear ${label}`,
  chip: (label: string, value: string) => `${label}: ${value}`,
  sources: (picked: readonly AuditSource[]) =>
    picked.length === 0
      ? "All"
      : picked.length <= 2
        ? picked.join(", ")
        : `${picked.length} sources`,
  ranges: {
    any: "Any time",
    today: "Today",
    week: "Last 7 days",
    month: "Last 30 days",
  },
  rangePhrase: {
    any: "",
    today: "today",
    week: "in the last 7 days",
    month: "in the last 30 days",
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
  if (auto.length > 0 && auto.length === parts.sources.length && !parts.person)
    return `No ${auto.map((s) => s.toLowerCase()).join(" or ")} has made changes at ${parts.site}${when ? ` ${when}` : ""}.`;
  const bits = [
    parts.person ? `by ${parts.person}` : null,
    parts.kind ? `to ${parts.kind.toLowerCase()}` : null,
    parts.record ? `on ${parts.record}` : null,
    when || null,
  ].filter(Boolean);
  return bits.length === 0
    ? `Nothing at ${parts.site} matches.`
    : `No changes ${bits.join(" ")}.`;
}

export const entry = {
  title: "Entry",
  back: "Back",
  who: "Who",
  when: "When",
  source: "Source",
  reason: "Reason",
  record: "Record",
  madeOffline: "Made offline",
  companyWide: "Company-wide",
  company: (role: string) => `${role} (company)`,
  roleThen: (role: string, site: string) =>
    `${role} at ${site} when this happened`,
  received: (when: string) => `Received by Hum ${when}`,
  clockAhead: "Device clock was ahead; showing when Hum received it.",
  quoted: (reason: string) => `“${reason}”`,
  lock: "Entries can’t be edited or deleted. Every entry is in the export.",
  was: "Was",
  now: "Now",
  alreadyInHum: "Already in Hum",
  entered: "Entered",
  empty: "Empty",
  showFull: "Show full value",
  moreFields: (n: number, first: string) =>
    `+${plural(n, "more field", "more fields")} · ${first}`,
  open: (name: string) => `Open ${name}`,
};

export const activity = {
  activity: "Activity",
  count: (n: number) => `Activity · ${grouped(n)}`,
  all: "All",
  chip: (label: string, n: number) => `${label} ${grouped(n)}`,
  kinds: "Kind of change",
  onPhone: "On this phone, not sent yet",
  inHum: (time: string) => `In Hum · as of ${time}`,
  queuedNote: "Goes into the audit trail when Hum receives it.",
  review: "Review in Conflict Inbox",
  reviewLater: "The Conflict Inbox is coming in a later version.",
  openTrail: "Open in audit trail",
  noCache:
    "Activity shows once this phone has opened it with a connection. Changes made on this phone show above.",
  noKindTitle: "No changes of this kind",
  noKind: (kind: string, name: string) => {
    switch (kind) {
      case "Field edits":
      case "Fields":
      case "Details":
        return `No ${kind.toLowerCase()} have been made on ${name}. They show here when they are.`;
      case "State and moves":
        return `${name} hasn’t changed state or moved. Changes show here when it does.`;
      case "Flags":
        return `No flags have been raised on ${name}. They show here when they are.`;
      case "Conflicts":
        return `No conflicts have been settled on ${name}. They show here when they are.`;
      case "Roles and access":
        return `${name}’s roles and access haven’t changed. Changes show here when they do.`;
      default:
        return `No ${kind.toLowerCase()} changes on ${name} yet. They show here when they happen.`;
    }
  },
  showAll: "Show all activity",
};

/** Words for this phone's own changes, before Hum has them. */
export const local = {
  added: "Added",
  edited: "Edited",
  removed: "Removed",
  state: "State changed",
  moved: "Moved",
  retired: "Retired",
  restored: "Restored",
  priority: "Priority changed",
  fields: {
    name: "Name",
    code: "Code",
    make: "Make",
    model: "Model",
    serial_number: "Serial number",
    installed_on: "Installed",
    asset_type_id: "Asset type",
    field_values: "Type fields",
    parent_id: "Parent",
    location_id: "Location",
    state: "Asset state",
    criticality: "Criticality",
    reason: "Reason",
    priority: "Priority",
  } as Record<string, string>,
  changedValues: "Changed",
};

export const exporting = {
  action: "Export",
  title: "Export audit trail",
  body: "A CSV file with every entry that matches your filters. Entries stay in Hum after you export.",
  largeBody:
    "This is a large export, so Hum prepares it in the background. You can keep working or leave this page; you’ll get a download link here when the file is ready. Entries stay in Hum after you export.",
  summary: (site: string, filters: readonly string[], count: number) =>
    `Site: ${site}\nFilters: ${filters.join(" · ") || "None"}\nEntries: ${grouped(count)}`,
  rowFields: (admin: boolean) =>
    `Each row has: When made (site time and UTC), Received by Hum, Made offline, Company-wide, Source, Run, Who and their role at the time${admin ? ", Email" : ""}, Record code and name, Change, Field, Was, Now, AI decision, Reason.`,
  timeZone: (zone: string) =>
    `Times are in ${zone}, with UTC alongside in each row.`,
  cancel: "Cancel",
  now: (n: number) => `Export ${plural(n, "entry", "entries")}`,
  prepare: (n: number) => `Prepare ${plural(n, "entry", "entries")}`,
  fileTitle: "hum-audit.csv",
  preparingChip: "Preparing export…",
  preparingTitle: (n: number) =>
    `Preparing your export of ${plural(n, "entry", "entries")}`,
  preparingBody: (time: string) =>
    `Started ${time}. You can keep working or leave this page; we’ll tell you when it’s ready.`,
  readyTitle: "Your export is ready",
  readyBody: (n: number, time: string) =>
    `${plural(n, "entry", "entries")} · CSV · ${time}`,
  download: "Download CSV",
  downloadAgain: "Download again",
  downloadOffline: "Download when you’re back online",
  readyBanner: "Audit trail export is ready",
  readyAction: "Download",
  dismiss: "Dismiss",
  failedTitle: "Couldn’t prepare the export",
  failedBody: "Nothing was lost; every entry is still kept.",
  expiredTitle: "This download has expired",
  expiredBody: "Prepare it again with the same filters.",
  prepareAgain: "Prepare again",
  couldNotStart:
    "Hum didn’t hear back from the server, so nothing was exported. Try again when you’re online.",
  ok: "OK",
};
