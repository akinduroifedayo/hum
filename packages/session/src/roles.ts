import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
// i18n-ignore: role codes stored in records and compared in code; screens show them through a catalog lookup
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

export const permissions = perLanguage(
  () =>
    ({
      readSiteRecords: {
        specLabel: t("session.roles.permissions.readSiteRecords.specLabel"),
        allowed: roles.filter((r) => r !== "Requester"),
        ownOnly: ["Requester"],
      },
      editAssetsAndLocations: {
        specLabel: t(
          "session.roles.permissions.editAssetsAndLocations.specLabel",
        ),
        allowed: masterData,
      },
      moveAsset: {
        specLabel: t("session.roles.permissions.moveAsset.specLabel"),
        allowed: masterData,
      },
      flagEquipment: {
        specLabel: t("session.roles.permissions.flagEquipment.specLabel"),
        allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
      },
      handleEquipmentFlag: {
        specLabel: t("session.roles.permissions.handleEquipmentFlag.specLabel"),
        allowed: masterData,
      },
      retireAsset: {
        specLabel: t("session.roles.permissions.retireAsset.specLabel"),
        allowed: ["Manager", "Admin"],
      },
      scoreCriticality: {
        specLabel: t("session.roles.permissions.scoreCriticality.specLabel"),
        allowed: ["Planner", "Supervisor", "Manager", "Admin"],
      },
      editAssetTypes: {
        specLabel: t("session.roles.permissions.editAssetTypes.specLabel"),
        allowed: ["Manager", "Admin"],
        level: "company",
        specRule: "Foundation rule 12",
      },
      editParts: {
        specLabel: t("session.roles.permissions.editParts.stockTargets"),
        allowed: masterData,
      },
      readPurchases: {
        specLabel: t("session.roles.permissions.readPurchases.specLabel"),
        allowed: ["Storekeeper", "Manager"],
        specRule: "Parts rule 7",
      },
      preparePurchases: {
        specLabel: t("session.roles.permissions.preparePurchases.specLabel"),
        allowed: ["Storekeeper"],
        specRule: "Parts rule 7",
      },
      decidePurchases: {
        specLabel: t("session.roles.permissions.decidePurchases.specLabel"),
        allowed: ["Manager"],
        specRule: "Parts rule 7",
      },
      recordPurchaseDispatch: {
        specLabel: t(
          "session.roles.permissions.recordPurchaseDispatch.specLabel",
        ),
        allowed: ["Storekeeper"],
        specRule: "Parts rule 7",
      },
      recordPurchaseReceipt: {
        specLabel: t(
          "session.roles.permissions.recordPurchaseReceipt.specLabel",
        ),
        allowed: ["Storekeeper"],
        specRule: "Parts rule 7",
      },
      resolvePurchaseDelivery: {
        specLabel: t(
          "session.roles.permissions.resolvePurchaseDelivery.specLabel",
        ),
        allowed: ["Storekeeper"],
        specRule: "Parts rule 7",
      },
      recordPurchaseServiceDate: {
        specLabel: t(
          "session.roles.permissions.recordPurchaseServiceDate.specLabel",
        ),
        allowed: ["Storekeeper"],
        specRule: "Parts rule 8",
      },
      configurePurchaseAuthority: {
        specLabel: t(
          "session.roles.permissions.configurePurchaseAuthority.specLabel",
        ),
        allowed: ["Admin"],
        specRule: "Parts rule 7",
      },
      recordBinCount: {
        specLabel: t("session.roles.permissions.recordBinCount.specLabel"),
        allowed: ["Technician", ...masterData],
        specRule: "Parts rule 10",
      },
      assignGuestBinCount: {
        specLabel: t("session.roles.permissions.assignGuestBinCount.specLabel"),
        allowed: ["Storekeeper", "Supervisor", "Manager", "Admin"],
        specRule: "Parts rule 10",
      },
      editSharedParts: {
        specLabel: t("session.roles.permissions.editSharedParts.specLabel"),
        allowed: ["Manager", "Admin"],
        level: "company",
        specRule: "Sites rule 10",
      },
      editSparePartsList: {
        specLabel: t("session.roles.permissions.editSparePartsList.specLabel"),
        allowed: masterData,
      },
      editVendors: {
        specLabel: t("session.roles.permissions.editVendors.specLabel"),
        allowed: masterData,
      },
      editSharedVendors: {
        specLabel: t("session.roles.permissions.editSharedVendors.specLabel"),
        allowed: ["Manager", "Admin"],
        level: "company",
        specRule: "Sites rule 10",
      },
      bookOpeningBalances: {
        specLabel: t("session.roles.permissions.bookOpeningBalances.specLabel"),
        allowed: ["Storekeeper", "Manager", "Admin"],
      },
      reserveParts: {
        specLabel: t("session.roles.permissions.reserveParts.specLabel"),
        allowed: ["Planner"],
        specRule: "Parts rule 2",
      },
      movePartReservations: {
        specLabel: t(
          "session.roles.permissions.movePartReservations.specLabel",
        ),
        allowed: ["Planner"],
        specRule: "Parts rule 2",
      },
      inspectSerialSpare: {
        specLabel: t("session.roles.permissions.inspectSerialSpare.specLabel"),
        allowed: ["Technician"],
        specRule: "Parts rule 14",
      },
      releaseSerialSpare: {
        specLabel: t("session.roles.permissions.releaseSerialSpare.specLabel"),
        allowed: ["Storekeeper", "Manager", "Admin"],
        specRule: "Parts rule 14",
      },
      issueParts: {
        specLabel: t("session.roles.permissions.issueParts.specLabel"),
        allowed: ["Technician", "Storekeeper"],
        specRule: "Parts rule 3",
      },
      returnParts: {
        specLabel: t("session.roles.permissions.returnParts.specLabel"),
        allowed: ["Technician", "Storekeeper"],
        specRule: "Parts rule 3",
      },
      kitPartReservations: {
        specLabel: t("session.roles.permissions.kitPartReservations.specLabel"),
        allowed: ["Storekeeper"],
        specRule: "Parts rule 5",
      },
      dispatchPartTransfers: {
        specLabel: t(
          "session.roles.permissions.dispatchPartTransfers.specLabel",
        ),
        allowed: ["Technician", "Storekeeper"],
        specRule: "Parts rule 12",
      },
      receivePartTransfers: {
        specLabel: t(
          "session.roles.permissions.receivePartTransfers.specLabel",
        ),
        allowed: ["Technician", "Storekeeper"],
        specRule: "Parts rule 12",
      },
      recordPartTransferRate: {
        specLabel: t(
          "session.roles.permissions.recordPartTransferRate.specLabel",
        ),
        allowed: ["Manager", "Admin"],
        specRule: "Parts rule 12",
      },
      printQrLabels: {
        specLabel: t("session.roles.permissions.printQrLabels.specLabel"),
        allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
      },
      seeAuditTrail: {
        specLabel: t("session.roles.permissions.seeAuditTrail.specLabel"),
        allowed: roles.filter((r) => r !== "Requester"),
      },
      exportAuditTrail: {
        specLabel: t("session.roles.permissions.exportAuditTrail.specLabel"),
        allowed: ["Manager", "Admin"],
      },
      settleOwnConflict: {
        specLabel: t("session.roles.permissions.settleOwnConflict.specLabel"),
        allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
      },
      // Documents and work instructions are milestone 2: data only for now.
      editDocuments: {
        specLabel: t("session.roles.permissions.editDocuments.specLabel"),
        allowed: masterData,
      },
      markDocumentNeedsUpdate: {
        specLabel: t(
          "session.roles.permissions.markDocumentNeedsUpdate.specLabel",
        ),
        allowed: roles.filter((r) => r !== "Requester" && r !== "Viewer"),
      },
      approveSafetyProcedure: {
        specLabel: t(
          "session.roles.permissions.approveSafetyProcedure.specLabel",
        ),
        allowed: ["Supervisor", "Manager", "Admin"],
      },
      settleAnyConflict: {
        specLabel: t("session.roles.permissions.settleAnyConflict.specLabel"),
        allowed: ["Supervisor", "Manager", "Admin"],
      },
      managePeople: {
        specLabel: t("session.roles.permissions.managePeople.specLabel"),
        allowed: ["Admin"],
      },
      inviteContractorGuest: {
        specLabel: t(
          "session.roles.permissions.inviteContractorGuest.specLabel",
        ),
        allowed: ["Planner", "Supervisor", "Manager", "Admin"],
        specRule: "assets rule 8",
      },
      editSites: {
        specLabel: t("session.roles.permissions.editSites.specLabel"),
        allowed: ["Admin"],
      },
      // Notifications rule 4 (#413): Admin only, product lead's call of 2026-12-07.
      setNotificationDefaults: {
        specLabel: t(
          "session.roles.permissions.setNotificationDefaults.specLabel",
        ),
        allowed: ["Admin"],
      },
      planWorkOrders: {
        specLabel: t("session.roles.permissions.planWorkOrders.specLabel"),
        allowed: ["Planner"],
        specRule: "WO rule 4",
        specNote: "technicians create on-the-spot work and become its lead",
      },
      lockWeek: {
        specLabel: t("session.roles.permissions.lockWeek.specLabel"),
        allowed: ["Planner"],
        specRule: "WO rule 17",
        specNote:
          "only the Planner, per DESIGN.md's product lead decision on the week lock",
      },
      editWorkOrders: {
        specLabel: t("session.roles.permissions.editWorkOrders.specLabel"),
        allowed: ["Planner"],
      },
      startAndCompleteWork: {
        specLabel: t(
          "session.roles.permissions.startAndCompleteWork.specLabel",
        ),
        allowed: ["Technician", "Team lead", "Planner", "Supervisor"],
        specRule: "WO rule 8, #157",
      },
      editCrewsAndShifts: {
        specLabel: t("session.roles.permissions.editCrewsAndShifts.specLabel"),
        allowed: ["Planner", "Supervisor", "Manager", "Admin"],
        specNote:
          "Settings › Crews & shifts; everyone at the site can view them",
      },
      closeWorkOrders: {
        specLabel: t("session.roles.permissions.closeWorkOrders.specLabel"),
        allowed: ["Supervisor", "Manager", "Admin"],
        specRule: "WO rule 12",
      },
      moveBackOrCancelWorkOrders: {
        specLabel: t(
          "session.roles.permissions.moveBackOrCancelWorkOrders.specLabel",
        ),
        allowed: ["Planner", "Supervisor"],
        specRule: "WO rule 24",
      },
      overridePriority: {
        specLabel: t("session.roles.permissions.overridePriority.specLabel"),
        allowed: ["Planner"],
        specRule: "WO rule 6",
      },
      recordAssetDowntime: {
        specLabel: t("session.roles.permissions.recordAssetDowntime.specLabel"),
        allowed: ["Technician"],
        specRule: "WO rule 14, #170",
      },
      // Given to each person at a site, never by a role (#1734): `mayDo` on the
      // server and `mayHere` in the apps read the person's own grant.
      recordStopWithoutWorkOrder: {
        specLabel: t(
          "session.roles.permissions.recordStopWithoutWorkOrder.specLabel",
        ),
        allowed: [],
        specRule: "WO rule 14, #1734",
        specNote: "given to a person at a site, never by role",
      },
      linkAssetDowntime: {
        specLabel: t("session.roles.permissions.linkAssetDowntime.specLabel"),
        allowed: ["Technician", "Team lead", "Planner", "Supervisor"],
        specRule: "WO rule 14, #1734",
        specNote: "a Technician or Team lead only on assigned work",
      },
      correctAssetDowntime: {
        specLabel: t(
          "session.roles.permissions.correctAssetDowntime.specLabel",
        ),
        allowed: ["Supervisor"],
        specRule: "WO rule 14, #170",
      },
      // Readiness (#159): product lead's calls of 2026-12-06. A person marks a
      // check, never AI or an agent (AI rule 5).
      chooseReadinessChecks: {
        specLabel: t(
          "session.roles.permissions.chooseReadinessChecks.specLabel",
        ),
        allowed: ["Planner", "Supervisor"],
        specRule: "WO rule 2",
      },
      markMachineOrToolsCheck: {
        specLabel: t(
          "session.roles.permissions.markMachineOrToolsCheck.specLabel",
        ),
        allowed: ["Planner", "Supervisor"],
        specRule: "WO rule 2",
      },
      markPermitOrLockoutCheck: {
        specLabel: t(
          "session.roles.permissions.markPermitOrLockoutCheck.specLabel",
        ),
        allowed: ["Technician", "Team lead", "Planner", "Supervisor"],
        specRule: "WO rule 8",
        specNote:
          "on assigned work a Technician only as its lead, another technician on it or a crew member",
      },
      markPartsKittedCheck: {
        specLabel: t(
          "session.roles.permissions.markPartsKittedCheck.specLabel",
        ),
        allowed: ["Planner", "Storekeeper", "Supervisor"],
        specRule: "WO rule 2",
        specNote: "by hand until kitting ships",
      },
      // Roles rule 7, Staff send requests too (#905): Ife's pick of 2026-12-11.
      // A Requester's yes holds only where the site requires sign-in.
      sendAppRequest: {
        specLabel: t("session.roles.permissions.sendAppRequest.specLabel"),
        allowed: roles.filter((r) => r !== "Viewer"),
        specNote: "a Requester only where the site requires sign-in",
      },
      triageRequests: {
        specLabel: t("session.roles.permissions.triageRequests.specLabel"),
        allowed: ["Planner"],
      },
      buildChecklists: {
        specLabel: t("session.roles.permissions.buildChecklists.specLabel"),
        allowed: ["Planner"],
      },
      confirmCloseOutForTechnician: {
        specLabel: t(
          "session.roles.permissions.confirmCloseOutForTechnician.specLabel",
        ),
        allowed: ["Planner", "Supervisor", "Manager", "Admin"],
        specRule: "WO rule 11",
      },
      // Labour cost (#416): product lead's calls of 2026-12-07.
      seeLabourCost: {
        specLabel: t("session.roles.permissions.seeLabourCost.specLabel"),
        allowed: ["Manager", "Admin"],
        specNote:
          "a site's Admin can open labour cost to all readers; Labour and other cost rule 7",
      },
      setLabourRates: {
        specLabel: t("session.roles.permissions.setLabourRates.specLabel"),
        allowed: ["Admin"],
      },
      correctTimeCategory: {
        specLabel: t("session.roles.permissions.correctTimeCategory.specLabel"),
        allowed: ["Supervisor"],
      },
      commentOnRecords: {
        specLabel: t("session.roles.permissions.commentOnRecords.specLabel"),
        allowed: [
          "Technician",
          "Team lead",
          "Planner",
          "Storekeeper",
          "Supervisor",
          "Manager",
          "Admin",
        ],
        specRule: "Comments rule 2",
        specNote: "a guest only on assigned work",
      },
      messageRequester: {
        specLabel: t("session.roles.permissions.messageRequester.specLabel"),
        allowed: ["Planner"],
        specRule: "Comments rule 8",
      },
      // Other cost (#416, Labour and other cost rule 5).
      addOtherCost: {
        specLabel: t("session.roles.permissions.addOtherCost.specLabel"),
        allowed: ["Technician", "Team lead", "Planner", "Supervisor"],
        specNote:
          "on assigned work only its lead, other technicians and crew members",
      },
      correctOtherCost: {
        specLabel: t("session.roles.permissions.correctOtherCost.specLabel"),
        allowed: ["Supervisor"],
      },
      recordMeterReading: {
        specLabel: t("session.meter.record"),
        specNote: "a guest only on PM work assigned to them",
        allowed: ["Technician", "Team lead", "Planner", "Supervisor"],
      },
      manageMeterReadings: {
        specLabel: t("session.meter.manage"),
        allowed: ["Team lead", "Planner", "Supervisor"],
      },
      buildPms: {
        specLabel: t("session.pm.build"),
        allowed: ["Planner", "Supervisor", "Manager", "Admin"],
      },
      skipPmCycle: {
        specLabel: t("session.pm.skip"),
        allowed: ["Team lead", "Planner", "Supervisor"],
      },
      // AI rule 7 (#571): an admin connects outside agents; added last, never reordered.
      connectAgents: {
        specLabel: t("session.roles.permissions.connectAgents.specLabel"),
        allowed: ["Admin"],
      },
      importRecords: {
        specLabel: t("session.roles.permissions.importRecords.specLabel"),
        allowed: ["Admin"],
      },
      setUpWebhooks: {
        specLabel: t("session.roles.permissions.setUpWebhooks.specLabel"),
        allowed: ["Admin"],
      },
      setUpMachineFeeds: {
        specLabel: t("session.roles.permissions.setUpMachineFeeds.specLabel"),
        allowed: ["Admin"],
      },
      setUpApprovalRules: {
        specLabel: t("session.roles.permissions.setUpApprovalRules.specLabel"),
        allowed: ["Admin"],
      },
      buildAutomationRules: {
        specLabel: t(
          "session.roles.permissions.buildAutomationRules.specLabel",
        ),
        allowed: ["Planner", "Manager", "Admin"],
      },
      makeFullExport: {
        specLabel: t("session.roles.permissions.makeFullExport.specLabel"),
        allowed: ["Admin"],
        level: "company",
        specRule: "Import, export and restore rule 30",
      },
      // The approval must also ask them (Approval rule 2).
      decideWorkOrderApproval: {
        specLabel: t(
          "session.roles.permissions.decideWorkOrderApproval.specLabel",
        ),
        specNote: "Approval rule 2",
        allowed: [
          "Technician",
          "Team lead",
          "Planner",
          "Storekeeper",
          "Supervisor",
          "Manager",
          "Admin",
        ],
      },
    }) as const satisfies Record<string, Row>,
);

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

/** How a person may send a request in Hum at one site (Roles rule 7). */
export type AppRequestSender = "staff" | "requester";

/**
 * `held` is every role the person holds at the site, company-level role
 * included. `"staff"`: a held role may send and fully read the site, so they
 * send at any site, signed-in or open, outside the open link's limits.
 * `"requester"`: only an own-requests sender, and only where the site requires
 * sign-in; Requester rules and limits apply. Read from the table, never names.
 */
export function appRequestSender(
  held: readonly Role[],
  signInRequired: boolean,
): AppRequestSender | null {
  const senders = held.filter((r) => can(r, "sendAppRequest"));
  if (senders.some((r) => can(r, "readSiteRecords"))) return "staff";
  if (signInRequired && senders.length > 0) return "requester";
  return null;
}

export function isRole(value: string): value is Role {
  return (roles as readonly string[]).includes(value);
}

/**
 * Whether a person's own grant to record a stop without a work order counts
 * (#1734). It needs a role that reads the site, so it does nothing for a guest
 * or for someone who is only a Requester.
 */
export function stopGrantCounts(
  held: readonly Role[],
  given: boolean | undefined,
): boolean {
  return given === true && held.some((r) => can(r, "readSiteRecords"));
}
