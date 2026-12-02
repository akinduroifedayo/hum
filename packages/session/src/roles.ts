// The role table from specs/hum-v1.md "What each role may do". Roles are per
// site. test/roles.test.ts parses the spec table and checks every cell here.

export const roles = [
  "Requester",
  "Viewer",
  "Technician",
  "Team lead",
  "Planner",
  "Storekeeper",
  "Supervisor",
  "Manager",
  "Admin",
] as const;

export type Role = (typeof roles)[number];

/** `"own"` is the spec's "own requests only". */
export type Grant = boolean | "own";

interface Row {
  /** The action's wording in the spec table. */
  label: string;
  allowed: readonly Role[];
  ownOnly?: readonly Role[];
}

const masterData: readonly Role[] = [
  "Planner",
  "Storekeeper",
  "Supervisor",
  "Manager",
  "Admin",
];

export const permissions = {
  readSiteRecords: {
    label: "Read the site's records",
    allowed: roles.filter((r) => r !== "Requester"),
    ownOnly: ["Requester"],
  },
  editAssetsAndLocations: {
    label: "Add and edit assets and locations",
    allowed: masterData,
  },
  moveAsset: {
    label: "Move an asset, change its state",
    allowed: masterData,
  },
  flagEquipment: {
    label: "Flag equipment that is not in Hum",
    allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
  },
  handleEquipmentFlag: {
    label: "Add an asset from a flag, or dismiss a flag",
    allowed: masterData,
  },
  retireAsset: { label: "Retire an asset", allowed: ["Manager", "Admin"] },
  scoreCriticality: {
    label: "Score criticality",
    allowed: ["Planner", "Supervisor", "Manager", "Admin"],
  },
  editAssetTypes: {
    label: "Create and change asset types",
    allowed: ["Manager", "Admin"],
  },
  printQrLabels: {
    label: "Print QR labels",
    allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
  },
  seeAuditTrail: {
    label: "See the audit trail on a record",
    allowed: roles.filter((r) => r !== "Requester"),
  },
  exportAuditTrail: {
    label: "Export the audit trail",
    allowed: ["Manager", "Admin"],
  },
  settleOwnConflict: {
    label: "Settle a conflict on their own edit",
    allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
  },
  settleAnyConflict: {
    label: "Settle anyone's conflict; work the review queue",
    allowed: ["Supervisor", "Manager", "Admin"],
  },
  managePeople: { label: "Add people and give roles", allowed: ["Admin"] },
  editSites: { label: "Create and edit sites", allowed: ["Admin"] },
} as const satisfies Record<string, Row>;

export type Action = keyof typeof permissions;

export function grant(role: Role, action: Action): Grant {
  const row: Row = permissions[action];
  if (row.ownOnly?.includes(role)) return "own";
  return row.allowed.includes(role);
}

/** True only for a full grant; "own requests only" is not enough. */
export function can(role: Role, action: Action): boolean {
  return grant(role, action) === true;
}

export function isRole(value: string): value is Role {
  return (roles as readonly string[]).includes(value);
}
