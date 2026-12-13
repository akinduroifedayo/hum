import {
  type AssetType,
  type AssetTypeActivity,
  type AssetTypeCommand,
  type AssetTypeDetail,
  type AssetTypeField,
  type AssetTypeFieldInput,
  assetTypeDrawings,
  type CriticalityAnswers,
  fieldInputProblem,
} from "@hum/session";
import type { AssetTypesApi, AssetTypesResult } from "../asset-types-api.ts";

/**
 * The development role preview's asset types: the 34 starter names with an
 * invented organisation's counts and a few fields, plus two custom types,
 * held in memory. Changes last until the page reloads. Whether the preview
 * may change them follows the previewed role, as if held company-wide.
 */
const NOW = "2026-11-14T15:00:00.000Z";
const ACTOR = "Priya Natarajan";

type Seed = [
  name: string,
  site: number,
  total: number,
  defaults: [number, number, number, number] | null,
  fields: AssetTypeField[],
];

let made = 0;
const id = (prefix: string) =>
  `${prefix}-0000-4000-8000-${String(++made).padStart(12, "0")}`;

function field(
  name: string,
  kind: AssetTypeField["kind"],
  usedOn: number,
  extra: Partial<AssetTypeField> = {},
): AssetTypeField {
  return {
    id: id("00000000"),
    name,
    kind,
    required: false,
    usedOn,
    samples: [],
    ...extra,
  };
}

const conveyorSamples = (unit: string, values: string[]) =>
  ["AST-0300", "AST-0114", "AST-0208"].map((code, i) => ({
    code,
    value: `${values[i]} ${unit}`,
  }));

const seeds: Record<string, Partial<Seed>> = {
  Motor: [
    "Motor",
    212,
    480,
    [3, 4, 2, 3],
    [
      field("Rated power", "number", 470, { unit: "kW" }),
      field("Voltage", "number", 452, { unit: "V" }),
      field("Speed", "number", 401, { unit: "RPM" }),
      field("Frame size", "text", 280),
    ],
  ],
  Pump: [
    "Pump",
    96,
    205,
    [3, 4, 3, 3],
    [
      field("Flow rate", "number", 180, { unit: "L/min" }),
      field("Head", "number", 160, { unit: "m" }),
      field("Seal type", "choice", 150, {
        options: [
          "Mechanical",
          "Packing",
          "Magnetic drive",
          "Diaphragm",
          "Other",
        ].map((label) => ({ id: id("00000000"), label, removed: false })),
      }),
      field("Fluid", "text", 120),
    ],
  ],
  Conveyor: [
    "Conveyor",
    142,
    318,
    [3, 4, 2, 3],
    [
      field("Belt width", "number", 142, {
        unit: "mm",
        required: true,
        samples: conveyorSamples("mm", ["800", "650", "800"]),
      }),
      field("Length", "number", 138, {
        unit: "m",
        samples: conveyorSamples("m", ["24", "12", "18"]),
      }),
      field("Belt speed", "number", 118, {
        unit: "m/s",
        samples: conveyorSamples("m/s", ["1.8", "1.4", "2.1"]),
      }),
      field("Drive power", "number", 138, {
        unit: "kW",
        samples: conveyorSamples("kW", ["7.5", "4", "5.5"]),
      }),
    ],
  ],
};

function answers(a: Seed[3]): CriticalityAnswers | null {
  return a
    ? { safety: a[0], production: a[1], quality: a[2], repairCost: a[3] }
    : null;
}

function starterTypes(): AssetType[] {
  return assetTypeDrawings.map((drawing, i) => {
    const seed = seeds[drawing.name] ?? [];
    const site = seed[1] ?? (i * 7) % 40;
    return {
      id: id("00000000"),
      version: 1,
      name: drawing.name,
      starter: true,
      drawing: drawing.id,
      archivedAt: null,
      updatedAt: NOW,
      siteCount: site,
      totalCount: seed[2] ?? site * 2,
      fields: seed[4] ?? [],
      removedFields: [],
      defaults: answers(seed[3] ?? [2, 3, 2, 2]),
      defaultPms: [],
      frequentCheck: false,
    };
  });
}

function customTypes(): AssetType[] {
  return [
    {
      id: id("00000000"),
      version: 3,
      name: "Washdown station",
      starter: false,
      drawing: null,
      archivedAt: null,
      updatedAt: NOW,
      siteCount: 16,
      totalCount: 16,
      fields: [
        field("Sanitiser chemical", "text", 16, { required: true }),
        field("Water temperature", "number", 15, { unit: "°C" }),
        field("Supply pressure", "number", 14, { unit: "bar" }),
        field("Hose length", "number", 16, { unit: "m" }),
        field("Backflow preventer", "boolean", 16, { required: true }),
      ],
      removedFields: [],
      defaults: null,
      defaultPms: [],
      frequentCheck: false,
    },
    {
      id: id("00000000"),
      version: 2,
      name: "CIP skid",
      starter: false,
      drawing: null,
      archivedAt: null,
      updatedAt: NOW,
      siteCount: 0,
      totalCount: 0,
      fields: [
        field("Cycle temperature", "number", 0, { unit: "°C", required: true }),
        field("Caustic concentration", "number", 0, { unit: "%" }),
        field("Flow rate", "number", 0, { unit: "L/min" }),
      ],
      removedFields: [],
      defaults: null,
      defaultPms: [],
      frequentCheck: false,
    },
  ];
}

const clone = <T>(value: T): T => structuredClone(value);

export function createPreviewAssetTypesApi(mayEdit: boolean): AssetTypesApi {
  const types = new Map<string, AssetType>();
  const activity = new Map<string, AssetTypeActivity[]>();
  for (const type of [...starterTypes(), ...customTypes()]) {
    types.set(type.id, type);
    activity.set(type.id, [
      {
        id: id("10000000"),
        at: NOW,
        actor: type.starter ? "system:migration" : ACTOR,
        action: "create",
        before: null,
        after: { name: type.name },
      },
    ]);
  }

  const detail = (type: AssetType): AssetTypeDetail => ({
    type: clone(type),
    activity: clone(activity.get(type.id) ?? []),
    mayEdit,
    defaultPmsChanged: null,
  });
  const ok = <T>(value: T): AssetTypesResult<T> => ({ ok: true, value });
  const record = (
    type: AssetType,
    action: AssetTypeActivity["action"],
    before: unknown,
    after: unknown,
  ) => {
    type.version += 1;
    type.updatedAt = new Date().toISOString();
    activity.get(type.id)?.unshift({
      id: id("10000000"),
      at: type.updatedAt,
      actor: ACTOR,
      action,
      before: clone(before),
      after: clone(after),
    });
  };
  const columns = (type: AssetType) => ({
    name: type.name,
    drawing: type.drawing,
    defaults: type.defaults,
  });
  const order = (type: AssetType) => type.fields.map((f) => f.name);
  const fieldFrom = (
    input: AssetTypeFieldInput,
    was?: AssetTypeField,
  ): AssetTypeField => {
    const kept = was?.options ?? [];
    const offered = (input.options ?? []).map((o) => ({
      id: o.id ?? id("00000000"),
      label: o.label,
      removed: false,
    }));
    const dropped = kept
      .filter((o) => !offered.some((n) => n.id === o.id))
      .map((o) => ({ ...o, removed: true }));
    return {
      id: was?.id ?? id("00000000"),
      name: input.name,
      kind: input.kind,
      required: input.required,
      ...(input.unit ? { unit: input.unit } : {}),
      ...(input.kind === "choice" ? { options: [...offered, ...dropped] } : {}),
      usedOn: was?.usedOn ?? 0,
      samples: was?.samples ?? [],
    };
  };

  return {
    list: async () => ok({ types: [...types.values()].map(clone), mayEdit }),
    detail: async (_site, typeId) => {
      const type = types.get(typeId);
      return type
        ? ok(detail(type))
        : { ok: false, error: { error: "not_found" } };
    },
    create: async (_site, input) => {
      if (!mayEdit) return { ok: false, error: { error: "role_refused" } };
      const name = input.name.trim();
      if (
        [...types.values()].some(
          (t) => t.name.toLowerCase() === name.toLowerCase(),
        )
      )
        return {
          ok: false,
          error: { error: "invalid", field: "name", problem: "taken" },
        };
      const from = input.copyFromId ? types.get(input.copyFromId) : undefined;
      const type: AssetType = {
        id: id("00000000"),
        version: 1,
        name,
        starter: false,
        drawing: input.drawing,
        archivedAt: null,
        updatedAt: new Date().toISOString(),
        siteCount: 0,
        totalCount: 0,
        fields: (from?.fields ?? []).map((f) => ({
          ...clone(f),
          id: id("00000000"),
          usedOn: 0,
          samples: [],
        })),
        removedFields: [],
        defaults: null,
        defaultPms: [],
        frequentCheck: false,
      };
      types.set(type.id, type);
      activity.set(type.id, [
        {
          id: id("10000000"),
          at: type.updatedAt,
          actor: ACTOR,
          action: "create",
          before: null,
          after: { name },
        },
      ]);
      return ok(detail(type));
    },
    change: async (_site, typeId, version, command: AssetTypeCommand) => {
      const type = types.get(typeId);
      if (!type) return { ok: false, error: { error: "not_found" } };
      if (!mayEdit) return { ok: false, error: { error: "role_refused" } };
      if (version !== type.version)
        return {
          ok: false,
          error: { error: "version_conflict", current: detail(type) },
        };
      if (type.archivedAt !== null && command.kind !== "restore")
        return { ok: false, error: { error: "archived" } };
      let before: unknown = clone(columns(type));
      let after: unknown = null;
      switch (command.kind) {
        case "edit-type":
          type.name = command.name.trim();
          type.drawing = command.drawing;
          after = columns(type);
          break;
        case "set-defaults":
          type.defaults = command.defaults;
          after = columns(type);
          break;
        case "add-field": {
          const problem = fieldInputProblem(command.field, type.fields);
          if (problem)
            return { ok: false, error: { error: "invalid", ...problem } };
          const added = fieldFrom(command.field);
          type.fields.push(added);
          before = null;
          after = added;
          break;
        }
        case "edit-field": {
          const at = type.fields.findIndex((f) => f.id === command.fieldId);
          const was = type.fields[at];
          if (!was) return { ok: false, error: { error: "field_not_found" } };
          const problem = fieldInputProblem(command.field, type.fields, was);
          if (problem)
            return { ok: false, error: { error: "invalid", ...problem } };
          const edited = fieldFrom(command.field, was);
          type.fields[at] = edited;
          before = was;
          after = edited;
          break;
        }
        case "move-field": {
          const at = type.fields.findIndex((f) => f.id === command.fieldId);
          const to = command.direction === "up" ? at - 1 : at + 1;
          const moving = type.fields[at];
          const other = type.fields[to];
          if (!moving || !other)
            return { ok: false, error: { error: "field_not_found" } };
          before = order(type);
          type.fields[to] = moving;
          type.fields[at] = other;
          after = order(type);
          break;
        }
        case "remove-field": {
          const at = type.fields.findIndex((f) => f.id === command.fieldId);
          const [gone] = type.fields.splice(at, 1);
          if (!gone) return { ok: false, error: { error: "field_not_found" } };
          const removed = {
            ...gone,
            removedAt: new Date().toISOString(),
            removedBy: ACTOR,
          };
          type.removedFields.unshift(removed);
          before = gone;
          after = removed;
          break;
        }
        case "archive":
          if (type.starter)
            return { ok: false, error: { error: "starter_locked" } };
          if (type.totalCount > 0)
            return {
              ok: false,
              error: { error: "type_in_use", assets: type.totalCount },
            };
          type.archivedAt = new Date().toISOString();
          before = null;
          break;
        case "restore":
          type.archivedAt = null;
          before = null;
          break;
      }
      record(type, command.kind, before, after);
      return ok(detail(type));
    },
  };
}
