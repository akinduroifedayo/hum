import assert from "node:assert/strict";
import test from "node:test";
import {
  type Editor,
  ImportModel,
  type MappedRow,
  type Row,
} from "./import-model.ts";

const asset = (sourceId: string, title = sourceId): Row => ({
  sourceId,
  details: { title, note: "Bay 4" },
  attributes: { kind: "asset", retired: false },
});

const actor = "import admin";

function load(
  model: ImportModel,
  mappedRows: readonly MappedRow[],
  source = "Old plant register",
) {
  const result = model.load(source, true, mappedRows, actor);
  assert.equal(result.kind, "imported");
  return result;
}

function newIds(result: ReturnType<typeof load>) {
  return result.outcomes.map((outcome) => {
    assert.equal(outcome.kind, "new");
    return outcome.id;
  });
}

function reconcile(
  result: ReturnType<typeof load>,
  expected: string[],
  missing: number[] = [],
) {
  assert.deepEqual(
    result.outcomes.map(({ kind }) => kind),
    expected,
  );
  assert.deepEqual(result.missing, missing);
}

test("source identity survives renames, rejects ambiguity, and requires a repeatable key", () => {
  const model = new ImportModel();
  const [pump] = newIds(load(model, [asset("asset-7", "Pump")]));
  const [otherPump] = newIds(
    load(model, [asset("asset-7", "Different pump")], "Other register"),
  );
  assert.ok(pump && otherPump);
  assert.deepEqual(load(model, [asset("asset-7", "Feed pump")]).outcomes, [
    { kind: "refreshed", id: pump },
  ]);
  assert.equal(model.get(otherPump).details.title, "Different pump");

  model.add("Old plant register", asset("asset-7", "Duplicate legacy ID"));
  const before = model.all();
  assert.deepEqual(load(model, [asset("asset-7")]).outcomes, [
    { kind: "error", reason: "ambiguous source ID" },
  ]);
  assert.deepEqual(model.all(), before);

  const unidentified = [asset("", "Unnumbered tank")];
  assert.equal(
    model.load("Loose sheet", false, unidentified, actor).kind,
    "imported",
  );
  const audit = [...model.audit];
  assert.deepEqual(model.load("Loose sheet", false, unidentified, actor), {
    kind: "refused",
    reason: "missing identifying column",
  });
  assert.deepEqual(model.audit, audit);
  assert.equal(model.all().length, 4);
});

test("identical identified rows create and refresh one record with one before image", () => {
  const model = new ImportModel();
  const base = asset("A", "base");
  const initial = load(model, [base, asset("A", "base")]);
  reconcile(initial, ["new"]);
  const [id] = newIds(initial);
  assert.ok(id);
  assert.equal(model.all().length, 1);

  const refresh = load(model, [asset("A", "one"), asset("A", "one")]);
  assert.deepEqual(refresh.outcomes, [{ kind: "refreshed", id }]);
  assert.equal(model.get(id).details.title, "one");
  assert.deepEqual(model.undo(refresh.batch, actor), {
    kind: "undone",
    removed: [],
    restored: [id],
    kept: [],
    edited: [],
    people: [],
  });
  assert.equal(model.get(id).details.title, "base");
});

test("competing rows count as one error and cannot write a false undo before image", () => {
  const model = new ImportModel();
  const [id, other] = newIds(
    load(model, [asset("A", "base"), asset("B", "other base")]),
  );
  assert.ok(id && other);
  const refresh = load(model, [
    asset("A", "one"),
    asset("B", "other refreshed"),
    asset("A", "two"),
  ]);
  const afterRefresh = model.get(id).details.title;
  const undo = model.undo(refresh.batch, actor);
  assert.equal(model.get(id).details.title, "base");
  assert.equal(afterRefresh, "base");
  assert.equal(model.get(other).details.title, "other base");
  assert.deepEqual(refresh.outcomes, [
    { kind: "error", reason: "conflicting rows for source ID", rows: [1, 3] },
    { kind: "refreshed", id: other },
  ]);
  assert.deepEqual(refresh.missing, []);
  assert.deepEqual(undo, {
    kind: "undone",
    removed: [],
    restored: [other],
    kept: [],
    edited: [],
    people: [],
  });
});

test("a source keeps its first identification choice and unidentified rows stay separate", () => {
  const model = new ImportModel();
  const row = asset("", "Unnumbered tank");
  const first = model.load("Loose sheet", false, [row, row], actor);
  assert.equal(first.kind, "imported");
  reconcile(first, ["new", "new"]);

  load(model, [asset("A", "Numbered tank")], "Numbered sheet");
  const before = model.all();
  const audit = [...model.audit];
  assert.deepEqual(
    model.load("Loose sheet", true, [asset("A", row.details.title)], actor),
    {
      kind: "refused",
      reason: "source originally had no identifying column",
    },
  );
  assert.deepEqual(model.load("Numbered sheet", false, [row], actor), {
    kind: "refused",
    reason: "missing identifying column",
  });
  assert.deepEqual(model.all(), before);
  assert.deepEqual(model.audit, audit);
});

test("record-level provenance skips the whole row and identifies each difference", () => {
  const model = new ImportModel();
  const editors: Editor[] = [
    "person",
    "accepted proposal",
    "agent",
    "integration",
    "automation",
  ];
  const rows = editors.map((by) => asset(by));
  const ids = newIds(load(model, [...rows, asset("steady"), asset("missing")]));
  const missing = ids.at(-1);
  assert.ok(missing);
  for (const [i, by] of editors.entries()) {
    const id = ids[i];
    assert.ok(id);
    model.edit(id, by, { note: "Bay 8" });
  }
  const before = model.all();
  const refresh = load(model, [
    ...rows.map((row) => ({
      ...row,
      details: { ...row.details, title: "New name" },
    })),
    asset("steady"),
    asset("new"),
    { ...asset("excluded"), omit: true },
    { ...asset("invalid"), error: "unmapped value" },
  ]);
  reconcile(
    refresh,
    [
      "skipped",
      "skipped",
      "skipped",
      "skipped",
      "skipped",
      "matched",
      "new",
      "left out",
      "error",
    ],
    [missing],
  );
  for (const [i, by] of editors.entries()) {
    assert.deepEqual(refresh.outcomes[i], {
      kind: "skipped",
      id: ids[i],
      by,
      differences: [
        { field: "title", inHum: by, inFile: "New name" },
        { field: "note", inHum: "Bay 8", inFile: "Bay 4" },
      ],
    });
  }
  assert.deepEqual(model.all().slice(0, before.length), before);
  assert.equal(model.all().length, before.length + 1);
});

test("surrounding activity allows refresh while stock and PM control stay in Hum", () => {
  const model = new ImportModel();
  const part: Row = {
    ...asset("seal"),
    attributes: { kind: "part", quantity: 2, cost: 90 },
  };
  const pm: Row = {
    ...asset("lubricate"),
    attributes: { kind: "PM", switchedOn: true },
  };
  const active: Row = { ...pm, sourceId: "inspect" };
  const base = load(model, [asset("drive"), part, pm, active]);
  const [drive, seal, lubricate, inspect] = newIds(base);
  assert.ok(drive && seal && lubricate && inspect);
  model.add("Hum", {
    ...asset("check"),
    attributes: { kind: "work order", cancelled: false },
    links: [drive],
  });
  model.add("Hum comments", { ...asset("comment"), links: [drive] });
  model.stockMovement(seal, 6, 120);
  model.edit(inspect, "person", {}, { kind: "PM", switchedOn: true });
  const refresh = load(model, [
    asset("drive", "Auxiliary drive"),
    {
      ...part,
      details: { title: "Sealing ring", note: "Bay 4" },
      attributes: { kind: "part", quantity: 40, cost: 1 },
    },
    { ...pm, details: { title: "Grease", note: "Bay 4" } },
    { ...active, attributes: { kind: "PM", switchedOn: false } },
  ]);
  reconcile(refresh, ["refreshed", "refreshed", "refreshed", "skipped"]);
  assert.equal(model.get(drive).details.title, "Auxiliary drive");
  assert.deepEqual(model.get(seal).attributes, {
    kind: "part",
    quantity: 6,
    cost: 120,
  });
  assert.deepEqual(model.get(lubricate).attributes, {
    kind: "PM",
    switchedOn: false,
  });
  assert.deepEqual(model.get(inspect).attributes, {
    kind: "PM",
    switchedOn: true,
  });

  model.stockMovement(seal, 5, 100);
  assert.deepEqual(model.undo(refresh.batch, actor), {
    kind: "undone",
    removed: [],
    restored: [drive, seal, lubricate],
    kept: [],
    edited: [],
    people: [],
  });
  assert.deepEqual(model.get(seal).attributes, {
    kind: "part",
    quantity: 5,
    cost: 100,
  });
  assert.equal(model.get(seal).details.title, "seal");
});

test("undo blocks atomically and names later dependents, including people references", () => {
  const model = new ImportModel();
  const batch = load(model, [
    asset("pump"),
    { ...asset("tech"), attributes: { kind: "person", access: "Not invited" } },
  ]);
  const [pump, tech] = newIds(batch);
  assert.ok(pump && tech);
  const dependent = model.add("Hum", {
    ...asset("repair"),
    attributes: { kind: "work order", cancelled: false },
    links: [pump, tech],
  });
  const before = model.all();
  assert.deepEqual(model.undo(batch.batch, actor), {
    kind: "blocked",
    dependents: [dependent],
  });
  assert.deepEqual(model.all(), before);
  assert.equal(model.audit.length, 1);
});

test("undo blocks on a later record that names one it would only keep", () => {
  const model = new ImportModel();
  const pumpRow = asset("pump");
  const batch = load(model, [pumpRow]);
  const [pump] = newIds(batch);
  assert.ok(pump);
  model.edit(pump, "person", {}, { kind: "asset", retired: true });
  const dependent = model.add("Hum", {
    ...asset("repair"),
    attributes: { kind: "work order", cancelled: false },
    links: [pump],
  });
  const before = model.all();
  assert.deepEqual(model.undo(batch.batch, actor), {
    kind: "blocked",
    dependents: [dependent],
  });
  assert.deepEqual(model.all(), before);
});

test("a first import undone whole frees the source's identifying column; a kept record holds it", () => {
  for (const retired of [false, true]) {
    const model = new ImportModel();
    const batch = load(model, [asset("pump")]);
    const [pump] = newIds(batch);
    assert.ok(pump);
    model.edit(pump, "person", {}, { kind: "asset", retired });
    assert.equal(model.undo(batch.batch, actor).kind, "undone");
    const again = model.load(
      "Old plant register",
      false,
      [asset("pump")],
      actor,
    );
    assert.equal(again.kind, retired ? "refused" : "imported");
  }
});

test("a record kept from a later import holds the source's identifying column too", () => {
  for (const retired of [true, false]) {
    const model = new ImportModel();
    const first = load(model, [asset("A1")]);
    const later = load(model, [asset("A1"), asset("A2")]);
    const pump = later.outcomes[1];
    assert.ok(pump?.kind === "new");
    model.edit(pump.id, "person", {}, { kind: "asset", retired });
    assert.equal(model.undo(later.batch, actor).kind, "undone");
    assert.equal(model.undo(first.batch, actor).kind, "undone");
    assert.deepEqual(
      model.all().map(({ id }) => id),
      retired ? [pump.id] : [],
    );

    const unread = model.load(
      "Old plant register",
      false,
      [asset("A2")],
      actor,
    );
    assert.equal(unread.kind, retired ? "refused" : "imported");
    if (!retired) continue;
    const again = load(model, [asset("A2")]);
    assert.deepEqual(again.outcomes, [{ kind: "refreshed", id: pump.id }]);
    assert.equal(model.all().length, 1);
  }
});

test("undo restores refreshed links and protects a later edit that depends on a new record", () => {
  const model = new ImportModel();
  const oldParentRow = asset("old parent");
  const newParentRow = asset("new parent");
  const driveRow = asset("drive");
  const first = load(model, [
    oldParentRow,
    {
      ...driveRow,
      links: [{ kind: "asset", sourceId: oldParentRow.sourceId }],
    },
  ]);
  const [oldParent, drive] = newIds(first);
  assert.ok(oldParent && drive);
  assert.deepEqual(model.get(drive).links, [oldParent]);

  const replacement: MappedRow = {
    ...driveRow,
    links: [{ kind: "asset", sourceId: newParentRow.sourceId }],
  };
  const refresh = load(model, [newParentRow, replacement]);
  const [newParent, refreshedDrive] = refresh.outcomes;
  assert.ok(newParent?.kind === "new");
  assert.deepEqual(refreshedDrive, { kind: "refreshed", id: drive });
  assert.deepEqual(model.get(drive).links, [newParent.id]);
  assert.deepEqual(model.undo(refresh.batch, actor), {
    kind: "undone",
    removed: [newParent.id],
    restored: [drive],
    kept: [],
    edited: [],
    people: [],
  });
  assert.deepEqual(model.get(drive).links, [oldParent]);

  const later = load(model, [newParentRow, replacement]);
  const [laterParent] = later.outcomes;
  assert.ok(laterParent?.kind === "new");
  model.edit(drive, "person", { title: "Hum drive" });
  assert.deepEqual(model.undo(later.batch, actor), {
    kind: "blocked",
    dependents: [drive],
  });
  assert.deepEqual(model.get(drive).links, [laterParent.id]);
  assert.equal(
    model.get(laterParent.id).details.title,
    newParentRow.details.title,
  );
});

test("undo protects a link kept by undoing a newer refresh of an older record", () => {
  const model = new ImportModel();
  const pumpRow = asset("pump");
  const [pump] = newIds(load(model, [pumpRow]));
  const location: Row = { ...asset("bay"), attributes: { kind: "location" } };
  const locationBatch = load(model, [location]);
  const [bay] = newIds(locationBatch);
  assert.ok(pump && bay);
  const refresh = load(model, [
    { ...pumpRow, links: [{ kind: "location", sourceId: location.sourceId }] },
  ]);
  model.edit(pump, "person", { title: "Hum pump" });
  const undone = model.undo(refresh.batch, actor);
  assert.equal(undone.kind, "undone");
  assert.deepEqual(undone.edited, [pump]);
  assert.deepEqual(model.get(pump).links, [bay]);

  const before = model.all();
  const audit = [...model.audit];
  assert.deepEqual(model.undo(locationBatch.batch, actor), {
    kind: "blocked",
    dependents: [pump],
  });
  assert.deepEqual(model.all(), before);
  assert.deepEqual(model.audit, audit);
});

test("undo keeps an imported part when later stock depends on it", () => {
  const model = new ImportModel();
  const part: Row = {
    ...asset("seal"),
    attributes: { kind: "part", quantity: 2, cost: 90 },
  };
  const batch = load(model, [part]);
  const [seal] = newIds(batch);
  assert.ok(seal);
  const movement = model.stockMovement(seal, 6, 120);
  const before = model.all();
  const audit = [...model.audit];
  assert.deepEqual(model.undo(batch.batch, actor), {
    kind: "blocked",
    dependents: [{ kind: "stock movement", id: movement, part: seal }],
  });
  assert.deepEqual(model.all(), before);
  assert.deepEqual(model.audit, audit);
});

test("undo keeps the Retired and Cancelled graph and people with access; re-import revives in place", () => {
  const model = new ImportModel();
  const location: Row = { ...asset("bay"), attributes: { kind: "location" } };
  const work: Row = {
    ...asset("repair"),
    attributes: { kind: "work order", cancelled: false },
  };
  const person: Row = {
    ...asset("tech"),
    attributes: { kind: "person", access: "Not invited" },
  };
  const frameRow: MappedRow = {
    ...asset("parent", "Frame"),
    links: [{ kind: "location", sourceId: location.sourceId }],
  };
  const driveRow: MappedRow = {
    ...asset("drive"),
    links: [{ kind: "asset", sourceId: frameRow.sourceId }],
  };
  const batch = load(model, [
    location,
    frameRow,
    driveRow,
    asset("spare"),
    { ...work, links: [{ kind: "asset", sourceId: driveRow.sourceId }] },
    { ...person, sourceId: "invited" },
    { ...person, sourceId: "signed in" },
    person,
  ]);
  const [bay, frame, drive, spare, repair, invited, signedIn, tech] =
    newIds(batch);
  assert.ok(
    bay && frame && drive && spare && repair && invited && signedIn && tech,
  );
  model.edit(drive, "person", {}, { kind: "asset", retired: true });
  model.edit(repair, "person", {}, { kind: "work order", cancelled: true });
  model.edit(invited, "person", {}, { kind: "person", access: "Invited" });
  model.edit(signedIn, "person", {}, { kind: "person", access: "Signed in" });
  assert.deepEqual(model.undo(batch.batch, actor), {
    kind: "undone",
    removed: [spare, tech],
    restored: [],
    kept: [drive, repair, frame, bay],
    edited: [],
    people: [invited, signedIn],
  });
  assert.deepEqual(
    model
      .all()
      .filter((row) => row.undone)
      .map((row) => row.id),
    [bay, frame, drive, repair],
  );
  assert.deepEqual(model.get(repair).links, [drive]);
  assert.deepEqual(model.get(drive).links, [frame]);
  assert.deepEqual(model.get(frame).links, [bay]);
  const kept = model.all();
  const revival = load(model, [
    location,
    asset("parent", "Frame"),
    asset("drive", "Restored drive"),
    work,
  ]);
  assert.deepEqual(
    revival.outcomes,
    [bay, frame, drive, repair].map((id) => ({ kind: "refreshed", id })),
  );
  assert.equal(model.get(drive).details.title, "Restored drive");
  assert.deepEqual(
    model.all().map((row) => [row.id, row.undone]),
    kept.map((row) => [row.id, false]),
  );
  assert.equal(model.undo(revival.batch, actor).kind, "undone");
  assert.deepEqual(
    model.all().map((row) => [row.id, row.details, row.links, row.undone]),
    kept.map((row) => [row.id, row.details, row.links, row.undone]),
  );
});

test("refresh, phone conflict and undo audit their actors and keep import operations quiet", () => {
  const model = new ImportModel();
  const first = load(model, [asset("motor", "Motor")]);
  const [motor] = newIds(first);
  assert.ok(motor);
  const { fieldVersions } = model.get(motor);
  const second = load(model, [asset("motor", "Main motor"), asset("new")]);
  assert.deepEqual(model.undo(first.batch, actor), { kind: "out of order" });
  assert.equal(
    model.receivePhoneEdit(motor, "title", fieldVersions.title, "Phone label"),
    "Conflict Inbox",
  );
  assert.equal(model.get(motor).details.title, "Main motor");
  assert.equal(
    model.receivePhoneEdit(motor, "note", fieldVersions.note, "Phone note"),
    "applied",
  );
  const created = second.outcomes[1];
  assert.ok(created?.kind === "new");
  assert.deepEqual(model.undo(second.batch, "undo admin"), {
    kind: "undone",
    removed: [created.id],
    restored: [],
    kept: [],
    edited: [motor],
    people: [],
  });
  assert.deepEqual(model.get(motor).details, {
    title: "Main motor",
    note: "Phone note",
  });
  assert.deepEqual(model.events, [{ id: motor, by: "person" }]);
  assert.deepEqual(model.audit, [
    { action: "import", batch: first.batch, actor },
    { action: "refresh", batch: second.batch, actor },
    { action: "undo", batch: second.batch, actor: "undo admin" },
  ]);
});

test("a refresh followed by undo still conflicts with a stale phone edit to the same field", () => {
  const model = new ImportModel();
  const [motor] = newIds(load(model, [asset("motor", "Motor")]));
  assert.ok(motor);
  const seenAt = model.get(motor).fieldVersions.title;
  const refresh = load(model, [asset("motor", "Main motor")]);
  assert.equal(model.undo(refresh.batch, actor).kind, "undone");
  assert.equal(model.get(motor).details.title, "Motor");
  assert.equal(
    model.receivePhoneEdit(motor, "title", seenAt, "Phone label"),
    "Conflict Inbox",
  );
});

test("seeded sequences reconcile each input and recover before images newest first", () => {
  for (let seed = 1; seed <= 32; seed++) {
    let state = seed;
    const choose = (limit: number) => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * limit);
    };
    const model = new ImportModel();
    const original = Array.from({ length: 12 }, (_, i) => asset(`asset-${i}`));
    const ids = newIds(load(model, original));
    const { rows, expected, missing, titles, edited } = original.reduce(
      (group, row, i) => {
        const id = ids[i];
        assert.ok(id);
        const action = choose(6);
        const title = `Refresh ${seed}/${i}`;
        if (action === 0) group.missing.push(id);
        else {
          group.rows.push({
            ...row,
            details: {
              ...row.details,
              title: action < 3 ? title : row.details.title,
            },
            omit: action === 4,
            error: action === 5 ? "invalid" : undefined,
          });
          group.expected.push(
            ["missing", "refreshed", "skipped", "matched", "left out", "error"][
              action
            ] ?? "",
          );
        }
        if (action === 2) {
          model.edit(id, "automation", { title: "Hum title" });
          group.edited.set(id, "Hum title");
        }
        group.titles.set(
          id,
          action === 1 ? title : (group.edited.get(id) ?? row.details.title),
        );
        return group;
      },
      {
        rows: [] as Row[],
        expected: [] as string[],
        missing: [] as number[],
        titles: new Map<number, string>(),
        edited: new Map<number, string>(),
      },
    );

    const refresh = load(model, [...rows, asset("added")]);
    reconcile(refresh, [...expected, "new"], missing);
    const addition = refresh.outcomes.at(-1);
    assert.ok(addition?.kind === "new");
    assert.equal(model.all().length, original.length + 1);
    for (const [id, title] of titles)
      assert.equal(model.get(id).details.title, title);
    const later = load(model, [asset("added", "Renamed addition")]);
    reconcile(later, ["refreshed"], ids);
    assert.deepEqual(model.undo(refresh.batch, actor), {
      kind: "out of order",
    });
    assert.equal(model.undo(later.batch, actor).kind, "undone");
    assert.equal(model.get(addition.id).details.title, "added");
    assert.equal(model.undo(refresh.batch, actor).kind, "undone");
    assert.deepEqual(
      model.all().map((row) => [row.id, row.details.title]),
      ids.map((id, i) => [id, edited.get(id) ?? original[i]?.details.title]),
    );
  }
});
