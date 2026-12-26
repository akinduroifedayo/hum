import { isDeepStrictEqual } from "node:util";

type Kind = "asset" | "location" | "work order" | "part" | "PM" | "person";
type Details = { title: string; note: string };
type Field = keyof Details;
export type Editor =
  | "person"
  | "accepted proposal"
  | "agent"
  | "integration"
  | "automation";
type Attributes =
  | { kind: "asset"; retired: boolean }
  | { kind: "work order"; cancelled: boolean }
  | { kind: "part"; quantity: number; cost: number }
  | { kind: "PM"; switchedOn: boolean }
  | { kind: "person"; access: "Not invited" | "Invited" | "Signed in" }
  | { kind: "location" };

export type Row<Link = number> = {
  sourceId: string;
  details: Details;
  attributes: Attributes;
  links?: readonly Link[];
  omit?: boolean;
  error?: string;
};

type SourceLink = { kind: Kind; sourceId: string };
export type MappedRow = Row<number | SourceLink>;

type Entry = {
  id: number;
  source: string;
  sourceId: string;
  details: Details;
  attributes: Attributes;
  links: readonly number[];
  edit: { by: Editor; at: number } | null;
  fieldVersions: Record<Field, number>;
  undone: boolean;
};

type Difference =
  | { field: Field; inHum: string; inFile: string }
  | { field: "links"; inHum: readonly number[]; inFile: readonly number[] };
type RowOutcome =
  | { kind: "new" | "refreshed" | "matched"; id: number }
  | { kind: "skipped"; id: number; by: Editor; differences: Difference[] }
  | { kind: "left out" }
  | { kind: "error"; reason: string; rows?: number[] };

type Change =
  | { kind: "created"; id: number }
  | { kind: "refreshed"; before: Entry };
/** `first` names the sources this batch was the first to load. */
type Batch = { id: number; first: string[]; changes: Change[] };
type StockMovement = { kind: "stock movement"; id: number; part: number };
type Undo =
  | { kind: "out of order" }
  | { kind: "blocked"; dependents: (number | StockMovement)[] }
  | {
      kind: "undone";
      removed: number[];
      restored: number[];
      kept: number[];
      edited: number[];
      people: number[];
    };

function identity(source: string, kind: Kind, id: string) {
  return JSON.stringify([source, kind, id]);
}

function differences(current: Details, incoming: Details) {
  const fields: Field[] = ["title", "note"];
  return fields
    .filter((field) => current[field] !== incoming[field])
    .map((field) => ({
      field,
      inHum: current[field],
      inFile: incoming[field],
    }));
}

function writeDetails(entry: Entry, details: Details, at: number): Entry {
  const fieldVersions = { ...entry.fieldVersions };
  for (const { field } of differences(entry.details, details))
    fieldVersions[field] = at;
  return { ...entry, details, fieldVersions };
}

export class ImportModel {
  private readonly records = new Map<number, Entry>();
  private readonly history: Batch[] = [];
  /**
   * Whether each source has an identifying column, not which one. A changed
   * column is covered on the real routes, by "a record kept from a later
   * import holds how its source is identified" in import-undo-1478.test.ts.
   */
  private readonly identifyingColumns = new Map<string, boolean>();
  private readonly stockMovements: StockMovement[] = [];
  private clock = 0;
  private nextId = 0;
  readonly audit: {
    action: "import" | "refresh" | "undo";
    actor: string;
    batch: number;
  }[] = [];
  readonly events: { id: number; by: Editor }[] = [];

  get(id: number): Entry {
    const entry = this.records.get(id);
    if (!entry) throw new Error(`Unknown record ${id}`);
    return entry;
  }

  all(): Entry[] {
    return [...this.records.values()];
  }

  add(source: string, row: Row): number {
    const id = ++this.nextId;
    const at = ++this.clock;
    const attributes =
      row.attributes.kind === "PM"
        ? { ...row.attributes, switchedOn: false }
        : row.attributes;
    this.records.set(id, {
      id,
      source,
      sourceId: row.sourceId,
      details: row.details,
      attributes,
      links: row.links ?? [],
      edit: null,
      undone: false,
      fieldVersions: { title: at, note: at },
    });
    return id;
  }

  edit(
    id: number,
    by: Editor,
    details: Partial<Details>,
    attributes = this.get(id).attributes,
    links = this.get(id).links,
  ) {
    const current = this.get(id);
    const at = ++this.clock;
    const entry = writeDetails(current, { ...current.details, ...details }, at);
    this.records.set(id, { ...entry, attributes, links, edit: { by, at } });
    this.events.push({ id, by });
  }

  stockMovement(id: number, quantity: number, cost: number) {
    const entry = this.get(id);
    if (entry.attributes.kind !== "part") throw new Error("Expected a part");
    this.records.set(id, {
      ...entry,
      attributes: { kind: "part", quantity, cost },
    });
    const movement = this.stockMovements.length + 1;
    this.stockMovements.push({
      kind: "stock movement",
      id: movement,
      part: id,
    });
    return movement;
  }

  receivePhoneEdit(id: number, field: Field, seenAt: number, value: string) {
    const current = this.get(id);
    if (current.details[field] === value) return "matched";
    if (current.fieldVersions[field] > seenAt) return "Conflict Inbox";
    this.edit(id, "person", { [field]: value });
    return "applied";
  }

  load(
    source: string,
    hasIdentifyingColumn: boolean,
    mappedRows: readonly MappedRow[],
    actor: string,
  ) {
    const firstHadIdentifyingColumn = this.identifyingColumns.get(source);
    const seen = firstHadIdentifyingColumn !== undefined;
    if (seen && !hasIdentifyingColumn) {
      return { kind: "refused", reason: "missing identifying column" } as const;
    }
    if (firstHadIdentifyingColumn === false) {
      return {
        kind: "refused",
        reason: "source originally had no identifying column",
      } as const;
    }

    const index = new Map<string, number[]>();
    for (const entry of this.records.values()) {
      if (entry.source !== source || !entry.sourceId) continue;
      const key = identity(source, entry.attributes.kind, entry.sourceId);
      index.set(key, [...(index.get(key) ?? []), entry.id]);
    }
    const groups: { row: MappedRow; positions: number[]; conflict: boolean }[] =
      [];
    const identified = new Map<string, (typeof groups)[number]>();
    for (const [i, row] of mappedRows.entries()) {
      const key = identity(source, row.attributes.kind, row.sourceId);
      const repeatable = hasIdentifyingColumn && row.sourceId !== "";
      const existing = repeatable ? identified.get(key) : undefined;
      if (existing) {
        existing.positions.push(i + 1);
        existing.conflict ||= !isDeepStrictEqual(existing.row, row);
      } else {
        const group = { row, positions: [i + 1], conflict: false };
        groups.push(group);
        if (repeatable) identified.set(key, group);
      }
    }

    const batch: Batch = {
      id: ++this.clock,
      first: seen ? [] : [source],
      changes: [],
    };
    const outcomes = groups.map(({ row, positions, conflict }): RowOutcome => {
      const key = identity(source, row.attributes.kind, row.sourceId);
      if (conflict)
        return {
          kind: "error",
          reason: "conflicting rows for source ID",
          rows: positions,
        };
      if (row.omit) return { kind: "left out" };
      if (row.error) return { kind: "error", reason: row.error };
      if (hasIdentifyingColumn && !row.sourceId)
        return { kind: "error", reason: "missing source ID" };
      const matches = hasIdentifyingColumn ? (index.get(key) ?? []) : [];
      if (matches.length > 1)
        return { kind: "error", reason: "ambiguous source ID" };
      const [id] = matches;
      const mappedLinks = row.links?.map((link) => {
        if (typeof link === "number") return link;
        const targets = index.get(identity(source, link.kind, link.sourceId));
        return targets?.length === 1 ? targets[0] : undefined;
      });
      if (mappedLinks?.some((link) => link === undefined)) {
        return { kind: "error", reason: "unresolved source link" };
      }
      const links = mappedLinks?.filter((link) => link !== undefined);
      if (id === undefined) {
        const created = this.add(source, {
          ...row,
          sourceId: hasIdentifyingColumn ? row.sourceId : "",
          links,
        });
        if (hasIdentifyingColumn) index.set(key, [created]);
        batch.changes.push({ kind: "created", id: created });
        return { kind: "new", id: created };
      }

      const current = this.get(id);
      const refreshedLinks = links ?? current.links;
      const diff: Difference[] = differences(current.details, row.details);
      if (
        refreshedLinks.length !== current.links.length ||
        refreshedLinks.some((id, i) => id !== current.links[i])
      ) {
        diff.push({
          field: "links",
          inHum: current.links,
          inFile: refreshedLinks,
        });
      }
      if (current.edit && !current.undone) {
        return { kind: "skipped", id, by: current.edit.by, differences: diff };
      }
      if (diff.length === 0 && !current.undone) return { kind: "matched", id };

      batch.changes.push({ kind: "refreshed", before: current });
      const refreshed = writeDetails(current, row.details, ++this.clock);
      this.records.set(id, {
        ...refreshed,
        links: refreshedLinks,
        edit: null,
        undone: false,
      });
      return { kind: "refreshed", id };
    });
    const missing = hasIdentifyingColumn
      ? [...index].flatMap(([key, ids]) => (identified.has(key) ? [] : ids))
      : [];
    if (!seen) this.identifyingColumns.set(source, hasIdentifyingColumn);
    this.history.push(batch);
    this.audit.push({
      action: seen ? "refresh" : "import",
      actor,
      batch: batch.id,
    });
    return { kind: "imported", batch: batch.id, outcomes, missing } as const;
  }

  /** The newest loads, one for each source, came in as one import: they go back together or not at all. */
  join(batches: readonly number[]): number {
    const parts = this.history.splice(-batches.length);
    const last = parts.at(-1);
    if (!last || parts.some(({ id }, i) => id !== batches[i]))
      throw new Error("Expected the newest batches, oldest first");
    this.history.push({
      id: last.id,
      first: parts.flatMap(({ first }) => first),
      changes: parts.flatMap(({ changes }) => changes),
    });
    return last.id;
  }

  undo(batchId: number, actor: string): Undo {
    const batch = this.history.at(-1);
    if (batch?.id !== batchId) return { kind: "out of order" };

    const created = new Set(
      batch.changes.flatMap((change) =>
        change.kind === "created" ? [change.id] : [],
      ),
    );
    const editedRefreshes = new Set<number>();
    const restoredLinks = new Map<number, readonly number[]>();
    const hiddenAgain = new Set<number>();
    for (const change of batch.changes) {
      if (change.kind !== "refreshed") continue;
      const { id, links, undone } = change.before;
      const edit = this.get(id).edit;
      if (edit && edit.at > batch.id) editedRefreshes.add(id);
      else {
        restoredLinks.set(id, links);
        if (undone) hiddenAgain.add(id);
      }
    }

    const kept = new Set<number>();
    const people: number[] = [];
    for (const id of created) {
      const { attributes } = this.get(id);
      if (attributes.kind === "person" && attributes.access !== "Not invited")
        people.push(id);
      if (
        (attributes.kind === "asset" && attributes.retired) ||
        (attributes.kind === "work order" && attributes.cancelled)
      )
        kept.add(id);
    }
    for (const id of kept) {
      for (const target of this.get(id).links) {
        if (created.has(target)) kept.add(target);
      }
    }

    const removed = new Set(
      [...created].filter((id) => !kept.has(id) && !people.includes(id)),
    );
    // A kept record is hidden, so nothing made since may still name it. Nor
    // one the batch had brought back, except what stayed hidden with it.
    const gone = new Set([...removed, ...kept]);
    const dependents = this.all()
      .filter((entry) => {
        const links = restoredLinks.get(entry.id) ?? entry.links;
        if (gone.has(entry.id) || hiddenAgain.has(entry.id)) return false;
        return links.some(
          (id) => gone.has(id) || (hiddenAgain.has(id) && !entry.undone),
        );
      })
      .map((entry) => entry.id);
    const movements = this.stockMovements.filter(({ part }) =>
      removed.has(part),
    );
    if (dependents.length || movements.length)
      return { kind: "blocked", dependents: [...dependents, ...movements] };

    const edited: number[] = [];
    const restored: number[] = [];
    for (const change of batch.changes) {
      if (change.kind === "created") {
        const { id } = change;
        if (kept.has(id))
          this.records.set(id, { ...this.get(id), undone: true });
        else if (removed.has(id)) this.records.delete(id);
        continue;
      }

      const { before } = change;
      const current = this.get(before.id);
      if (editedRefreshes.has(before.id)) {
        edited.push(before.id);
        continue;
      }
      const restoredEntry = writeDetails(current, before.details, ++this.clock);
      this.records.set(before.id, {
        ...restoredEntry,
        links: before.links,
        edit: before.edit,
        undone: before.undone,
      });
      restored.push(before.id);
    }
    this.history.pop();
    // With nothing left to match, the source may be read another way.
    for (const first of batch.first)
      if (!this.all().some(({ source }) => source === first))
        this.identifyingColumns.delete(first);
    this.audit.push({ action: "undo", actor, batch: batch.id });
    return {
      kind: "undone",
      removed: [...removed],
      restored,
      kept: [...kept],
      edited,
      people,
    };
  }
}
