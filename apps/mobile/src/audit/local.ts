import { t } from "@hum/i18n/mobile";
import {
  assetStateLabels,
  criticalityText,
  isAssetState,
  parseAssetCommand,
  parsePriorityChange,
} from "@hum/session";
import type { Json, RefusalReason } from "@hum/sync";
import type { OutboxEntry, SyncState } from "@hum/sync/device";
import { local } from "./copy.ts";

/** One change this phone made to a record that isn't in Hum's trail yet. */
export interface LocalEdit {
  id: string;
  state: Exclude<SyncState, "synced">;
  title: string;
  madeAt: string;
  fields: { label: string; now: string | null }[];
  /** Why Hum refused it, in plain words. */
  refusal: string | null;
}

export interface LocalWords {
  /** A record's name for an id the change carries (a parent, a location, a type). */
  nameOf: (id: string) => string | null;
  refusal: (reason: RefusalReason, detail: string | null) => string;
}

const placeFields = new Set(["parent_id", "location_id", "asset_type_id"]);

function valueText(
  field: string,
  value: Json | undefined,
  words: LocalWords,
): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (placeFields.has(field))
    return typeof value === "string" ? words.nameOf(value) : null;
  if (field === "state" && isAssetState(value)) return assetStateLabels[value];
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean")
    return value
      ? t("mobile.audit.local.valueText")
      : t("mobile.audit.local.valueText.2");
  return local.changedValues;
}

function fieldRows(
  fields: Record<string, Json>,
  words: LocalWords,
): LocalEdit["fields"] {
  // Ids and keys never show (DESIGN.md #56): only fields with a label.
  return Object.entries(fields).flatMap(([field, value]) => {
    const label = local.fields[field];
    return label ? [{ label, now: valueText(field, value, words) }] : [];
  });
}

function describe(
  entry: OutboxEntry,
  words: LocalWords,
): Pick<LocalEdit, "title" | "fields"> {
  const { change } = entry;
  if (change.op === "create")
    return { title: local.added, fields: fieldRows(change.fields, words) };
  if (change.op === "remove") return { title: local.removed, fields: [] };
  if (change.op === "update")
    return { title: local.edited, fields: fieldRows(change.fields, words) };
  if (change.table === "pm" && change.fields.kind === "skip")
    return {
      title: local.skip,
      fields:
        typeof change.fields.reason === "string"
          ? [{ label: local.fields.reason ?? "", now: change.fields.reason }]
          : [],
    };
  const priority = parsePriorityChange(change.fields);
  if (priority)
    return {
      title: local.priority,
      fields: [
        {
          label: local.fields.priority ?? "",
          now: t("mobile.audit.local.describe.fields.now", { to: priority.to }),
        },
        { label: local.fields.reason ?? "", now: priority.reason },
      ],
    };
  const command = parseAssetCommand(change.fields);
  if (!command) return { title: local.edited, fields: [] };
  const reason =
    "reason" in command && command.reason
      ? [{ label: local.fields.reason ?? "", now: command.reason }]
      : [];
  switch (command.kind) {
    case "state":
      return {
        title: local.state,
        fields: [
          {
            label: local.fields.state ?? "",
            now: assetStateLabels[command.to],
          },
          ...reason,
        ],
      };
    case "move":
      return {
        title: local.moved,
        fields: [
          {
            label: local.fields.location_id ?? "",
            now: words.nameOf(command.to.parent_id ?? command.to.location_id),
          },
        ],
      };
    case "retire":
      return { title: local.retired, fields: reason };
    case "restore":
      return { title: local.restored, fields: reason };
    case "score":
      return {
        title: local.edited,
        fields: [
          {
            label: local.fields.criticality ?? "",
            now: criticalityText(command.to),
          },
        ],
      };
  }
}

/**
 * This phone's changes to one record that Hum hasn't put in its trail:
 * unsent ones in their outbox state (Saved on device, Queued, Uploading),
 * applied ones until Hum's copy arrives (Uploading), the same states the
 * record's sync state reads, and refused ones (Needs
 * review), newest first. The phone's store is one person's on one server
 * (Foundation rule 8), so these are only ever the person's own.
 */
export function localEditsFor(
  outbox: readonly OutboxEntry[],
  record: { table: string; id: string; siteId: string },
  words: LocalWords,
): LocalEdit[] {
  return outbox
    .flatMap((entry): LocalEdit[] => {
      const { change, receipt } = entry;
      if (
        change.table !== record.table ||
        change.record_id !== record.id ||
        change.site_id !== record.siteId
      )
        return [];
      const refused = receipt?.outcome === "refused" ? receipt : null;
      const state = refused
        ? "needs_review"
        : entry.awaitingCopy
          ? "uploading"
          : entry.state;
      if (state === "sent") return [];
      return [
        {
          id: change.change_id,
          state,
          madeAt: change.made_at,
          refusal: refused
            ? words.refusal(refused.reason, refused.detail ?? null)
            : null,
          ...describe(entry, words),
        },
      ];
    })
    .reverse();
}
