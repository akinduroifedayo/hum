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

/**
 * `"company"` is the spec's "company level only": the grant holds only for a
 * company-level role (sites rule 11), never for the same role held at a site.
 */
export type Level = "company";

interface Row {
  specLabel: string;
  allowed: readonly Role[];
  ownOnly?: readonly Role[];
  /** Unset means the role may act at any site where they hold it. */
  level?: Level;
  /** Spec rule the row's qualifier comes from, as written in the table. */
  specRule?: string;
  specNote?: string;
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
    specLabel: "Read the site's records",
    allowed: roles.filter((r) => r !== "Requester"),
    ownOnly: ["Requester"],
  },
  editAssetsAndLocations: {
    specLabel: "Add and edit assets and locations",
    allowed: masterData,
  },
  moveAsset: {
    specLabel: "Move an asset, change its state",
    allowed: masterData,
  },
  flagEquipment: {
    specLabel: "Flag equipment that is not in Hum",
    allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
  },
  handleEquipmentFlag: {
    specLabel: "Add an asset from a flag, or dismiss a flag",
    allowed: masterData,
  },
  retireAsset: { specLabel: "Retire an asset", allowed: ["Manager", "Admin"] },
  scoreCriticality: {
    specLabel: "Score criticality",
    allowed: ["Planner", "Supervisor", "Manager", "Admin"],
  },
  editAssetTypes: {
    specLabel: "Create and change asset types",
    allowed: ["Manager", "Admin"],
    level: "company",
    specRule: "Foundation rule 12",
  },
  printQrLabels: {
    specLabel: "Print QR labels",
    allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
  },
  seeAuditTrail: {
    specLabel: "See the audit trail on a record",
    allowed: roles.filter((r) => r !== "Requester"),
  },
  exportAuditTrail: {
    specLabel: "Export the audit trail",
    allowed: ["Manager", "Admin"],
  },
  settleOwnConflict: {
    specLabel: "Settle a conflict on their own edit",
    allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
  },
  // Documents and work instructions are milestone 2: data only for now.
  editDocuments: {
    specLabel: "Add, replace and archive documents and work instructions",
    allowed: masterData,
  },
  markDocumentNeedsUpdate: {
    specLabel: 'Mark a document "Needs update"',
    allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
  },
  approveSafetyProcedure: {
    specLabel: "Approve a safety procedure",
    allowed: ["Supervisor", "Manager", "Admin"],
  },
  settleAnyConflict: {
    specLabel: "Settle anyone's conflict; work the review queue",
    allowed: ["Supervisor", "Manager", "Admin"],
  },
  managePeople: { specLabel: "Add people and give roles", allowed: ["Admin"] },
  inviteContractorGuest: {
    specLabel: "Invite a contractor guest",
    allowed: ["Planner", "Supervisor", "Manager", "Admin"],
    specRule: "assets rule 8",
  },
  editSites: { specLabel: "Create and edit sites", allowed: ["Admin"] },
  planWorkOrders: {
    specLabel: "Create, assign and schedule work orders",
    allowed: ["Planner"],
    specRule: "WO rule 4",
    specNote: "technicians still create on-the-spot work",
  },
  lockWeek: {
    specLabel: "Lock or unlock the week, with a reason to unlock",
    allowed: ["Planner"],
    specRule: "WO rule 17",
    specNote:
      "only the Planner, per DESIGN.md's product lead decision on the week lock",
  },
  editWorkOrders: {
    specLabel:
      "Edit a work order's title, work type, sub-type, description and estimate",
    allowed: ["Planner"],
  },
  startAndCompleteWork: {
    specLabel:
      "Start a work order and mark it Complete: on assigned work only its lead, other technicians and crew members, plus Supervisors",
    allowed: ["Technician", "Team lead", "Planner", "Supervisor"],
    specRule: "WO rule 8, #157",
  },
  editCrewsAndShifts: {
    specLabel: "Set up crews, shifts and rotations",
    allowed: ["Planner", "Supervisor", "Manager", "Admin"],
    specNote: "Settings › Crews & shifts; everyone at the site can view them",
  },
  closeWorkOrders: {
    specLabel: "Close a work order, and reopen a Closed one with a reason",
    allowed: ["Supervisor", "Manager", "Admin"],
    specRule: "WO rule 12",
  },
  moveBackOrCancelWorkOrders: {
    specLabel: "Move a work order back one status, or cancel it, with a reason",
    allowed: ["Planner", "Supervisor"],
    specRule: "WO rule 24",
  },
  overridePriority: {
    specLabel: "Override a work order's priority with a reason",
    allowed: ["Planner"],
    specRule: "WO rule 6",
  },
  recordAssetDowntime: {
    specLabel: "Record an asset stop and restart on assigned work",
    allowed: ["Technician"],
    specRule: "WO rule 14, #170",
  },
  correctAssetDowntime: {
    specLabel: "Correct downtime with a reason",
    allowed: ["Supervisor"],
    specRule: "WO rule 14, #170",
  },
  // Readiness (#159): product lead's calls of 2026-12-06. A person marks a
  // check, never AI or an agent (AI rule 5).
  chooseReadinessChecks: {
    specLabel: "Choose which readiness checks a work order needs",
    allowed: ["Planner", "Supervisor"],
    specRule: "WO rule 2",
  },
  markMachineOrToolsCheck: {
    specLabel:
      "Mark the machine available or tools or contractor booked check met or not met",
    allowed: ["Planner", "Supervisor"],
    specRule: "WO rule 2",
  },
  markPermitOrLockoutCheck: {
    specLabel: "Mark the permit or lockout check met or not met",
    allowed: ["Technician", "Team lead", "Planner", "Supervisor"],
    specRule: "WO rule 8",
    specNote:
      "on assigned work a Technician only as its lead, another technician on it or a crew member",
  },
  markPartsKittedCheck: {
    specLabel: "Mark the parts kitted check met or not met",
    allowed: ["Planner", "Storekeeper", "Supervisor"],
    specRule: "WO rule 2",
    specNote: "by hand until kitting ships",
  },
  triageRequests: {
    specLabel: "Triage requests and pick their urgency",
    allowed: ["Planner"],
  },
  buildChecklists: {
    specLabel: "Build checklists and save checklist templates",
    allowed: ["Planner"],
  },
  confirmCloseOutForTechnician: {
    specLabel: "Confirm a close-out for a technician who cannot",
    allowed: ["Planner", "Supervisor", "Manager", "Admin"],
    specRule: "WO rule 11",
  },
} as const satisfies Record<string, Row>;

export type Action = keyof typeof permissions;

export function grant(role: Role, action: Action): Grant {
  const row: Row = permissions[action];
  if (row.ownOnly?.includes(role)) return "own";
  return row.allowed.includes(role);
}

/** `"company"` when only a company-level role may take the action. */
export function level(action: Action): Level | undefined {
  const row: Row = permissions[action];
  return row.level;
}

/** True only for a full grant; "own requests only" is not enough. */
export function can(role: Role, action: Action): boolean {
  return grant(role, action) === true;
}

export function isRole(value: string): value is Role {
  return (roles as readonly string[]).includes(value);
}
