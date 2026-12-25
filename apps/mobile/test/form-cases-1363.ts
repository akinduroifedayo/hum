import type { PersonDetail } from "@hum/session";
import * as session from "@hum/session";
import type { FormCase, Screen } from "./form-exits-1363.ts";
import { assets, tank, tankType } from "./phone-record-scene.ts";
import { mine, request } from "./phone-requests-1358-samples.ts";
import { answers, SERVER, SITE } from "./phone-settings-1361-draw.ts";
import { aiRoutes, labourRoutes, luis } from "./phone-settings-1361-samples.ts";
import { conveyor } from "./phone-settings-1361-types.ts";

// The phone's forms of #1363, with invented records, and what a person changes.

const NEW = "Nothing has been saved yet.";
const edits = (name: string) => `Your edits to ${name} aren’t saved.`;
const never = () => new Promise<never>(() => {});
const nothing = () => {};
/** Hum, which takes every call and answers none. */
const api = new Proxy({}, { get: () => never });

const type = (label: string, text: string) => (screen: Screen) =>
  screen.type(label, text);
const tap = (label: string) => (screen: Screen) => screen.tap(label);

const omar = {
  id: "p-9",
  name: "Omar Haddad",
  initials: "OH",
  company_role: null,
  sites: [
    { id: "s-1", code: "D02", name: "Dallas Plant 02", roles: ["Planner"] },
  ],
  addable_sites: [],
  sign_in_sites: ["s-1"],
} as unknown as PersonDetail;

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
const pm = { id: "pm-1", title: "Monthly belt check", meter: null };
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
  id: "t-1",
  categoryKey: "normal",
  categoryName: "Normal",
  multiplier: "1",
  personName: "Luis Ortega",
  ms: 3_600_000,
};
const correction = {
  key: "k-1",
  fix: { id: "c-1", costId: "c-1" },
  draft: {
    description: "Crane hire",
    amount: "400",
    category: "hire",
    reason: "",
  },
};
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
const documentStyles = new Proxy({}, { get: () => ({}) });
const listed = async () => ({ kind: "ok", value: held });
const documents = {
  asset: listed,
  owner: listed,
  workOrder: listed,
  pm: listed,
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
  },
  "Change roles": {
    file: "people/RolesSheet.tsx",
    name: "RolesSheet",
    props: (onClose) => ({
      person: omar,
      edit: session.openRoleEdit(omar, { scope: "site", site_id: "s-1" }),
      live: true,
      busy: false,
      onEdit: nothing,
      onSave: nothing,
      onClose,
    }),
    change: (screen) =>
      screen.with({
        edit: {
          scope: "site",
          site_id: "s-1",
          adding: false,
          from: ["Planner"],
          roles: ["Planner", "Technician"],
        },
      }),
    send: (screen) => screen.with({ busy: true }),
    body: edits("Omar Haddad"),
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
  },
  "Recovery plan": {
    file: "pm-compliance/RecoveryPlanSheet.tsx",
    name: "RecoveryPlanSheet",
    props: (onClose) => ({
      planning: { api, schedule: { people: [], crews: [], shifts: [] } },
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
  "Choose a PM part": {
    file: "pms/PmPartChoice.tsx",
    name: "PmPartChoice",
    props: (onCancel) => ({
      data: pms,
      initial: {
        part_id: "pt-1",
        part_code: "PT-1",
        name: "Belt",
        stock_unit: "each",
      },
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
  "Edit a drafted PM": {
    file: "pms/drafts/DraftReview.tsx",
    name: "EditSheet",
    props: (onClose) => ({
      row: { key: "title", label: "Title" },
      edit: { kind: "text", text: "Grease" },
      error: null,
      busy: false,
      onChange: nothing,
      onSave: nothing,
      onClose,
    }),
    change: (screen) =>
      screen.with({ edit: { kind: "text", text: "Grease bearings" } }),
    body: edits("Title"),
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
  },
  "Correct time": {
    file: "cost/TimeEntries.tsx",
    name: "CorrectTimeSheet",
    props: (onClose) => ({
      draft: { entry, category: "normal", reason: "" },
      live: entry,
      reading: false,
      choices: categories,
      online: true,
      onDraft: nothing,
      onSave: never,
      onClose,
    }),
    change: (screen) =>
      screen.with({ draft: { entry, category: "travel", reason: "" } }),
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
  },
  "A person's rate": {
    ...labour,
    start: tap(luis),
    field: "Rate per hour",
    change: type("Rate per hour", "60"),
    body: edits("Luis Ortega"),
  },
  "A time category": {
    ...labour,
    start: tap("Overtime, × 1.5"),
    field: "Multiplier",
    change: type("Multiplier", "2"),
    body: NEW,
  },
  "Days recordings are kept": {
    file: "ai/AiSettingsScreen.tsx",
    name: "AiSettingsScreen",
    before: () => answers(aiRoutes()),
    props: settings,
    cancel: "Back to Manage",
    change: type("Days kept", "30"),
    body: edits("AI settings"),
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
  },
  "Add a record's document": {
    file: "documents/DocumentsEntry.tsx",
    name: "RecordDocuments",
    names: { RefreshControl: () => null, documentStyles },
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
  },
  "Add a work order's document": {
    file: "documents/WorkOrderDocuments.tsx",
    name: "WorkOrderDocumentsEntry",
    names: {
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
  },
  "Add a PM's instruction": {
    file: "pms/PmContents.tsx",
    name: "InstructionsSetup",
    names: {
      RefreshControl: () => null,
      documentStyles,
      useDocumentsAccess: () => documentAccess,
    },
    props: () => ({
      data: {
        ...pms,
        reads: { get: () => ({ value: held, at: 0 }), put: nothing },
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
  },
};
