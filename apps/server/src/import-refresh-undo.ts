import type { ImportKeptReason, ImportReport } from "@hum/session";
import type { decideRefresh, RefreshRecord } from "./import-refresh.ts";
import type { UndoPlan } from "./import-undo.ts";

type Refresh = Extract<
  ReturnType<typeof decideRefresh>["outcomes"][number],
  { kind: "refreshed" }
>;
type Values = RefreshRecord<string>["values"];

export interface RefreshBefore {
  id: string;
  kind: string;
  values: Values;
  /** An absent field is distinct from an explicit blank, including after JSON storage. */
  unset: (keyof Values)[];
  editedBy: string | null;
  undone: boolean;
}

/** Capture only the fields #1497 changed, after resolving new IDs. */
export function refreshBefore(
  decision: Refresh,
  record: RefreshRecord<string>,
): RefreshBefore {
  if (!record.id || record.id !== decision.id)
    throw new Error("Refresh record mismatch");
  const values: Values = {};
  const unset: (keyof Values)[] = [];
  for (const { field } of decision.differences) {
    const value = record.values[field];
    if (value === undefined) unset.push(field);
    else if (field === "links") values.links = record.values.links?.slice();
    else values[field] = record.values[field];
  }
  const { id, kind, editedBy, undone } = record;
  return { id, kind, values, unset, editedBy, undone };
}

type Batch = Pick<ImportReport, "id" | "undo_first" | "undone"> & {
  epoch: string;
  site_id: string;
  before: readonly RefreshBefore[];
};

type LiveRecord = RefreshRecord<string> & {
  cancelled?: boolean;
  access?: "Not invited" | "Invited" | "Signed in";
};

interface Snapshot {
  epoch: string;
  /** Own edits since the last import, and current links only (never move history). */
  records: readonly LiveRecord[];
  /** Required when removing parts. An empty list confirms no movements. */
  movements?: readonly { id: string; part: string }[];
}

function linksOf({ location, parent, links }: Values) {
  return [
    ...(links ?? []),
    ...(location ? [location] : []),
    ...(parent ? [parent] : []),
  ];
}

/**
 * Within one site snapshot, ask #1478 for its created-row plan with the
 * inverses projected first. The caller must discard any staged writes unless
 * ready. Only a ready result exposes operations for the quiet writer.
 */
export async function planRefreshUndo(
  batch: Batch,
  live: Snapshot,
  planCreated: (
    batchId: string,
    restore: readonly RefreshBefore[],
  ) => Promise<UndoPlan | null>,
) {
  if (batch.epoch !== live.epoch) return { state: "unavailable" } as const;
  if (batch.undone) return { state: "undone" } as const;
  if (batch.undo_first)
    return { state: "later", first: batch.undo_first } as const;
  const records = new Map(
    live.records
      .filter((r) => r.site_id === batch.site_id)
      .map((r) => [r.id, r]),
  );
  const edited: string[] = [];
  const restore: RefreshBefore[] = [];
  for (const before of batch.before) {
    const current = records.get(before.id);
    if (!current || current.kind !== before.kind || current.undone)
      return { state: "unavailable" } as const;
    if (current.editedBy !== null) {
      edited.push(current.id);
      continue;
    }
    const values = { ...current.values, ...before.values };
    for (const field of before.unset) delete values[field];
    records.set(current.id, { ...current, values });
    restore.push(before);
  }

  const created = await planCreated(batch.id, restore);
  if (!created) return { state: "unavailable" } as const;
  if (created.undo.state === "blocked")
    return { ...created.undo, linked: [], movements: [] } as const;
  if (created.undo.state !== "ready") return created.undo;

  // #1478 owns removal order, Retired assets and their parents. Extend its
  // dispositions for batches spanning kinds, including underlying locations.
  const keep = new Map<string, ImportKeptReason | "cancelled">(created.keep);
  const people: string[] = [];
  const gone = new Set(keep.keys());
  for (const id of created.remove) {
    const row = records.get(id);
    if (
      !row ||
      (row.kind === "person" && !row.access) ||
      (row.kind === "work order" && row.cancelled === undefined)
    )
      return { state: "unavailable" } as const;
    if (row.kind === "person" && row.access !== "Not invited") {
      people.push(id);
      continue;
    }
    if (row.kind === "work order" && row.cancelled) keep.set(id, "cancelled");
    gone.add(id);
  }
  for (const id of keep.keys()) {
    const row = records.get(id);
    if (!row) return { state: "unavailable" } as const;
    for (const link of linksOf(row.values))
      if (gone.has(link) && !keep.has(link)) keep.set(link, "linked");
  }

  const remove = created.remove.filter((id) => gone.has(id) && !keep.has(id));
  if (
    live.movements === undefined &&
    remove.some((id) => records.get(id)?.kind === "part")
  )
    return { state: "unavailable" } as const;
  const removed = new Set(remove);
  const movements = (live.movements ?? []).filter((m) => removed.has(m.part));
  const linked: string[] = [];
  for (const { id, values } of records.values()) {
    if (!gone.has(id) && linksOf(values).some((link) => gone.has(link)))
      linked.push(id);
  }
  if (linked.length || movements.length)
    return { state: "blocked", dependents: [], linked, movements } as const;
  return { state: "ready", restore, edited, remove, keep, people } as const;
}
