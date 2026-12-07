import { type Action, level } from "./roles.ts";

export const roleMatrixCopy = {
  people: "People",
  roles: "Roles",
  title: "What each role may do",
  description: "Roles are given per site. Read means everything at that site.",
  action: "Action",
  own: "Own requests",
  allowed: "Allowed",
  denied: "Not allowed",
} as const;

export const roleMatrixGroups = [
  { name: "Records", actions: ["readSiteRecords"] },
  {
    name: "Assets and locations",
    actions: [
      "editAssetsAndLocations",
      "flagEquipment",
      "handleEquipmentFlag",
      "moveAsset",
      "retireAsset",
      "scoreCriticality",
      "editAssetTypes",
      "printQrLabels",
    ],
  },
  { name: "Audit trail", actions: ["seeAuditTrail", "exportAuditTrail"] },
  { name: "Conflicts", actions: ["settleOwnConflict", "settleAnyConflict"] },
  {
    name: "People and sites",
    actions: ["managePeople", "inviteContractorGuest", "editSites"],
  },
  {
    name: "Documents and work instructions",
    actions: [
      "editDocuments",
      "markDocumentNeedsUpdate",
      "approveSafetyProcedure",
    ],
  },
  {
    name: "Work orders and requests",
    actions: [
      "planWorkOrders",
      "lockWeek",
      "editWorkOrders",
      "startAndCompleteWork",
      "editCrewsAndShifts",
      "closeWorkOrders",
      "moveBackOrCancelWorkOrders",
      "overridePriority",
      "recordAssetDowntime",
      "correctAssetDowntime",
      "chooseReadinessChecks",
      "markMachineOrToolsCheck",
      "markPermitOrLockoutCheck",
      "markPartsKittedCheck",
      "triageRequests",
      "buildChecklists",
      "confirmCloseOutForTechnician",
    ],
  },
] as const satisfies readonly { name: string; actions: readonly Action[] }[];

export function roleMatrixQualifier(action: Action): string | null {
  if (level(action) === "company") return "Company level only";
  if (action === "editSites")
    return "Creating a site requires company-level Admin";
  return null;
}
