import type { RefreshRecord } from "./import-refresh.ts";

/** A record in Hum as the undo finds it, one an undo hid too. */
export interface PlacedRecord {
  /** A work order stands nowhere in the tree: what it is on never changes. */
  kind: "asset" | "location" | "part" | "work_order";
  id: string;
  parent_id: string | null;
  location_id: string | null;
  retired: boolean;
  undone: boolean;
}

type Place = Pick<PlacedRecord, "parent_id" | "location_id">;

/** One record the batch refreshed, as it was just before. */
export interface RefreshBefore {
  kind: PlacedRecord["kind"];
  id: string;
  /** Only what the refresh changed: a link by its id, a blank as null. */
  values: RefreshRecord<string>["values"];
  /** When an earlier undo hid it. The refresh brought it back. */
  undone_at: string | null;
  /** Whether anyone changed its own details in Hum since the refresh, even if they put them back. */
  edited: boolean;
}

export interface RefreshUndoPlan {
  /** To put back, each after what it goes under. */
  restore: RefreshBefore[];
  /** Left as they are (rule 16). */
  edited: string[];
  /** Where each one put back will be, and what goes along with it. */
  placed: Map<string, Place>;
  /** What stands where Hum's tree can't take a record back: `link` is that record. */
  inTheWay: { id: string; link: string }[];
}

/**
 * Which refreshed records an undo puts back, and where that leaves them. What
 * depends on the batch is judged after this, on the places given here. Null
 * when a record or a place it had isn't there to put back.
 */
export function planRefreshUndo(
  before: readonly RefreshBefore[],
  live: readonly PlacedRecord[],
  created: ReadonlySet<string>,
): RefreshUndoPlan | null {
  const records = new Map(live.map((r) => [r.id, r]));
  const placed = new Map<string, Place>();
  const edited: string[] = [];
  const restore: RefreshBefore[] = [];
  for (const was of before) {
    const now = records.get(was.id);
    if (!now || now.kind !== was.kind || now.undone) return null;
    if (was.edited) {
      edited.push(was.id);
      continue;
    }
    if (was.kind === "part" || was.kind === "work_order") {
      restore.push(was);
      continue;
    }
    const { parent = now.parent_id, location = now.location_id } = was.values;
    if ([parent, location].some((id) => id && !records.has(id))) return null;
    placed.set(was.id, { parent_id: parent, location_id: location });
    restore.push(was);
  }

  // An asset the batch made is where the one above it is. If that goes back
  // and this one is kept, it goes along.
  for (const { id, kind, parent_id, location_id } of live) {
    if (kind !== "asset" || !created.has(id)) continue;
    let above = parent_id;
    while (above && created.has(above))
      above = records.get(above)?.parent_id ?? null;
    const at = above ? placed.get(above) : undefined;
    if (at && at.location_id !== location_id)
      placed.set(id, { parent_id, location_id: at.location_id });
  }

  const aboveOf = (id: string) =>
    (placed.get(id) ?? records.get(id))?.parent_id ?? null;
  /** Every record above one, once put back. It ends with the record itself in a loop. */
  const pathOf = (id: string) => {
    const path = new Set<string>();
    for (let at = aboveOf(id); at && !path.has(at); at = aboveOf(at)) {
      path.add(at);
      if (at === id) break;
    }
    return path;
  };

  const childrenOf = new Map<string, PlacedRecord[]>();
  for (const child of live) {
    if (!child.parent_id) continue;
    const siblings = childrenOf.get(child.parent_id);
    if (siblings) siblings.push(child);
    else childrenOf.set(child.parent_id, [child]);
  }
  const inTheWay: RefreshUndoPlan["inTheWay"] = [];
  for (const { id, kind } of restore) {
    const at = placed.get(id);
    const path = pathOf(id);
    const stands = (other: string | undefined) =>
      other !== undefined && !placed.has(other) && !created.has(other);
    if (path.has(id))
      for (const other of path)
        if (stands(other)) inTheWay.push({ id: other, link: id });
    if (kind !== "asset" || !at) continue;
    const parent = at.parent_id ? records.get(at.parent_id) : undefined;
    if (
      parent &&
      stands(parent.id) &&
      (parent.location_id !== at.location_id ||
        (parent.retired && !records.get(id)?.retired))
    )
      inTheWay.push({ id: parent.id, link: id });
    for (const child of childrenOf.get(id) ?? [])
      if (stands(child.id) && child.location_id !== at.location_id)
        inTheWay.push({ id: child.id, link: id });
  }

  // Hum checks for a loop at each write, so what is above goes back first.
  const depth = new Map(restore.map(({ id }) => [id, pathOf(id).size]));
  restore.sort(
    (a, b) =>
      Number(a.kind === "asset") - Number(b.kind === "asset") ||
      (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0),
  );
  return { restore, edited, placed, inTheWay };
}
