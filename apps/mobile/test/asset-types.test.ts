import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetType,
  type AssetTypeActivity,
  type AssetTypeDetail,
  type AssetTypeField,
  type AssetTypesView,
  parseAssetTypeError,
  type SessionView,
  sampleSession,
} from "@hum/session";
import { assetTypesApi } from "../src/asset-types/api.ts";
import {
  cacheFileName,
  type KeyValue,
  typesCache,
} from "../src/asset-types/cache.ts";
import * as copy from "../src/asset-types/copy.ts";
import {
  addImpact,
  fieldDraftOf,
  fieldErrors,
  fieldInput,
  kindLocked,
  newFieldDraft,
  refusal,
  splitChoices,
} from "../src/asset-types/form.ts";
import {
  archivedList,
  copyableTypes,
  editsTypes,
  mayEditTypes,
  typesList,
  withType,
} from "../src/asset-types/list.ts";
import {
  activityChanges,
  archiveAction,
  critSummary,
  dayLabel,
  fieldLine,
  moves,
  removeImpact,
} from "../src/asset-types/page.ts";
import { previewAs } from "../src/shell/session.ts";
import { sheetGroups } from "../src/shell/sheet.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const SERVER = "http://127.0.0.1:4000";

const field = (over: Partial<AssetTypeField> = {}): AssetTypeField => ({
  id: "f-speed",
  name: "Belt speed",
  kind: "number",
  required: false,
  unit: "m/s",
  usedOn: 118,
  samples: [
    { code: "AST-0300", value: "1.8 m/s" },
    { code: "AST-0114", value: "1.4 m/s" },
  ],
  ...over,
});

const type = (over: Partial<AssetType> = {}): AssetType => ({
  id: "t-conveyor",
  version: 3,
  name: "Conveyor",
  starter: true,
  drawing: "04",
  archivedAt: null,
  updatedAt: "2026-12-02T15:00:00.000Z",
  siteCount: 142,
  totalCount: 142,
  fields: [
    field({ id: "f-width", name: "Belt width", unit: "mm", usedOn: 142 }),
    field(),
  ],
  removedFields: [],
  defaults: { safety: 3, production: 4, quality: 2, repairCost: 3 },
  defaultPms: [],
  frequentCheck: false,
  ...over,
});

const custom = type({
  id: "t-wash",
  name: "Washdown station",
  starter: false,
  drawing: null,
  siteCount: 16,
  totalCount: 16,
  defaults: null,
});
const archived = type({
  id: "t-cip",
  name: "CIP skid",
  starter: false,
  drawing: null,
  siteCount: 0,
  totalCount: 0,
  archivedAt: "2026-12-02T10:00:00.000Z",
});
const view: AssetTypesView = {
  types: [custom, type(), type({ id: "t-motor", name: "Motor" }), archived],
  mayEdit: true,
};

const session = (companyRole: SessionView["company_role"]): SessionView => ({
  person: { id: "p-1", name: "Sam Whitaker", email: "sam@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods", units: "metric" },
  company_role: companyRole,
  sites: [],
});

const memory = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value);
    },
  };
};

describe("asset types list", () => {
  it("sorts by this site's asset counts and explains field-name matches", () => {
    const data = {
      ...view,
      types: [
        type({ name: "Actuator", siteCount: 0, totalCount: 300, fields: [] }),
        type(),
        archived,
      ],
    };
    assert.deepEqual(
      typesList(data, "Org", "all", "", true).rows.map((row) => row.name),
      ["Conveyor", "Actuator"],
    );
    const rows = typesList(data, "Org", "all", "  SPEED ").rows;
    assert.deepEqual(
      rows.map((row) => row.field),
      ["Belt speed"],
    );
    assert.equal(data.types[0]?.name, "Actuator");
  });

  it("lists live types A–Z with counts, never archived ones", () => {
    const list = typesList(view, "Northfield Foods", "all", "");
    assert.deepEqual(
      list.rows.map((r) => r.name),
      ["Conveyor", "Motor", "Washdown station"],
    );
    assert.deepEqual(list.counts, { all: 3, starter: 2, custom: 1 });
    assert.equal(list.archived, 1);
    assert.equal(list.summary, "Northfield Foods · 2 starter, 1 custom");
  });

  it("filters Starter and Custom and searches by name", () => {
    const names = (filter: "starter" | "custom", query = "") =>
      typesList(view, "Org", filter, query).rows.map((r) => r.name);
    assert.deepEqual(names("custom"), ["Washdown station"]);
    assert.deepEqual(names("starter", "  CONV "), ["Conveyor"]);
    assert.deepEqual(names("starter", "skid"), []);
  });

  it("shows fields, assets at this site and the level on each row", () => {
    const [conveyor] = typesList(view, "Org", "all", "").rows;
    assert.equal(conveyor?.line, "2 fields · 142 assets");
    assert.equal(conveyor?.crit, "B");
    const wash = typesList(view, "Org", "custom", "").rows[0];
    assert.equal(wash?.line, "2 fields · 16 assets · Custom");
    assert.equal(wash?.crit, null);
  });

  it("browses archived types on their own", () => {
    assert.deepEqual(
      archivedList(view).map((r) => [r.name, r.archived]),
      [["CIP skid", true]],
    );
  });

  it("puts a type back A–Z after a write", () => {
    const renamed = type({ id: "t-motor", name: "Agitator" });
    assert.deepEqual(
      withType(view, renamed, true).types.map((t) => t.name),
      ["Agitator", "CIP skid", "Conveyor", "Washdown station"],
    );
  });

  it("copies extra fields from live starter types only (54-10)", () => {
    const hidden = type({
      id: "t-boiler",
      name: "Boiler",
      archivedAt: "2026-12-02T10:00:00.000Z",
    });
    assert.deepEqual(
      copyableTypes([...view.types, hidden]).map((t) => t.name),
      ["Conveyor", "Motor"],
    );
  });
});

describe("who may change asset types", () => {
  it("is a company-level Manager or Admin only", () => {
    assert.equal(editsTypes("Admin"), true);
    assert.equal(editsTypes("Manager"), true);
    assert.equal(editsTypes("Supervisor"), false);
    assert.equal(editsTypes(null), false);
  });

  it("trusts the server's answer for the signed-in person over the saved role", () => {
    assert.equal(mayEditTypes(session("Admin"), { mayEdit: false }), false);
    assert.equal(mayEditTypes(session(null), { mayEdit: true }), true);
    assert.equal(mayEditTypes(session("Manager"), null), true);
    assert.equal(mayEditTypes(session(null), null), false);
  });
});

describe("type page", () => {
  it("writes each field's kind, unit and Required", () => {
    assert.equal(
      fieldLine(field({ required: true })),
      "Number (m/s) · Required",
    );
    assert.equal(
      fieldLine(field({ kind: "boolean", unit: undefined })),
      "Yes / No",
    );
    assert.equal(fieldLine(field({ kind: "text", unit: "mm" })), "Text");
  });

  it("names the highest answer that sets the level, never a sum", () => {
    const crit = critSummary({
      safety: 3,
      production: 4,
      quality: 2,
      repairCost: 3,
    });
    assert.equal(crit?.level, "B");
    assert.equal(crit?.setter, "Production 4");
    assert.equal(
      crit?.body,
      "Set by the highest answer: Production 4. 5 is A, 4 is B, 3 is C, 1 or 2 is D.",
    );
    assert.equal(critSummary(null), null);
  });

  it("offers Archive only on an unused custom type an editor can change", () => {
    assert.equal(archiveAction(type(), true), "hidden");
    assert.equal(archiveAction(custom, true), "blocked");
    assert.equal(archiveAction({ ...custom, totalCount: 0 }, true), "confirm");
    assert.equal(archiveAction({ ...custom, totalCount: 0 }, false), "hidden");
    assert.equal(archiveAction(archived, true), "hidden");
  });

  it("offers Move up and Move down only where the field can go", () => {
    const fields = type().fields;
    assert.deepEqual(moves(fields, 0), ["down"]);
    assert.deepEqual(moves(fields, 1), ["up"]);
    assert.deepEqual(moves([field()], 0), []);
  });

  it("says exactly what removing a used field keeps", () => {
    const impact = removeImpact(type(), field());
    assert.equal(impact.heading, "Remove “Belt speed” from Conveyor?");
    assert.equal(
      impact.impact,
      "118 of 142 Conveyor assets have a saved value",
    );
    assert.deepEqual(
      impact.samples.map((s) => s.code),
      ["AST-0300", "AST-0114"],
    );
    assert.equal(impact.more, "and 116 more Conveyor assets");
    assert.ok(impact.rules.some((r) => r.includes("On those 118 assets")));
  });

  it("shows the saved-value count when it exceeds the live asset total", () => {
    const impact = removeImpact(type({ totalCount: 2 }), field({ usedOn: 3 }));
    assert.equal(impact.impact, "3 Conveyor assets have a saved value");
    assert.equal(copy.typePage.usage(3, 2), "3");
    assert.equal(copy.typePage.usageSpoken(3, 2), "3 assets have a value");
  });

  it("says nothing is kept read-only when no asset has a value", () => {
    const impact = removeImpact(type(), field({ usedOn: 0, samples: [] }));
    assert.equal(impact.impact, null);
    assert.equal(impact.more, null);
    assert.ok(!impact.rules.some((r) => r.includes("On those")));
  });

  it("shows days in the site's time zone", () => {
    assert.equal(
      dayLabel("2026-12-03T03:00:00.000Z", "America/Chicago"),
      "2 Dec 2026",
    );
  });

  it("reads what each Activity entry changed, as the server records it", () => {
    const entry = (
      action: AssetTypeActivity["action"],
      before: unknown,
      after: unknown,
    ): AssetTypeActivity => ({
      id: "1",
      at: "2026-12-02T00:00:00Z",
      actor: "Priya Natarajan",
      action,
      before,
      after,
    });
    const speed = {
      id: "b",
      name: "Belt speed",
      kind: "number",
      required: false,
      unit: "m/s",
      removedAt: null,
    };
    assert.deepEqual(activityChanges(entry("add-field", null, speed)), [
      "Added field “Belt speed”",
    ]);
    assert.deepEqual(
      activityChanges(
        entry("remove-field", speed, {
          ...speed,
          removedAt: "2026-12-02T00:00:00Z",
        }),
      ),
      ["Removed field “Belt speed” · Saved values kept"],
    );
    assert.deepEqual(
      activityChanges(
        entry("edit-field", speed, {
          ...speed,
          name: "Line speed",
          required: true,
        }),
      ),
      [
        "Renamed field “Belt speed” → “Line speed”",
        "“Line speed” is now required on new assets",
      ],
    );
    assert.deepEqual(
      activityChanges(
        entry("move-field", ["Length", "Width"], ["Width", "Length"]),
      ),
      ["New order: Width, Length"],
    );
    assert.deepEqual(
      activityChanges(
        entry(
          "set-defaults",
          { defaults: null },
          {
            defaults: { safety: 5, production: 1, quality: 1, repairCost: 1 },
          },
        ),
      ),
      ["Default criticality: Not scored → Crit A"],
    );
    assert.deepEqual(
      activityChanges(
        entry(
          "edit-type",
          { name: "Washer", drawing: null },
          { name: "Washdown station", drawing: "04" },
        ),
      ),
      ["Name: “Washer” → “Washdown station”", "Icon: Generic icon → Conveyor"],
    );
    assert.deepEqual(activityChanges(entry("archive", null, null)), []);
  });
});

describe("field form", () => {
  it("splits choices on commas and lines", () => {
    assert.deepEqual(splitChoices("PVC, Rubber\nStainless mesh,, "), [
      "PVC",
      "Rubber",
      "Stainless mesh",
    ]);
  });

  it("keeps each Choice id through reorder or rename and gives replacements a new id", () => {
    const current = field({
      kind: "choice",
      unit: undefined,
      options: [
        { id: "o1", label: "PVC", removed: false },
        { id: "o2", label: "Rubber", removed: false },
        { id: "o3", label: "Old", removed: true },
      ],
    });
    const draft = fieldDraftOf(current);
    assert.deepEqual(
      draft.options.map((o) => o.id),
      ["o1", "o2"],
    );
    assert.deepEqual(
      fieldInput(
        {
          ...draft,
          options: [
            { key: "o2", id: "o2", label: "Vinyl" },
            { key: "new-1", label: "Mesh" },
          ],
        },
        current,
      ).options,
      [{ id: "o2", label: "Vinyl" }, { label: "Mesh" }],
    );
  });

  it("sends a unit only on Number and choices only on Choice", () => {
    const draft = { ...newFieldDraft(), name: " Size ", unit: "mm" };
    assert.deepEqual(fieldInput(draft), {
      name: "Size",
      kind: "text",
      required: false,
    });
    assert.deepEqual(fieldInput({ ...draft, kind: "number" }), {
      name: "Size",
      kind: "number",
      required: false,
      unit: "mm",
    });
  });

  it("checks names and choices with the shared rules before sending", () => {
    const t = type();
    assert.ok(fieldErrors(newFieldDraft(), t).name);
    assert.ok(
      fieldErrors({ ...newFieldDraft(), name: "belt WIDTH" }, t).name,
      "duplicate, any case",
    );
    assert.ok(fieldErrors({ ...newFieldDraft(), name: "Make" }, t).name);
    assert.ok(
      fieldErrors(
        {
          ...newFieldDraft(),
          name: "Material",
          kind: "choice",
          choices: "PVC",
        },
        t,
      ).choices,
    );
    assert.deepEqual(
      fieldErrors({ ...newFieldDraft(), name: "Material" }, t),
      {},
    );
    const width = t.fields[0] as AssetTypeField;
    assert.deepEqual(fieldErrors(fieldDraftOf(width), t, width), {});
  });

  it("locks the kind once an asset has a value", () => {
    const used = field();
    assert.equal(kindLocked(used), true);
    assert.equal(kindLocked(field({ usedOn: 0 })), false);
    assert.equal(kindLocked(undefined), false);
    assert.ok(
      fieldErrors({ ...fieldDraftOf(used), kind: "text" }, type(), used).kind,
    );
  });

  it("explains what adding a field does to existing assets", () => {
    const draft = { ...newFieldDraft(), name: "Belt material" };
    assert.match(addImpact(type(), draft), /142 Conveyor assets start with/);
    assert.match(
      addImpact(type(), { ...draft, required: true }),
      /asked to fill it in only when they edit/,
    );
  });

  it("routes refusals to the field, the form, a newer version or sign-in", () => {
    assert.equal(
      refusal({ error: "invalid", field: "name", problem: "taken" }).kind,
      "field",
    );
    assert.equal(refusal({ error: "role_refused" }).kind, "form");
    assert.equal(refusal({ error: "session_ended" }).kind, "lost");
  });
});

describe("saved asset types", () => {
  const scope = { server: SERVER, personId: "p-1", siteId: "s-1" };
  const detail: AssetTypeDetail = {
    type: type(),
    activity: [],
    mayEdit: true,
    defaultPmsChanged: null,
  };

  it("reads back what it saved for the same server, person and site", () => {
    const kv = memory();
    const cache = typesCache(kv, scope);
    cache.saveList(view, 10);
    cache.saveDetail(detail, 11);
    assert.deepEqual(cache.list(), { value: view, savedAt: 10 });
    assert.deepEqual(cache.detail("t-conveyor"), {
      value: detail,
      savedAt: 11,
    });
    assert.equal(cache.detail("t-motor"), null);
  });

  it("never shows another site's, person's or server's types", () => {
    const kv = memory();
    typesCache(kv, scope).saveList(view, 10);
    assert.equal(typesCache(kv, { ...scope, siteId: "s-2" }).list(), null);
    // Same keys, other owner: an entry copied between files still won't read.
    const key = [...kv.data.keys()][0] as string;
    const entry = JSON.parse(kv.data.get(key) as string);
    kv.data.set(key, JSON.stringify({ ...entry, personId: "p-2" }));
    assert.equal(typesCache(kv, scope).list(), null);
    kv.data.set(key, JSON.stringify({ ...entry, server: "https://other" }));
    assert.equal(typesCache(kv, scope).list(), null);
  });

  it("ignores a broken entry", () => {
    const kv = memory();
    kv.set("asset-types:s-1:list", "{not json");
    assert.equal(typesCache(kv, scope).list(), null);
  });

  it("keeps each person's saved types in their own file", () => {
    assert.notEqual(cacheFileName(SERVER, "p-1"), cacheFileName(SERVER, "p-2"));
    assert.match(
      cacheFileName(SERVER, "p-1"),
      /^hum-types-[0-9a-f]{8}-p-1\.db$/,
    );
  });
});

describe("asset types client", () => {
  const record = () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let reply: { status: number; body: unknown } = { status: 200, body: {} };
    return {
      calls,
      answer: (status: number, body: unknown) => {
        reply = { status, body };
      },
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(reply.body), {
          status: reply.status,
          headers: { "content-type": "application/json" },
        });
      },
    };
  };
  const wire = (t: AssetType) => JSON.parse(JSON.stringify(t));

  it("reads the site's list with the token, archived types on request", async () => {
    const net = record();
    net.answer(200, { types: [wire(type())], mayEdit: false });
    const api = assetTypesApi(SERVER, "tok", "s/1", { fetch: net.fetch });
    const answer = await api.list(true);
    assert.equal(answer.kind, "ok");
    assert.equal(
      net.calls[0]?.url,
      `${SERVER}/api/sites/s%2F1/asset-types?archived=include`,
    );
    assert.equal(
      (net.calls[0]?.init.headers as Record<string, string> | undefined)
        ?.authorization,
      "Bearer tok",
    );
  });

  it("sends a change with the version it was made on", async () => {
    const net = record();
    net.answer(200, { type: wire(type()), activity: [], mayEdit: true });
    const api = assetTypesApi(SERVER, "tok", "s-1", { fetch: net.fetch });
    await api.change("t-conveyor", 3, {
      kind: "move-field",
      fieldId: "f-speed",
      direction: "up",
    });
    assert.equal(net.calls[0]?.init.method, "PATCH");
    assert.equal(
      net.calls[0]?.url,
      `${SERVER}/api/sites/s-1/asset-types/t-conveyor`,
    );
    assert.deepEqual(JSON.parse(net.calls[0]?.init.body as string), {
      version: 3,
      command: { kind: "move-field", fieldId: "f-speed", direction: "up" },
    });
  });

  it("reads the API's refusals, including the newer version on a conflict", async () => {
    const net = record();
    const current = {
      type: wire(type({ version: 4 })),
      activity: [],
      mayEdit: true,
    };
    net.answer(409, { error: "version_conflict", current });
    const api = assetTypesApi(SERVER, "tok", "s-1", { fetch: net.fetch });
    const answer = await api.change("t-conveyor", 3, { kind: "archive" });
    assert.equal(answer.kind, "refused");
    if (answer.kind === "refused" && answer.error.error === "version_conflict")
      assert.equal(answer.error.current.type.version, 4);
    else assert.fail("expected a version conflict");
    assert.deepEqual(
      parseAssetTypeError({ error: "type_in_use", assets: 16 }),
      {
        error: "type_in_use",
        assets: 16,
      },
    );
    assert.equal(parseAssetTypeError({ error: "invalid", field: "x" }), null);
  });

  it("is unreachable when the server errors or no Hum server answers", async () => {
    const net = record();
    net.answer(500, { error: "boom" });
    const api = assetTypesApi(SERVER, "tok", "s-1", { fetch: net.fetch });
    assert.equal((await api.detail("t")).kind, "unreachable");
  });
});

describe("asset types copy", () => {
  it("keeps the product's words", () => {
    const texts: string[] = [];
    const walk = (value: unknown) => {
      if (typeof value === "string") texts.push(value);
      else if (typeof value === "function") {
        let out: unknown;
        try {
          out = value("Conveyor", 2, 3);
        } catch {
          out = value(["Conveyor"], 2);
        }
        if (typeof out === "string") texts.push(out);
      } else if (value && typeof value === "object")
        Object.values(value).forEach(walk);
    };
    walk(copy);
    assert.ok(texts.length > 50);
    assertNoBannedTerms(texts);
  });
});

describe("Asset types in the site & account sheet", () => {
  const rows = (session: Parameters<typeof sheetGroups>[0], count = 35) =>
    sheetGroups(session, count).map((g) => [
      g.id,
      g.rows.flatMap((r) => (r.kind === "site" ? [] : [r.label])),
      g.foot ?? null,
    ]);

  it("puts it under Manage for a company-level Manager, after Locations (54-19)", () => {
    const manager = {
      ...previewAs("Manager"),
      companyRole: "Manager" as const,
    };
    assert.deepEqual(rows(manager).slice(1), [
      [
        "manage",
        [
          "Locations",
          "Asset types",
          "Audit trail",
          "Labour and cost",
          "Automation rules",
          "AI settings",
        ],
        "Company-level Manager and Admin can create and change asset types.",
      ],
      ["account", ["Settings", "Sign out"], null],
    ]);
    const types = sheetGroups(manager, 35)
      .flatMap((g) => g.rows)
      .find((r) => r.kind === "screen" && r.id === "asset-types");
    assert.deepEqual(types, {
      kind: "screen",
      id: "asset-types",
      label: "Asset types",
      count: 35,
    });
  });

  it("puts it after Sites for a company-level Admin", () => {
    const admin = { ...previewAs("Admin"), companyRole: "Admin" as const };
    assert.deepEqual(rows(admin)[1]?.[1], [
      "Sites",
      "Asset types",
      "People & roles",
      "Agents and integrations",
      "Audit trail",
      "Labour and cost",
      "Automation rules",
      "AI settings",
    ]);
  });

  it("gives everyone else who reads the site a read-only row, Manage unchanged", () => {
    for (const role of [
      "Viewer",
      "Technician",
      "Supervisor",
      "Manager",
    ] as const) {
      const groups = rows(previewAs(role));
      assert.deepEqual(groups.at(-1), [
        "account",
        ["Asset types", "Settings", "Sign out"],
        null,
      ]);
      assert.ok(
        !groups.some(
          (g) =>
            g[0] === "manage" && (g[1] as string[]).includes("Asset types"),
        ),
      );
    }
    assert.deepEqual(rows(previewAs("Requester")).at(-1)?.[1], [
      "Settings",
      "Sign out",
    ]);
  });

  it("follows the signed-in company role, not the development role preview", () => {
    const admin = { ...sampleSession, companyRole: "Admin" as const };
    const previewed = previewAs("Technician", admin);
    assert.deepEqual(rows(previewed)[1], [
      "manage",
      ["Asset types"],
      "Company-level Manager and Admin can create and change asset types.",
    ]);
  });
});
