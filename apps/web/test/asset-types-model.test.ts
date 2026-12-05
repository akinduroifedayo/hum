import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  AssetType,
  AssetTypeDetail,
  AssetTypeField,
  AssetTypesView,
} from "@hum/session";
import { createPreviewAssetTypesApi } from "../src/asset-types/preview-api.ts";
import {
  activityLine,
  activityVersion,
  catalogReachable,
  fieldDraft,
  fieldInput,
  fieldProblems,
  mayChange,
  openTypes,
  readSaved,
  refreshProblem,
  removalImpact,
  savedFrom,
  scopeKey,
  shownTypeId,
  type TypesState,
  trayRows,
  typesReducer,
  usedOnText,
  writeSaved,
} from "../src/asset-types-model.ts";
import { memoryStore } from "../src/device.ts";

function field(over: Partial<AssetTypeField> = {}): AssetTypeField {
  return {
    id: "f-belt-speed",
    name: "Belt speed",
    kind: "number",
    required: false,
    unit: "m/s",
    usedOn: 118,
    samples: [
      { code: "AST-0300", value: "1.8 m/s" },
      { code: "AST-0114", value: "1.4 m/s" },
      { code: "AST-0208", value: "2.1 m/s" },
      { code: "AST-0209", value: "2.2 m/s" },
    ],
    ...over,
  };
}

function type(over: Partial<AssetType> = {}): AssetType {
  return {
    id: "t-conveyor",
    version: 4,
    name: "Conveyor",
    starter: true,
    drawing: "04",
    archivedAt: null,
    updatedAt: "2026-11-14T15:00:00.000Z",
    siteCount: 142,
    totalCount: 318,
    fields: [field(), field({ id: "f-belt-width", name: "Belt width" })],
    removedFields: [],
    defaults: { safety: 3, production: 4, quality: 2, repairCost: 3 },
    ...over,
  };
}

const view = (...types: AssetType[]): AssetTypesView => ({
  types,
  mayEdit: true,
});
const detail = (t: AssetType): AssetTypeDetail => ({
  type: t,
  activity: [],
  mayEdit: true,
});

const dana = { organisationId: "org-1", personId: "dana" };
const sam = { organisationId: "org-1", personId: "sam" };
const DALLAS = "site-d02";
const TULSA = "site-t01";

function loaded(key: string, ...types: AssetType[]): TypesState {
  let state = openTypes(key, null);
  state = typesReducer(state, { type: "list_requested", key, seq: 1 });
  return typesReducer(state, {
    type: "list_answered",
    key,
    seq: 1,
    result: { ok: true, value: view(...types) },
  });
}

describe("asset types answers never cross scope or go back in time", () => {
  it("keys every scope by organisation, person and site", () => {
    const keys = new Set([
      scopeKey(dana, DALLAS),
      scopeKey(dana, TULSA),
      scopeKey(sam, DALLAS),
      scopeKey({ organisationId: "org-2", personId: "dana" }, DALLAS),
    ]);
    assert.equal(keys.size, 4);
  });

  it("drops an answer asked for another site, person or organisation", () => {
    const dallas = scopeKey(dana, DALLAS);
    const state = loaded(dallas, type());
    for (const other of [
      scopeKey(dana, TULSA),
      scopeKey(sam, DALLAS),
      scopeKey({ organisationId: "org-2", personId: "dana" }, DALLAS),
    ]) {
      const after = typesReducer(state, {
        type: "list_answered",
        key: other,
        seq: 1,
        result: { ok: true, value: view(type({ name: "Kiln" })) },
      });
      assert.equal(after, state);
      const confirmed = typesReducer(state, {
        type: "confirmed",
        key: other,
        seq: 2,
        detail: detail(type({ version: 9, name: "Kiln" })),
      });
      assert.equal(confirmed, state);
    }
  });

  it("opening another scope forgets the last one's types", () => {
    const state = loaded(scopeKey(dana, DALLAS), type());
    const tulsa = typesReducer(state, {
      type: "opened",
      key: scopeKey(dana, TULSA),
      saved: null,
    });
    assert.deepEqual(tulsa.list, { kind: "loading" });
    assert.deepEqual(tulsa.details, {});
  });

  it("takes only the newest list request when answers arrive out of order", () => {
    const key = scopeKey(dana, DALLAS);
    let state = openTypes(key, null);
    state = typesReducer(state, { type: "list_requested", key, seq: 1 });
    state = typesReducer(state, { type: "list_requested", key, seq: 2 });
    state = typesReducer(state, {
      type: "list_answered",
      key,
      seq: 2,
      result: { ok: true, value: view(type({ name: "Conveyor", version: 5 })) },
    });
    const late = typesReducer(state, {
      type: "list_answered",
      key,
      seq: 1,
      result: { ok: true, value: view(type({ name: "Old name", version: 4 })) },
    });
    assert.equal(late, state);
  });

  it("keeps a saved write when an older list or detail arrives after it", () => {
    const key = scopeKey(dana, DALLAS);
    let state = loaded(key, type({ version: 4 }));
    state = typesReducer(state, { type: "list_requested", key, seq: 2 });
    state = typesReducer(state, {
      type: "confirmed",
      key,
      seq: 3,
      detail: detail(type({ version: 5, name: "Belt conveyor" })),
    });
    state = typesReducer(state, {
      type: "list_answered",
      key,
      seq: 2,
      result: { ok: true, value: view(type({ version: 4 })) },
    });
    assert.equal(state.list.kind, "loaded");
    if (state.list.kind !== "loaded") return;
    assert.equal(state.list.view.types[0]?.name, "Belt conveyor");

    state = typesReducer(state, {
      type: "detail_requested",
      key,
      id: "t-conveyor",
      seq: 4,
    });
    state = typesReducer(state, {
      type: "detail_answered",
      key,
      id: "t-conveyor",
      seq: 4,
      result: { ok: true, value: detail(type({ version: 4 })) },
    });
    const shown = state.details["t-conveyor"];
    assert.equal(shown?.kind, "loaded");
    if (shown?.kind === "loaded")
      assert.equal(shown.detail.type.name, "Belt conveyor");
  });

  it("a failed refresh keeps what is shown and says so", () => {
    const key = scopeKey(dana, DALLAS);
    let state = loaded(key, type());
    state = typesReducer(state, { type: "list_requested", key, seq: 2 });
    state = typesReducer(state, {
      type: "list_answered",
      key,
      seq: 2,
      result: { ok: false, error: { error: "no_connection" } },
    });
    assert.equal(state.list.kind, "loaded");
    if (state.list.kind === "loaded") {
      assert.equal(state.list.view.types.length, 1);
      assert.deepEqual(state.list.refreshFailed, { error: "no_connection" });
    }
  });
});

describe("Activity follows the saved type (#247)", () => {
  const key = scopeKey(dana, DALLAS);
  const row = (state: TypesState) =>
    state.list.kind === "loaded"
      ? (state.list.view.types[0] as AssetType)
      : type();

  it("loads for the tray row's version until a detail is shown", () => {
    const state = loaded(key, type({ version: 4 }));
    assert.equal(activityVersion(row(state), state.details["t-conveyor"]), 4);
  });

  it("a saved field raises it, and a stale detail answer never lowers it", () => {
    let state = loaded(key, type({ version: 4 }));
    state = typesReducer(state, {
      type: "detail_requested",
      key,
      id: "t-conveyor",
      seq: 2,
    });
    state = typesReducer(state, {
      type: "confirmed",
      key,
      seq: 3,
      detail: detail(
        type({ version: 5, fields: [field(), field({ id: "f-stroke" })] }),
      ),
    });
    assert.equal(activityVersion(row(state), state.details["t-conveyor"]), 5);
    state = typesReducer(state, {
      type: "detail_answered",
      key,
      id: "t-conveyor",
      seq: 2,
      result: { ok: true, value: detail(type({ version: 4 })) },
    });
    assert.equal(activityVersion(row(state), state.details["t-conveyor"]), 5);
  });

  it("keeps the saved copy's version while a refresh is asked or fails", () => {
    let state = loaded(key, type({ version: 4 }));
    state = typesReducer(state, {
      type: "confirmed",
      key,
      seq: 2,
      detail: detail(type({ version: 6 })),
    });
    state = typesReducer(state, {
      type: "detail_requested",
      key,
      id: "t-conveyor",
      seq: 3,
    });
    assert.equal(activityVersion(row(state), state.details["t-conveyor"]), 6);
    state = typesReducer(state, {
      type: "detail_answered",
      key,
      id: "t-conveyor",
      seq: 3,
      result: { ok: false, error: { error: "no_connection" } },
    });
    assert.equal(activityVersion(row(state), state.details["t-conveyor"]), 6);
  });

  it("ignores another type's detail", () => {
    const other = {
      kind: "loaded",
      detail: detail(type({ id: "t-pump", version: 9 })),
      saved: false,
    } as const;
    assert.equal(activityVersion(type({ version: 4 }), other), 4);
  });
});

describe("reaching Hum decides whether types can change (#54 offline)", () => {
  const key = scopeKey(dana, DALLAS);
  const wash = type({ id: "t-wash", name: "Washdown station", starter: false });
  const down = { error: "server_error" as const, status: 502 };
  const askDetail = (state: TypesState, id: string, seq: number) =>
    typesReducer(state, { type: "detail_requested", key, id, seq });
  const detailFailed = (state: TypesState, id: string, seq: number) =>
    typesReducer(state, {
      type: "detail_answered",
      key,
      id,
      seq,
      result: { ok: false, error: down },
    });
  const detailOk = (state: TypesState, t: AssetType, seq: number) =>
    typesReducer(state, {
      type: "detail_answered",
      key,
      id: t.id,
      seq,
      result: { ok: true, value: detail(t) },
    });

  it("a detail that fails after a good list takes the edit controls away, keeps the list and says why", () => {
    let state = loaded(key, type(), wash);
    state = detailOk(askDetail(state, "t-conveyor", 2), type(), 2);
    assert.equal(mayChange(state, true), true);

    state = detailFailed(askDetail(state, "t-wash", 3), "t-wash", 3);
    assert.equal(mayChange(state, true), false);
    assert.equal(catalogReachable(state, true), false);
    assert.deepEqual(refreshProblem(state), down);
    assert.equal(state.list.kind, "loaded");
    if (state.list.kind === "loaded")
      assert.deepEqual(
        state.list.view.types.map((t) => t.id),
        ["t-conveyor", "t-wash"],
      );
    assert.equal(state.details["t-conveyor"]?.kind, "loaded");

    state = typesReducer(state, { type: "list_requested", key, seq: 4 });
    state = askDetail(state, "t-wash", 5);
    assert.equal(mayChange(state, true), false, "still read-only while asking");
    state = typesReducer(state, {
      type: "list_answered",
      key,
      seq: 4,
      result: { ok: true, value: view(type(), wash) },
    });
    state = detailOk(state, wash, 5);
    assert.equal(refreshProblem(state), null);
    assert.equal(mayChange(state, true), true);
  });

  it("an older answer arriving late never undoes what a newer one said", () => {
    let state = loaded(key, type(), wash);
    state = typesReducer(state, { type: "list_requested", key, seq: 2 });
    state = askDetail(state, "t-wash", 3);
    state = detailFailed(state, "t-wash", 3);
    state = typesReducer(state, {
      type: "list_answered",
      key,
      seq: 2,
      result: { ok: true, value: view(type(), wash) },
    });
    assert.equal(mayChange(state, true), false, "late good list ignored");

    state = askDetail(state, "t-conveyor", 4);
    state = askDetail(state, "t-wash", 5);
    state = detailOk(state, wash, 5);
    assert.equal(mayChange(state, true), true);
    state = detailFailed(state, "t-conveyor", 4);
    assert.equal(mayChange(state, true), true, "late failure ignored");
  });

  it("ignores another scope's failure and a refusal Hum did answer", () => {
    let state = loaded(key, type(), wash);
    const other = typesReducer(state, {
      type: "detail_answered",
      key: scopeKey(dana, TULSA),
      id: "t-wash",
      seq: 9,
      result: { ok: false, error: down },
    });
    assert.equal(other, state);
    state = typesReducer(askDetail(state, "t-gone", 2), {
      type: "detail_answered",
      key,
      id: "t-gone",
      seq: 2,
      result: { ok: false, error: { error: "not_found" } },
    });
    assert.equal(mayChange(state, true), true);
  });

  it("a write that can't reach Hum takes editing away until a newer answer arrives", () => {
    let state = loaded(key, type());
    state = typesReducer(state, {
      type: "write_failed",
      key,
      seq: 2,
      failure: { error: "no_connection" },
    });
    assert.equal(mayChange(state, true), false);
    assert.deepEqual(refreshProblem(state), { error: "no_connection" });
    state = typesReducer(state, {
      type: "confirmed",
      key,
      seq: 3,
      detail: detail(type({ version: 5 })),
    });
    assert.equal(mayChange(state, true), true);
  });

  it("opening another scope starts with nothing lost", () => {
    const state = detailFailed(
      askDetail(loaded(key, type()), "t-conveyor", 2),
      "t-conveyor",
      2,
    );
    const tulsa = typesReducer(state, {
      type: "opened",
      key: scopeKey(dana, TULSA),
      saved: { view: view(type()), details: {} },
    });
    assert.equal(tulsa.lost, null);
  });
});

describe("the browser's saved copy", () => {
  it("reads back only for the same organisation, person and site", () => {
    const store = memoryStore();
    const key = scopeKey(dana, DALLAS);
    const saved = savedFrom(loaded(key, type()));
    assert.ok(saved);
    writeSaved(store, key, saved);
    assert.equal(readSaved(store, key)?.view.types[0]?.name, "Conveyor");
    assert.equal(readSaved(store, scopeKey(sam, DALLAS)), null);
    assert.equal(readSaved(store, scopeKey(dana, TULSA)), null);
  });

  it("opens offline from the saved copy, marked as not yet confirmed, and never re-saves it", () => {
    const store = memoryStore();
    const key = scopeKey(dana, DALLAS);
    writeSaved(store, key, { view: view(type()), details: {} });
    const state = openTypes(key, readSaved(store, key));
    assert.equal(state.list.kind, "loaded");
    if (state.list.kind === "loaded") assert.equal(state.list.saved, true);
    assert.equal(savedFrom(state), null);
  });

  it("ignores a saved copy it cannot read", () => {
    const store = memoryStore();
    store.setItem(`hum.asset_types.${scopeKey(dana, DALLAS)}`, "{not json");
    assert.equal(readSaved(store, scopeKey(dana, DALLAS)), null);
    store.setItem(
      `hum.asset_types.${scopeKey(dana, TULSA)}`,
      JSON.stringify({ view: { types: [{ id: 1 }], mayEdit: true } }),
    );
    assert.equal(readSaved(store, scopeKey(dana, TULSA)), null);
  });
});

describe("the tray", () => {
  const washdown = type({
    id: "t-wash",
    name: "Washdown station",
    starter: false,
  });
  const cip = type({
    id: "t-cip",
    name: "CIP skid",
    starter: false,
    archivedAt: "2026-12-02T10:00:00.000Z",
  });
  const all = [
    type(),
    washdown,
    cip,
    type({ id: "t-air", name: "Air handling unit" }),
  ];

  it("lists A–Z, keeps archived types out of All and Starter, and shows them under Custom", () => {
    assert.deepEqual(
      trayRows(all, "all", "").active.map((t) => t.name),
      ["Air handling unit", "Conveyor", "Washdown station"],
    );
    assert.deepEqual(trayRows(all, "all", "").archived, []);
    assert.deepEqual(
      trayRows(all, "starter", "").active.map((t) => t.name),
      ["Air handling unit", "Conveyor"],
    );
    const custom = trayRows(all, "custom", "");
    assert.deepEqual(
      custom.active.map((t) => t.name),
      ["Washdown station"],
    );
    assert.deepEqual(
      custom.archived.map((t) => t.name),
      ["CIP skid"],
    );
  });

  it("searches names case-blind and falls back to the first listed type", () => {
    const rows = trayRows(all, "all", "  CONV ");
    assert.deepEqual(
      rows.active.map((t) => t.name),
      ["Conveyor"],
    );
    assert.equal(shownTypeId(rows, "t-wash"), "t-conveyor");
    assert.equal(shownTypeId(trayRows(all, "all", "kiln"), "t-wash"), null);
  });

  it("changing types needs the server's yes and a connection", () => {
    const key = scopeKey(dana, DALLAS);
    const confirmed = loaded(key, type());
    assert.equal(mayChange(confirmed, true), true);
    assert.equal(mayChange(confirmed, false), false);
    if (confirmed.list.kind !== "loaded") return;
    const list = confirmed.list;
    assert.equal(
      mayChange(
        {
          ...confirmed,
          list: { ...list, view: { ...list.view, mayEdit: false } },
        },
        true,
      ),
      false,
    );
    assert.equal(mayChange(openTypes(key, null), true), false);
    assert.equal(
      mayChange({ ...confirmed, list: { ...list, saved: true } }, true),
      false,
    );
    assert.equal(
      mayChange(
        {
          ...confirmed,
          list: { ...list, refreshFailed: { error: "no_connection" } },
        },
        true,
      ),
      false,
    );
  });
});

describe("extra field drafts", () => {
  it("lists every problem at once: a duplicate name and too few choices (54-11)", () => {
    const draft = {
      ...fieldDraft(),
      name: "belt WIDTH ",
      kind: "choice" as const,
      choicesText: "PVC",
    };
    const problems = fieldProblems(draft, type());
    assert.deepEqual(
      problems.map((p) => p.spot),
      ["name", "choices"],
    );
    assert.match(
      problems[0]?.message ?? "",
      /Belt width is already a field on Conveyor/,
    );
  });

  it("refuses a standard field's name", () => {
    const problems = fieldProblems(
      { ...fieldDraft(), name: "Serial number" },
      type(),
    );
    assert.deepEqual(
      problems.map((p) => p.spot),
      ["name"],
    );
  });

  it("splits typed choices on commas and lines", () => {
    const draft = {
      ...fieldDraft(),
      name: "Belt material",
      kind: "choice" as const,
      choicesText: "PVC, Modular plastic\nRubber,, Stainless mesh",
    };
    assert.deepEqual(fieldProblems(draft, type()), []);
    assert.deepEqual(fieldInput(draft).options, [
      { label: "PVC" },
      { label: "Modular plastic" },
      { label: "Rubber" },
      { label: "Stainless mesh" },
    ]);
  });

  it("keeps each choice's id when an existing Choice field is renamed or trimmed", () => {
    const seal = field({
      id: "f-seal",
      name: "Seal type",
      kind: "choice",
      unit: undefined,
      options: [
        { id: "o-mech", label: "Mechanical", removed: false },
        { id: "o-pack", label: "Packing", removed: false },
        { id: "o-old", label: "Gland", removed: true },
      ],
    });
    const draft = fieldDraft(seal);
    assert.deepEqual(
      draft.options.map((o) => o.id),
      ["o-mech", "o-pack"],
    );
    const renamed = {
      ...draft,
      options: [
        { key: "o-mech", id: "o-mech", label: "Mechanical seal" },
        { key: "o-pack", id: "o-pack", label: "Packing" },
        { key: "new", label: "Magnetic drive" },
      ],
    };
    assert.deepEqual(
      fieldProblems(renamed, type({ fields: [seal] }), seal),
      [],
    );
    assert.deepEqual(fieldInput(renamed, seal).options, [
      { id: "o-mech", label: "Mechanical seal" },
      { id: "o-pack", label: "Packing" },
      { label: "Magnetic drive" },
    ]);
  });

  it("renaming a used field to its own name in another case is no clash", () => {
    const belt = field();
    const draft = { ...fieldDraft(belt), name: "BELT SPEED" };
    assert.deepEqual(fieldProblems(draft, type(), belt), []);
  });
});

describe("removing a field says exactly what happens", () => {
  it("counts saved values against the organisation's assets, with up to three samples", () => {
    const impact = removalImpact(field(), type());
    assert.equal(impact.used, 118);
    assert.equal(impact.liveAssetTotal, 318);
    assert.deepEqual(
      impact.samples.map((s) => s.code),
      ["AST-0300", "AST-0114", "AST-0208"],
    );
    assert.equal(impact.more, 115);
  });

  it("never claims more of M when retired assets hold values too", () => {
    const impact = removalImpact(
      field({ usedOn: 20 }),
      type({ totalCount: 16 }),
    );
    assert.equal(impact.liveAssetTotal, null);
    assert.equal(usedOnText(20, 16), "20");
    assert.equal(usedOnText(1204, 1248), "1,204 of 1,248");
  });
});

describe("activity lines", () => {
  const entry = (action: string, before: unknown, after: unknown) => ({
    id: "a1",
    at: "2026-12-02T10:00:00.000Z",
    actor: "Priya Natarajan",
    action: action as "edit-field",
    before,
    after,
  });

  const note = {
    id: "f1",
    name: "Surface note",
    kind: "text",
    required: false,
    unit: null,
    options: [],
    removedAt: null,
    removedBy: null,
  };

  it("names the field added, renamed and removed, with the old and new name", () => {
    assert.deepEqual(activityLine(entry("add-field", null, note)), {
      title: "Added Surface note",
      detail: null,
    });
    const record = { ...note, name: "Surface record" };
    assert.deepEqual(activityLine(entry("edit-field", note, record)), {
      title: "Changed Surface note",
      detail: "Surface note → Surface record",
    });
    assert.deepEqual(
      activityLine(
        entry("remove-field", record, {
          ...record,
          removedAt: "2026-12-02T10:00:00.000Z",
          removedBy: "p1",
        }),
      ),
      { title: "Removed Surface record", detail: "Saved values kept" },
    );
  });

  it("shows before and after for a field's type, unit, required and choices", () => {
    const speed = { ...note, name: "Belt speed", kind: "number", unit: "m/s" };
    assert.deepEqual(
      activityLine(
        entry("edit-field", speed, {
          ...speed,
          unit: "ft/min",
          required: true,
        }),
      ),
      {
        title: "Changed Belt speed",
        detail: "Unit: m/s → ft/min · Optional → Required",
      },
    );
    assert.deepEqual(
      activityLine(entry("edit-field", note, { ...note, kind: "date" })).detail,
      "Field type: Text → Date",
    );
    const seal = {
      ...note,
      name: "Seal type",
      kind: "choice",
      options: [
        { id: "o1", label: "Mechanical", removedAt: null },
        { id: "o2", label: "Packing", removedAt: null },
      ],
    };
    assert.deepEqual(
      activityLine(
        entry("edit-field", seal, {
          ...seal,
          options: [
            { id: "o1", label: "Mechanical seal", removedAt: null },
            { id: "o2", label: "Packing", removedAt: "2026-12-02T10:00:00Z" },
          ],
        }),
      ).detail,
      "Choices: Mechanical, Packing → Mechanical seal",
    );
  });

  it("shows the new field order", () => {
    assert.deepEqual(
      activityLine(
        entry("move-field", ["Length", "Belt width"], ["Belt width", "Length"]),
      ),
      {
        title: "Changed the field order",
        detail: "New order: Belt width, Length",
      },
    );
  });

  it("the preview records field changes the way the server does", async () => {
    const api = createPreviewAssetTypesApi(true);
    const list = await api.list("site");
    assert.ok(list.ok);
    const cip = list.value.types.find((t) => t.name === "CIP skid");
    assert.ok(cip);
    let version = cip.version;
    const send = async (command: Parameters<typeof api.change>[3]) => {
      const answer = await api.change("site", cip.id, version, command);
      assert.ok(answer.ok);
      version = answer.value.type.version;
      return answer.value;
    };
    const field = { kind: "text" as const, required: false, options: [] };
    let shown = await send({
      kind: "add-field",
      field: { ...field, name: "Surface note" },
    });
    const added = shown.type.fields.find((f) => f.name === "Surface note");
    assert.ok(added);
    await send({
      kind: "edit-field",
      fieldId: added.id,
      field: { ...field, name: "Surface record" },
    });
    shown = await send({ kind: "remove-field", fieldId: added.id });
    assert.deepEqual(shown.activity.slice(0, 3).map(activityLine), [
      { title: "Removed Surface record", detail: "Saved values kept" },
      {
        title: "Changed Surface note",
        detail: "Surface note → Surface record",
      },
      { title: "Added Surface note", detail: null },
    ]);
  });

  it("a type copied from a starter in the preview starts Not scored, like the server", async () => {
    const api = createPreviewAssetTypesApi(true);
    const list = await api.list("site");
    assert.ok(list.ok);
    const pump = list.value.types.find((t) => t.name === "Pump");
    assert.ok(pump?.defaults);
    const made = await api.create("site", {
      name: "Dosing station",
      drawing: null,
      copyFromId: pump.id,
    });
    assert.ok(made.ok);
    assert.equal(made.value.type.fields.length, pump.fields.length);
    assert.equal(made.value.type.defaults, null);
  });

  it("shows default criticality as levels, never a sum", () => {
    assert.deepEqual(
      activityLine(
        entry(
          "set-defaults",
          { defaults: null },
          { defaults: { safety: 5, production: 1, quality: 1, repairCost: 1 } },
        ),
      ),
      { title: "Changed default criticality", detail: "Not scored → Crit A" },
    );
  });
});
