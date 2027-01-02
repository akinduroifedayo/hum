import type { PersonDetail } from "@hum/session";
import * as session from "@hum/session";
import { newPeopleMemory } from "../src/people/model.ts";
import { sharedRead } from "../src/pms/contents.ts";
import { discard } from "../src/sites/copy.ts";
import { editSiteForm, newSiteForm } from "../src/sites/form.ts";
import type { FormCase, Screen } from "./form-exits-1363.ts";
import * as parts from "./phone-parts-1363-samples.ts";
import * as buying from "./phone-purchases-1357-samples.ts";
import { assets, tank, tankType } from "./phone-record-scene.ts";
import { mine, request } from "./phone-requests-1358-samples.ts";
import {
  answers,
  chooseDay,
  SERVER,
  SITE,
} from "./phone-settings-1361-draw.ts";
import { aiRoutes, labourRoutes, luis } from "./phone-settings-1361-samples.ts";
import { conveyor } from "./phone-settings-1361-types.ts";
import { view as drafted } from "./pm-draft-samples.ts";

// The phone's forms of #1363, with invented records, and what a person changes.

export const NEW = "Nothing has been saved yet.";
export const edits = (name: string) => `Your edits to ${name} aren’t saved.`;
const never = () => new Promise<never>(() => {});
export const nothing = () => {};
/** Hum, which takes every call and answers none. */
const api = new Proxy({}, { get: () => never });
/** No answer came, and the phone stopped waiting. */
const lost = async () => ({ kind: "unreachable" });
/** No answer to the first save, and a no to the next. */
const lostThen = (no: object) => {
  const answers = [{ kind: "unreachable" }];
  return async () => answers.shift() ?? no;
};
const refusedFor = (error: string) => ({ kind: "refused", error: { error } });
const lostApi = new Proxy({}, { get: () => lost });

let reads = 0;

export const type = (label: string, text: string) => (screen: Screen) =>
  screen.type(label, text);
export const tap =
  (...labels: string[]) =>
  (screen: Screen) =>
    screen.tap(...labels);

const omar = {
  id: "p-9",
  name: "Omar Haddad",
  initials: "OH",
  company_role: null,
  sites: [
    {
      id: "s-1",
      code: "D02",
      name: "Dallas Plant 02",
      roles: ["Planner"],
      may_edit: true,
    },
  ],
  addable_sites: [],
  access: "active",
  may_edit_company_role: false,
  sign_in_sites: ["s-1"],
} as unknown as PersonDetail;

const technician = `Technician, ${session.ROLE_SUMMARIES.Technician}`;
const people = {
  detail: async () => ({ kind: "ok", value: omar }),
  mailOn: async () => false,
};
const told = Object.fromEntries(
  [
    "onRefused",
    "onUnreachable",
    "onChanged",
    "onPerson",
    "onRestored",
    "onLost",
    "onBack",
  ].map((name) => [name, nothing]),
);
const week = {
  weekStart: "2026-12-07",
  orders: [],
  shifts: [
    {
      id: "sh-1",
      site_id: "s-1",
      name: "Day shift",
      start_time: "06:00",
      end_time: "18:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4],
      cycle_pattern: null,
      effective_on: "2026-11-30",
      archived_at: null,
      version: 1,
    },
  ],
  crews: [],
} as const;
/** Hum's proposal for the week, open at its one work order. */
const placement = (start_time: string | null) => ({
  kind: "open",
  proposal: {
    rows: [
      {
        order: {
          id: "wo-1",
          code: "WO-1042",
          title: "Oil the chain",
          status: "planned",
          estimated_hours: 2,
          assignee_ids: [],
          readiness: [],
        },
        day: "2026-12-07",
        shift_id: "sh-1",
        crew_id: null,
        reason: null,
        lead_id: null,
        start_time,
        preview: { ok: false, reason: "past_day" },
        warnings: [],
        valid: true,
      },
    ],
    leftInBacklog: [],
    totals: [],
  },
  left: [],
  rejected: { total: 0, rows: [] },
  held: [],
  flags: {},
  edited: false,
  editing: "wo-1",
  confirming: false,
  confirmFailed: false,
  askDiscard: false,
  reason: "",
  reasonProblem: null,
});
const meter = {
  id: "m-1",
  name: "Run hours",
  kind: "hours",
  unit: "h",
  flag_multiple: 3,
};
const reading = {
  id: "r-1",
  value: 40,
  recorded_at: "2026-12-08T10:00:00Z",
  actor_name: "Priya Natarajan",
  source: "typed",
  flag: null,
};
const meterView = {
  meter,
  history: {
    readings: [],
    decisions: [],
    confirmed: [],
    last_confirmed: null,
    meter,
    pm_plans: [],
  },
  summary: { recent_confirmed: [], last_confirmed: null },
};
const meters = { online: true, timeZone: "UTC", api, scan: null };
const pms = {
  siteId: "s-1",
  partsApi: api,
  api,
  online: true,
  timeZone: "UTC",
};
const belt = {
  part_id: "7f0c5a52-3e0b-4c1f-8a53-2d9f1b6c4e10",
  part_code: "PT-1",
  name: "Belt",
  stock_unit: "each",
};
const pm = { id: "pm-1", title: "Monthly belt check", meter: null };
const site = {
  api: {},
  connected: true,
  siteName: "Dallas Plant 02",
  onUnreachable: nothing,
  onDone: nothing,
  onRefused: nothing,
  onLost: nothing,
};
const pmEntry = {
  node: { pm },
  view: { pm, open: null, pausedBy: null },
};
const order = { id: "wo-1", code: "WO-1042", status: "in_progress" };
const categories = [
  { key: "normal", name: "Normal", multiplier: "1", retired_at: null },
  { key: "travel", name: "Travel", multiplier: "1", retired_at: null },
];
const entry = {
  timeId: "t-1",
  costId: "0b6f7c1e-5d0a-4c57-9f0e-1a2b3c4d5e6f",
  categoryKey: "normal",
  categoryName: "Normal",
  multiplier: "1",
  personName: "Luis Ortega",
  ms: 3_600_000,
  corrections: [],
};
const time = (correct: () => Promise<unknown>) => ({
  read: async () => ({ status: "ready", entries: [entry] }),
  correct,
});
const correction = {
  key: "k-1",
  fix: { id: "c-1", costId: "0b6f7c1e-5d0a-4c57-9f0e-1a2b3c4d5e6f" },
  draft: {
    description: "Crane hire",
    amount: "400",
    category: "hire",
    reason: "",
  },
};
const planning = {
  api,
  schedule: { people: [], crews: [], shifts: [] },
  onSaved: nothing,
};
const planned = {
  status: "planned",
  lead_id: null,
  crew_id: "cr-1",
  day: null,
  shift_id: null,
  start_time: null,
};
/** Hum reviews the change, and never says whether it saved it. */
const recoveryApi = {
  review: async () => ({
    kind: "ok",
    value: {
      rows: [
        {
          work_order: { id: "wo-1", number: "WO-7", title: "Oil", version: 1 },
          before: planned,
          after: { ...planned, crew_id: null },
          problem: null,
          after_window: false,
          outside_baseline: false,
          needs_reason: false,
          unmet: [],
        },
      ],
      loads: [],
    },
  }),
  confirm: lost,
};
/** One work order still To plan, which Hum moves to Planned when asked. */
const planFirstApi = () => {
  let status = "approved";
  const row = (kind: string) => ({
    work_order: { id: "wo-1", number: "WO-7", title: "Oil", version: 1 },
    before: { ...planned, status },
    after: { ...planned, status: kind === "plan" ? "planned" : "scheduled" },
    problem:
      kind === "edit" && status === "approved" ? "Not Planned yet" : null,
    after_window: false,
    outside_baseline: false,
    needs_reason: false,
    unmet: [],
  });
  return {
    review: async ({ change }: { change: { kind: string } }) => ({
      kind: "ok",
      value: { rows: [row(change.kind)], loads: [] },
    }),
    confirm: async () => {
      status = "planned";
      return { kind: "ok", value: { saved: 1 } };
    },
  };
};
const corrected = (amount: string) => ({
  ...correction,
  draft: {
    ...correction.draft,
    amount,
    categoryKey: "hire",
    reason: "Invoice",
  },
});
const flag = {
  id: "f-1",
  name: "Unlabelled pump",
  location_id: "l1",
  near_asset_id: null,
  photo_id: null,
  note: null,
  raised_by: "p-1",
  raised_by_name: "Ana Ruiz",
  raised_at: "2026-12-08T10:00:00Z",
  status: "waiting",
  sync: "synced",
  refusal: null,
};
const views = new Proxy(
  {},
  { get: () => async () => ({ kind: "ok", value: [] }) },
);
const kitHost = {
  source: { kit: null, catalog: null, siteId: "s-1" },
  order,
  online: true,
  may: () => true,
};
const flags = {
  flags: [flag],
  mayFlag: true,
  mayHandle: true,
  personId: "p-1",
  siteId: "s-1",
  siteName: "Dallas Plant 02",
  timeZone: "UTC",
  places: [{ id: "l1", name: "Packing hall", code: "L-1", parent_id: null }],
  assets: [],
  photoOf: () => null,
  online: true,
};
const settings = (onClose: () => void) => ({
  site: { id: SITE.id, name: SITE.name },
  server: SERVER,
  token: "fixture-token",
  connection: "online",
  onRead: nothing,
  onChanged: nothing,
  onLost: nothing,
  onClose,
});
const labour = {
  cancel: "Back to Manage",
  file: "labour/LabourSettingsScreen.tsx",
  name: "LabourSettingsScreen",
  before: () => answers(labourRoutes()),
  props: settings,
};

const powers = {
  edit: true,
  approve: true,
  note: true,
  archive: true,
  keep_on_phones: true,
};
const held = {
  powers,
  max_file_bytes: 1_000_000,
  documents: [],
  groups: [],
  instructions: [],
  owner: { kind: "pm", id: "pm-1", name: "Monthly belt check" },
};
let pmDocuments = sharedRead();
const documentStyles = new Proxy({}, { get: () => ({}) });
const listed = async () => ({ kind: "ok", value: held });
const documents = {
  asset: listed,
  owner: listed,
  workOrder: listed,
  pm: listed,
  start: lost,
};
// Node has a File of its own, so the phone's stands in for it everywhere.
Object.assign(globalThis, {
  File: class {
    exists = false;
  },
});
/** The phone's own file picker, which always finds the same file. */
const picker = {
  DocumentPicker: {
    getDocumentAsync: async () => ({
      assets: [
        {
          uri: "file:///pump.jpg",
          name: "pump.jpg",
          size: 3,
          mimeType: "image/jpeg",
        },
      ],
    }),
  },
  readPart: async () => new Uint8Array(3),
  prepareDocument: async () => ({ meta: { part_size: 3 }, hashes: [] }),
};
const documentAccess = {
  api: documents,
  online: true,
  session: {
    currentSiteCode: "DP02",
    person: { name: "Ana Ruiz" },
    rolesAt: { DP02: ["Planner"] },
    companyRole: null,
  },
};
const manual = {
  id: "d-1",
  title: "Pump manual",
  owner: { kind: "location", id: "l-1", name: "Packing hall" },
  archived_at: null,
  keep_on_phones: false,
};
const manualFile = {
  id: "v-1",
  number: 1,
  file_name: "pump.pdf",
  mime_type: "application/pdf",
  byte_size: 3,
  created_by_name: "Ana Ruiz",
};
/** A list with one document in it, and no answer to a note about it. */
const manuals = {
  ...documents,
  owner: async () => ({
    kind: "ok",
    value: {
      ...held,
      count: 1,
      groups: [
        {
          source: "location",
          documents: [{ ...manual, newest: manualFile, open_notes: 0 }],
        },
      ],
    },
  }),
  detail: async () => ({
    kind: "ok",
    value: {
      ...manual,
      versions: [manualFile],
      notes: [],
      powers,
      max_file_bytes: 1_000_000,
    },
  }),
  note: lost,
};
/** One object, as the page asks again when it changes. */
const pictures = {
  server: SERVER,
  token: "fixture-token",
  online: true,
  onChanged: nothing,
};

export const forms: Record<string, FormCase> = {
  "Add person": {
    file: "people/AddPersonSheet.tsx",
    name: "AddPersonSheet",
    props: (onClose) => ({
      organisation: "Northfield Foods",
      sites: [{ id: "s-1", code: "D02", name: "Dallas Plant 02" }],
      openSiteId: "s-1",
      mayGiveCompanyRole: false,
      signInSites: [],
      api,
      live: true,
      onClose,
    }),
    change: (screen) => screen.type("Full name", "Grace Mensah"),
    send: async (screen) => {
      await screen.type("Email", "grace@example.com");
      await screen.tap(
        `Planner, ${session.ROLE_SUMMARIES.Planner}`,
        "Add person",
      );
    },
    body: NEW,
    unanswered: {
      props: { api: lostApi, onUnreachable: nothing },
      send: async (screen) => {
        await screen.type("Email", "grace@example.com");
        await screen.tap(
          `Planner, ${session.ROLE_SUMMARIES.Planner}`,
          "Add person",
        );
      },
      again: type("Email", "g.mensah@example.com"),
      body: edits("Grace Mensah"),
    },
  },
  "Change roles": {
    file: "people/PersonScreen.tsx",
    name: "PersonScreen",
    props: () => ({
      id: omar.id,
      row: null,
      site: { id: "s-1", time_zone: "UTC" },
      server: SERVER,
      organisation: "Northfield Foods",
      api: { ...people, changeRoles: never },
      live: true,
      memory: newPeopleMemory(),
      ...told,
    }),
    start: tap("Dallas Plant 02, Planner"),
    field: technician,
    change: tap(technician),
    body: edits("Omar Haddad"),
    send: tap("Save"),
    unanswered: {
      props: { api: { ...people, changeRoles: lost } },
      send: tap("Save"),
      again: tap(`Planner, ${session.ROLE_SUMMARIES.Planner}`),
    },
  },
  "New asset type": {
    file: "asset-types/NewTypeSheet.tsx",
    name: "NewTypeSheet",
    props: (onClose) => ({
      types: [conveyor],
      organisation: "Northfield Foods",
      startName: "Bott",
      online: true,
      api,
      onClose,
    }),
    change: (screen) => screen.type("Asset type name", "Bottle filler"),
    send: (screen) => screen.tap("Create"),
    body: NEW,
    unanswered: {
      props: { api: lostApi, onUnreachable: nothing },
      send: tap("Create"),
      again: type("Asset type name", "Bottle filling line"),
      body: edits("Bottle filler"),
    },
  },
  "Edit type": {
    file: "asset-types/NewTypeSheet.tsx",
    name: "NewTypeSheet",
    props: (onClose) => ({
      editing: conveyor,
      types: [conveyor],
      organisation: "Northfield Foods",
      online: true,
      run: never,
      onClose,
    }),
    change: (screen) => screen.type("Asset type name", "Belt conveyor"),
    send: (screen) => screen.tap("Save"),
    body: edits("Conveyor"),
    elsewhere: { editing: { ...conveyor, name: "Belt line", drawing: null } },
    unanswered: {
      props: { run: lost },
      send: tap("Save"),
      again: type("Asset type name", "Belt"),
      body: edits("Conveyor"),
    },
  },
  "Add field": {
    file: "asset-types/FieldSheet.tsx",
    name: "FieldSheet",
    props: (onClose) => ({
      type: conveyor,
      organisation: "Northfield Foods",
      online: true,
      run: never,
      onClose,
    }),
    change: (screen) => screen.type("Field name", "Belt length"),
    send: (screen) => screen.tap("Add"),
    body: NEW,
    unanswered: {
      props: { run: lost },
      send: tap("Add"),
      again: type("Field name", "Belt width"),
      body: edits("Belt length"),
    },
  },
  "Edit field": {
    file: "asset-types/FieldSheet.tsx",
    name: "FieldSheet",
    props: (onClose) => ({
      type: conveyor,
      field: conveyor.fields[2],
      organisation: "Northfield Foods",
      online: true,
      run: never,
      onClose,
    }),
    change: (screen) => screen.tap("Move choice 1 down"),
    send: (screen) => screen.tap("Save"),
    body: edits("Drive"),
    unanswered: {
      props: { run: lost },
      send: tap("Save"),
      again: type("Field name", "Motor"),
      body: edits("Drive"),
    },
  },
  "Default criticality": {
    file: "asset-types/CriticalitySheet.tsx",
    name: "CriticalitySheet",
    props: (onClose) => ({
      type: conveyor,
      run: never,
      online: true,
      onDone: nothing,
      onClose,
    }),
    send: tap("Save"),
    change: tap("Safety, 1"),
    body: edits("Conveyor"),
    elsewhere: {
      type: {
        ...conveyor,
        defaults: { safety: 5, production: 5, quality: 5, lead_time: 5 },
      },
    },
    unanswered: {
      props: { run: lost },
      send: tap("Save"),
      again: tap("Safety, 5"),
      body: edits("Conveyor"),
    },
  },
  "Reject a proposal": {
    file: "agent-proposals/RejectSheet.tsx",
    name: "RejectSheet",
    cancel: "Keep proposal",
    props: (onClose) => ({
      agent: "Shift planner",
      busy: false,
      onReject: nothing,
      onClose,
    }),
    send: (screen) => screen.with({ busy: true }),
    change: type(
      "Reason, required, Shift planner gets this back",
      "Not this week",
    ),
    body: NEW,
  },
  "Add asset": {
    file: "assets/AssetForm.tsx",
    name: "AssetForm",
    props: (onClose) => ({
      locationId: "l2",
      tree: assets,
      types: [tankType],
      offline: false,
      onSave: nothing,
      onSaved: nothing,
      onClose,
    }),
    change: type("Name *", "Rinse pump"),
    body: NEW,
    elsewhere: { locationId: "l1" },
  },
  "Edit asset": {
    file: "assets/AssetForm.tsx",
    name: "AssetForm",
    names: { fieldDraftOf: session.fieldDraftOf },
    props: (onClose) => ({
      asset: tank,
      locationId: "l2",
      tree: assets,
      types: [tankType],
      offline: false,
      onSave: nothing,
      onSaved: nothing,
      onClose,
    }),
    change: type("Model", "RP-1"),
    body: edits(tank.name),
    elsewhere: {
      asset: { ...tank, name: "Rinse tank", make: "Alfa Laval" },
      locationId: "l1",
    },
  },
  "Score criticality": {
    file: "assets/ScoreSheet.tsx",
    name: "ScoreSheet",
    props: (onClose) => ({
      asset: tank,
      personName: "Ana Ruiz",
      send: nothing,
      onSaved: nothing,
      onClose,
    }),
    change: tap("Safety, 5"),
    body: edits(tank.name),
    elsewhere: { asset: { ...tank, name: "Rinse tank", criticality: null } },
  },
  "Change state": {
    file: "assets/Lifecycle.tsx",
    name: "StateSheet",
    props: (onClose) => ({
      asset: tank,
      mayRetire: true,
      send: nothing,
      onRetire: nothing,
      onSaved: nothing,
      onClose,
    }),
    change: type("Reason (optional)", "Seal leaking"),
    body: NEW,
    elsewhere: { asset: { ...tank, state: "standby" } },
  },
  Retire: {
    file: "assets/Lifecycle.tsx",
    name: "RetireSheet",
    props: (onClose) => ({
      asset: tank,
      tree: assets,
      send: nothing,
      onSaved: nothing,
      onClose,
    }),
    change: type("Reason", "Replaced"),
    body: NEW,
  },
  Restore: {
    file: "assets/Lifecycle.tsx",
    name: "RestoreSheet",
    props: (onClose) => ({
      asset: tank,
      tree: assets,
      send: nothing,
      onOpenParent: nothing,
      onSaved: nothing,
      onClose,
    }),
    change: type("Reason", "Needed again"),
    body: NEW,
  },
  "New location": {
    file: "locations/LocationForm.tsx",
    name: "LocationForm",
    props: (onCancel) => ({
      inside: "Packing hall",
      offline: false,
      onAdd: nothing,
      onSaved: nothing,
      onCancel,
    }),
    change: type("Name", "Line 4"),
    body: NEW,
  },
  "Rename location": {
    file: "locations/LocationForm.tsx",
    name: "RenameDialog",
    props: (onCancel) => ({
      location: { name: "Packing hall", code: "L-1" },
      onRename: nothing,
      onSaved: nothing,
      onCancel,
    }),
    change: type("Name", "Packing"),
    body: edits("Packing hall"),
    elsewhere: { location: { name: "Packing hall 2", code: "L-1" } },
  },
  "Edit code": {
    file: "labels/EditCode.tsx",
    name: "EditCode",
    cancel: "Back",
    props: (onClose) => ({
      record: { id: "a-1", kind: "asset", name: "Rinse pump", code: "P-4" },
      onSave: nothing,
      onClose,
    }),
    change: type("Code", "P-5"),
    body: edits("Rinse pump"),
    elsewhere: {
      record: { id: "a-1", kind: "asset", name: "Rinse pump", code: "P-9" },
    },
  },
  "Meter rollover": {
    file: "meters/MeterSheets.tsx",
    name: "ResetSheet",
    props: (onClose) => ({
      context: meters,
      view: meterView,
      reading,
      onClose,
    }),
    change: tap("Replacement"),
    body: NEW,
    send: async (screen) => {
      await screen.type("Old meter’s final reading, h", "40");
      await screen.type("New meter’s start reading, h", "0");
      await screen.tap("Record");
    },
    unanswered: {
      props: { context: { ...meters, api: lostApi } },
      send: async (screen) => {
        await screen.type("Old meter’s final reading, h", "40");
        await screen.type("New meter’s start reading, h", "0");
        await screen.tap("Record");
      },
    },
  },
  "Void a reading": {
    file: "meters/MeterSheets.tsx",
    name: "VoidSheet",
    props: (onClose) => ({
      context: meters,
      view: meterView,
      reading,
      onClose,
    }),
    send: tap("Void"),
    change: type("Reason", "Typed twice"),
    body: NEW,
    unanswered: {
      props: { context: { ...meters, api: lostApi } },
      send: tap("Void"),
    },
  },
  "Edit meter": {
    file: "meters/MeterSheets.tsx",
    name: "MeterForm",
    props: (onClose) => ({
      context: meters,
      asset: tank,
      actions: { flagAt: true, startingReading: true },
      view: meterView,
      onClose,
    }),
    send: tap("Save"),
    change: type("Name", "Hours"),
    body: edits("Run hours"),
    unanswered: {
      props: { context: { ...meters, api: lostApi } },
      send: tap("Save"),
    },
  },
  "Record readings": {
    file: "meters/RecordReadingsSheet.tsx",
    name: "RecordReadingsSheet",
    props: (onClose) => ({
      context: meters,
      asset: tank,
      views: [meterView],
      onClose,
    }),
    change: type("Run hours, h", "41"),
    body: NEW,
  },
  "Save a PM compliance view": {
    file: "pm-compliance/SaveViewSheet.tsx",
    name: "SaveViewSheet",
    props: (onClose) => ({ views: { api }, settings: {}, onClose }),
    send: tap("Save view"),
    change: type("View name", "Late this week"),
    body: NEW,
    unanswered: {
      props: { views: { api: lostApi } },
      send: tap("Save view"),
      again: type("View name", "Late"),
      body: edits("Late this week"),
    },
  },
  "Recovery plan": {
    file: "pm-compliance/RecoveryPlanSheet.tsx",
    name: "RecoveryPlanSheet",
    props: (onClose) => ({
      planning,
      ids: ["wo-1"],
      timeZone: "UTC",
      online: true,
      onChanged: nothing,
      onClose,
    }),
    change: async (screen) => {
      await screen.tap("Crew, Leave as it is");
      await screen.tap("No crew");
    },
    body: NEW,
    unanswered: {
      props: { planning: { ...planning, api: recoveryApi } },
      send: (screen) => screen.tap("Review changes", "Save 1 change", "Back"),
      again: async (screen) => {
        await screen.tap("Lead, Leave as it is");
        await screen.tap("No lead");
      },
      body: edits("PM work needing attention"),
    },
  },
  "Recovery plan, once its work is Planned": {
    file: "pm-compliance/RecoveryPlanSheet.tsx",
    name: "RecoveryPlanSheet",
    props: (onClose) => ({
      planning: {
        ...planning,
        api: planFirstApi(),
        schedule: { ...planning.schedule, shifts: week.shifts },
      },
      ids: ["wo-1"],
      timeZone: "UTC",
      online: true,
      onChanged: nothing,
      onClose,
    }),
    change: async (screen) => {
      await screen.tap("Day, Leave as it is");
      chooseDay("2026-12-14");
      await screen.with({});
      await screen.tap(
        "Shift, Pick a shift",
        "Day shift, 06:00–18:00",
        "Review changes",
      );
      await screen.tap("Move it to Planned first", "Save 1 change", "Back");
    },
    body: edits("PM work needing attention"),
  },
  "Name a backlog view": {
    file: "reports/ViewsSheet.tsx",
    name: "ViewsSheet",
    props: (onClose) => ({
      api: views,
      pmViews: null,
      pins: views,
      view: {},
      onOpen: nothing,
      onOpenCompliance: nothing,
      onHomeChanged: nothing,
      onLost: nothing,
      onClose,
    }),
    change: type("View name", "Late this week"),
    body: NEW,
    unanswered: {
      props: {
        api: {
          list: async () => ({ kind: "ok", value: [] }),
          save: lost,
        },
      },
      send: tap("Save current Backlog view"),
      again: type("View name", "Late"),
      body: edits("Late this week"),
    },
  },
  "Dismiss an interval change": {
    file: "pms/IntervalProposal.tsx",
    name: "DecisionSheet",
    props: (onClose) => ({
      data: pms,
      entry: pmEntry,
      move: "dismiss",
      proposal: { evidence: {} },
      onDecided: nothing,
      onOpenRecord: nothing,
      scrollY: { current: 0 },
      evidenceOrder: { current: null },
      onClose,
    }),
    change: type("Reason", "Too soon"),
    body: NEW,
    unanswered: {
      props: { data: { ...pms, api: lostApi } },
      send: tap("Dismiss proposal"),
      again: type("Reason", "Belt is new"),
      body: edits("Reason"),
    },
  },
  "Add a PM step": {
    file: "pms/PmContents.tsx",
    name: "StepSheet",
    props: (onClose) => ({
      steps: [],
      index: null,
      section: "",
      onChange: nothing,
      onClose,
    }),
    change: type("Step label", "Check the belt"),
    body: NEW,
  },
  "Rename a PM section": {
    file: "pms/PmContents.tsx",
    name: "SectionSheet",
    props: (onClose) => ({
      steps: [],
      name: "Guards",
      onChange: nothing,
      onRenamed: nothing,
      onClose,
    }),
    change: type("Section name", "Covers"),
    body: edits("Guards"),
  },
  "Change a planned part": {
    file: "pms/PmPlannedParts.tsx",
    name: "PartsSetup",
    props: () => ({
      data: pms,
      parts: [{ ...belt, quantity: "1" }],
      refusal: null,
      back: { label: "PM", onPress: nothing },
      onChange: nothing,
    }),
    start: tap("Change"),
    field: "Quantity · each",
    change: type("Quantity, each", "2"),
    body: NEW,
  },
  "Choose a PM part": {
    file: "pms/PmPartChoice.tsx",
    name: "PmPartChoice",
    props: (onCancel) => ({
      data: pms,
      initial: belt,
      quantity: "1",
      onConfirm: nothing,
      onCancel,
    }),
    change: type("Quantity, each", "2"),
    body: NEW,
  },
  "Switch off a PM": {
    file: "pms/PmSwitchSheet.tsx",
    name: "PmSwitchSheet",
    props: (onClose) => ({
      api,
      entry: pmEntry,
      move: "off",
      online: true,
      onOutcome: nothing,
      onOpenWorkOrder: nothing,
      onClose,
    }),
    change: type("Reason (required)", "Line stopped"),
    body: NEW,
    unanswered: {
      props: { api: lostApi },
      send: tap("Switch off"),
      again: type("Reason (required)", "Line rebuilt"),
      body: edits("Reason"),
    },
  },
  "Skip a PM cycle": {
    file: "pms/parts.tsx",
    name: "SkipSheet",
    props: (onClose) => ({
      data: pms,
      pmId: "pm-1",
      target: {
        due_on: "2026-12-10",
        due_reading: null,
        order: null,
        pausedBy: null,
      },
      onDone: nothing,
      onClose,
    }),
    change: type("Reason", "Line stopped"),
    body: NEW,
  },
  "New site": {
    file: "sites/SiteForm.tsx",
    name: "SiteForm",
    props: (onClose) => ({
      start: newSiteForm({ timeZone: "America/Chicago", currency: "USD" }),
      ...site,
      onClose,
    }),
    change: type("Name", "Dallas Plant 03"),
    body: discard.body(null),
  },
  "Edit a site": {
    file: "sites/SiteForm.tsx",
    name: "SiteForm",
    props: (onClose) => ({
      start: editSiteForm({
        id: "s-1",
        name: "Dallas Plant 02",
        code: "D02",
        time_zone: "America/Chicago",
        currency: "USD",
      }),
      ...site,
      onClose,
    }),
    change: type("Name", "Dallas Plant"),
    body: edits("Dallas Plant 02"),
  },
  "New PM": {
    file: "pms/PmForm.tsx",
    name: "PmForm",
    props: (onClose) => ({
      data: {
        ...pms,
        drafts: { list: never },
        today: "2026-12-15",
        facts: { siteShare: 0.1, assets: [] },
        meters: { of: () => [], failed: false, retry: nothing, add: nothing },
        may: { build: true, skip: true, apply: true, editTolerance: false },
        reads: { get: () => null },
        subTypes: [],
        crews: [],
        onLost: nothing,
      },
      entry: null,
      onSaved: nothing,
      onGone: nothing,
      onClose,
    }),
    change: type("Title", "Oil the chain"),
    body: NEW,
  },
  "New default PM": {
    file: "asset-types/DefaultPmSheet.tsx",
    name: "EditSheet",
    props: (onClose) => ({
      type: conveyor,
      block: {},
      organisation: "Example Bottling",
      run: never,
      online: true,
      onDone: nothing,
      onClose,
    }),
    change: type("PM title", "Oil the chain"),
    body: NEW,
  },
  "Edit a drafted PM": {
    page: NEW,
    file: "pms/drafts/DraftReview.tsx",
    name: "DraftReview",
    props: () => ({
      data: {
        ...pms,
        me: { id: "p-1", name: "Ana Ruiz" },
        drafts: { decide: lost },
        may: {},
      },
      initial: drafted,
      form: {},
      onClose: nothing,
      onSaved: nothing,
      onGone: nothing,
    }),
    start: tap("Edit Title"),
    field: "Title",
    change: type("Title", "Grease bearings"),
    body: edits("Title"),
    unanswered: {
      send: tap("Save"),
      again: type("Title", "Grease the bearings"),
    },
  },
  "Link a drafted PM's part": {
    file: "pms/drafts/DraftPartChoice.tsx",
    name: "DraftPartChoice",
    props: () => ({
      row: { key: "parts.1", label: "Part" },
      view: {
        ...drafted,
        part_matches: { "parts.1": { ...belt, status: "matched" } },
      },
      data: pms,
      busy: false,
      may: true,
      onConfirm: async () => "unreachable",
    }),
    start: tap("Confirm"),
    field: "Quantity · each",
    change: type("Quantity, each", "2"),
    body: NEW,
    unanswered: {
      send: (screen) => screen.last("Confirm"),
      again: type("Quantity, each", "3"),
      body: edits("Belt"),
    },
  },
  "Reject a drafted PM": {
    file: "pms/drafts/DraftReview.tsx",
    name: "RejectSheet",
    cancel: "Keep reviewing",
    props: (onClose) => ({ online: true, onReject: never, onClose }),
    change: type("Reason", "Wrong asset"),
    body: NEW,
  },
  "On the spot work": {
    file: "work-orders/OnTheSpotSheet.tsx",
    name: "OnTheSpotSheet",
    props: (onClose) => ({
      data: { assets: [], places: [], siteName: "Dallas Plant 02" },
      source: { start: nothing },
      offline: false,
      running: [],
      onClose,
    }),
    change: tap("Safety"),
    body: NEW,
  },
  "Pick a part kit": {
    file: "work-orders/PartKit.tsx",
    name: "KitSheet",
    props: (close) => ({
      host: kitHost,
      kit: { staging_spot: null },
      editor: new session.PartKitEditor({
        kind: "ready",
        spot: "",
        consolidate: false,
      }),
      finished: nothing,
      returnFocus: nothing,
      blockWrites: nothing,
      close,
    }),
    change: type("Where is the whole kit now?", "Rack 2"),
    body: NEW,
  },
  "Edit a drafted placement": {
    file: "work-orders/DraftWeekSheet.tsx",
    name: "DraftWeekSheet",
    cancel: "Draft week",
    props: (onClose) => ({
      state: placement(null),
      ctx: week,
      people: [],
      days: [{ day: "2026-12-07", label: "Mon 7", short: "7" }],
      crews: [],
      needsReason: false,
      dispatch: ({ type }: { type: string }) => type === "edit" && onClose(),
      onConfirm: nothing,
    }),
    change: type("Start time (optional)", "08:00"),
    body: NEW,
    elsewhere: { state: placement("07:00") },
  },
  "Unlock a week": {
    file: "work-orders/WeekLockSheets.tsx",
    name: "UnlockWeekSheet",
    cancel: "Keep locked",
    props: (onClose) => ({
      title: "Unlock this week?",
      body: "The baseline stays.",
      busy: false,
      failed: false,
      onUnlock: nothing,
      onClose,
    }),
    change: type("Reason", "Line stopped"),
    body: NEW,
    unanswered: {
      send: async (screen) => {
        await screen.tap("Unlock week");
        await screen.with({ failed: true });
      },
      again: type("Reason", "Belt torn"),
      body: edits("Reason"),
    },
  },
  "Add another cost": {
    file: "work-orders/AddOtherCostSheet.tsx",
    name: "AddOtherCostSheet",
    props: (onClose) => ({
      order,
      cost: { currency: "USD", categories: [], add: nothing },
      mayAdd: true,
      onSaved: nothing,
      onClose,
    }),
    change: type("Amount (USD)", "40"),
    body: NEW,
  },
  "Put on hold": {
    file: "work-orders/HoldSection.tsx",
    name: "PutOnHoldSheet",
    props: (onClose) => ({
      order,
      siteName: "Dallas Plant 02",
      reasons: [{ key: "parts", name: "Waiting for parts" }],
      timersWarning: null,
      error: null,
      onSubmit: nothing,
      onClose,
    }),
    change: type("Note (optional)", "Due Friday"),
    body: NEW,
  },
  "Add time": {
    file: "work-orders/HoldSection.tsx",
    name: "ManualTimeSheet",
    props: (onClose) => ({ order, categories, onSubmit: nothing, onClose }),
    change: type("Hours", "2"),
    body: NEW,
  },
  "Correct another cost": {
    file: "cost/CorrectOtherCostSheet.tsx",
    name: "CorrectOtherCostSheet",
    props: (onClose) => ({
      api,
      correction,
      latest: null,
      categories: [],
      currency: "USD",
      online: true,
      onDraft: nothing,
      onRebase: nothing,
      onStale: nothing,
      onSaved: nothing,
      onClose,
    }),
    change: (screen) =>
      screen.with({
        correction: {
          ...correction,
          draft: { ...correction.draft, amount: "450" },
        },
      }),
    body: NEW,
    unanswered: {
      props: {
        api: { correctOther: async () => ({ kind: "offline" }) },
        categories: [{ key: "hire", name: "Hire" }],
      },
      send: async (screen) => {
        await screen.with({ correction: corrected("450.00") });
        await screen.tap("Save correction");
      },
      again: (screen) => screen.with({ correction: corrected("475.00") }),
      body: edits("Crane hire"),
    },
  },
  "Correct time": {
    file: "cost/TimeEntries.tsx",
    name: "TimeEntries",
    props: () => ({
      api: time(never),
      workOrderId: "wo-1",
      refreshKey: "",
      mayCorrect: true,
      online: true,
      locked: false,
      categories,
      timeZone: "UTC",
      onCorrected: nothing,
    }),
    start: tap("Correct category"),
    field: "Reason",
    change: type("Reason", "Drove to site"),
    body: NEW,
    unanswered: {
      props: { api: time(async () => ({ kind: "offline" })) },
      send: tap("Travel", "Save correction"),
      again: type("Reason", "Drove to the depot"),
      body: edits("Luis Ortega · 1 h · Normal"),
    },
  },
  "Count a bin": {
    file: "parts/BinCountSheet.tsx",
    name: "BinCountSheet",
    names: { DetentSheet: parts.DetentSheet },
    props: (onClose) => ({
      siteId: parts.SITE,
      siteName: "Riverside plant",
      part: "Oil filter",
      unit: "ea",
      bin: { id: "b-1", storeroom_name: "Main store", bin_name: "A-01" },
      version: 1,
      send: never,
      online: true,
      onSaved: nothing,
      onSignedOut: nothing,
      onClose,
    }),
    change: async (screen) => {
      await screen.type("Counted quantity, ea", "5");
      await screen.type("Reason", "Monthly count");
    },
    send: tap("Record count"),
    body: NEW,
    unanswered: { props: { send: lost }, send: tap("Record count") },
  },
  "Issue a part": {
    file: "parts/PartIssues.tsx",
    name: "MovementSheet",
    names: parts.phone,
    props: (onClose) => ({
      site: parts.SITE,
      api: parts.service(),
      movement: {
        cachedAssets: () => [],
        assets: lost,
        onHand: () => null,
        queue: () => false,
      },
      part: parts.filter,
      online: true,
      timeZone: "UTC",
      choices: [],
      onQueued: nothing,
      onClose,
    }),
    change: type("Reason", "Belt worn"),
    body: NEW,
    elsewhere: { part: { ...parts.filter, name: "Fuel filter" } },
  },
  "Add bin": {
    file: "parts/PartRecordView.tsx",
    name: "AddBinSheet",
    props: (onClose) => ({
      siteId: parts.SITE,
      siteName: "Riverside plant",
      api: parts.service({ ...parts.rooms, placePartInBin: never }),
      online: true,
      part: parts.filter,
      onSaved: nothing,
      onSignedOut: nothing,
      onClose,
    }),
    change: async (screen) => {
      await screen.tap("+ Bin");
      await screen.type("New bin name", "A-09");
    },
    undo: tap("+ Bin", "A-01"),
    send: tap("Save"),
    body: NEW,
    refused: () => ({
      api: parts.service({
        ...parts.rooms,
        createBin: lostThen(refusedFor("role_refused")),
      }),
    }),
    unanswered: {
      props: { api: parts.service({ ...parts.rooms, createBin: lost }) },
      send: tap("Save"),
      again: type("New bin name", "A-10"),
      body: edits("Oil filter"),
    },
  },
  "Add bin, before its part can be bought": {
    file: "parts/PartRecordView.tsx",
    name: "PartRecordView",
    props: (onBack) => ({
      siteId: parts.SITE,
      siteName: "Riverside plant",
      session: parts.as("Storekeeper"),
      api: parts.service(parts.rooms),
      online: true,
      part: parts.filter,
      auditAccess: null,
      placementOnly: true,
      onSignedOut: nothing,
      onBack,
    }),
    change: tap("+ Bin"),
    body: NEW,
  },
  "Edit stock targets": {
    file: "parts/PartRecordView.tsx",
    name: "StockTargetsModal",
    props: (onClose) => ({
      room: "Main store",
      unit: "ea",
      targets: { minimum: 4, maximum: 12, version: 2 },
      online: true,
      save: never,
      onSaved: nothing,
      onSignedOut: nothing,
      onClose,
    }),
    change: type("Minimum, ea", "5"),
    send: tap("Save stock targets"),
    body: edits("Main store"),
    elsewhere: { targets: { minimum: 1, maximum: 2, version: 3 } },
    refused: () => ({ save: lostThen(refusedFor("version_changed")) }),
    unanswered: {
      props: { save: lost },
      send: tap("Save stock targets"),
      again: type("Minimum, ea", "6"),
    },
  },
  "Add part": {
    file: "parts/StockScreen.tsx",
    name: "AddPartSheet",
    props: (onClose) => ({
      siteId: parts.SITE,
      perms: { mayEditLocal: true, mayEditShared: false, mayAddPart: true },
      api: parts.service({ createPart: never }),
      online: true,
      onSaved: nothing,
      onSignedOut: nothing,
      onClose,
    }),
    change: async (screen) => {
      await screen.type("Part name", "Oil filter");
      await screen.type("Stock unit", "ea");
    },
    send: tap("Save"),
    body: NEW,
    refused: () => ({
      api: parts.service({
        createPart: lostThen(refusedFor("duplicate_name")),
      }),
    }),
    unanswered: {
      props: { api: parts.service({ createPart: lost }) },
      send: tap("Save"),
      again: type("Stock unit", "box"),
      body: edits("Oil filter"),
    },
  },
  "Link a spare part": {
    file: "parts/SparePartsSection.tsx",
    name: "LinkPartModal",
    props: (onClose) => ({
      visible: true,
      target: "asset",
      siteId: parts.SITE,
      api: parts.service(),
      online: true,
      onLink: never,
      onSignedOut: nothing,
      onClose,
    }),
    change: async (screen) => {
      await screen.tap("Oil filter, P-1041, Local, 6 available, ea");
      await screen.type("Note (optional)", "Drive end");
    },
    send: tap("Link part"),
    body: NEW,
    unanswered: {
      props: { onLink: async () => ({ error: "Not saved", answered: false }) },
      send: tap("Link part"),
      again: type("Note (optional)", "Both ends"),
      body: edits("Oil filter"),
    },
  },
  "Edit a vendor's terms": {
    ...parts.vendors,
    start: tap("Harbor Supply, Local, Preferred", "Edit offer"),
    field: "Pack label",
    change: type("Vendor part number", "HF-23"),
    send: tap("Save"),
    body: edits("Harbor Supply"),
    unanswered: {
      props: parts.vendorsAnswer(parts.unheard),
      send: tap("Save"),
      again: type("Vendor part number", "HF-24"),
    },
  },
  "Link a vendor": {
    ...parts.vendors,
    start: tap("Choose vendor", "Mill Street Tools, Local"),
    field: "Vendor part number",
    change: type("Vendor part number", "HF-23"),
    send: tap("Link vendor"),
    body: NEW,
    unanswered: {
      props: parts.vendorsAnswer(parts.unheard),
      send: tap("Link vendor"),
      again: type("Vendor part number", "HF-24"),
      body: edits("Mill Street Tools"),
    },
  },
  "Edit a vendor": {
    ...parts.vendors,
    start: tap("Harbor Supply, Local, Preferred", "Edit vendor"),
    field: "Vendor name",
    change: type("Vendor name", "Harbor"),
    send: tap("Save"),
    body: edits("Harbor Supply"),
    refused: () => {
      const save = lostThen(refusedFor("duplicate_name"));
      return parts.vendorsAnswer(async () => {
        const answer = await save();
        return "error" in answer
          ? { ok: false, error: answer.error }
          : parts.unheard();
      });
    },
    unanswered: {
      props: parts.vendorsAnswer(parts.unheard),
      send: tap("Save"),
      again: type("Vendor name", "Harbour"),
    },
  },
  "Add a vendor": {
    ...parts.vendors,
    start: tap("Choose vendor", "Add local vendor"),
    field: "Vendor name",
    change: type("Vendor name", "Pier Tools"),
    send: tap("Save"),
    body: NEW,
    unanswered: {
      props: parts.vendorsAnswer(parts.unheard),
      send: tap("Save"),
      again: type("Vendor name", "Pier Street Tools"),
      body: edits("Pier Tools"),
    },
  },
  "Transfer stock": {
    file: "parts/Transfers.tsx",
    name: "Transfers",
    props: () => ({
      api: parts.transferClient({ send: never }),
      site: parts.SITE,
      session: parts.as("Storekeeper"),
      part: parts.filter,
      online: true,
      signedOut: nothing,
      updated: nothing,
      history: false,
    }),
    start: tap("Transfer stock"),
    field: "Quantity",
    change: async (screen) => {
      await screen.tap("Destination bin, Choose…", "Main store / A-02");
      await screen.type("Quantity, ea", "2");
    },
    send: tap("Dispatch 2 ea"),
    body: NEW,
    unanswered: {
      props: {
        api: parts.transferClient(),
      },
      send: tap("Dispatch 2 ea"),
    },
  },
  "Link a repair cost": {
    file: "parts/SerialRepair.tsx",
    name: "RepairSheet",
    names: parts.phone,
    props: (close) => ({
      api: parts.service({ serialRepair: never }),
      site: parts.SITE,
      order: "wo-1",
      code: "WO-1042",
      online: true,
      view: parts.repair,
      selection: { kind: "cost", row: parts.repair.removed[0], id: "r-1" },
      refresh: nothing,
      close,
    }),
    change: tap("Courier"),
    send: tap("Link repair cost"),
    body: NEW,
    unanswered: {
      props: { api: parts.service({ serialRepair: lost }) },
      send: tap("Link repair cost"),
      again: tap("Seal shop"),
      body: edits("Mechanical seal"),
    },
  },
  "Inspect a spare": {
    file: "parts/SerialSpares.tsx",
    name: "SerialSpareSheet",
    names: parts.phone,
    cancel: "Open repair work order WO-2050",
    props: (close) => ({
      part: parts.filter,
      spare: {
        cycle: { id: "c-1", serial_number: "MS-0007" },
        state: { kind: "awaiting_inspection" },
        eligibility: { inspect: true, release: false },
        inspection_pending: false,
        inspector: null,
        repair_order: { id: "wo-2", code: "WO-2050" },
      },
      online: true,
      pending: false,
      canInspect: true,
      onOpenRepairOrder: nothing,
      save: never,
      close,
    }),
    change: tap("Fail"),
    send: tap("Record inspection"),
    body: NEW,
    unanswered: {
      props: { save: async () => "uncertain" },
      send: tap("Record inspection"),
    },
  },
  "Close what is still due": {
    file: "parts/PhoneDeliveryResolution.tsx",
    name: "PhoneDeliveryResolution",
    names: parts.phone,
    cancel: "Back to PO-0007",
    props: () => ({
      api: { resolveDelivery: never, record: lost },
      order: buying.receivingOrder({
        receiving: buying.receiving({ can_close: true }),
      }),
      online: true,
      reload: nothing,
    }),
    start: tap(session.purchaseExceptionCopy.close),
    field: "Reason",
    change: type("Reason", "Discontinued"),
    send: tap("Close 4 units"),
    body: NEW,
    unanswered: {
      props: { api: { resolveDelivery: lost, record: lost } },
      send: tap("Close 4 units"),
      again: type("Reason", "No longer made"),
      body: edits("PO-0007"),
    },
  },
  "New purchase request": {
    ...parts.purchases({
      list: async () => ({ kind: "ok", value: { rows: [], next: null } }),
      preview: async () => ({
        kind: "ok",
        value: { terms: buying.terms(), currency: "USD" },
      }),
      submit: lost,
    }),
    cancel: "Back to Purchases",
    start: tap("New request"),
    field: "Units",
    change: async (screen) => {
      await screen.tap("Mechanical seal, 45 mm, P-0045");
      await screen.tap("Main store, A1");
      await screen.tap("Example Seal Supply, Preferred");
      await screen.type("Units", "4");
    },
    body: NEW,
    unanswered: { send: tap("Submit request"), again: type("Units", "5") },
  },
  "Amend an order": {
    ...parts.purchases(
      {
        record: async () => ({
          kind: "ok",
          value: buying.ordered(
            { available_actions: ["edit"] },
            { status: "approved", dispatch: undefined },
          ),
        }),
        amend: lost,
      },
      { kind: "order", id: "order-1" },
    ),
    cancel: "Back to PO-0007",
    start: tap("Amend order"),
    field: "Units",
    change: type("Units", "16"),
    body: edits("PO-0007"),
    unanswered: { send: tap("Save changes"), again: type("Units", "20") },
  },
  "Receive a delivery": {
    ...parts.purchases(
      { record: async () => parts.received, receive: lost },
      { kind: "order", id: "order-1" },
    ),
    cancel: "Back to PO-0007",
    start: tap("Receive delivery"),
    field: "Whole packs",
    change: type("Whole packs", "1"),
    body: NEW,
  },
  "Receive a delivery of several requests": {
    ...parts.purchases(
      {
        allocatedOrder: async () => ({
          kind: "ok",
          value: buying.splitOrder(
            { status: "dispatched" },
            {
              lines: [
                buying.line({
                  receiving: buying.receiving({ history: [], due: 12 }),
                }),
              ],
            },
          ),
        }),
      },
      { kind: "allocation", id: "split-1" },
    ),
    cancel: "Back to PO-0009",
    start: tap("Receive delivery"),
    field: "Whole packs",
    change: type("Whole packs", "1"),
    body: NEW,
  },
  "Split a request over vendors": {
    ...parts.purchases(
      {
        record: async () => ({
          kind: "ok",
          value: buying.request({
            status: "approved",
            allocation_remaining: 12,
          }),
        }),
        previewAllocation: async () => ({
          kind: "ok",
          value: { token: "t-1", preview: [] },
        }),
        saveAllocation: lost,
      },
      { kind: "request", id: "request-1" },
    ),
    cancel: "Back to PR-0012",
    start: async (screen) => {
      await screen.tap("Split across vendors · Remaining 12");
      await screen.redraw();
    },
    field: "Units",
    change: async (screen) => {
      await screen.tap("Example Seal Supply");
      await screen.type("Units", "12");
    },
    body: NEW,
    unanswered: { send: tap("Review orders", "Save orders") },
  },
  "Decide on an order": {
    ...parts.purchases(
      {
        allocatedOrder: async () => ({
          kind: "ok",
          value: buying.splitOrder({}, buying.decisions),
        }),
        decideAllocation: lost,
      },
      { kind: "allocation", id: "split-1" },
    ),
    change: type("Decision reason", "Too many"),
    body: NEW,
    refused: () => ({
      api: {
        allocatedOrder: async () => ({
          kind: "ok",
          value: buying.splitOrder({}, buying.decisions),
        }),
        decideAllocation: lostThen(refusedFor("version_changed")),
      },
    }),
    unanswered: {
      send: tap("Reject"),
      again: type("Decision reason", "Far too many"),
    },
  },
  "Decide on an order that is read again": {
    ...parts.purchases({}, { kind: "allocation", id: "split-1" }),
    before: () => {
      reads = 0;
    },
    given: {
      api: {
        allocatedOrder: async () =>
          reads++
            ? never()
            : { kind: "ok", value: buying.splitOrder({}, buying.decisions) },
        decideAllocation: async () => refusedFor("version_changed"),
      },
    },
    change: async (screen) => {
      await screen.type("Decision reason", "Too many");
      await screen.tap("Reject");
    },
    body: NEW,
  },
  "Split a request while it is checked": {
    ...parts.purchases(
      {
        record: async () => ({
          kind: "ok",
          value: buying.request({
            status: "approved",
            allocation_remaining: 12,
          }),
        }),
        previewAllocation: never,
      },
      { kind: "request", id: "request-1" },
    ),
    cancel: "Back to PR-0012",
    start: async (screen) => {
      await screen.tap("Split across vendors · Remaining 12");
      await screen.redraw();
    },
    field: "Units",
    change: async (screen) => {
      await screen.tap("Example Seal Supply");
      await screen.type("Units", "12");
      await screen.tap("Review orders");
    },
    body: NEW,
  },
  "Amend an order of several requests": {
    ...parts.purchases(
      {
        allocatedOrder: async () => ({
          kind: "ok",
          value: buying.splitOrder({ status: "approved" }, { can_edit: true }),
        }),
        previewAllocatedRevision: async () => ({
          kind: "ok",
          value: {
            token: "t-1",
            preview: { status: "pending", currency: "USD", lines: [] },
          },
        }),
        saveAllocatedRevision: lost,
      },
      { kind: "allocation", id: "split-1" },
    ),
    start: tap("Amend order, PR-0012, Mechanical seal, 45 mm"),
    field: "Units",
    change: type("Units", "16"),
    body: NEW,
    unanswered: {
      send: tap("Review changes", "Save changes"),
      again: type("Units", "20"),
    },
  },
  "Buy a part a PM is short of": {
    file: "parts/ShortagePurchaseScreen.tsx",
    name: "ShortagePurchaseScreen",
    names: parts.phone,
    props: (close) => ({
      session: parts.as("Storekeeper"),
      siteId: "site-1",
      siteName: "Main Plant",
      timeZone: "UTC",
      parts: parts.buyable,
      api: { preview: never },
      shortage: {
        workOrderId: "wo-1",
        partId: "part-1",
        units: 3,
        job: "WO-1042 Oil the chain",
      },
      online: true,
      signedOut: nothing,
      saved: nothing,
      close,
    }),
    change: tap("Main store, A1"),
    body: NEW,
  },
  "Draft a purchase in the test fixture": {
    file: "parts/PurchaseFixtureScreen.tsx",
    name: "PurchaseFixtureScreen",
    names: {
      ...parts.phone,
      PurchaseHarness: "harness",
      useContext: (context: unknown) =>
        context === "harness" ? null : { keyboard: false },
    },
    props: () => ({
      visible: true,
      online: true,
      close: nothing,
      siteName: "Main Plant",
      timeZone: "UTC",
      top: 0,
      bottom: 0,
      rootBar: null,
      rootTitle: null,
      navigation: () => null,
    }),
    start: tap(
      "Purchase requests",
      "Fixture controls",
      "Storekeeper",
      "New request",
    ),
    field: "Units",
    change: type("Units", "4"),
    body: NEW,
  },
  "Flag equipment": {
    file: "flags/FlagsScreen.tsx",
    name: "FlagsScreen",
    props: (onClose) => ({
      data: flags,
      open: {
        kind: "raise",
        start: { location_id: "l1", near_asset_id: null, name: "" },
      },
      types: [],
      onOpenAsset: nothing,
      onClose,
    }),
    change: type("Name", "Unlabelled pump"),
    body: NEW,
  },
  "Edit a flag": {
    file: "flags/FlagsScreen.tsx",
    name: "FlagsScreen",
    props: (onClose) => ({
      data: flags,
      open: { kind: "detail", id: "f-1" },
      types: [tankType],
      onOpenAsset: nothing,
      onClose,
    }),
    start: tap("Edit flag"),
    field: "Note (optional)",
    change: type("Note (optional)", "By the door"),
    body: edits("Unlabelled pump"),
    elsewhere: {
      data: {
        ...flags,
        flags: [{ ...flag, name: "Old pump", location_id: "l2", note: "Wet" }],
      },
    },
  },
  "Dismiss a flag": {
    file: "flags/FlagsScreen.tsx",
    name: "FlagsScreen",
    cancel: "Back",
    props: (onClose) => ({
      data: flags,
      open: { kind: "detail", id: "f-1" },
      types: [tankType],
      onOpenAsset: nothing,
      onClose,
    }),
    start: tap("Dismiss with a reason"),
    field: "Reason",
    change: type("Reason", "Already listed"),
    body: NEW,
    elsewhere: {
      data: {
        ...flags,
        flags: [{ ...flag, name: "Old pump", location_id: "l2", note: "Wet" }],
      },
    },
  },
  "Add a flag as an asset": {
    file: "flags/FlagsScreen.tsx",
    name: "FlagsScreen",
    cancel: "Back",
    props: (onClose) => ({
      data: flags,
      open: { kind: "detail", id: "f-1" },
      types: [tankType],
      onOpenAsset: nothing,
      onClose,
    }),
    start: tap("Add asset from this flag"),
    field: "Model",
    change: type("Model", "RP-1"),
    body: NEW,
    elsewhere: {
      data: {
        ...flags,
        flags: [{ ...flag, name: "Old pump", location_id: "l2", note: "Wet" }],
      },
    },
  },
  "A person's rate": {
    ...labour,
    start: tap(luis),
    field: "Rate per hour",
    change: type("Rate per hour", "60"),
    body: edits("Luis Ortega"),
    unanswered: {
      send: async (screen) => {
        answers(
          labourRoutes({ "POST /api/sites/s-1/labour-rates": "unreachable" }),
        );
        await screen.tap("Save rate");
      },
      again: type("Rate per hour", "61"),
      body: edits("Luis Ortega"),
    },
  },
  "A time category": {
    ...labour,
    start: tap("Overtime, × 1.5"),
    field: "Multiplier",
    change: type("Multiplier", "2"),
    body: NEW,
    unanswered: {
      send: async (screen) => {
        answers(labourRoutes({ "PUT /api/sites/s-1/labour": "unreachable" }));
        await screen.tap("Save");
      },
      again: type("Multiplier", "3"),
      body: edits("Overtime"),
    },
  },
  "Days recordings are kept": {
    file: "ai/AiSettingsScreen.tsx",
    name: "AiSettingsScreen",
    before: () => answers(aiRoutes()),
    props: settings,
    cancel: "Back to Manage",
    change: type("Days kept", "30"),
    body: edits("AI settings"),
    unanswered: {
      send: async (screen) => {
        answers(aiRoutes({ "PATCH /api/sites/s-1": "unreachable" }));
        await screen.tap("Save");
      },
    },
  },
  "Edit a request": {
    file: "requests/MyRequests.tsx",
    name: "MyRequests",
    names: { PhoneRequesterMessages: () => null },
    cancel: "Back to Home",
    props: (onClose) => ({
      data: mine([request(1)]),
      initial: request(1).id,
      onClose,
    }),
    start: async (screen) => {
      await screen.tap("Edit what’s wrong");
    },
    field: "What’s wrong?",
    change: type("What’s wrong?", "The belt slips."),
    body: NEW,
  },
  "Upload a main photo": {
    file: "assets/MainPhotoScreen.tsx",
    name: "MainPhotoScreen",
    names: {
      ...picker,
      documentStyles,
      useDocumentsApi: () => documents,
      usePictureAccess: () => pictures,
    },
    before: () =>
      answers({
        "GET /api/assets/a-1/photos": {
          status: 200,
          body: { main_photo: null, may_edit: true, photos: [] },
        },
      }),
    props: (onClose) => ({
      assetId: "a-1",
      name: "Rinse pump",
      timeZone: "UTC",
      onClose,
      onSaved: nothing,
    }),
    start: tap("Upload a photo"),
    field: "Title",
    change: type("Title", "Rinse pump, front"),
    body: NEW,
    unanswered: {
      send: tap("Choose photo", "Upload"),
      again: tap("Change photo"),
      body: NEW,
    },
  },
  "Add a record's document": {
    file: "documents/DocumentsEntry.tsx",
    name: "RecordDocuments",
    names: { ...picker, RefreshControl: () => null, documentStyles },
    props: () => ({
      owner: { kind: "location", id: "l-1", name: "Packing hall" },
      access: documentAccess,
    }),
    start: async (screen) => {
      await screen.tap(
        "Technical documents, 0 documents",
        "Add technical document",
      );
    },
    field: "Title",
    cancel: "Back to Technical documents",
    change: type("Title", "Pump manual"),
    body: NEW,
    unanswered: {
      send: tap("Choose file", "Upload"),
      again: tap("Change file"),
      body: NEW,
    },
  },
  "Say a document needs updating": {
    file: "documents/DocumentsEntry.tsx",
    name: "RecordDocuments",
    names: {
      RefreshControl: () => null,
      documentStyles,
      DocumentViewer: () => null,
      localFileFor: () => null,
      useOfflineDocumentNotes: () => [],
      queueOfflineDocumentNote: async () => null,
    },
    props: () => ({
      owner: { kind: "location", id: "l-1", name: "Packing hall" },
      access: { ...documentAccess, api: manuals },
    }),
    start: async (screen) => {
      await screen.tap("Technical documents, 1 document");
      await screen.tap(
        "Pump manual, Location · Packing hall · PDF · v1 · 1\u00a0KB, Online only",
      );
      await screen.tap("Needs update");
    },
    field: "What needs to change?",
    cancel: "Back to Pump manual",
    change: type("What needs to change?", "Page 4 is wrong"),
    body: NEW,
    unanswered: {
      send: tap("Send note"),
      again: type("What needs to change?", "Pages 4 and 5 are wrong"),
      body: NEW,
    },
  },
  "Add a work order's document": {
    file: "documents/WorkOrderDocuments.tsx",
    name: "WorkOrderDocumentsEntry",
    names: {
      ...picker,
      RefreshControl: () => null,
      documentStyles,
      useDocumentsAccess: () => documentAccess,
    },
    props: () => ({
      workOrderId: "wo-1",
      code: "WO-1042",
      status: "scheduled",
    }),
    start: async (screen) => {
      await screen.tap("Instructions and documents, 0 documents");
      await screen.tap("Add work instruction");
    },
    field: "Title",
    cancel: "Back to Instructions and documents",
    change: type("Title", "Pump manual"),
    body: NEW,
    unanswered: {
      send: tap("Choose file", "Upload"),
      again: tap("Change file"),
      body: NEW,
    },
  },
  "Add a PM's instruction": {
    file: "pms/PmContents.tsx",
    name: "InstructionsSetup",
    names: {
      ...picker,
      RefreshControl: () => null,
      documentStyles,
      useDocumentsAccess: () => documentAccess,
    },
    before: () => {
      pmDocuments = sharedRead();
    },
    props: () => ({
      data: {
        ...pms,
        facts: { nodes: [] },
        reads: {
          get: () => ({ value: held, at: 0 }),
          put: nothing,
          documents: () => pmDocuments,
        },
      },
      pmId: "pm-1",
      back: { label: "PM", onPress: nothing },
      onChanged: nothing,
    }),
    start: tap("Add work instruction"),
    field: "Title",
    cancel: "Back to Work instructions",
    change: type("Title", "Lockout steps"),
    body: NEW,
    unanswered: {
      send: tap("Choose file", "Upload"),
      again: tap("Change file"),
      body: NEW,
    },
  },
};
