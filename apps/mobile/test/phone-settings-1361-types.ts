import type {
  AssetType,
  AssetTypeDetail,
  AssetTypeField,
  Role,
  SessionView,
} from "@hum/session";
import { typesCache } from "../src/asset-types/cache.ts";
import type { Look } from "./draw-part.ts";
import {
  answer,
  answers,
  NOW,
  opened,
  phoneStore,
  type Reply,
  type Routes,
  SERVER,
  SITE,
  type Tap,
  useStore,
} from "./phone-settings-1361-draw.ts";

// Invented asset types at an invented plant, and every screen and sheet of
// them in each state a person can meet.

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

export const conveyor: AssetType = {
  id: "t-conveyor",
  version: 3,
  name: "Conveyor",
  starter: true,
  drawing: "04",
  archivedAt: null,
  updatedAt: "2026-12-02T15:00:00.000Z",
  siteCount: 142,
  totalCount: 180,
  fields: [
    field({
      id: "f-width",
      name: "Belt width",
      unit: "mm",
      required: true,
      usedOn: 142,
    }),
    field(),
    field({
      id: "f-drive",
      name: "Drive",
      kind: "choice",
      unit: undefined,
      options: [
        { id: "o-chain", label: "Chain", removed: false },
        { id: "o-belt", label: "Belt", removed: false },
      ],
      usedOn: 0,
      samples: [],
    }),
  ],
  removedFields: [
    {
      ...field({
        id: "f-colour",
        name: "Belt colour",
        kind: "text",
        usedOn: 3,
      }),
      unit: undefined,
      removedAt: "2026-12-01T15:00:00.000Z",
      removedBy: "Priya Natarajan",
    },
  ],
  defaults: { safety: 3, production: 4, quality: 2, repairCost: 3 },
  defaultPms: [
    {
      id: "p-belt",
      title: "Monthly belt and guard check",
      interval_days: 30,
      lead_days: 3,
      steps: ["Check belt tension", "Check guard fixings"],
    },
    {
      id: "p-roller",
      title: "Quarterly roller and bearing check",
      interval_days: 90,
      lead_days: 7,
      steps: [],
    },
  ],
  frequentCheck: false,
};
const washdown: AssetType = {
  ...conveyor,
  id: "t-wash",
  version: 1,
  name: "Washdown station",
  starter: false,
  drawing: null,
  siteCount: 0,
  totalCount: 0,
  fields: [],
  removedFields: [],
  defaults: null,
  defaultPms: [],
};
const mixer: AssetType = {
  ...washdown,
  id: "t-mixer",
  name: "Mixer",
  siteCount: 6,
  totalCount: 6,
};
const motor: AssetType = {
  ...conveyor,
  id: "t-motor",
  name: "Motor",
  drawing: "05",
  siteCount: 300,
  totalCount: 300,
  fields: [],
  removedFields: [],
  defaultPms: [],
  frequentCheck: true,
};
const skid: AssetType = {
  ...conveyor,
  id: "t-cip",
  name: "CIP skid",
  starter: false,
  drawing: null,
  siteCount: 0,
  totalCount: 0,
  archivedAt: "2026-12-02T16:00:00.000Z",
  removedFields: [],
};
const all = [conveyor, mixer, motor, skid, washdown];

const detail = (
  type: AssetType,
  over: Partial<AssetTypeDetail> = {},
): AssetTypeDetail => ({
  type,
  activity: [
    {
      id: "a-2",
      at: "2026-12-02T15:00:00.000Z",
      actor: "Priya Natarajan",
      action: "edit-type",
      before: { name: "Belt conveyor" },
      after: { name: type.name },
    },
    {
      id: "a-1",
      at: "2026-11-20T15:00:00.000Z",
      actor: "system:migration",
      action: "create",
      before: null,
      after: { name: "Belt conveyor" },
    },
  ],
  mayEdit: true,
  defaultPmsChanged: { at: "2026-12-02T15:00:00.000Z", by: "Priya Natarajan" },
  ...over,
});

const person = (role: Role | null): SessionView => ({
  person: { id: "p-1", name: "Sam Whitaker", email: "sam@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods", units: "metric" },
  company_role: role,
  sites: [
    {
      id: SITE.id,
      code: "DP02",
      name: SITE.name,
      time_zone: SITE.time_zone,
      currency: "USD",
      roles: ["Planner"],
    },
  ],
});

const BASE = `/api/sites/${SITE.id}/asset-types`;
const LIST = `GET ${BASE}?archived=include`;
const page = (type: AssetType) => `GET ${BASE}/${type.id}`;
const ok = (body: unknown): Reply => ({ body });
const failed: Reply = { status: 500, body: {} };

/** Hum with these types, for someone who may change them or not. */
const hum = (mayEdit = true, routes: Routes = {}): Routes => ({
  [LIST]: ok({ types: all, mayEdit }),
  ...Object.fromEntries(
    all.map((type) => [page(type), ok(detail(type, { mayEdit }))]),
  ),
  ...routes,
});

/** What this phone saved the last time it had signal. */
const savedPhone = (mayEdit = true, pages = true) => {
  const kept = phoneStore();
  const cache = typesCache(kept, {
    server: SERVER,
    personId: "p-1",
    siteId: SITE.id,
  });
  cache.saveList({ types: all, mayEdit }, NOW);
  if (pages) cache.saveDetail(detail(conveyor, { mayEdit }), NOW);
  return kept;
};

type Setup = {
  role?: Role | null;
  routes?: Routes;
  saved?: ReturnType<typeof phoneStore>;
  props?: Record<string, unknown>;
};
const list = async (
  look: Look,
  { role = "Manager", routes, saved, props }: Setup = {},
) => {
  answers(routes ?? hum(role === "Manager" || role === "Admin"));
  useStore(saved ?? phoneStore());
  const screen = opened(
    "asset-types/AssetTypesScreen.tsx",
    "AssetTypesScreen",
    look,
    {
      view: person(role),
      site: SITE,
      server: SERVER,
      token: "fixture-token",
      connection: "online",
      onCount: () => {},
      onLost: () => {},
      onClose: () => {},
      ...props,
    },
  );
  return screen.with({});
};

export const typePage = (look: Look, type: AssetType, setup: Setup = {}) =>
  list(look, {
    ...setup,
    props: { initialTypeId: type.id, ...setup.props },
  });

type Show = (look: Look) => Promise<string[]>;
const listed =
  (setup?: Setup, ...taps: Tap[]): Show =>
  async (look) =>
    (await (await list(look, setup)).tap(...taps)).says();
const paged =
  (type: AssetType, setup?: Setup, ...taps: Tap[]): Show =>
  async (look) =>
    (await (await typePage(look, type, setup)).tap(...taps)).says();

/** The row called Details; the page's first tab is called that too. */
const details =
  (type: AssetType, setup: Setup): Show =>
  async (look) =>
    (await (await typePage(look, type, setup)).last("Details")).says();

const reader = { role: null } satisfies Setup;
const noSignal = { connection: "offline" };
const readerOffline: Setup = {
  role: null,
  saved: savedPhone(false),
  routes: {},
  props: noSignal,
};

const listShows: Record<string, Show> = {
  "Asset types": listed(),
  "Asset types, reader": listed(reader),
  "Asset types, loading": listed({ routes: { [LIST]: "waits" } }),
  "Asset types, not loaded": listed({ routes: { [LIST]: failed } }),
  "Asset types, not refreshed": listed({
    routes: { [LIST]: failed },
    saved: savedPhone(),
  }),
  "Asset types, no signal": listed({
    routes: {},
    saved: savedPhone(),
    props: noSignal,
  }),
  "Asset types, no signal, reader": listed(readerOffline),
  "Asset types, no signal, nothing saved": listed({
    routes: {},
    props: noSignal,
  }),
  "Asset types, none yet": listed({
    routes: { [LIST]: ok({ types: [], mayEdit: true }) },
  }),
  "Asset types, none yet, reader": listed({
    ...reader,
    routes: { [LIST]: ok({ types: [], mayEdit: false }) },
  }),
  "Asset types, starter only": listed({}, "Starter · 2"),
  "Asset types, custom only": listed({}, "Custom · 2"),
  "Asset types, no custom yet": listed(
    { routes: { [LIST]: ok({ types: [conveyor, motor], mayEdit: true }) } },
    "Custom · 0",
  ),
  "Asset types, most used": listed({}, "Most used"),
  "Asset types, found by a field": async (look) =>
    (await (await list(look)).type("Find type or field", "speed")).says(),
  "Asset types, nothing found": async (look) =>
    (await (await list(look)).type("Find type or field", "press")).says(),
  "Asset types, nothing found, reader": async (look) =>
    (
      await (await list(look, reader)).type("Find type or field", "press")
    ).says(),
  "Asset types, archived": listed({}, "Archived types · 1"),
};

const pageShows: Record<string, Show> = {
  Type: paged(conveyor),
  "Type, reader": paged(conveyor, reader),
  "Type, custom, nothing on it yet": paged(washdown),
  "Type, custom, nothing on it yet, reader": paged(washdown, reader),
  "Type, no default PMs, checked often": paged(motor),
  "Type, archived": paged(skid),
  "Type, archived, reader": paged(skid, reader),
  "Type, loading": paged(conveyor, {
    routes: hum(true, { [page(conveyor)]: "waits" }),
  }),
  "Type, loading, not in the list": paged(conveyor, {
    routes: { [LIST]: "waits", [page(conveyor)]: "waits" },
  }),
  "Type, not loaded": paged(conveyor, {
    routes: hum(true, { [page(conveyor)]: failed }),
  }),
  "Type, no signal": paged(conveyor, {
    routes: {},
    saved: savedPhone(),
    props: noSignal,
  }),
  "Type, no signal, reader": paged(conveyor, readerOffline),
  "Type, no signal, page not saved": paged(conveyor, {
    routes: {},
    saved: savedPhone(true, false),
    props: noSignal,
  }),
  "Type, no signal, nothing saved": paged(conveyor, {
    routes: {},
    props: noSignal,
  }),
  "Type, activity": paged(conveyor, {}, "Activity · 2"),
  "Type, no activity": paged(
    conveyor,
    {
      routes: hum(true, {
        [page(conveyor)]: ok(detail(conveyor, { activity: [] })),
      }),
    },
    "Activity · 0",
  ),
  "Type, activity, page not saved": paged(
    conveyor,
    { routes: {}, saved: savedPhone(true, false), props: noSignal },
    "Activity",
  ),
  "Extra fields": paged(conveyor, {}, "Extra fields, 3"),
  "Extra fields, reader": paged(conveyor, reader, "Extra fields, 3"),
  "Extra fields, removed ones folded": paged(
    conveyor,
    {},
    "Extra fields, 3",
    "Removed fields, 1",
  ),
  "Extra fields, none": paged(washdown, {}, "Extra fields, 0"),
  "Extra fields, none, reader": paged(washdown, reader, "Extra fields, 0"),
  "Criticality of a type": paged(
    conveyor,
    {},
    "Default criticality answers, Crit B",
  ),
  "Criticality of a type, reader": paged(
    conveyor,
    reader,
    "Default criticality answers, Crit B",
  ),
  "Criticality of a type, not scored": paged(
    washdown,
    {},
    "Default criticality answers, Not scored",
  ),
  "Criticality of a type, not scored, reader": paged(
    washdown,
    reader,
    "Default criticality answers, Not scored",
  ),
  "Details of a type": details(conveyor, {}),
  "Details of a type, reader": details(conveyor, reader),
  "Details of a type, no icon": details(washdown, {}),
  "Details of a type, archived": details(skid, {}),
};

/** Hum's answer to a change of the type. */
const changing = (reply: Reply): Setup => ({
  routes: hum(true, { [`PATCH ${BASE}/${conveyor.id}`]: reply }),
});
const saves = changing(ok(detail({ ...conveyor, version: 4 })));
const conflict = changing({
  status: 409,
  body: {
    error: "version_conflict",
    current: detail({
      ...conveyor,
      version: 4,
      defaultPms: conveyor.defaultPms.map((pm) => ({ ...pm, lead_days: 5 })),
    }),
  },
});
const notSaved: Reply = { status: 400, body: { error: "bad_request" } };
const refusedRole = changing({ status: 403, body: { error: "role_refused" } });
type Screen = Awaited<ReturnType<typeof list>>;
type Then = (screen: Screen) => Promise<unknown>;
/** What the sheet these taps open says, after `then`. */
const sheet =
  (type: AssetType, setup: Setup, taps: Tap[], then?: Then): Show =>
  async (look) => {
    const screen = await typePage(look, type, setup);
    await screen.tap(...taps);
    await then?.(screen);
    return screen.sheet();
  };
/** The same for a choice of a row's or the page's own menu. */
export const menu =
  (
    type: AssetType,
    setup: Setup,
    taps: Tap[],
    choice: string,
    then?: Then,
  ): Show =>
  async (look) => {
    const screen = await typePage(look, type, setup);
    await screen.tap(...taps);
    await picked(screen, look, choice);
    await then?.(screen);
    return screen.sheet();
  };
const picked = async (screen: Screen, look: Look, choice: string) => {
  if (look.platform === "android") return screen.tap(choice);
  answer(choice);
  return screen.with({});
};

const belt =
  "Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps";
const addPm = ["+ Add default PM"];
const newPm: Then = async (screen) => {
  await screen.type("PM title", "Weekly wipe down");
  await screen.type("Repeats every, days", "7");
  await screen.type("Work order opens, days before", "1");
};
/** Save stands in the bottom bar on iPhone and in the top bar on Android. */
const send =
  (words: string, first?: Then): Then =>
  async (screen) => {
    await first?.(screen);
    await screen.tap([words, "Save"]);
  };
const editPm: Then = (screen) => screen.type("PM title", "Monthly belt check");
const removing: Then = (screen) => screen.tap(["Remove", "Remove default PM"]);

const pmShows: Record<string, Show> = {
  "New default PM": sheet(conveyor, {}, addPm),
  "New default PM, sent empty": sheet(
    conveyor,
    {},
    addPm,
    send("Add default PM"),
  ),
  "New default PM, sent": sheet(
    conveyor,
    saves,
    addPm,
    send("Add default PM", newPm),
  ),
  "New default PM, not saved": sheet(
    conveyor,
    changing(notSaved),
    addPm,
    send("Add default PM", newPm),
  ),
  "New default PM, no answer": sheet(
    conveyor,
    changing("unreachable"),
    addPm,
    send("Add default PM", newPm),
  ),
  "New default PM, no signal": sheet(conveyor, {}, addPm, async (screen) => {
    await newPm(screen);
    await screen.with(noSignal);
  }),
  "Default PM": sheet(conveyor, {}, [belt]),
  "Default PM, reader": sheet(conveyor, reader, [belt]),
  "Default PM, sent": sheet(
    conveyor,
    saves,
    [belt],
    send("Save changes", editPm),
  ),
  "Default PM, changed by someone else": sheet(
    conveyor,
    conflict,
    [belt],
    send("Save changes", editPm),
  ),
  "Default PM, role changed": sheet(
    conveyor,
    refusedRole,
    [belt],
    send("Save changes", editPm),
  ),
  "Default PM, its steps": sheet(conveyor, {}, [belt, "Steps, 2"]),
  "Default PM, a step added": sheet(conveyor, {}, [
    belt,
    "Steps, 2",
    "Add step",
  ]),
  "Default PM, a step's menu": sheet(conveyor, {}, [
    belt,
    "Steps, 2",
    "Actions for Step 1",
  ]),
  "Default PM, left with changes": sheet(
    conveyor,
    {},
    [belt],
    async (screen) => {
      await editPm(screen);
      await screen.tap("Cancel");
    },
  ),
  "Remove default PM": sheet(conveyor, {}, [belt], removing),
  "Remove default PM, no signal": sheet(
    conveyor,
    {},
    [belt],
    async (screen) => {
      await removing(screen);
      await screen.with(noSignal);
    },
  ),
  "Remove default PM, sent": sheet(conveyor, saves, [belt], async (screen) => {
    await removing(screen);
    await screen.last("Remove default PM");
  }),
  "Remove default PM, not saved": sheet(
    conveyor,
    changing(notSaved),
    [belt],
    async (screen) => {
      await removing(screen);
      await screen.last("Remove default PM");
    },
  ),
};

const fields = "Extra fields, 3";
const addField = [fields, ["Add field", "+ Add field"]] satisfies Tap[];
const speed = [
  fields,
  [
    "Belt speed, Number (m/s), 118 of 180 assets have a value",
    "Belt speed, More actions",
  ],
] satisfies Tap[];
export const drive = [
  fields,
  ["Drive, Choice, 0 of 180 assets have a value", "Drive, More actions"],
] satisfies Tap[];
const kind =
  (words: string): Then =>
  async (screen) => {
    await screen.tap("Field type, Text");
    await screen.tap(words);
  };
const fieldShows: Record<string, Show> = {
  "New extra field": sheet(conveyor, {}, addField),
  "New extra field, its kinds": sheet(conveyor, {}, [
    ...addField,
    "Field type, Text",
  ]),
  "New extra field, a number": sheet(conveyor, {}, addField, kind("Number")),
  "New extra field, a choice": sheet(conveyor, {}, addField, kind("Choice")),
  "New extra field, same name": sheet(
    conveyor,
    {},
    addField,
    async (screen) => {
      await screen.type("Field name", "Belt speed");
      await screen.tap("Add");
    },
  ),
  "New extra field, sent": sheet(conveyor, saves, addField, async (screen) => {
    await screen.type("Field name", "Drive power");
    await screen.tap("Required on new assets", "Add");
  }),
  "New extra field, not saved": sheet(
    conveyor,
    changing(notSaved),
    addField,
    async (screen) => {
      await screen.type("Field name", "Drive power");
      await screen.tap("Add");
    },
  ),
  "New extra field, no signal": sheet(conveyor, {}, addField, (screen) =>
    screen.with(noSignal),
  ),
  "Extra field, its menu": menu(conveyor, {}, speed, "Rename or edit"),
  "Extra field, a choice": menu(conveyor, {}, drive, "Rename or edit"),
  "Extra field, moved up": menu(conveyor, saves, speed, "Move up"),
  "Extra field, removed": menu(conveyor, {}, speed, "Remove field"),
  "Extra field, removed, never used": menu(conveyor, {}, drive, "Remove field"),
  "Extra field, removed, no signal": menu(
    conveyor,
    {},
    speed,
    "Remove field",
    (screen) => screen.with(noSignal),
  ),
  "Extra field, removed, sent": menu(
    conveyor,
    saves,
    speed,
    "Remove field",
    (screen) => screen.last("Remove field"),
  ),
  "Extra field, removed, not saved": menu(
    conveyor,
    changing(notSaved),
    speed,
    "Remove field",
    (screen) => screen.last("Remove field"),
  ),
};

const scored = "Default criticality answers, Crit B";
const scoredRow: Tap = ["Default criticality, Production 4", "Edit defaults"];
const unscored = "Default criticality answers, Not scored";
const criticalityShows: Record<string, Show> = {
  "Criticality answers": sheet(conveyor, {}, [scored, scoredRow]),
  "Criticality answers, none yet": sheet(washdown, {}, [
    unscored,
    ["Set defaults", "Edit defaults"],
  ]),
  "Criticality answers, sent": sheet(conveyor, saves, [
    scored,
    scoredRow,
    "Save",
  ]),
  "Criticality answers, one changed": sheet(conveyor, {}, [
    scored,
    scoredRow,
    "Safety, 5",
  ]),
  "Criticality answers, not saved": sheet(conveyor, changing(notSaved), [
    scored,
    scoredRow,
    "Save",
  ]),
  "Criticality answers, no signal": sheet(
    conveyor,
    {},
    [scored, scoredRow],
    (screen) => screen.with(noSignal),
  ),
};

const created = { ...mixer, id: "t-new", name: "Press" };
const creating = (reply: Reply): Setup => ({
  routes: hum(true, {
    [`POST ${BASE}`]: reply,
    [page(created)]: ok(detail(created)),
  }),
});
const nameTaken: Reply = {
  status: 400,
  body: { error: "invalid", field: "name", problem: "taken" },
};
const newType =
  (setup: Setup, then?: Then): Show =>
  async (look) => {
    const screen = await list(look, setup);
    await screen.tap("New asset type");
    await then?.(screen);
    return screen.sheet();
  };
const makeType: Then = async (screen) => {
  await screen.type("Asset type name", "Press");
  await screen.tap("Create");
};
/** A button on iPhone's page, a choice of the page's menu on Android's. */
const editing =
  (setup: Setup, then?: Then): Show =>
  (look) =>
    (look.platform === "android"
      ? menu(conveyor, setup, ["More actions"], "Edit type", then)
      : sheet(conveyor, setup, ["Edit type"], then))(look);
const typeSheets: Record<string, Show> = {
  "New asset type": newType({}),
  "New asset type, same name": newType(creating(nameTaken), makeType),
  "New asset type, fields to copy": newType({}, (screen) =>
    screen.tap("Extra fields, Start blank"),
  ),
  "New asset type, its icon": newType({}, (screen) =>
    screen.tap("Icon, Generic icon"),
  ),
  "New asset type, sent": newType(creating(ok(detail(created))), makeType),
  "New asset type, not saved": newType(creating(notSaved), makeType),
  "New asset type, no signal": newType({}, (screen) => screen.with(noSignal)),
  "New asset type from a search": async (look) => {
    const screen = await list(look);
    await screen.type("Find type or field", "Press");
    await screen.tap("New type “Press”");
    return screen.sheet();
  },
  "Edit type": editing({}),
  "Edit type, sent": editing(saves, async (screen) => {
    await screen.type("Asset type name", "Belt conveyor");
    await screen.tap("Save");
  }),
  "Archive a type": menu(washdown, {}, ["More actions"], "Archive"),
  "Archive a type in use": menu(mixer, {}, ["More actions"], "Archive"),
  "Archive a type, sent": async (look) => {
    const screen = await typePage(look, washdown, {
      routes: hum(true, {
        [`PATCH ${BASE}/${washdown.id}`]: ok(
          detail({ ...washdown, archivedAt: skid.archivedAt }),
        ),
      }),
    });
    await screen.tap("More actions");
    await picked(screen, look, "Archive");
    answer("Archive type");
    return (await screen.with({})).says();
  },
  "Bring back a type, sent": async (look) => {
    const screen = await typePage(look, skid, {
      routes: hum(true, {
        [`PATCH ${BASE}/${skid.id}`]: ok(detail({ ...skid, archivedAt: null })),
      }),
    });
    return (await screen.tap("Bring back")).says();
  },
  "Bring back a type, not saved": async (look) => {
    const screen = await typePage(look, skid, {
      routes: hum(true, { [`PATCH ${BASE}/${skid.id}`]: notSaved }),
    });
    return (await screen.tap("Bring back")).says();
  },
};

export const typeShows: Record<string, Show> = {
  ...listShows,
  ...pageShows,
  ...pmShows,
  ...fieldShows,
  ...criticalityShows,
  ...typeSheets,
};
