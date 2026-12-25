import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { assetStateLabels } from "@hum/session";
import { humTheme, phoneSizes, phoneType } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { flagCopy as words } from "../src/flags/copy.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import {
  added,
  asset,
  dismissed,
  does,
  flag,
  flagData,
  isIn,
  menuOf,
  place,
  type Shown,
  shows,
  tree,
} from "./phone-assets-scene.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The assets list, places and flags of #1354: DESIGN.md "Registers and lists",
// "Asset and meters", "Location & Asset Trees" and "Equipment Flags".

const flags = "flags/FlagsScreen.tsx";
const tab = "locations/AssetsTab.tsx";
const none = () => {};

const press = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Press");
const labelOf = (part: Part) => String(part.props.label);
const button = (drawn: Drawn, start: string) => {
  const found = press(drawn).find((p) => labelOf(p).startsWith(start));
  assert.ok(found, `no ${start} in ${press(drawn).map(labelOf).join(" | ")}`);
  return found;
};
const tap = (drawn: Drawn, start: string) =>
  (button(drawn, start).props.onPress as (() => void) | undefined)?.();
const input = (drawn: Drawn, label: string) => {
  const found = drawn.parts.find(
    (p) =>
      typeof p.type === "function" &&
      p.type.name === "TextInput" &&
      p.props.accessibilityLabel === label,
  );
  assert.ok(found, `no box ${label}`);
  return found;
};
const write = (drawn: Drawn, label: string, text: string) =>
  (input(drawn, label).props.onChangeText as (text: string) => void)(text);
const named = (drawn: Drawn, name: string) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
const icons = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Icon").map((p) => p.props.name);
const text = (drawn: Drawn, said: string) => {
  const found = drawn.parts.filter((p) => p.type === "HumText");
  const at = shows(drawn).indexOf(said);
  assert.ok(at >= 0, `no words ${said} in ${shows(drawn).join(" | ")}`);
  return found.filter((p) => shows({ ...drawn, parts: [p] }).length > 0)[
    at
  ] as Part;
};

/** What a screen's props are, and one step a person takes on it. */
type Scene = [
  file: string,
  name: string,
  props: Record<string, unknown>,
  look?: Look,
  step?: (drawn: Drawn) => void,
];
const draw = ([file, name, props, look, step]: Scene, more: Look = {}) => {
  const show: Shown = place(file, name, { ...look, ...more });
  if (!step) return show(props);
  step(show(props));
  return show(props);
};

const list = (data: object, whose: string, all = false): Scene => [
  flags,
  "FlagList",
  {
    data: flagData({ ...data }),
    list: whose,
    all,
    onToggleAll: none,
    onOpen: none,
    onOpenAsset: none,
  },
];
const handler = { personId: "u2", mayHandle: true };
const detail = (entry: object, data: object = {}): Scene => [
  flags,
  "FlagDetail",
  {
    data: flagData({ ...data }),
    flag: entry,
    onEdit: none,
    onOpenAsset: none,
    onHandle: none,
  },
];
const start = { location_id: "l2", near_asset_id: "a1", name: "" };
const form = (props: object = {}, step?: (drawn: Drawn) => void): Scene => [
  flags,
  "FlagForm",
  {
    data: flagData(),
    editing: null,
    start,
    onCancel: none,
    onDone: none,
    ...props,
  },
  {},
  step,
];
const types = [
  { id: "t1", name: "Tank", fields: [], retired_at: null, drawing: null },
];
const handling = (name: string, props: object = {}): Scene => [
  flags,
  name,
  {
    data: flagData(handler),
    flag: flag({ photo_id: "p1" }),
    types,
    onDone: none,
    onChanged: none,
    ...props,
  },
];
const row = (over: object = {}, props: object = {}): Scene => [
  "assets/AssetDetails.tsx",
  "AssetRow",
  {
    asset: asset(over),
    childCount: 0,
    hasLateEntry: false,
    lane: true,
    onOpen: none,
    ...props,
  },
];
const busy = row(
  {
    state: "out_of_service",
    sync: "queued",
    downtime: { restarted_at: null },
    code: null,
  },
  {
    path: "Packing hall › Wash line",
    childCount: 2,
    openHere: 3,
    hasLateEntry: true,
  },
);
const hall = {
  id: "l1",
  name: "Packing hall",
  code: "LOC-0001",
  inside: 4,
  pill: null,
};
const groups = {
  all: [1, 2, 3],
  stopped: [1],
  work: [],
  review: [],
  in_service: [1],
  out_of_service: [],
  in_storage: [],
  retired: [],
};
const filters = (value: string, props: object = {}): Scene => [
  "assets/EquipmentFilter.tsx",
  "EquipmentFilters",
  { value, groups, onChange: none, ...props },
];
const ios: Look = { platform: "ios" };
const android: Look = { platform: "android" };
const searchBox = (look: Look): Scene => [
  tab,
  "SearchBox",
  { onPress: none, scan: none },
  look,
];
const searchBar = (look: Look): Scene => [
  tab,
  "SearchBar",
  { query: "tank", onChange: none, onClose: none },
  look,
];
const rename = (look: Look, props: object = {}): Scene => [
  "locations/LocationForm.tsx",
  "RenameDialog",
  {
    location: hall,
    onRename: () => ({ ok: true }),
    onCancel: none,
    onSaved: none,
    ...props,
  },
  look,
];
const newPlace = (look: Look, props: object = {}): Scene => [
  "locations/LocationForm.tsx",
  "LocationForm",
  {
    inside: "Packing hall",
    offline: true,
    onAdd: () => ({ ok: true }),
    onCancel: none,
    onSaved: none,
    ...props,
  },
  look,
];
const menu = (look: Look, onPick: (id: string) => void = none): Scene => [
  "locations/RowMenu.tsx",
  "RowMenu",
  { row: hall, top: 200, actions: menuOf(), onPick, onClose: none },
  look,
];
const move = (look: Look, props: object = {}, step?: Scene[4]): Scene => [
  "locations/MovePicker.tsx",
  "MovePicker",
  {
    tree: tree(),
    site: "Lakeside Plant",
    moving: "l2",
    onMove: () => ({ ok: true }),
    onMessage: none,
    onCancel: none,
    onComplete: none,
    ...props,
  },
  look,
  step,
];

const refused = (command: object | null, reason: string) => ({
  sync: "needs_review" as const,
  refusal: { reason, command } as never,
});
const lostAdd = refused({ kind: "add", asset_id: "a1" }, "flag_handled");

const scenes: Record<string, Scene> = {
  "your flags": list({}, "yours"),
  "your flags, none": list({ flags: [] }, "yours"),
  "your flags, one not sent": list(
    {
      flags: [
        flag({ sync: "queued" }),
        dismissed({
          withdrawn: true,
          reason: null,
          handled_by_name: "Marta Reyes",
        }),
      ],
    },
    "yours",
  ),
  "flags to handle": list(handler, "handle"),
  "flags to handle, all": list(handler, "handle", true),
  "flags to handle, none": list({ ...handler, flags: [] }, "handle"),
  "flags to handle, none at all": list(
    { ...handler, flags: [] },
    "handle",
    true,
  ),
  "a flag of yours": detail(flag({ photo_id: "p1" })),
  "a flag of yours, not sent": detail(flag({ sync: "queued" })),
  "a flag to handle": detail(flag({ photo_id: "p1" }), handler),
  "a flag you may only read": detail(flag(), { personId: "u2" }),
  "a dismissed flag": detail(dismissed()),
  "an added flag": detail(added()),
  "an add that came too late": detail(dismissed(lostAdd), handler),
  "a change that was not allowed": detail(
    flag(refused(null, "not_allowed")),
    handler,
  ),
  "a new flag": form(),
  "a new flag, no name": form({}, (d) => tap(d, words.submit)),
  "a flag being changed": form({ editing: flag({ photo_id: "p1" }) }),
  "where a flag is": [
    flags,
    "FlagLocationPicker",
    {
      places: flagData().places,
      siteName: "Lakeside Plant",
      location: "l2",
      onCancel: none,
      onChoose: none,
    },
  ],
  "an asset from a flag": handling("AddForm"),
  "attach a flag": handling("AttachForm"),
  "dismiss a flag": handling("DismissForm"),
  "an asset": row(),
  "an asset with everything": busy,
  "a place": [
    "locations/LocationRow.tsx",
    "LocationRow",
    { row: hall, onOpen: none, onMenu: none },
  ],
  filters: filters("all"),
  "filters, stopped": filters("stopped"),
  "search, iPhone": searchBox(ios),
  "search, Android": searchBox(android),
  "searching, iPhone": searchBar(ios),
  "searching, Android": searchBar(android),
  "a place's menu": menu(ios),
  "a place's menu, Android": menu(android),
  "a new place": newPlace(ios),
  "a new place, Android": newPlace(android),
  "rename a place": rename(ios),
  "rename a place, Android": rename(android),
  "move a place": move(ios),
  "move a place, Android": move(android),
  "a group's title": [tab, "SectionHeader", { title: "Assets", count: 1234 }],
  "search has no answer yet": [tab, "Searching", { site: "Lakeside Plant" }],
  "an empty place": [tab, "EmptyLevel", { text: "Nothing here yet" }],
};
/** Everything each screen shows, in its order, then what a person can do. */
const today: Record<string, [shows: string[], does: string[]]> = {
  "your flags": [
    [
      "Waiting 1",
      "Blue pump by the wash line",
      "Wash line · 20 Nov, 14:05",
      "Waiting",
      "Added and dismissed 2",
      "Old fan on the roof",
      "Wash line · 18 Nov, 09:30",
      "Dismissed",
      "“It is on the building's own list”",
      "Hoist over bay two",
      "Wash line · 17 Nov, 08:00",
      "Added",
      "Added as AST-0002 Bay hoist",
    ],
    [
      "Blue pump by the wash line, Wash line · 20 Nov, 14:05, Waiting",
      "Old fan on the roof, Wash line · 18 Nov, 09:30, Dismissed, “It is on the building's own list”",
      "Hoist over bay two, Wash line · 17 Nov, 08:00, Added",
      "Added as AST-0002 Bay hoist",
    ],
  ],
  "your flags, none": [["You haven’t flagged anything yet."], []],
  "your flags, one not sent": [
    [
      "Waiting 1",
      "Blue pump by the wash line",
      "Wash line · 20 Nov, 14:05",
      "Waiting",
      "Queued",
      "Added and dismissed 1",
      "Old fan on the roof",
      "Wash line · 18 Nov, 09:30",
      "Dismissed",
      "Withdrawn by Marta Reyes",
    ],
    [
      "Blue pump by the wash line, Wash line · 20 Nov, 14:05, Waiting, Queued",
      "Old fan on the roof, Wash line · 18 Nov, 09:30, Dismissed, Withdrawn by Marta Reyes",
    ],
  ],
  "flags to handle": [
    [
      "Waiting 1",
      "Blue pump by the wash line",
      "Wash line · Marta Reyes · 20 Nov, 14:05",
      "Waiting",
      "Show added and dismissed flags",
    ],
    [
      "Blue pump by the wash line, Wash line · Marta Reyes · 20 Nov, 14:05, Waiting",
      "Show added and dismissed flags",
    ],
  ],
  "flags to handle, all": [
    [
      "Waiting 1",
      "Blue pump by the wash line",
      "Wash line · Marta Reyes · 20 Nov, 14:05",
      "Waiting",
      "Added and dismissed 2",
      "Old fan on the roof",
      "Wash line · Marta Reyes · 18 Nov, 09:30",
      "Dismissed",
      "“It is on the building's own list”",
      "Hoist over bay two",
      "Wash line · Marta Reyes · 17 Nov, 08:00",
      "Added",
      "Show waiting flags",
    ],
    [
      "Blue pump by the wash line, Wash line · Marta Reyes · 20 Nov, 14:05, Waiting",
      "Old fan on the roof, Wash line · Marta Reyes · 18 Nov, 09:30, Dismissed, “It is on the building's own list”",
      "Hoist over bay two, Wash line · Marta Reyes · 17 Nov, 08:00, Added",
      "Show waiting flags",
    ],
  ],
  "flags to handle, none": [
    ["No flags waiting", "Show added and dismissed flags"],
    ["Show added and dismissed flags"],
  ],
  "flags to handle, none at all": [["No flags waiting"], []],
  "a flag of yours": [
    [
      "Blue pump by the wash line",
      "Waiting",
      "You flagged this on 20 Nov, 14:05.",
      "What you sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
      "Edit flag",
      "Withdraw flag",
      "You can change or withdraw it while it’s waiting. A withdrawn flag stays in Hum as dismissed.",
    ],
    ["Edit flag", "Withdraw flag"],
  ],
  "a flag of yours, not sent": [
    [
      "Blue pump by the wash line",
      "Waiting",
      "Queued",
      "You flagged this on 20 Nov, 14:05.",
      "What you sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
      "Edit flag",
      "Withdraw flag",
      "You can change or withdraw it while it’s waiting. A withdrawn flag stays in Hum as dismissed.",
    ],
    ["Edit flag", "Withdraw flag"],
  ],
  "a flag to handle": [
    [
      "Blue pump by the wash line",
      "Waiting",
      "Wash line · Marta Reyes · 20 Nov, 14:05",
      "What Marta Reyes sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
      "Add asset from this flag",
      "Attach to an asset already added",
      "Dismiss with a reason",
    ],
    [
      "Add asset from this flag",
      "Attach to an asset already added",
      "Dismiss with a reason",
    ],
  ],
  "a flag you may only read": [
    [
      "Blue pump by the wash line",
      "Waiting",
      "Wash line · Marta Reyes · 20 Nov, 14:05",
      "What Marta Reyes sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
    ],
    [],
  ],
  "a dismissed flag": [
    [
      "Old fan on the roof",
      "Dismissed",
      "You flagged this on 18 Nov, 09:30.",
      "Why it was dismissed",
      "“It is on the building's own list”",
      "Dana Cole · Planner · 19 Nov, 10:00",
      "What you sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
      "The flag stays in Hum with this reason. Nothing was deleted.",
    ],
    [],
  ],
  "an added flag": [
    [
      "Hoist over bay two",
      "Added",
      "You flagged this on 17 Nov, 08:00.",
      "Added as AST-0002 Bay hoist",
      "What you sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
    ],
    ["Added as AST-0002 Bay hoist"],
  ],
  "an add that came too late": [
    [
      "1 needs review",
      "Your change to this flag wasn’t applied",
      "Dana Cole dismissed it at 19 Nov, 10:00, before your change reached Hum. The first action stands.",
      "AST-0001 Wash tank",
      "The asset stays in Hum. You can attach the flag to it, or leave the flag dismissed.",
      "Attach this flag to AST-0001",
      "Leave it",
      "Old fan on the roof",
      "Dismissed",
      "Needs review",
      "Wash line · Marta Reyes · 18 Nov, 09:30",
      "Why it was dismissed",
      "“It is on the building's own list”",
      "Dana Cole · Planner · 19 Nov, 10:00",
      "What Marta Reyes sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
      "The flag stays in Hum with this reason. Nothing was deleted.",
    ],
    ["Attach this flag to AST-0001", "Leave it"],
  ],
  "a change that was not allowed": [
    [
      "1 needs review",
      "Your change to this flag wasn’t applied",
      "Your role here doesn’t allow that change.",
      "Leave it",
      "Blue pump by the wash line",
      "Waiting",
      "Needs review",
      "Wash line · Marta Reyes · 20 Nov, 14:05",
      "What Marta Reyes sent",
      "Location",
      "Wash line",
      "Packing hall",
      "Found on or near",
      "AST-0001 Wash tank",
      "Note",
      "It hums at the start of a shift",
    ],
    ["Leave it"],
  ],
  "a new flag": [
    [
      "Flag equipment",
      "For equipment with no record in Hum. Someone who adds assets at Lakeside Plant will add it or dismiss it with a reason. You’ll see which in Your flags.",
      "Name",
      "In your own words: what it is, or what’s written on it.",
      "Location",
      "Wash line",
      "LOC-0002 · Packing hall",
      "Scan a location label",
      "Found on or near (optional)",
      "AST-0001 Wash tank",
      "Filled in because you flagged from its page. Clear it if it isn’t on or near Wash tank.",
      "Photo (optional)",
      "Take a photo",
      "Note (optional)",
      "Works with no signal. It uploads when you’re back online.",
      "Flag equipment",
    ],
    [
      "Name",
      "Location, Wash line",
      "Scan a location label",
      "Found on or near (optional), AST-0001 Wash tank",
      "Take a photo",
      "Note (optional)",
      "Flag equipment",
    ],
  ],
  "a new flag, no name": [
    [
      "Flag equipment",
      "For equipment with no record in Hum. Someone who adds assets at Lakeside Plant will add it or dismiss it with a reason. You’ll see which in Your flags.",
      "Name",
      "Write what it is, in your own words, so someone can find it.",
      "Location",
      "Wash line",
      "LOC-0002 · Packing hall",
      "Scan a location label",
      "Found on or near (optional)",
      "AST-0001 Wash tank",
      "Filled in because you flagged from its page. Clear it if it isn’t on or near Wash tank.",
      "Photo (optional)",
      "Take a photo",
      "Note (optional)",
      "Works with no signal. It uploads when you’re back online.",
      "Flag equipment",
    ],
    [
      "Name",
      "Location, Wash line",
      "Scan a location label",
      "Found on or near (optional), AST-0001 Wash tank",
      "Take a photo",
      "Note (optional)",
      "Flag equipment",
    ],
  ],
  "a flag being changed": [
    [
      "Edit flag",
      "You can change your flag while it’s waiting. Whoever handles it sees the latest version.",
      "Name",
      "In your own words: what it is, or what’s written on it.",
      "Location",
      "Wash line",
      "LOC-0002 · Packing hall",
      "Scan a location label",
      "Found on or near (optional)",
      "AST-0001 Wash tank",
      "Filled in because you flagged from its page. Clear it if it isn’t on or near Wash tank.",
      "Photo (optional)",
      "Retake",
      "Remove",
      "Note (optional)",
      "Works with no signal. It uploads when you’re back online.",
      "Save changes",
    ],
    [
      "Name",
      "Location, Wash line",
      "Scan a location label",
      "Found on or near (optional), AST-0001 Wash tank",
      "Retake",
      "Remove",
      "Note (optional)",
      "Save changes",
    ],
  ],
  "where a flag is": [
    [
      "Where is it?",
      "Packing hall",
      "LOC-0001 · Lakeside Plant",
      "Wash line",
      "LOC-0002 · Packing hall",
      "Use Wash line",
    ],
    [
      "Packing hall, LOC-0001 · Lakeside Plant",
      "Wash line, LOC-0002 · Packing hall",
      "Use Wash line",
    ],
  ],
  "an asset from a flag": [
    [
      "Add asset from this flag",
      "“It hums at the start of a shift” · Marta Reyes · 20 Nov, 14:05",
      "Name",
      "Code",
      "Code given when it uploads",
      "Next free code.",
      "Asset type",
      "No type",
      "Make",
      "Model",
      "Serial number",
      "Installed",
      "Asset state",
      "In service",
      "Location",
      "LOC-0002 Wash line",
      "Packing hall\nWhere Marta Reyes said it is.",
      "Parent asset",
      "AST-0001 Wash tank",
      "Found on or near it, from the flag.",
      "Keep the flag’s photo on the asset",
      "You can fill in the type’s fields and score criticality on the asset page once it’s added.",
      "Marta Reyes will see the flag as added, with a link to this asset.",
      "Add asset",
    ],
    [
      "Name",
      "Asset type, No type",
      "Make",
      "Model",
      "Serial number",
      "Installed",
      "Asset state, In service",
      "Location, LOC-0002 Wash line",
      "Parent asset, AST-0001 Wash tank",
      "Keep the flag’s photo on the asset",
      "Add asset",
    ],
  ],
  "attach a flag": [
    [
      "Attach to an asset already added",
      "Find any asset at Lakeside Plant by name or code",
      "In Wash line, where Marta Reyes flagged it · 1",
      "Wash tank",
      "AST-0001 · Tank",
      "Nothing is merged by itself. Both flags stay on the asset’s activity.",
      "Attach to this asset",
    ],
    [
      "Find any asset at Lakeside Plant by name or code",
      "Wash tank, AST-0001 · Tank",
      "Attach to this asset",
    ],
  ],
  "dismiss a flag": [
    [
      "Dismiss this flag?",
      "Marta Reyes sees your reason on the flag. The flag is kept with your reason; nothing is deleted.",
      "Reason",
      "Dismiss flag",
    ],
    ["Reason", "Dismiss flag"],
  ],
  "an asset": [
    ["Wash tank", "AST-0001", "In service", "Not scored"],
    ["Wash tank, AST-0001, In service, Not scored"],
  ],
  "an asset with everything": [
    [
      "Wash tank",
      "3 open here",
      "No code yet · Packing hall › Wash line",
      "Stopped",
      "Out of service",
      "Not scored",
      "2 child assets",
      "Late entry",
    ],
    [
      "Wash tank, Code given when it uploads, Out of service, Stopped, Not scored, 2 child assets, 3 open on this asset, Packing hall › Wash line, Late entry",
    ],
  ],
  "a place": [
    ["Packing hall", "4", "LOC-0001"],
    ["Packing hall, LOC-0001, 4 locations inside"],
  ],
  filters: [
    ["All equipment · 3", "Stopped · 1"],
    ["Filter equipment, All equipment · 3", "Stopped · 1"],
  ],
  "filters, stopped": [
    ["Stopped · 1", "All equipment · 3"],
    ["Filter equipment, Stopped · 1", "All equipment · 3"],
  ],
  "search, iPhone": [
    ["Find location, asset or code"],
    ["Find a location or asset by name or code", "Scan QR label"],
  ],
  "search, Android": [
    ["Find location, asset or code"],
    ["Find a location or asset by name or code", "Scan QR label"],
  ],
  "searching, iPhone": [
    ["Cancel"],
    ["Find a location or asset by name or code", "Clear search", "Cancel"],
  ],
  "searching, Android": [
    [],
    [
      "Close search",
      "Find a location or asset by name or code",
      "Clear search",
    ],
  ],
  "a place's menu": [
    [
      "Packing hall",
      "4",
      "LOC-0001",
      "Add location inside Packing hall",
      "New asset in Packing hall",
      "Rename",
      "Move to another location…",
    ],
    [
      "Add location inside Packing hall",
      "New asset in Packing hall",
      "Rename",
      "Move to another location…",
    ],
  ],
  "a place's menu, Android": [
    [
      "Packing hall",
      "LOC-0001",
      "Add location inside Packing hall",
      "New asset in Packing hall",
      "Rename",
      "Move to another location…",
    ],
    [
      "Add location inside Packing hall",
      "New asset in Packing hall",
      "Rename",
      "Move to another location…",
    ],
  ],
  "a new place": [
    [
      "New location",
      "Add",
      "No signal.",
      "Adding works anyway. It uploads when you’re back online.",
      "Name",
      "Code",
      "No code yet",
      "Inside",
      "Packing hall",
      "Code given when it uploads. Hum gives the next free code; you can change it later.",
    ],
    ["Add", "Name"],
  ],
  "a new place, Android": [
    [
      "New location",
      "Add",
      "No signal.",
      "Adding works anyway. It uploads when you’re back online.",
      "Name",
      "Code",
      "No code yet",
      "Code given when it uploads. Hum gives the next free code; you can change it later.",
      "Inside",
      "Packing hall",
    ],
    ["Add", "Name"],
  ],
  "rename a place": [
    [
      "Rename location",
      "Name",
      "Code LOC-0001 stays the same.",
      "Cancel",
      "Rename",
    ],
    ["Name", "Cancel", "Rename"],
  ],
  "rename a place, Android": [
    [
      "Rename location",
      "Name",
      "Code LOC-0001 stays the same.",
      "Cancel",
      "Rename",
    ],
    ["Name", "Cancel", "Rename"],
  ],
  "move a place": [
    [
      "Move Wash line",
      "Cancel",
      "Now in",
      "Lakeside Plant › Packing hall",
      "Lakeside Plant › Packing hall",
      "Wash line",
      "A location can’t move inside itself",
      "0",
      "Bay two",
      "0",
      "Choose where Wash line goes.",
      "History stays with Wash line.",
      "Move here",
    ],
    [
      "Cancel",
      "Up one level",
      "Wash line, A location can’t move inside itself",
      "Bay two",
      "Move here",
    ],
  ],
  "move a place, Android": [
    [
      "Move Wash line",
      "Now in",
      "Lakeside Plant › Packing hall",
      "Lakeside Plant › Packing hall",
      "Wash line",
      "A location can’t move inside itself",
      "0",
      "Bay two",
      "0",
      "Choose where Wash line goes.",
      "History stays with Wash line.",
      "Move here",
    ],
    [
      "Up one level",
      "Wash line, A location can’t move inside itself",
      "Bay two",
      "Move here",
    ],
  ],
  "a group's title": [["Assets · 1,234"], []],
  "search has no answer yet": [["Searching all of Lakeside Plant"], []],
  "an empty place": [["Nothing here yet"], []],
};

describe("what each screen shows and lets a person do (#1354)", () => {
  it("has a list for every screen", () => {
    assert.deepEqual(Object.keys(today).sort(), Object.keys(scenes).sort());
  });
  for (const [name, scene] of Object.entries(scenes))
    it(name, () => {
      const drawn = draw(scene);
      assert.deepEqual([shows(drawn), does(drawn)], today[name]);
    });
});

/** The filled buttons of a screen: at most one says what to do next. */
const filled = (drawn: Drawn, scheme: "light" | "dark") =>
  press(drawn).filter(
    (p) => styleOf(p).backgroundColor === humTheme[scheme].ctaPrimaryBg,
  );

describe("who may do what with a flag", () => {
  const actions = (entry: object, data: object) =>
    does(draw(detail(entry, data)));
  const change = [words.editFlag, words.withdrawFlag];
  const handle = [words.addFromFlag, words.attach, words.dismissWithReason];

  it("lets its raiser change it only while it waits", () => {
    assert.deepEqual(actions(flag(), {}), change);
    assert.deepEqual(actions(dismissed(), {}), []);
    assert.deepEqual(actions(flag(), { personId: "u2" }), []);
  });

  it("lets a handler add, attach or dismiss it only while it waits", () => {
    assert.deepEqual(actions(flag(), handler), handle);
    assert.deepEqual(actions(dismissed(), handler), []);
    assert.deepEqual(actions(flag(), { ...handler, mayHandle: false }), []);
  });

  it("offers a refused add its asset, and nothing else a second way in", () => {
    assert.deepEqual(actions(dismissed(lostAdd), handler), [
      words.attachThis("AST-0001"),
      words.leaveIt,
    ]);
    assert.deepEqual(
      actions(dismissed({ ...lostAdd, withdrawn: true }), handler),
      [words.leaveIt],
    );
    assert.deepEqual(actions(flag(refused(null, "not_allowed")), handler), [
      words.leaveIt,
    ]);
  });

  it("fills one button and outlines the others", () => {
    for (const scheme of schemes)
      for (const platform of platforms) {
        const drawn = draw(scenes["a flag to handle"] as Scene, {
          platform,
          scheme,
        });
        assert.deepEqual(filled(drawn, scheme).map(labelOf), [
          words.addFromFlag,
        ]);
        for (const label of [words.attach, words.dismissWithReason])
          assert.equal(
            styleOf(button(drawn, label)).borderColor,
            humTheme[scheme].hairlineStrong,
          );
      }
  });

  it("hands each action on for the flag it is on", () => {
    const seen: unknown[] = [];
    const [file, name, props] = detail(flag(), handler);
    const drawn = draw([
      file,
      name,
      { ...props, onHandle: (kind: string) => seen.push(kind) },
    ]);
    for (const label of handle) tap(drawn, label);
    const own = draw([
      file,
      name,
      { ...detail(flag())[2], onEdit: () => seen.push("edit") },
    ]);
    tap(own, words.editFlag);
    assert.deepEqual(seen, ["add", "attach", "dismiss", "edit"]);
  });

  it("opens the flag, and the asset it became", () => {
    const seen: unknown[] = [];
    const [file, name, props] = list({}, "yours");
    const drawn = draw([
      file,
      name,
      {
        ...props,
        onOpen: (id: string) => seen.push(id),
        onOpenAsset: (id: string) => seen.push(id),
      },
    ]);
    tap(drawn, "Hoist over bay two");
    tap(drawn, "Added as");
    assert.deepEqual(seen, ["f3", "a2"]);
  });
});

describe("raising and handling a flag", () => {
  const raised = () => {
    const seen: unknown[] = [];
    const [file, name, props] = form({
      data: flagData({
        raise: (draft: unknown) => {
          seen.push(draft);
          return { ok: true, id: "f9" };
        },
        edit: (id: string, draft: unknown, photo: unknown) => {
          seen.push([id, draft, photo]);
          return { ok: false, problem: "flag_handled" };
        },
      }),
      onDone: (saved: unknown) => seen.push(saved),
    });
    return { seen, show: place(file, name), props };
  };

  it("sends what was typed, from the place it was raised at", () => {
    const { seen, show, props } = raised();
    write(show(props), "Name", "Grey fan");
    tap(show(props), words.submit);
    assert.deepEqual(seen[0], {
      name: "Grey fan",
      location_id: "l2",
      near_asset_id: "a1",
      note: null,
      photo: null,
    });
    assert.deepEqual(seen[1], {
      id: "f9",
      title: words.savedTitle,
      offlineBody: words.savedOffline,
    });
  });

  it("asks for a name before it sends anything", () => {
    const { seen, show, props } = raised();
    tap(show(props), words.submit);
    assert.deepEqual(seen, []);
    assert.ok(
      shows(show(props)).includes(
        "Write what it is, in your own words, so someone can find it.",
      ),
    );
  });

  it("keeps a change that was refused on the form, with the reason", () => {
    const { seen, show, props } = raised();
    const editing = { ...props, editing: flag({ photo_id: "p1" }) };
    const before = shows(show(editing));
    tap(show(editing), words.saveChanges);
    assert.equal(seen.length, 1);
    const after = shows(show(editing));
    const problem = after.filter((said) => !before.includes(said));
    assert.equal(problem.length, 1, after.join(" | "));
    assert.equal(named(show(editing), "TextInput").length, 2);
  });

  it("uses the place that was picked, not the one it was opened with", () => {
    const chosen: string[] = [];
    const [file, name, props] = scenes["where a flag is"] as Scene;
    const show = place(file, name);
    const all = { ...props, onChoose: (id: string) => chosen.push(id) };
    tap(show(all), "Packing hall");
    const drawn = show(all);
    assert.deepEqual(
      drawn.parts
        .filter((p) => p.type === "Press" && p.props.role === "radio")
        .map((p) => (p.props.state as { checked: boolean }).checked),
      [true, false],
    );
    tap(drawn, "Use Packing hall");
    assert.deepEqual(chosen, ["l1"]);
  });

  it("attaches only once an asset is chosen", () => {
    const seen: unknown[] = [];
    const [file, name, props] = handling("AttachForm", {
      data: flagData({
        ...handler,
        attach: (id: string, assetId: string) => {
          seen.push([id, assetId]);
          return { ok: true, id };
        },
      }),
      onDone: () => seen.push("done"),
    });
    const show = place(file, name);
    tap(show(props), "Attach to this asset");
    assert.deepEqual(seen, []);
    write(
      show(props),
      "Find any asset at Lakeside Plant by name or code",
      "hoist",
    );
    const found = show(props);
    const hoist = found.parts.find(
      (p) =>
        p.type === "Press" && String(p.props.label).startsWith("Bay hoist"),
    );
    // Its ID is heard, and seen in the code font.
    assert.match(String(hoist?.props.label), /^Bay hoist, AST-0002 · /);
    const lines = found.parts
      .filter(isIn(hoist))
      .filter((p) => p.type === "HumText");
    const [, under] = lines;
    assert.ok(under);
    const id = [under.props.children].flat(9)[0] as {
      props: { mono?: boolean; children: unknown };
    };
    assert.equal(id.props.mono, true);
    assert.equal(id.props.children, "AST-0002");
    tap(found, "Bay hoist");
    tap(show(props), "Attach to AST-0002");
    assert.deepEqual(seen, [["f1", "a2"], "done"]);
  });

  it("dismisses only with a reason", () => {
    const seen: unknown[] = [];
    const [file, name, props] = handling("DismissForm", {
      data: flagData({
        ...handler,
        dismiss: (id: string, reason: string) => {
          seen.push([id, reason]);
          return { ok: true, id };
        },
      }),
      onDone: () => seen.push("done"),
    });
    const show = place(file, name);
    tap(show(props), words.dismissFlag);
    assert.deepEqual(seen, []);
    write(show(props), words.reason, "It is a spare part");
    tap(show(props), words.dismissFlag);
    assert.deepEqual(seen, [["f1", "It is a spare part"], "done"]);
  });
});

describe("the assets list and places", () => {
  it("says every state in words, with its icon", () => {
    const labels = (over: object, props?: object) =>
      shows(draw(row(over, props)));
    for (const [state, label] of Object.entries(assetStateLabels))
      assert.ok(labels({ state }).includes(label), label);
    const stopped = draw(row({ downtime: { restarted_at: null } }));
    assert.ok(shows(stopped).includes("Stopped"));
    assert.equal(icons(stopped).length, icons(draw(row())).length + 1);
    const waiting = draw(row({ sync: "queued" }));
    assert.ok(shows(waiting).includes("Queued"));
  });

  it("keeps the stop first when an entry also waits", () => {
    const drawn = draw(busy);
    const said = shows(drawn);
    assert.ok(said.indexOf("Stopped") < said.indexOf("Late entry"));
    const colors = humTheme.light;
    const loud = drawn.parts.filter(
      (p) =>
        p.type === "HumText" &&
        ![colors.textPrimary, colors.textSecondary].includes(
          String(p.props.color),
        ),
    );
    assert.ok(
      loud.some((p) => shows({ ...drawn, parts: [p] })[0] === "Stopped"),
    );
  });

  it("puts the open work at the end of the name's line, never cut", () => {
    for (const platform of platforms) {
      const drawn = draw(busy, { platform });
      const figure = frame(text(drawn, "3 open here").node);
      const name = frame(text(drawn, "Wash tank").node);
      assert.ok(figure.x > name.x + name.width - 0.5);
      assert.ok(Math.abs(figure.y - name.y) < 6);
      assert.ok(figure.x + figure.width <= 390);
      const large = draw(busy, { platform, fontScale: 3.1 });
      const under = frame(text(large, "3 open here").node);
      const title = frame(text(large, "Wash tank").node);
      assert.ok(under.y >= title.y + title.height - 0.5);
    }
  });

  it("asks for the list it filters to, and gives the way back", () => {
    const seen: string[] = [];
    const onChange = (next: string) => seen.push(next);
    const on = (value: string) => {
      const drawn = draw(filters(value, { onChange }));
      const { state } = button(drawn, "Filter equipment").props;
      return (state as { selected: boolean }).selected;
    };
    assert.deepEqual([on("all"), on("stopped")], [false, true]);
    tap(draw(filters("all", { onChange })), "Stopped");
    tap(draw(filters("stopped", { onChange })), "All equipment");
    assert.deepEqual(seen, ["stopped", "all"]);
    const [file, name, props] = filters("all", { onChange });
    const show = place(file, name);
    tap(show(props), "Filter equipment");
    const open = show(props);
    assert.deepEqual(
      named(open, "OptionSheet").map((p) => p.props.options),
      [
        [
          { id: "all", label: "All equipment · 3" },
          { id: "stopped", label: "Stopped · 1" },
          { id: "in_service", label: "In service · 1" },
        ],
      ],
    );
  });

  it("searches from the shared field", () => {
    const seen: string[] = [];
    const [file, name, props] = searchBar(ios);
    const drawn = draw([
      file,
      name,
      {
        ...props,
        onChange: (next: string) => seen.push(next),
        onClose: () => seen.push("closed"),
      },
      ios,
    ]);
    write(drawn, "Find a location or asset by name or code", "fan");
    tap(drawn, "Clear search");
    tap(drawn, "Cancel");
    assert.deepEqual(seen, ["fan", "", "closed"]);
  });

  it("renames a place, and says why it cannot", () => {
    for (const look of [ios, android]) {
      const names: string[] = [];
      let saved = 0;
      const [file, name, props] = rename(look, {
        onRename: (next: string) => {
          names.push(next);
          return next.trim()
            ? { ok: true }
            : { ok: false, problem: "location_name_required" };
        },
        onSaved: () => saved++,
      });
      const show = place(file, name, look);
      assert.equal(input(show(props), "Name").props.value, "Packing hall");
      write(show(props), "Name", " ");
      tap(show(props), "Rename");
      assert.equal(saved, 0);
      assert.ok(shows(show(props)).includes("Give it a name."));
      write(show(props), "Name", "Filling hall");
      tap(show(props), "Rename");
      assert.deepEqual(names, [" ", "Filling hall"]);
      assert.equal(saved, 1);
    }
  });

  it("adds a place, and says why it cannot", () => {
    for (const look of [ios, android]) {
      const names: string[] = [];
      const [file, name, props] = newPlace(look, {
        onAdd: (next: string) => {
          names.push(next);
          return { ok: false, problem: "location_name_required" };
        },
      });
      const show = place(file, name, look);
      write(show(props), "Name", "Filling hall");
      tap(show(props), "Add");
      assert.deepEqual(names, ["Filling hall"]);
      assert.ok(shows(show(props)).includes("Give it a name."));
    }
  });

  it("does what its menu says", () => {
    for (const look of [ios, android]) {
      const seen: string[] = [];
      const drawn = draw(menu(look, (id) => seen.push(id)));
      for (const { label } of menuOf()) tap(drawn, label);
      assert.deepEqual(seen, ["add", "asset", "rename", "move"]);
    }
  });

  it("moves a place only somewhere new, never into itself", () => {
    const moved: unknown[] = [];
    const [file, name, props] = move(ios, {
      onMove: (parent: string | null) => {
        moved.push(parent);
        return { ok: true };
      },
    });
    const show = place(file, name, ios);
    tap(show(props), "Move here");
    tap(show(props), "Wash line");
    tap(show(props), "Move here");
    assert.deepEqual(moved, []);
    tap(show(props), "Up one level");
    tap(show(props), "Packing hall, Now here");
    tap(show(props), "Move here");
    assert.deepEqual(moved, []);
    tap(show(props), "Open Packing hall");
    tap(show(props), "Bay two");
    assert.ok(shows(show(props)).includes("New path"));
    tap(show(props), "Move here");
    assert.deepEqual(moved, ["l3"]);
  });

  it("goes in and out of a place while choosing", () => {
    const [file, name, props] = move(ios);
    const show = place(file, name, ios);
    tap(show(props), "Up one level");
    const top = does(show(props));
    assert.ok(
      top.some((said) => said.startsWith("Packing hall")),
      `${top}`,
    );
    assert.ok(
      top.some((said) => said.startsWith("Dock")),
      `${top}`,
    );
    tap(show(props), "Open Packing hall");
    assert.ok(does(show(props)).some((said) => said.startsWith("Bay two")));
  });
});

const looks = platforms.flatMap((platform) =>
  schemes.flatMap((scheme) =>
    [1, 1.5, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
  ),
);

describe("the parts they are drawn from", () => {
  it("keeps every word on the screen and every target large enough", () => {
    for (const [name, scene] of Object.entries(scenes)) {
      if (name.includes("menu")) continue;
      for (const look of looks) {
        if (scene[3]?.platform && scene[3].platform !== look.platform) continue;
        const drawn = draw(scene, look);
        for (const part of drawn.parts) {
          if (part.type !== "Press" && part.type !== "HumText") continue;
          const box = frame(part.node);
          const at = `${name}, ${JSON.stringify(look)}: ${
            part.type === "Press"
              ? labelOf(part)
              : shows({ ...drawn, parts: [part] })
          }`;
          assert.ok(box.x >= -0.5 && box.x + box.width <= 390.5, at);
          if (part.type === "Press")
            assert.ok(
              box.height + 2 * Number(part.props.hitSlop ?? 0) >=
                (look.platform === "ios" ? 44 : 48) - 0.01,
              `${at} is ${box.height} high`,
            );
        }
      }
    }
  });

  it("writes every word in a colour that reads on its ground", () => {
    for (const [name, scene] of Object.entries(scenes))
      for (const scheme of schemes) {
        const colors = humTheme[scheme];
        const drawn = draw(scene, { scheme });
        const on = new Map(
          press(drawn).flatMap((p) => {
            const fill = styleOf(p).backgroundColor;
            return typeof fill === "string" ? [[p.path, fill] as const] : [];
          }),
        );
        for (const part of drawn.parts) {
          if (part.type !== "HumText" || !part.props.color) continue;
          const fill = [...on].find(([path]) => part.path.startsWith(path));
          const ratio = contrastRatio(
            String(part.props.color),
            fill?.[1] ?? colors.surface,
          );
          assert.ok(
            ratio >= 4.5,
            `${name}, ${scheme}: ${shows({ ...drawn, parts: [part] })} ${ratio}`,
          );
        }
      }
  });

  it("joins the rows of a long list into one card", () => {
    const cell = (first: boolean, last: boolean) => {
      const drawn = draw([
        "work-orders/blocks.tsx",
        "CardCell",
        { first, last, children: null },
      ]);
      const own = drawn.parts.find((p) => p.type === "View");
      assert.ok(own);
      return styleOf(own);
    };
    const [top, middle, end] = [
      cell(true, false),
      cell(false, false),
      cell(false, true),
    ];
    const round = phoneSizes.card.radius;
    assert.equal(top.borderTopLeftRadius, round);
    assert.equal(top.borderBottomLeftRadius, undefined);
    assert.equal(middle.borderTopLeftRadius, undefined);
    assert.equal(middle.borderBottomLeftRadius, undefined);
    assert.equal(end.borderBottomRightRadius, round);
    assert.equal(end.borderTopRightRadius, undefined);
  });

  it("says of a choice whether it is chosen, and shuts one that is not open", () => {
    let taps = 0;
    const pick = (props: object) =>
      draw([
        "asset-types/ui.tsx",
        "PickRow",
        {
          label: "Bay two, Now here",
          title: "Bay two",
          tag: "Now here",
          figure: "2",
          chosen: true,
          onPress: () => taps++,
          ...props,
        },
      ]);
    const open = pick({});
    assert.deepEqual(shows(open), ["Bay two", "Now here", "2"]);
    assert.deepEqual(button(open, "Bay two").props.state, {
      checked: true,
      disabled: false,
    });
    tap(open, "Bay two");
    tap(pick({ disabled: true }), "Bay two");
    assert.equal(taps, 1);
  });

  it("opens search from a box as high as a finger needs", () => {
    for (const platform of platforms) {
      let opened = 0;
      const drawn = draw([
        "auth/ui.tsx",
        "SearchButton",
        {
          label: "Find a location or asset",
          placeholder: "Find",
          onPress: () => opened++,
        },
        { platform },
      ]);
      const box = button(drawn, "Find a location or asset");
      assert.equal(box.props.role, "search");
      assert.ok(frame(box.node).height >= (platform === "ios" ? 44 : 48));
      tap(drawn, "Find a location or asset");
      assert.equal(opened, 1);
    }
  });

  it("types into the shared field only", () => {
    for (const folder of ["flags", "locations"])
      for (const file of readdirSync(
        new URL(`../src/${folder}`, import.meta.url),
      )) {
        if (!file.endsWith(".tsx")) continue;
        const source = readFileSync(
          new URL(`../src/${folder}/${file}`, import.meta.url),
          "utf8",
        );
        assert.doesNotMatch(source, /\bTextInput\b/, `${folder}/${file}`);
      }
  });

  it("lets a flag's name wrap to its end", () => {
    for (const whose of ["yours", "handle"])
      assert.deepEqual(
        text(draw(list({}, whose, true)), flag().name).props.lines,
        { normal: "wrap", large: "wrap" },
      );
  });

  it("names a row in the row's own size", () => {
    for (const scene of [row(), list({}, "yours"), handling("AttachForm")]) {
      const drawn = draw(scene);
      const said = scene[1] === "FlagList" ? flag().name : "Wash tank";
      assert.equal(text(drawn, said).props.text, phoneType.ios.rowTitle);
    }
  });
});
