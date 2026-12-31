import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { type Action, level, permissions } from "./roles.ts";

export const roleMatrixCopy = perLanguage(
  () =>
    ({
      people: t("session.role-matrix.roleMatrixCopy.people"),
      roles: t("session.role-matrix.roleMatrixCopy.roles"),
      title: t("session.role-matrix.roleMatrixCopy.title"),
      description: t("session.role-matrix.roleMatrixCopy.description"),
      action: t("session.role-matrix.roleMatrixCopy.action"),
      own: t("session.role-matrix.roleMatrixCopy.own"),
      allowed: t("session.role-matrix.roleMatrixCopy.allowed"),
      denied: t("session.role-matrix.roleMatrixCopy.denied"),
    }) as const,
);

export const roleMatrixGroups = perLanguage(
  () =>
    [
      {
        name: t("session.role-matrix.roleMatrixGroups.name"),
        actions: ["readSiteRecords"],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.2"),
        actions: [
          "editAssetsAndLocations",
          "flagEquipment",
          "handleEquipmentFlag",
          "moveAsset",
          "retireAsset",
          "scoreCriticality",
          "editAssetTypes",
          "recordMeterReading",
          "buildPms",
          "skipPmCycle",
          "manageMeterReadings",
          "printQrLabels",
        ],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.3"),
        actions: ["seeAuditTrail", "exportAuditTrail"],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.4"),
        actions: ["settleOwnConflict", "settleAnyConflict"],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.5"),
        actions: [
          "managePeople",
          "inviteContractorGuest",
          "editSites",
          "makeFullExport",
          "setNotificationDefaults",
          "connectAgents",
          "importRecords",
          "setUpWebhooks",
          "setUpMachineFeeds",
          "setUpApprovalRules",
          "buildAutomationRules",
        ],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.6"),
        actions: [
          "editDocuments",
          "markDocumentNeedsUpdate",
          "approveSafetyProcedure",
        ],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.7"),
        actions: [
          "planWorkOrders",
          "lockWeek",
          "editWorkOrders",
          "startAndCompleteWork",
          "editCrewsAndShifts",
          "closeWorkOrders",
          "moveBackOrCancelWorkOrders",
          "decideWorkOrderApproval",
          "overridePriority",
          "recordAssetDowntime",
          "recordStopWithoutWorkOrder",
          "linkAssetDowntime",
          "correctAssetDowntime",
          "chooseReadinessChecks",
          "markMachineOrToolsCheck",
          "markPermitOrLockoutCheck",
          "markPartsKittedCheck",
          "sendAppRequest",
          "triageRequests",
          "buildChecklists",
          "confirmCloseOutForTechnician",
        ],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.8"),
        actions: [
          "seeLabourCost",
          "setLabourRates",
          "correctTimeCategory",
          "addOtherCost",
          "correctOtherCost",
        ],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.9"),
        actions: ["commentOnRecords", "messageRequester"],
      },
      {
        name: t("session.role-matrix.roleMatrixGroups.name.10"),
        actions: [
          "editParts",
          "recordBinCount",
          "assignGuestBinCount",
          "readPurchases",
          "preparePurchases",
          "decidePurchases",
          "recordPurchaseDispatch",
          "recordPurchaseReceipt",
          "resolvePurchaseDelivery",
          "recordPurchaseServiceDate",
          "configurePurchaseAuthority",
          "editSharedParts",
          "editVendors",
          "editSharedVendors",
          "bookOpeningBalances",
          "issueParts",
          "returnParts",
          "reserveParts",
          "movePartReservations",
          "kitPartReservations",
          "inspectSerialSpare",
          "releaseSerialSpare",
          "dispatchPartTransfers",
          "receivePartTransfers",
          "recordPartTransferRate",

          "editSparePartsList",
        ],
      },
    ] as const satisfies readonly {
      name: string;
      actions: readonly Action[];
    }[],
);

/** Match in the displayed words. Never recalculate a grant for a search. */
export function permissionMatches(query: string, ...labels: string[]): boolean {
  const text = labels.join(" ").toLowerCase().replaceAll("’", "'");
  return query
    .trim()
    .toLowerCase()
    .replaceAll("’", "'")
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function permissionGroups(query: string) {
  return roleMatrixGroups
    .map(({ name, actions }) => ({
      name,
      actions: actions.filter((action) =>
        permissionMatches(
          query,
          name,
          permissions[action].specLabel,
          roleMatrixQualifier(action) ?? "",
        ),
      ),
    }))
    .filter(({ actions }) => actions.length > 0);
}

export function roleMatrixQualifier(action: Action): string | null {
  if (level(action) === "company")
    return t("session.role-matrix.roleMatrixQualifier");
  if (action === "releaseSerialSpare")
    return t("session.role-matrix.serialSpareRelease");
  if (action === "editSites")
    return t("session.role-matrix.roleMatrixQualifier.2");
  if (action === "recordStopWithoutWorkOrder")
    return t("session.role-matrix.stopGrant");
  if (action === "sendAppRequest")
    return t("session.role-matrix.roleMatrixQualifier.3");
  return null;
}
