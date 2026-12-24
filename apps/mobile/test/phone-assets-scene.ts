import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { typesScreen } from "../src/asset-types/copy.ts";
import * as assetWords from "../src/assets/copy.ts";
import { plateReducer } from "../src/assets/nameplate.ts";
import type { AssetNode } from "../src/assets/store.ts";
import * as fieldLook from "../src/auth/look.ts";
import { flagProblemText, flagCopy as words } from "../src/flags/copy.ts";
import { locationFromScan, locationMatches } from "../src/flags/scan.ts";
import type { FlagNode } from "../src/flags/store.ts";
import { inboxCopy } from "../src/inbox/copy.ts";
import { labelCopy } from "../src/labels/copy.ts";
import * as locationWords from "../src/locations/copy.ts";
import * as locationView from "../src/locations/view.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import { type Look, type Part, stage, styleOf } from "./draw-part.ts";
import { type Drawn, h, standInHooks } from "./render-bar.ts";

// The assets list, places and flags of #1354, drawn from their shipped source
// with invented data: what each screen shows, and what it lets a person do.

const press = () => {};
const slot =
  (style: object = {}) =>
  (props: { style?: unknown; children?: unknown }) =>
    h("View", { style: [style, props.style], children: props.children });

function TextInput(props: Record<string, unknown>) {
  return h("View", {
    style: props.style,
    children: h("View", { style: { height: 22 } }),
  });
}

function PinnedBarScope(props: {
  bar?: unknown;
  children: (clearance: number | null) => unknown;
}) {
  return h("View", { children: [props.children(null), props.bar] });
}

function FlatList(props: {
  data: readonly unknown[];
  keyExtractor?: (item: unknown) => string;
  renderItem: (row: { item: unknown; index: number }) => unknown;
  ListHeaderComponent?: unknown;
  ListEmptyComponent?: unknown;
  contentContainerStyle?: unknown;
}) {
  const rows = props.data.map((item, index) =>
    h("View", {
      key: props.keyExtractor?.(item) ?? String(index),
      children: props.renderItem({ item, index }),
    }),
  );
  return h("View", {
    style: props.contentContainerStyle,
    children: [
      props.ListHeaderComponent,
      ...(rows.length > 0 ? rows : [props.ListEmptyComponent]),
    ],
  });
}

const photo = (name: string) => {
  const draw = () => h("View", { style: { height: 40, width: 40 } });
  Object.defineProperty(draw, "name", { value: name });
  return draw;
};

/** What the screens need of the phone, and the words their files import. */
const phone = {
  ...session,
  ...fieldLook,
  ...locationWords,
  ...locationView,
  ...assetWords,
  copy: assetWords.assetCopy,
  words,
  locationWords: locationWords.locations,
  flagCopy: words,
  flagProblemText,
  inboxCopy,
  labelCopy,
  typesScreen,
  locationFromScan,
  locationMatches,
  plateReducer,
  filterOptions,
  t,
  spokenText: session.spokenText,
  typePage: { cancel: "Cancel" },
  fieldForm: { close: "Close" },
  STATUS_ICON: { waiting: "clock", added: "check", dismissed: "ban" },
  stateIcon: {
    in_service: "power",
    out_of_service: "pause-circle",
    in_storage: "cube",
    retired: "archive",
  },
  names: {
    all: t("mobile.equipment.all"),
    stopped: t("mobile.assets.AssetDetails.AssetRow.label"),
    work: t("mobile.equipment.work"),
    review: locationWords.rowPill.needs_review,
    ...session.assetStateLabels,
  },
  searchCopy: locationWords.search,
  nameError: (result: { ok: boolean } | null) =>
    result && !result.ok ? "Give it a name." : undefined,
  icons: {
    add: "pin-plus",
    asset: "assets",
    rename: "pencil",
    move: "folder-move",
  },
  ROW_HEIGHT: 60,
  ITEM_HEIGHT: 46,
  useFormLook: () => fieldLook.formLook(false),
  RevealField: "reveal",
  TextScaleOverride: "scale",
  BarScope: "bar",
  useContext: (context: string) =>
    context === "reveal"
      ? press
      : context === "bar"
        ? { keyboard: false }
        : undefined,
  useReducer: (
    reduce: (state: unknown, action: unknown) => unknown,
    arg: unknown,
    init?: (arg: unknown) => unknown,
  ) => {
    const [state, set] = standInHooks.useState(() =>
      init ? init(arg) : arg,
    ) as [unknown, (next: (old: unknown) => unknown) => void];
    return [state, (action: unknown) => set((old) => reduce(old, action))];
  },
  useBottomInset: () => 34,
  useBack: press,
  useBackground: () => "ground",
  useDelayed: (on: boolean) => on,
  notificationAsync: () => Promise.resolve(),
  NotificationFeedbackType: { Success: "success" },
  Keyboard: { dismiss: press },
  Linking: { openSettings: press },
  Modal: slot(),
  KeyboardAvoidingView: slot(),
  KeyboardRoom: slot(),
  SafeAreaProvider: slot(),
  SafeAreaView: slot(),
  Screen: slot(),
  FullScreenTask: slot(),
  SheetInsets: slot(),
  ScrollView: (props: {
    contentContainerStyle?: unknown;
    children?: unknown;
  }) =>
    h("View", {
      style: props.contentContainerStyle,
      children: props.children,
    }),
  SheetDismiss: slot(),
  PinnedActionBar: slot(),
  PinnedBarScope,
  FlatList,
  TextInput,
  Image: Object.assign(photo("Image"), {
    getSize: () => new Promise(() => {}),
  }),
  Switch: photo("Switch"),
  CameraView: photo("CameraView"),
  ScanScreen: photo("ScanScreen"),
  NameplatePanel: photo("NameplatePanel"),
  AssetPicture: photo("AssetPicture"),
  Animated: {
    View: "View",
    Value: class {
      setValue() {}
    },
    timing: () => ({ start: press, stop: press }),
    subtract: press,
  },
};

const more = [
  "asset-types/ui.tsx",
  "auth/ui.tsx",
  "people/ui.tsx",
  "audit/ui.tsx",
  "assets/AssetDetails.tsx",
  "assets/AssetStatePill.tsx",
  "assets/DowntimePanel.tsx",
  "assets/NameplatePanel.tsx",
  "locations/LocationRow.tsx",
  "shell/SiteSheet.tsx",
];

export const place = (
  file: string,
  name: string,
  look: Look = {},
  extra: Record<string, unknown> = {},
) =>
  stage(file, name, {
    ...look,
    more: [...more, ...(look.more ?? [])],
    extra: { ...phone, ...extra },
  });

export type Shown = (props: Record<string, unknown>) => Drawn;

export const flag = (over: Partial<FlagNode> = {}): FlagNode =>
  ({
    id: "f1",
    site_id: "s1",
    name: "Blue pump by the wash line",
    note: "It hums at the start of a shift",
    location_id: "l2",
    near_asset_id: "a1",
    photo_id: null,
    status: "waiting",
    asset_id: null,
    added_new: false,
    raised_by: "u1",
    raised_by_name: "Marta Reyes",
    raised_at: "2026-11-20T14:05:00.000Z",
    handled_by: null,
    handled_by_name: null,
    handled_role: null,
    handled_at: null,
    reason: null,
    withdrawn: false,
    sync: "synced",
    refusal: null,
    ...over,
  }) as FlagNode;

export const dismissed = (over: Partial<FlagNode> = {}) =>
  flag({
    id: "f2",
    name: "Old fan on the roof",
    status: "dismissed",
    raised_at: "2026-11-18T09:30:00.000Z",
    handled_by_name: "Dana Cole",
    handled_role: "Planner",
    handled_at: "2026-11-19T10:00:00.000Z",
    reason: "It is on the building's own list",
    ...over,
  });

export const added = (over: Partial<FlagNode> = {}) =>
  flag({
    id: "f3",
    name: "Hoist over bay two",
    status: "added",
    asset_id: "a2",
    added_new: true,
    raised_at: "2026-11-17T08:00:00.000Z",
    handled_by_name: "Dana Cole",
    handled_role: "Planner",
    handled_at: "2026-11-17T12:00:00.000Z",
    ...over,
  });

/** A site with two places, three assets and one person's flags. */
export const flagData = (over: Record<string, unknown> = {}) => ({
  flags: [flag(), dismissed(), added()],
  mayFlag: true,
  mayHandle: false,
  personId: "u1",
  siteId: "s1",
  siteName: "Lakeside Plant",
  timeZone: "UTC",
  places: [
    { id: "l1", name: "Packing hall", code: "LOC-0001", path: "" },
    { id: "l2", name: "Wash line", code: "LOC-0002", path: "Packing hall" },
  ],
  assets: [
    {
      id: "a1",
      name: "Wash tank",
      code: "AST-0001",
      asset_type_id: "t1",
      location_id: "l2",
      state: "in_service",
    },
    {
      id: "a2",
      name: "Bay hoist",
      code: "AST-0002",
      asset_type_id: null,
      location_id: "l1",
      state: "in_service",
    },
  ],
  photoOf: () => "photo",
  online: true,
  raise: () => ({ ok: true, id: "f9" }),
  edit: () => ({ ok: true, id: "f1" }),
  withdraw: () => ({ ok: true, id: "f1" }),
  dismiss: () => ({ ok: true, id: "f1" }),
  attach: () => ({ ok: true, id: "f1" }),
  addAsset: () => ({ ok: true, id: "a9" }),
  attachAfterRefusal: () => ({ ok: true, id: "f1" }),
  leave: press,
  scanLabel: () => ({ outcome: "unknown" }),
  savedLabels: () => [],
  onSaved: press,
  ...over,
});

export const asset = (over: Partial<AssetNode> = {}): AssetNode =>
  ({
    id: "a1",
    location_id: "l2",
    parent_id: null,
    name: "Wash tank",
    code: "AST-0001",
    state: "in_service",
    asset_type_id: null,
    criticality: null,
    field_values: {},
    main_photo: null,
    version: 1,
    sync: "synced",
    refusal: null,
    downtime: null,
    ...over,
  }) as AssetNode;

/** One hall with a wash line and a bay in it, and a dock beside it. */
export const placeRows = () =>
  [
    ["l1", "Packing hall", null, "LOC-0001"],
    ["l2", "Wash line", "l1", "LOC-0002"],
    ["l3", "Bay two", "l1", "LOC-0003"],
    ["l4", "Dock", null, "LOC-0004"],
  ].map(([id, name, parent_id, code]) => ({
    id: id as string,
    name: name as string,
    parent_id: parent_id ?? null,
    code: code ?? null,
    sync: "synced" as const,
    refusal: null,
  }));
export const tree = () => session.buildTree(placeRows());

export const menuOf = () => locationView.rowActions("Packing hall", true, true);

const reading = (el: unknown): string =>
  Array.isArray(el)
    ? el.map(reading).join("")
    : typeof el === "string" || typeof el === "number"
      ? String(el)
      : el && typeof el === "object" && "props" in el
        ? reading((el as { props: { children?: unknown } }).props.children)
        : "";

/** Whether a part is drawn inside another. */
export const isIn = (outer: Part | undefined) => (part: Part) =>
  outer !== undefined &&
  part.path.startsWith(outer.path) &&
  "/[>".includes(part.path.charAt(outer.path.length) || " ");

/** The words a screen shows, from its top to its foot. */
export const shows = (drawn: Drawn): string[] => {
  // Words that only hold a chip's width: no height, and nothing reads them.
  const unseen = drawn.parts
    .filter(
      (p) => p.props.accessibilityElementsHidden && styleOf(p).height === 0,
    )
    .map(isIn);
  return drawn.parts
    .filter((p) => p.type === "HumText" && !unseen.some((within) => within(p)))
    .map((p) => reading(p.props.children))
    .filter(Boolean);
};

/** What a person can press or fill in, in the same order. */
export const does = (drawn: Drawn): string[] =>
  drawn.parts
    .filter(
      (p) =>
        p.type === "Press" ||
        (typeof p.type === "function" &&
          (p.type.name === "TextInput" || p.type.name === "Switch")),
    )
    .map((p) => String(p.props.label ?? p.props.accessibilityLabel));
