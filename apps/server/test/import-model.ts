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

export type Row = {
  sourceId: string;
  details: Details;
  attributes: Attributes;
  links?: readonly number[];
  omit?: boolean;
  error?: string;
};

type Entry = {
  id: number;
  source: string;
  sourceId: string;
  details: Details;
  attributes: Attributes;
  links: readonly number[];
  createdAt: number;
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
  | { kind: "error"; reason: string };

type Change =
  | { kind: "created"; id: number }
  | { kind: "refreshed"; before: Entry };
type Batch = { id: number; changes: Change[] };
type Undo =
  | { kind: "out of order" }
  | { kind: "blocked"; dependents: number[] }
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
  private readonly seenFiles = new Set<string>();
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
      createdAt: at,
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
  ) {
    const current = this.get(id);
    const at = ++this.clock;
    const entry = writeDetails(current, { ...current.details, ...details }, at);
    this.records.set(id, { ...entry, attributes, edit: { by, at } });
    this.events.push({ id, by });
  }

  stockMovement(id: number, quantity: number, cost: number) {
    const entry = this.get(id);
    if (entry.attributes.kind !== "part") throw new Error("Expected a part");
    this.records.set(id, {
      ...entry,
      attributes: { kind: "part", quantity, cost },
    });
  }

  receivePhoneEdit(id: number, field: Field, seenAt: number, value: string) {
    const current = this.get(id);
    if (current.details[field] === value) return "matched";
    if (current.fieldVersions[field] > seenAt) return "Conflict Inbox";
    this.edit(id, "person", { [field]: value });
    return "applied";
  }

  // Rows represent logical records after file parsing and mapping.
  load(
    source: string,
    hasIdentifyingColumn: boolean,
    rows: readonly Row[],
    actor: string,
  ) {
    const seen = this.seenFiles.has(source);
    if (seen && !hasIdentifyingColumn) {
      return { kind: "refused", reason: "missing identifying column" } as const;
    }

    const index = new Map<string, number[]>();
    for (const entry of this.records.values()) {
      if (entry.source !== source || !entry.sourceId) continue;
      const key = identity(source, entry.attributes.kind, entry.sourceId);
      index.set(key, [...(index.get(key) ?? []), entry.id]);
    }
    const batch: Batch = { id: ++this.clock, changes: [] };
    const present = new Set<string>();
    const outcomes = rows.map((row): RowOutcome => {
      const key = identity(source, row.attributes.kind, row.sourceId);
      present.add(key);
      if (row.omit) return { kind: "left out" };
      if (row.error) return { kind: "error", reason: row.error };
      if (hasIdentifyingColumn && !row.sourceId)
        return { kind: "error", reason: "missing source ID" };
      const matches = hasIdentifyingColumn ? (index.get(key) ?? []) : [];
      if (matches.length > 1)
        return { kind: "error", reason: "ambiguous source ID" };
      const [id] = matches;
      if (id === undefined) {
        const created = this.add(
          source,
          hasIdentifyingColumn ? row : { ...row, sourceId: "" },
        );
        batch.changes.push({ kind: "created", id: created });
        return { kind: "new", id: created };
      }

      const current = this.get(id);
      const links = row.links ?? current.links;
      const diff: Difference[] = differences(current.details, row.details);
      if (
        links.length !== current.links.length ||
        links.some((id, i) => id !== current.links[i])
      ) {
        diff.push({ field: "links", inHum: current.links, inFile: links });
      }
      if (current.edit && !current.undone) {
        return { kind: "skipped", id, by: current.edit.by, differences: diff };
      }
      if (diff.length === 0 && !current.undone) return { kind: "matched", id };

      batch.changes.push({ kind: "refreshed", before: current });
      const refreshed = writeDetails(current, row.details, ++this.clock);
      this.records.set(id, { ...refreshed, links, edit: null, undone: false });
      return { kind: "refreshed", id };
    });
    const missing = hasIdentifyingColumn
      ? [...index].flatMap(([key, ids]) => (present.has(key) ? [] : ids))
      : [];
    this.seenFiles.add(source);
    this.history.push(batch);
    this.audit.push({
      action: seen ? "refresh" : "import",
      actor,
      batch: batch.id,
    });
    return { kind: "imported", batch: batch.id, outcomes, missing } as const;
  }

  undo(batchId: number, actor: string): Undo {
    const batch = this.history.at(-1);
    if (batch?.id !== batchId) return { kind: "out of order" };

    const created = new Set(
      batch.changes.flatMap((change) =>
        change.kind === "created" ? [change.id] : [],
      ),
    );
    const editedRefreshes = new Set(
      batch.changes.flatMap((change) => {
        if (change.kind !== "refreshed") return [];
        const { id } = change.before;
        const edit = this.get(id).edit;
        return edit && edit.at > batch.id ? [id] : [];
      }),
    );
    const dependents = this.all()
      .filter(
        (entry) =>
          (entry.createdAt > batch.id || editedRefreshes.has(entry.id)) &&
          !created.has(entry.id) &&
          entry.links.some((id) => created.has(id)),
      )
      .map((entry) => entry.id);
    if (dependents.length) return { kind: "blocked", dependents };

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

    const edited: number[] = [];
    const removed: number[] = [];
    const restored: number[] = [];
    for (const change of batch.changes) {
      if (change.kind === "created") {
        const { id } = change;
        if (kept.has(id))
          this.records.set(id, { ...this.get(id), undone: true });
        else if (!people.includes(id)) {
          this.records.delete(id);
          removed.push(id);
        }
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
    this.audit.push({ action: "undo", actor, batch: batch.id });
    return {
      kind: "undone",
      removed,
      restored,
      kept: [...kept],
      edited,
      people,
    };
  }
}
