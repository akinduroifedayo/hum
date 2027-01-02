import {
  type Action,
  ATTACH_MEDIA_ACTIONS,
  DELETE_RECORDING_ROLES,
  MARK_MEDIA_MISSING_ROLES,
  MARK_READINESS_ACTIONS,
  PM_COVERAGE_EXCEPTION_ROLES,
  type Role,
} from "@hum/session";
import { PURCHASE_ACTIONS, type PurchasingPolicy } from "./purchasing.ts";

/**
 * What lets a person through one server route. Every route the app serves is
 * listed in `ROUTE_RULES`; `test/permissions.test.ts` fails CI on a route
 * with no rule.
 *
 * Purchasing also requires the named grant from the current server policy.
 * - `action`: a row of the role table (`@hum/session` `permissions`), checked
 *   against the roles the person holds where it acts (`src/access.ts`).
 * - `anyOf`: any one of several rows, where the spec has no row of its own.
 * - `guest: "assignedWorkOrder"`: the guest grant applies to the assigned
 *   work order only, checked by `rolesOnWorkOrder` (#176).
 * - `roles`: a spec rule naming roles outside the role table.
 * - `sync`: each change needs what its table's `SYNC_REGISTRY` entry names.
 * - `public`: no session; `why` says what stands in for one.
 * - `identity`: a session, answering only about the signed-in person.
 * - `endedGuest`: the session Hum ended with a contractor guest's access
 *   (#177); it reads nothing and writes only review queue entries.
 */
export type RouteRule =
  | {
      kind: "action";
      action: Action;
      guest?: "assignedWorkOrder" | "assignedBinCount";
      requestOwner?: true;
    }
  | {
      kind: "anyOf";
      actions: readonly [Action, ...Action[]];
      guest?: "assignedWorkOrder";
      requestOwner?: true;
      why: string;
    }
  | { kind: "roles"; roles: readonly Role[]; why: string }
  | { kind: "sync" }
  | { kind: "public"; why: string }
  | { kind: "identity"; why: string }
  | { kind: "endedGuest"; why: string };

const health = { kind: "public", why: "health check, no data" } as const;
const apiDocs = {
  kind: "public",
  why: "the API reference built from the code, no data",
} as const;
const firstRun = {
  kind: "public",
  why: "first run, refused once the organisation exists",
} as const;
const firstRestore = {
  kind: "public",
  why: "first run, refused once the organisation exists; the browser's restore cookie names the one upload it reaches, and signs in only for the restore it started (issue 1487)",
} as const;
const link = {
  kind: "public",
  why: "the link token is the credential",
} as const;
const people = { kind: "action", action: "managePeople" } as const;
// Given by the same rows as managePeople (#571): an agent's roles follow the people rules.
const agents = { kind: "action", action: "connectAgents" } as const;
const imports = { kind: "action", action: "importRecords" } as const;
const webhooks = { kind: "action", action: "setUpWebhooks" } as const;
const machineFeeds = { kind: "action", action: "setUpMachineFeeds" } as const;
const heldAmendment = {
  kind: "anyOf",
  actions: ["resolvePurchaseDelivery", "decidePurchases"],
  why: "The action chooses live buyer resolution or independent order approval (Parts rule 7)",
} as const;
const agentKey = {
  kind: "public",
  why: "an agent's key is the credential; each tool call inside is its own /api call, under that route's rule (issue 574)",
} as const;
function purchase(requires: Parameters<PurchasingPolicy["authorize"]>[1]) {
  return {
    kind: "action",
    action: PURCHASE_ACTIONS[requires],
    requires,
  } as const;
}

const fullExport = { kind: "action", action: "makeFullExport" } as const;

const read = { kind: "action", action: "readSiteRecords" } as const;
const proposals = {
  kind: "anyOf",
  actions: [
    "planWorkOrders",
    "editWorkOrders",
    "overridePriority",
    "editAssetsAndLocations",
    "triageRequests",
    "recordMeterReading",
  ],
  why: "the same actions as the change by hand: planWorkOrders to create or plan, editWorkOrders for fields, overridePriority for priority (issue 572), editAssetsAndLocations for an asset or location, triageRequests for a request (issue 575), recordMeterReading for a meter reading (issue 1472)",
} as const;
const proposalRead = {
  kind: "anyOf",
  actions: ["readSiteRecords", "planWorkOrders"],
  why: "a change on a work order to its readers; a proposed create to those who could confirm it (issue 572)",
} as const;
const inviteGuest = {
  kind: "action",
  action: "inviteContractorGuest",
} as const;
const readAssigned = { ...read, guest: "assignedWorkOrder" } as const;
const workAssigned = {
  kind: "action",
  action: "startAndCompleteWork",
  guest: "assignedWorkOrder",
} as const;
const masterData = {
  kind: "action",
  action: "editAssetsAndLocations",
} as const;

/** Hold, resume and undo follow whoever moves it forward from that status (product lead, #158). */
const holdMove = {
  kind: "anyOf",
  actions: ["planWorkOrders", "startAndCompleteWork"],
  why: "from Approved or Planned the planner's row, from Scheduled or In progress the Start/Complete row with WO rule 8 (issue 158)",
} as const;

const buildChecklists = { kind: "action", action: "buildChecklists" } as const;
const draftDecider = {
  kind: "anyOf",
  actions: ["startAndCompleteWork", "confirmCloseOutForTechnician"],
  guest: "assignedWorkOrder",
  why: "the technician or guest on the work, or a stand-in who may confirm in the technician's place (Q8)",
} as const;

const flag = { kind: "action", action: "flagEquipment" } as const;
const handleFlag = { kind: "action", action: "handleEquipmentFlag" } as const;

/** An asset type's documents need it at company level (`documentPowers`). */
const editDocuments = { kind: "action", action: "editDocuments" } as const;

const exportAudit = { kind: "action", action: "exportAuditTrail" } as const;

const buildPms = { kind: "action", action: "buildPms" } as const;
const reservationCommand = {
  kind: "anyOf",
  actions: ["reserveParts", "movePartReservations"],
  why: "issue 1106: reserve and move each require their own action, including previews",
} as const;
const kitParts = { kind: "action", action: "kitPartReservations" } as const;
const pmCoverageExceptions = {
  kind: "roles",
  roles: PM_COVERAGE_EXCEPTION_ROLES,
  why: "M6.5 Work and PM (issue 1709): a Supervisor, at the site or for the company, documents a coverage exception",
} as const;
const approvalRules = { kind: "action", action: "setUpApprovalRules" } as const;
/** The approval must also ask them, which its own answer checks (Approval rule 2). */
const decideApproval = {
  kind: "action",
  action: "decideWorkOrderApproval",
} as const;
const automationRules = {
  kind: "action",
  action: "buildAutomationRules",
} as const;
const siteSettings = { kind: "action", action: "editSites" } as const;
/** A key's comment on a work order, within its role (#1473). */
const comment = { kind: "action", action: "commentOnRecords" } as const;
const readMeter = { kind: "action", action: "recordMeterReading" } as const;
const notificationDefaults = {
  kind: "action",
  action: "setNotificationDefaults",
} as const;

/** The public form: each answers about the one label or request its token names. */
const requestLabel = {
  kind: "public",
  why: "the label's token stands in; a site that requires sign-in names nothing to an outsider (Roles rule 7)",
} as const;
const requestLink = {
  kind: "public",
  why: "the request's own token is the credential and reaches that request alone (Roles rule 7)",
} as const;
const ownRequests = {
  kind: "identity",
  why: "a current Requester's own requests at the site, and the labels they may report from there (Reports and Home, Requester only)",
} as const;
const ownInbox = {
  kind: "identity",
  why: "the person's own notifications, each on a record they may still read; never a Requester (Notifications rules 1 and 7)",
} as const;
const ownWaiting = {
  kind: "identity",
  why: "counts of what waits for the person at sites they can open, by what their roles may decide; never a Requester (Notifications rules 1 and 7)",
} as const;
const ownFirstWeek = {
  kind: "identity",
  why: "the person's own first-week list; `first-week.ts` finds none for anyone but the first Admin while they are one (issue 1493)",
} as const;
const ownNotificationSettings = {
  kind: "identity",
  why: "the person's own push, email and quiet hours; never a Requester (Notifications rules 1 and 4)",
} as const;
const ownPhone = {
  kind: "identity",
  why: "the phone this session is signed in on; never a Requester (Notifications rule 1)",
} as const;

export const ROUTE_RULES = {
  "GET /api/sites/:siteId/pms": read,
  "POST /api/sites/:siteId/pms": { kind: "action", action: "buildPms" },
  "GET /api/sites/:siteId/pms/:id": read,
  "PATCH /api/sites/:siteId/pms/:id": { kind: "action", action: "buildPms" },
  "POST /api/sites/:siteId/pms/:id/skip": {
    kind: "action",
    action: "skipPmCycle",
  },
  "POST /api/sites/:siteId/pms/:id/switch-off": {
    kind: "action",
    action: "buildPms",
  },
  "POST /api/sites/:siteId/pms/:id/switch-on": {
    kind: "action",
    action: "buildPms",
  },
  "POST /api/sites/:siteId/pms/:id/raise": {
    kind: "action",
    action: "planWorkOrders",
  },
  "GET /api/sites/:siteId/pms/:id/versions": read,
  "GET /api/sites/:siteId/pms/:id/versions/:number": read,
  "POST /api/sites/:siteId/pms/:id/apply": {
    kind: "action",
    action: "planWorkOrders",
  },
  "POST /api/sites/:siteId/pms/:id/checklist/apply-template": {
    kind: "action",
    action: "buildPms",
  },
  "POST /api/sites/:siteId/pms/:id/checklist/template": buildChecklists,
  "GET /api/sites/:siteId/pms/:id/interval-proposal": read,
  "POST /api/sites/:siteId/pms/:id/interval-proposal/:proposalId/approve":
    buildPms,
  "POST /api/sites/:siteId/pms/:id/interval-proposal/:proposalId/dismiss":
    buildPms,
  "DELETE /api/sites/:siteId/pms/:id/procedures/:documentId": buildPms,
  "GET /api/sites/:siteId/pm-drafts": read,
  "POST /api/sites/:siteId/pm-drafts": buildPms,
  "GET /api/sites/:siteId/pm-drafts/:id": read,
  "POST /api/sites/:siteId/pm-drafts/:id/fields": buildPms,
  "POST /api/sites/:siteId/pm-drafts/:id/approve": buildPms,
  "POST /api/sites/:siteId/pm-drafts/:id/reject": buildPms,
  "GET /api/sites/:siteId/routes": read,
  "POST /api/sites/:siteId/routes": buildPms,
  "GET /api/sites/:siteId/routes/:id": read,
  "PATCH /api/sites/:siteId/routes/:id": buildPms,
  "GET /api/sites/:siteId/pm-tolerance": read,
  "PUT /api/sites/:siteId/pm-tolerance": {
    kind: "action",
    action: "editSites",
  },
  "GET /api/sites/:siteId/work-movement": read,
  "GET /api/sites/:siteId/work-movement/jobs": read,
  "GET /api/sites/:siteId/work-movement/moves": read,
  "GET /api/sites/:siteId/backlog": read,
  "POST /api/sites/:siteId/backlog/history": read,
  "GET /api/sites/:siteId/backlog-limits": read,
  "PATCH /api/sites/:siteId/backlog-limits": siteSettings,
  // The cost target is left out for whoever may not see labour cost, by `site-targets.ts`.
  "GET /api/sites/:siteId/metric-targets": read,
  "PATCH /api/sites/:siteId/metric-targets": siteSettings,
  "GET /api/sites/:siteId/approval-rules": read,
  "PATCH /api/sites/:siteId/approval-rules": approvalRules,
  "POST /api/sites/:siteId/approval-rules": approvalRules,
  "PUT /api/sites/:siteId/approval-rules/order": approvalRules,
  "PUT /api/sites/:siteId/approval-rules/:ruleId": approvalRules,
  "PATCH /api/sites/:siteId/approval-rules/:ruleId": approvalRules,
  "DELETE /api/sites/:siteId/approval-rules/:ruleId": approvalRules,
  "GET /api/sites/:siteId/work-order-approvals": read,
  "GET /api/work-order-approvals/:id": decideApproval,
  "GET /api/work-order-approvals/:id/similar-fixes": decideApproval,
  "GET /api/work-order-approvals/:id/brief": decideApproval,
  // Its AI writes no record: it only reads the approval.
  "POST /api/work-order-approvals/:id/brief": decideApproval,
  "POST /api/work-order-approvals/:id/seen": read,
  "POST /api/work-order-approvals/:id/decision": decideApproval,
  "POST /api/work-order-approvals/:id/reassign": approvalRules,
  "POST /api/work-orders/:id/submit-approval": {
    kind: "action",
    action: "planWorkOrders",
  },
  "GET /api/sites/:siteId/automation-rules": automationRules,
  "POST /api/sites/:siteId/automation-rules": automationRules,
  "POST /api/sites/:siteId/automation-rules/preview": automationRules,
  "POST /api/sites/:siteId/automation-rules/draft": automationRules,
  "POST /api/sites/:siteId/automation-rules/draft/decision": automationRules,
  "PUT /api/sites/:siteId/automation-rules/order": automationRules,
  "PUT /api/sites/:siteId/automation-rules/:ruleId": automationRules,
  "DELETE /api/sites/:siteId/automation-rules/:ruleId": automationRules,
  "GET /api/sites/:siteId/automation-rules/:ruleId/runs": automationRules,
  "POST /api/sites/:siteId/automation-rules/:ruleId/pause": automationRules,
  "POST /api/sites/:siteId/automation-rules/:ruleId/switch-on": automationRules,
  "GET /api/sites/:siteId/backlog/change": read,
  "PUT /api/sites/:siteId/backlog/dismissal": read,
  "PUT /api/sites/:siteId/backlog/insights": read,
  "POST /api/sites/:siteId/backlog/causes": read,
  "POST /api/sites/:siteId/backlog/follow-up": read,
  "POST /api/sites/:siteId/ask": read,
  "GET /api/sites/:siteId/backlog-views": read,
  "PUT /api/sites/:siteId/backlog-views/:id": read,
  "DELETE /api/sites/:siteId/backlog-views/:id": read,
  "GET /api/sites/:siteId/pm-compliance-views": read,
  "PUT /api/sites/:siteId/pm-compliance-views/:id": read,
  "DELETE /api/sites/:siteId/pm-compliance-views/:id": read,
  "GET /api/sites/:siteId/import-matches": imports,
  "POST /api/sites/:siteId/import-matches": imports,
  "GET /api/sites/:siteId/imports": imports,
  "GET /api/sites/:siteId/imports/:id": imports,
  "GET /api/sites/:siteId/imports/:id/undo": imports,
  "POST /api/sites/:siteId/imports/:id/undo": imports,
  "POST /api/sites/:siteId/imports": imports,
  "PUT /api/sites/:siteId/imports/attachments/:id": imports,
  "POST /api/sites/:siteId/imports/attachments/:id/cancel": imports,
  "POST /api/sites/:siteId/imports/read": imports,
  "POST /api/sites/:siteId/imports/preview": imports,
  "POST /api/sites/:siteId/imports/proposals": imports,
  "POST /api/sites/:siteId/imports/ask": imports,
  "POST /api/sites/:siteId/imports/:id/summary": imports,
  "GET /api/sites/:siteId/report-overview-views": read,
  "PUT /api/sites/:siteId/report-overview-views/:id": read,
  "DELETE /api/sites/:siteId/report-overview-views/:id": read,
  "GET /api/sites/:siteId/home-pins": read,
  "PUT /api/sites/:siteId/home-pins/:id": read,
  "DELETE /api/sites/:siteId/home-pins/:id": read,
  "PATCH /api/sites/:siteId/home-pins/:id/filters": read,
  // Held to the person and the report's readers by `home-report-pins.ts`.
  "GET /api/sites/:siteId/home-report-pins": read,
  "PUT /api/sites/:siteId/home-report-pins/:id": read,
  "PATCH /api/sites/:siteId/home-report-pins/:id/filters": read,
  "GET /api/sites/:siteId/home-filters": read,
  "PATCH /api/sites/:siteId/home-filters": read,
  "GET /api/sites/:siteId/home-widgets": read,
  "PUT /api/sites/:siteId/home-widgets/:id": read,
  // A person's own layouts, held to them and the site by `home-layouts.ts`.
  "GET /api/sites/:siteId/home-layout-names": read,
  "PUT /api/sites/:siteId/home-layout-names/:id": read,
  "DELETE /api/sites/:siteId/home-layout-names/:id": read,
  "PUT /api/sites/:siteId/home-starting-layout": read,
  "PUT /api/sites/:siteId/home-starting-layout/phone": read,
  "GET /api/sites/:siteId/home-layouts/:surface": read,
  "PUT /api/sites/:siteId/home-layouts/:surface": read,
  "GET /api/sites/:siteId/home-layouts/:surface/draft": read,
  "PUT /api/sites/:siteId/home-layouts/:surface/draft": read,
  "DELETE /api/sites/:siteId/home-layouts/:surface/draft": read,
  "GET /api/sites/:siteId/performance": read,
  "GET /api/sites/:siteId/performance/:measure": read,
  "GET /api/sites/:siteId/monitor/shortages": kitParts,
  "GET /api/sites/:siteId/monitor/:widget": read,
  "GET /api/sites/:siteId/monitor/pins/:id": read,
  // Preview, start and choice reach only what is published to the person, held
  // to them and the site by `home-defaults.ts`.
  "GET /api/sites/:siteId/home-defaults": siteSettings,
  "GET /api/sites/:siteId/home-defaults/:id": read,
  "PUT /api/sites/:siteId/home-defaults/:id": siteSettings,
  "DELETE /api/sites/:siteId/home-defaults/:id": siteSettings,
  "GET /api/sites/:siteId/home-start": read,
  "PUT /api/sites/:siteId/home-start": read,
  "GET /api/sites/:siteId/reports": read,
  "GET /api/sites/:siteId/reports/:id": read,
  "GET /api/sites/:siteId/reports/:id/numbers": read,
  "PUT /api/sites/:siteId/reports/:id": read,
  "GET /api/sites/:siteId/reports/:id/views": read,
  "PUT /api/sites/:siteId/reports/:id/views/:viewId": read,
  "GET /api/sites/:siteId/reports/:id/grants": read,
  "PUT /api/sites/:siteId/reports/:id/grants/:personId": read,
  "DELETE /api/sites/:siteId/reports/:id/grants/:personId": read,
  "GET /api/sites/:siteId/reports/:id/sharing": read,
  "PUT /api/sites/:siteId/reports/:id/audiences": read,
  "PUT /api/sites/:siteId/reports/:id/blocks/:personId": read,
  "DELETE /api/sites/:siteId/reports/:id/blocks/:personId": read,
  "GET /api/sites/:siteId/reports/:id/versions": read,
  "GET /api/sites/:siteId/reports/:id/versions/:revision": read,
  "POST /api/sites/:siteId/reports/:id/versions/:revision/restore": read,
  "GET /api/sites/:siteId/reports/:id/dependents": read,
  "POST /api/sites/:siteId/reports/:id/trash": read,
  "GET /api/sites/:siteId/report-trash": read,
  "POST /api/sites/:siteId/report-trash/:id/restore": read,
  // Held to the report's owner by `report-schedules.ts`.
  "GET /api/sites/:siteId/reports/:id/schedules": read,
  "POST /api/sites/:siteId/reports/:id/schedules/preview": read,
  "PUT /api/sites/:siteId/reports/:id/schedules/:scheduleId": read,
  "POST /api/sites/:siteId/reports/:id/schedules/:scheduleId/pause": read,
  "POST /api/sites/:siteId/reports/:id/schedules/:scheduleId/resume": read,
  "GET /api/sites/:siteId/reports/:id/schedules/:scheduleId/deliveries": read,
  "POST /api/sites/:siteId/reports/:id/schedules/:scheduleId/deliveries/:deliveryId/retry":
    read,
  "GET /api/sites/:siteId/report-drafts": read,
  "PUT /api/sites/:siteId/report-drafts/:id": read,
  "DELETE /api/sites/:siteId/report-drafts/:id": read,
  "POST /api/sites/:siteId/report-drafts/:id/publish": read,
  // Asks the site's AI for a chart or formula and saves nothing.
  "POST /api/sites/:siteId/report-drafts/ask": read,
  "GET /api/sites/:siteId/report-templates": read,
  "PUT /api/sites/:siteId/report-templates/:id": read,
  // A person's own formulas, held to them by `report-formulas.ts`.
  "GET /api/sites/:siteId/report-formulas": read,
  "PUT /api/sites/:siteId/report-formulas/:id": read,
  // Reads records only; `report-relationships.ts` checks access again each time.
  "GET /api/sites/:siteId/report-combinations/fields": read,
  "POST /api/sites/:siteId/report-combinations": read,
  "POST /api/sites/:siteId/report-runs": read,
  "GET /api/sites/:siteId/report-runs/:id": read,
  "GET /api/sites/:siteId/report-runs/:id/opened": read,
  "GET /api/sites/:siteId/report-runs/:id/evidence": read,
  "POST /api/sites/:siteId/report-runs/:id/cancel": read,
  "GET /api/sites/:siteId/report-handovers": read,
  "GET /api/sites/:siteId/report-handovers/:id": read,
  "PUT /api/sites/:siteId/report-handovers/:id": read,
  "DELETE /api/sites/:siteId/report-handovers/:id": read,
  "POST /api/sites/:siteId/report-handovers/:id/summary": read,
  "GET /api/sites/:siteId/report-runs/:id/exports": read,
  "POST /api/sites/:siteId/report-runs/:id/exports": read,
  "GET /api/sites/:siteId/report-runs/:id/exports/:exportId": read,
  "POST /api/sites/:siteId/report-runs/:id/exports/:exportId/cancel": read,
  "GET /api/sites/:siteId/report-runs/:id/exports/:exportId/file": read,
  // How a person organizes the reports open to them, held to them and the
  // site by `report-library.ts`. Only a folder's owner changes or shares it,
  // and sharing it opens no report.
  "GET /api/sites/:siteId/report-library": read,
  "PATCH /api/sites/:siteId/report-library/:id": read,
  "PUT /api/sites/:siteId/report-folders/:id": read,
  "DELETE /api/sites/:siteId/report-folders/:id": read,
  "GET /api/sites/:siteId/report-folders/:id/people": read,
  "PUT /api/sites/:siteId/report-folders/:id/people/:personId": read,
  "DELETE /api/sites/:siteId/report-folders/:id/people/:personId": read,
  "GET /api/sites/:siteId/report-folders/:id/reports/:reportId/rights": read,
  // An Admin gives a report whose owner left a new one, and searches what
  // happened to reports and to who may open them (`report-ownership.ts`).
  "GET /api/sites/:siteId/report-transfers": people,
  "PUT /api/sites/:siteId/report-transfers/:id": people,
  "GET /api/sites/:siteId/report-activity": people,
  "GET /api/sites/:siteId/reports/:id/snapshots": read,
  "GET /api/sites/:siteId/report-snapshots/:id": read,
  "PUT /api/sites/:siteId/report-snapshots/:id": read,
  "GET /api/sites/:siteId/report-snapshots/:id/evidence": read,
  "GET /api/sites/:siteId/report-snapshots/:id/readers": read,
  "PUT /api/sites/:siteId/report-snapshots/:id/readers/:personId": read,
  "DELETE /api/sites/:siteId/report-snapshots/:id/readers/:personId": read,
  // A person's own dismissals, held to them by `chart-insights.ts`.
  "GET /api/sites/:siteId/report-runs/:id/explanation": read,
  "PUT /api/sites/:siteId/report-runs/:id/dismissal": read,
  "GET /api/sites/:siteId/pm-compliance/explanation": read,
  "PUT /api/sites/:siteId/pm-compliance/dismissal": read,
  "GET /api/sites/:siteId/pm-compliance": read,
  "GET /api/sites/:siteId/pm-coverage": read,
  "GET /api/sites/:siteId/repeat-breakdowns": read,
  "POST /api/sites/:siteId/pm-coverage/exceptions": pmCoverageExceptions,
  "PUT /api/sites/:siteId/pm-coverage/exceptions/:exceptionId":
    pmCoverageExceptions,
  "POST /api/sites/:siteId/pm-coverage/exceptions/:exceptionId/withdraw":
    pmCoverageExceptions,
  "GET /api/sites/:siteId/pm-compliance/cycles": read,
  "GET /api/sites/:siteId/pm-compliance/recovery": read,
  "POST /api/sites/:siteId/pm-compliance/recovery/review": {
    kind: "action",
    action: "planWorkOrders",
  },
  "POST /api/sites/:siteId/pm-compliance/recovery/confirm": {
    kind: "action",
    action: "planWorkOrders",
  },
  "PUT /api/sites/:siteId/pm-compliance-target": {
    kind: "action",
    action: "editSites",
  },
  "GET /health": health,
  "GET /api/health": health,
  "GET /api/docs": apiDocs,
  "GET /api/openapi.json": apiDocs,
  "GET /api/comments": { ...readAssigned, requestOwner: true },
  "POST /api/comments": {
    kind: "action",
    action: "commentOnRecords",
    guest: "assignedWorkOrder",
  },
  "POST /api/comments/:id/versions": {
    kind: "action",
    action: "commentOnRecords",
    guest: "assignedWorkOrder",
  },
  "POST /api/work-orders/:id/comments": comment,
  "PATCH /api/work-orders/:id/comments/:commentId": comment,
  "POST /api/work-orders/:id/comments/:commentId/withdraw": comment,
  "GET /api/setup": firstRun,
  "POST /api/setup": firstRun,
  "POST /api/setup/restore/prepare": firstRestore,
  "POST /api/setup/restore/start": firstRestore,
  "PUT /api/setup/restore/part": firstRestore,
  "GET /api/setup/restore/upload": firstRestore,
  "POST /api/setup/restore/stop": firstRestore,
  "POST /api/setup/restore/check": firstRestore,
  "POST /api/setup/restore/confirm": firstRestore,
  "GET /api/setup/restore/progress": firstRestore,
  "POST /api/setup/restore/finish": firstRestore,
  "POST /api/auth/sign-in": {
    kind: "public",
    why: "email and password are the credential",
  },
  "POST /api/auth/sign-out": {
    kind: "public",
    why: "ends only the session it is sent with",
  },
  "GET /api/session": { kind: "identity", why: "the person's own session" },
  "GET /api/session/status": {
    kind: "identity",
    why: "whether the person's own session is still open",
  },
  "GET /api/sites": {
    kind: "identity",
    why: "the sites the person belongs to (Foundation rule 7)",
  },
  "GET /api/full-exports": fullExport,
  "GET /api/full-exports/contents": fullExport,
  "POST /api/full-exports": fullExport,
  "GET /api/full-exports/:id/file": fullExport,
  "GET /api/full-exports/restored": fullExport,
  "POST /api/full-exports/restored/close": fullExport,
  "GET /api/sites/:siteId/off-since-restore": people,
  "POST /api/sites": { kind: "action", action: "editSites" },
  "PATCH /api/sites/:id": { kind: "action", action: "editSites" },
  "GET /api/people": people,
  "PUT /api/sites/:siteId/people/:id/email": people,
  "POST /api/sites/:siteId/people/invite": people,
  "POST /api/people": people,
  "GET /api/people/:id": people,
  "POST /api/people/:id/link": people,
  "POST /api/people/:id/end-access": people,
  "POST /api/people/:id/unlock": people,
  "POST /api/people/:id/restore": people,
  "PATCH /api/people/:id/roles": people,
  "POST /api/agents": agents,
  "GET /api/agents/:id": agents,
  "PATCH /api/agents/:id/roles": agents,
  "POST /api/agents/:id/keys": agents,
  "POST /api/agents/:id/keys/:keyId/revoke": agents,
  "PUT /api/agents/:id/grants": agents,
  "PUT /api/agents/:id/read-only": agents,
  "GET /api/sites/:siteId/outside-write-preview": agents,
  "POST /api/sites/:siteId/fixed-reading-approvals": agents,
  "DELETE /api/sites/:siteId/fixed-reading-approvals/:id": agents,
  "GET /api/mcp": agentKey,
  "POST /api/mcp": agentKey,
  "GET /api/sites/:siteId/guests": inviteGuest,
  "POST /api/sites/:siteId/guests": inviteGuest,
  "GET /api/guest/work-orders": {
    kind: "identity",
    why: "a guest's own assigned work orders at their one site (issue 176)",
  },
  "GET /api/links/:token": link,
  "POST /api/links/:token": link,
  "GET /api/sites/:siteId/locations": read,
  "GET /api/sites/:siteId/locations/:id": read,
  "POST /api/sites/:siteId/locations": masterData,
  "PATCH /api/locations/:id": masterData,
  "GET /api/sites/:siteId/asset-types": read,
  "POST /api/sites/:siteId/asset-types": {
    kind: "action",
    action: "editAssetTypes",
  },
  "GET /api/sites/:siteId/asset-types/:id": read,
  "PATCH /api/sites/:siteId/asset-types/:id": {
    kind: "action",
    action: "editAssetTypes",
  },
  "GET /api/sites/:siteId/assets": read,
  "POST /api/sites/:siteId/assets": masterData,
  "GET /api/assets/:id": read,
  "GET /api/assets/:id/photos": read,
  "GET /api/assets/:id/main-photo/:photoId": read,
  "PATCH /api/assets/:id": masterData,
  "POST /api/assets/:id/state": { kind: "action", action: "moveAsset" },
  "POST /api/assets/:id/move": { kind: "action", action: "moveAsset" },
  "POST /api/assets/:id/retire": { kind: "action", action: "retireAsset" },
  // Restoring is the Retire row's too: a Manager or Admin (Foundation rule 11).
  "POST /api/assets/:id/restore": { kind: "action", action: "retireAsset" },
  "POST /api/assets/:id/score": { kind: "action", action: "scoreCriticality" },
  // Reading a nameplate from a flag also needs handleEquipmentFlag (`flags.ts`).
  "GET /api/sites/:siteId/nameplate-reads/availability": masterData,
  "POST /api/sites/:siteId/nameplate-reads": masterData,
  "GET /api/sites/:siteId/assets/:id/meters": read,
  // A starting reading also needs recordMeterReading, and `flag_multiple` an
  // Admin (PM rule 10), here and on the change below.
  "POST /api/sites/:siteId/assets/:id/meters": masterData,
  "POST /api/sites/:siteId/assets/:id/meters/readings": readMeter,
  "GET /api/sites/:siteId/meters/:id": read,
  "PATCH /api/sites/:siteId/meters/:id": masterData,
  // A guest only on PM work assigned to them.
  "POST /api/sites/:siteId/meters/:id/readings": {
    ...readMeter,
    guest: "assignedWorkOrder",
  },
  "POST /api/sites/:siteId/meters/:id/decisions": {
    kind: "action",
    action: "manageMeterReadings",
  },
  "GET /api/assets/:id/activity": read,
  "GET /api/locations/:id/activity": read,
  // A record's Activity needs this row and access to the record; the whole
  // site trail (no record) needs exportAuditTrail too (Foundation rule 13).
  "GET /api/sites/:siteId/audit": { kind: "action", action: "seeAuditTrail" },
  "POST /api/sites/:siteId/audit/exports": exportAudit,
  "GET /api/sites/:siteId/audit/exports": exportAudit,
  "GET /api/sites/:siteId/audit/exports/:id": exportAudit,
  // Lookup answers only what the person may read at the label's site.
  "GET /api/labels/:token": read,
  "POST /api/sites/:siteId/labels": { kind: "action", action: "printQrLabels" },
  // Every reader gets the Needs review markers; the details follow
  // Foundation rule 14 inside, and choices go through sync push.
  "GET /api/sites/:siteId/conflicts": read,
  // Pauses or resumes the Undo time of the person's own current choice.
  "POST /api/conflicts/:id/undo-hold": {
    kind: "action",
    action: "settleOwnConflict",
  },
  // Flags show to their raiser and to anyone who may handle them (rule 9).
  "GET /api/sites/:siteId/flags": read,
  "POST /api/sites/:siteId/flags": flag,
  // Only the raiser edits or withdraws, inside the flag row.
  "POST /api/flags/:id/edit": flag,
  "POST /api/flags/:id/withdraw": flag,
  "POST /api/flags/:id/add": handleFlag,
  "POST /api/flags/:id/attach": handleFlag,
  "POST /api/flags/:id/dismiss": handleFlag,
  // Its taker, a handler, or a reader of the asset it was kept on.
  "GET /api/flag-photos/:id": read,
  "GET /api/assets/:id/flags": read,
  "GET /api/sites/:siteId/work-orders": read,
  // Only an agent's or integration's key (#1475); a person sends theirs to
  // `/api/requester/requests`.
  "POST /api/sites/:siteId/requests": {
    kind: "action",
    action: "sendAppRequest",
  },
  "POST /api/sites/:siteId/requests/:id/suggestion": {
    kind: "action",
    action: "triageRequests",
  },
  "POST /api/sites/:siteId/work-orders": {
    kind: "anyOf",
    actions: ["planWorkOrders", "startAndCompleteWork"],
    why: "a Planner raises any; someone on the work raises a follow-up from a checklist step (WO rule 22, issue 171, `workOrderCreateAction`)",
  },
  // Any reader asks; only a Planner at a site with week drafts on hears yes (#175).
  "GET /api/sites/:siteId/weeks/:weekStart/draft": read,
  "POST /api/sites/:siteId/weeks/:weekStart/draft": {
    kind: "action",
    action: "planWorkOrders",
  },
  "POST /api/sites/:siteId/weeks/:weekStart/draft/confirm": {
    kind: "action",
    action: "planWorkOrders",
  },
  "GET /api/sites/:siteId/weeks/:weekStart/recovery-plan": read,
  "POST /api/sites/:siteId/weeks/:weekStart/recovery-plan/confirm": {
    kind: "action",
    action: "planWorkOrders",
  },
  "GET /api/assets/:id/downtime": read,
  "POST /api/sites/:siteId/asset-downtime": {
    kind: "anyOf",
    actions: ["recordAssetDowntime", "recordStopWithoutWorkOrder"],
    why: "an assigned Technician records it on their work order, and a person given it at the site records it without one (WO rule 14, issue 1734)",
  },
  "POST /api/asset-downtime/:id/command": {
    kind: "anyOf",
    actions: [
      "recordAssetDowntime",
      "recordStopWithoutWorkOrder",
      "linkAssetDowntime",
      "correctAssetDowntime",
    ],
    why: "whoever may record a stop records its restart, those on the work, a Planner or a Supervisor link a work order, and a Supervisor corrects it or takes the link away with a reason (WO rule 14, issues 170 and 1734)",
  },
  "GET /api/work-orders/:id": readAssigned,
  "GET /api/work-orders/:id/similar-fixes": readAssigned,
  "GET /api/work-orders/:id/estimated-cost-suggestion": read,
  "GET /api/work-orders/:id/similar-fixes/summary": readAssigned,
  // Has the AI write the lines over that list (#1477). It saves nothing on a record.
  "POST /api/work-orders/:id/similar-fixes/summary": readAssigned,
  "GET /api/work-orders/:id/bin-count-assignment": {
    kind: "action",
    action: "assignGuestBinCount",
  },
  "POST /api/work-orders/:id/bin-count-assignment": {
    kind: "action",
    action: "assignGuestBinCount",
  },
  "GET /api/work-orders/:id/close-out-settings": readAssigned,
  "PATCH /api/work-orders/:id": {
    kind: "anyOf",
    actions: ["editWorkOrders", "planWorkOrders"],
    why: "its fields need editWorkOrders; its lead, others, crew, day and shift need planWorkOrders (issue 157)",
  },
  "POST /api/work-orders/:id/plan": {
    kind: "action",
    action: "planWorkOrders",
  },
  "POST /api/work-orders/:id/schedule": {
    kind: "action",
    action: "planWorkOrders",
  },
  "POST /api/work-orders/:id/start": workAssigned,
  "POST /api/work-orders/:id/complete": workAssigned,
  "POST /api/work-orders/:id/close": {
    kind: "action",
    action: "closeWorkOrders",
  },
  "POST /api/work-orders/:id/back": {
    kind: "action",
    action: "moveBackOrCancelWorkOrders",
  },
  "POST /api/work-orders/:id/cancel": {
    kind: "action",
    action: "moveBackOrCancelWorkOrders",
  },
  "POST /api/work-orders/:id/reopen": {
    kind: "action",
    action: "closeWorkOrders",
  },
  "POST /api/work-orders/:id/priority": {
    kind: "action",
    action: "overridePriority",
  },
  // An outside agent's proposals (#572): decided by a person whose role
  // could make the same change by hand.
  "GET /api/agent-proposals/mine": {
    kind: "identity",
    why: "an agent's own proposals",
  },
  "GET /api/sites/:siteId/agent-proposals": proposals,
  "GET /api/agent-proposals/:id": proposalRead,
  "GET /api/work-orders/:id/agent-proposals": readAssigned,
  // A record's waiting proposals to its readers (issue 575); never a Requester's own-requests view.
  "GET /api/assets/:id/agent-proposals": read,
  "GET /api/locations/:id/agent-proposals": read,
  "GET /api/requests/:id/agent-proposals": read,
  "POST /api/agent-proposals/:id/confirm": proposals,
  "POST /api/agent-proposals/:id/reject": proposals,
  "POST /api/agent-proposals/:id/undo": proposals,
  "POST /api/agent-proposals/:id/undo-hold": proposals,
  "POST /api/work-orders/:id/hold": holdMove,
  "POST /api/work-orders/:id/resume": holdMove,
  "POST /api/work-orders/:id/undo-hold": holdMove,
  "POST /api/work-orders/:id/time": workAssigned,
  // Close-out by hand (#162): typed and confirmed by those who start and
  // complete the work (WO rule 8 checked by `checkCloseOutEdit`); confirmed
  // in a technician's place by Q8's row.
  "PATCH /api/work-orders/:id/close-out": workAssigned,
  "POST /api/work-orders/:id/close-out/confirm": workAssigned,
  "POST /api/work-orders/:id/close-out/confirm-for": {
    kind: "action",
    action: "confirmCloseOutForTechnician",
  },
  // Hum's AI draft (#165, AI rule 2): the same rows as confirming it; the
  // technician or a Q8 stand-in dismisses it or asks Hum to try again.
  "POST /api/work-orders/:id/close-out/draft/confirm": workAssigned,
  "POST /api/work-orders/:id/close-out/draft/confirm-for": {
    kind: "action",
    action: "confirmCloseOutForTechnician",
  },
  "POST /api/work-orders/:id/close-out/draft/dismiss": draftDecider,
  "POST /api/work-orders/:id/close-out/draft/retry": draftDecider,
  // Checklists (#171; WO rule 22): a Planner builds the steps and the
  // site's templates; results and the sign-off are the Start/Complete row
  // with WO rule 8 (`applyChecklistResult`, `applyChecklistSignoff`).
  "GET /api/work-orders/:id/checklist": read,
  "POST /api/work-orders/:id/checklist/steps": buildChecklists,
  "PATCH /api/work-orders/:id/checklist/steps/:stepId": buildChecklists,
  "POST /api/work-orders/:id/checklist/steps/:stepId/remove": buildChecklists,
  "PUT /api/work-orders/:id/checklist/order": buildChecklists,
  "POST /api/work-orders/:id/checklist/template": buildChecklists,
  "POST /api/work-orders/:id/checklist/apply-template": buildChecklists,
  "GET /api/sites/:siteId/checklist-templates": read,
  "PATCH /api/checklist-templates/:id": buildChecklists,
  "POST /api/work-orders/:id/checkpoints/results": {
    kind: "action",
    action: "startAndCompleteWork",
  },
  "POST /api/work-orders/:id/checklist/results": {
    kind: "action",
    action: "startAndCompleteWork",
  },
  "POST /api/work-orders/:id/checklist/sign-off": {
    kind: "action",
    action: "startAndCompleteWork",
  },
  // An answer to a finding (#1701): judged on the inspection by
  // `applyFindingResponse`, like the follow-up a step may raise.
  "POST /api/work-orders/:id/checklist/findings/:resultId/responses": {
    kind: "anyOf",
    actions: ["planWorkOrders", "startAndCompleteWork"],
    why: "a Planner, or someone who may record on the inspection, answers its findings (WO rule 22)",
  },
  // Another reading for an abnormal one, or the waiver of that (#1703): judged
  // on the inspection by `applyFindingRecheck`.
  "POST /api/work-orders/:id/checklist/findings/:resultId/rechecks": {
    kind: "anyOf",
    actions: ["startAndCompleteWork", "closeWorkOrders"],
    why: "someone who may record on the inspection reads it again; waiving that takes the right to Close (WO rule 12)",
  },
  "GET /api/sites/:siteId/close-out-settings": read,
  "PUT /api/sites/:siteId/close-out-settings": {
    kind: "action",
    action: "editSites",
  },
  "GET /api/sites/:siteId/part-suggestions": read,
  "GET /api/sites/:siteId/hold-reasons": read,
  "PUT /api/sites/:siteId/hold-reasons": {
    kind: "action",
    action: "editSites",
  },
  // Labour cost (#416). Rates and money follow rule 7 (`labourAccess`).
  "GET /api/sites/:siteId/time-categories": read,
  "GET /api/sites/:siteId/labour": {
    kind: "anyOf",
    actions: ["seeLabourCost", "setLabourRates"],
    why: "a Manager or Admin reads the site's rates; an Admin also sets them (Labour and other cost rules 1 and 7)",
  },
  "PUT /api/sites/:siteId/labour": { kind: "action", action: "setLabourRates" },
  "POST /api/sites/:siteId/labour-rates": {
    kind: "action",
    action: "setLabourRates",
  },
  // Hours for every reader; money only by rule 7; a guest sees their own time.
  "GET /api/work-orders/:id/labour": readAssigned,
  "GET /api/work-orders/:id/cost": readAssigned,
  "GET /api/sites/:siteId/time-sheet": {
    kind: "action",
    action: "seeLabourCost",
  },
  "GET /api/sites/:siteId/time-sheet/people": {
    kind: "action",
    action: "seeLabourCost",
  },
  "POST /api/sites/:siteId/time-sheet/exports": {
    kind: "action",
    action: "seeLabourCost",
  },
  "GET /api/sites/:siteId/time-sheet/exports": {
    kind: "action",
    action: "seeLabourCost",
  },
  "GET /api/sites/:siteId/time-sheet/exports/:pressId": {
    kind: "action",
    action: "seeLabourCost",
  },
  "POST /api/work-order-time/:id/category": {
    kind: "action",
    action: "correctTimeCategory",
  },
  // Other cost (#416, rule 5): everyone who reads the site sees it.
  "GET /api/sites/:siteId/other-cost-categories": read,
  "PUT /api/sites/:siteId/other-cost-categories": {
    kind: "action",
    action: "editSites",
  },
  "GET /api/work-orders/:id/other-costs": read,
  "POST /api/work-orders/:id/other-costs": {
    kind: "action",
    action: "addOtherCost",
  },
  "POST /api/other-costs/:id/correct": {
    kind: "action",
    action: "correctOtherCost",
  },
  // Rule 6: by kind, labour's money only by rule 7.
  "GET /api/assets/:id/cost": read,
  "GET /api/assets/:id/cost/lines": read,
  "GET /api/locations/:id/cost": read,
  "GET /api/sites/:siteId/part-kitting": read,
  "PUT /api/sites/:siteId/part-kitting": siteSettings,
  "GET /api/sites/:siteId/pick-list": read,
  "GET /api/work-orders/:id/part-reservations": read,
  "POST /api/work-orders/:id/part-reservations": reservationCommand,
  "POST /api/work-orders/:id/part-reservations/preview": reservationCommand,
  // Settling one's own change moves nothing (#1766).
  "POST /api/work-orders/:id/part-reservations/resolve": read,
  "GET /api/work-orders/:id/part-shortage-fills": read,
  "POST /api/work-orders/:id/part-shortage-fills": {
    kind: "action",
    action: "movePartReservations",
  },
  "POST /api/work-orders/:id/part-shortage-fills/preview": {
    kind: "action",
    action: "movePartReservations",
  },
  "POST /api/work-orders/:id/part-shortage-fills/resolve": read,
  "GET /api/work-orders/:id/part-kit": read,
  "POST /api/work-orders/:id/part-kit/picks": kitParts,
  "POST /api/work-orders/:id/part-kit/ready": kitParts,
  "PUT /api/work-orders/:id/readiness/:check": {
    kind: "action",
    action: "chooseReadinessChecks",
  },
  "POST /api/work-orders/:id/readiness/:check/mark": {
    kind: "anyOf",
    actions: MARK_READINESS_ACTIONS,
    why: "issue 159: the check's own row decides (Parts kitted, Machine available or Tools or contractor booked, Permit or lockout)",
  },
  "GET /api/sites/:siteId/priority-setting": {
    kind: "action",
    action: "editSites",
  },
  "PUT /api/sites/:siteId/priority-setting": {
    kind: "action",
    action: "editSites",
  },
  "GET /api/sites/:siteId/schedule-setup": read,
  "GET /api/sites/:siteId/weeks/:weekStart": read,
  "GET /api/sites/:siteId/weeks/:weekStart/pms": read,
  "GET /api/sites/:siteId/weeks/:weekStart/conflicts": read,
  "GET /api/sites/:siteId/weeks/:weekStart/ready-alternatives": {
    kind: "action",
    action: "planWorkOrders",
  },
  "POST /api/sites/:siteId/weeks/:weekStart/lock": {
    kind: "action",
    action: "lockWeek",
  },
  "POST /api/sites/:siteId/weeks/:weekStart/unlock": {
    kind: "action",
    action: "lockWeek",
  },
  "POST /api/sites/:siteId/shifts": {
    kind: "action",
    action: "editCrewsAndShifts",
  },
  "PATCH /api/sites/:siteId/shifts/:id": {
    kind: "action",
    action: "editCrewsAndShifts",
  },
  "POST /api/sites/:siteId/crews": {
    kind: "action",
    action: "editCrewsAndShifts",
  },
  "PATCH /api/sites/:siteId/crews/:id": {
    kind: "action",
    action: "editCrewsAndShifts",
  },
  "GET /api/assets/:id/work-orders": read,
  "GET /api/sites/:siteId/ai": { kind: "action", action: "editSites" },
  "GET /api/sites/:siteId/ai-acceptance": {
    kind: "roles",
    roles: ["Manager", "Admin"],
    why: "AI rule 6: managers see how often AI drafts are accepted unchanged",
  },
  "GET /api/sites/:siteId/mail-service": siteSettings,
  "GET /api/sites/:siteId/mail-service/waiting": siteSettings,
  "PUT /api/sites/:siteId/mail-service": siteSettings,
  "POST /api/sites/:siteId/mail-service/test": siteSettings,
  "DELETE /api/sites/:siteId/mail-service": siteSettings,
  // The reads too: a webhook's address can hold a token.
  "GET /api/sites/:siteId/webhooks/deliveries": webhooks,
  "GET /api/sites/:siteId/webhooks/deliveries/:deliveryId": webhooks,
  "POST /api/sites/:siteId/webhooks/deliveries/resend": webhooks,
  "POST /api/sites/:siteId/webhooks/:id/test": webhooks,
  "POST /api/sites/:siteId/webhooks/:id/pause": webhooks,
  "POST /api/sites/:siteId/webhooks/:id/resume": webhooks,
  "GET /api/sites/:siteId/webhooks": webhooks,
  "POST /api/sites/:siteId/webhooks": webhooks,
  "GET /api/sites/:siteId/webhooks/accounts": webhooks,
  "GET /api/sites/:siteId/webhooks/private-addresses": webhooks,
  "PUT /api/sites/:siteId/webhooks/private-addresses": webhooks,
  "GET /api/sites/:siteId/webhooks/:id": webhooks,
  "PUT /api/sites/:siteId/webhooks/:id": webhooks,
  "POST /api/sites/:siteId/webhooks/:id/new-secret": webhooks,
  "POST /api/sites/:siteId/webhooks/:id/switch-on": webhooks,
  "DELETE /api/sites/:siteId/webhooks/:id": webhooks,
  "GET /api/sites/:siteId/machine-feeds": machineFeeds,
  "POST /api/sites/:siteId/machine-feeds": machineFeeds,
  "GET /api/sites/:siteId/machine-feeds/senders": machineFeeds,
  "GET /api/sites/:siteId/machine-feeds/:id": machineFeeds,
  "PUT /api/sites/:siteId/machine-feeds/:id": machineFeeds,
  "DELETE /api/sites/:siteId/machine-feeds/:id": machineFeeds,
  "POST /api/sites/:siteId/machine-feeds/:id/signals": machineFeeds,
  "PUT /api/sites/:siteId/machine-feeds/:id/signals/:signalId": machineFeeds,
  "DELETE /api/sites/:siteId/machine-feeds/:id/signals/:signalId": machineFeeds,
  "POST /api/sites/:siteId/machine-feeds/:id/turn-on": machineFeeds,
  "POST /api/sites/:siteId/machine-feeds/:id/turn-off": machineFeeds,
  "PUT /api/sites/:siteId/machine-feeds/:id/heartbeat": machineFeeds,
  "GET /api/sites/:siteId/machine-feeds/:id/coverage": machineFeeds,
  "GET /api/sites/:siteId/machine-feeds/:id/events": machineFeeds,
  "GET /api/sites/:siteId/machine-feeds/:id/events/:eventId": machineFeeds,
  "GET /api/sites/:siteId/machine-feeds/:id/tests": machineFeeds,
  "POST /api/sites/:siteId/machine-feeds/:id/tests": machineFeeds,
  // A gateway's key alone sends here, and only to its own feed (`machine-ingest.ts`).
  "POST /api/sites/:siteId/machine-events/:feedId": read,
  "POST /api/sites/:siteId/machine-events/:feedId/test": read,
  "POST /api/sites/:siteId/machine-events/:feedId/heartbeat": read,
  "GET /api/sites/:siteId/assets/:id/machine-signals": read,
  "GET /api/notifications": ownInbox,
  "GET /api/notifications/waiting": ownWaiting,
  "GET /api/notifications/:id": ownInbox,
  "GET /api/notifications/:id/work-orders": ownInbox,
  "POST /api/notifications/read": ownInbox,
  "GET /api/first-week": ownFirstWeek,
  "PUT /api/first-week/steps/:step": ownFirstWeek,
  "PUT /api/first-week/visibility": ownFirstWeek,
  "PUT /api/first-week/completion-seen": ownFirstWeek,
  "POST /api/first-week/report-opened": ownFirstWeek,
  "POST /api/first-week/suggestion": ownFirstWeek,
  "GET /api/notification-settings": ownNotificationSettings,
  "PUT /api/notification-settings": ownNotificationSettings,
  "GET /api/sites/:siteId/notification-defaults": read,
  "PUT /api/sites/:siteId/notification-defaults": notificationDefaults,
  "GET /api/sites/:siteId/delivery-log": notificationDefaults,
  "GET /api/sites/:siteId/delivery-log/recipients": notificationDefaults,
  "POST /api/push/device": ownPhone,
  "DELETE /api/push/device": ownPhone,
  "GET /api/push/wakes/:wakeId": {
    kind: "identity",
    why: "the phone session the wake was sent to, about a record its person may still read (Notifications rules 7 and 8)",
  },
  // The whole install's push: the row held at company level (`push.ts`).
  "GET /api/push/mode": notificationDefaults,
  "PUT /api/push/mode": notificationDefaults,
  "GET /api/push/log": notificationDefaults,
  "PATCH /api/sites/:siteId/ai/features": {
    kind: "action",
    action: "editSites",
  },
  "POST /api/sites/:siteId/ai/provider": {
    kind: "action",
    action: "editSites",
  },
  "GET /api/media/:id/parts": { ...readAssigned, requestOwner: true },
  "PUT /api/media/:id/parts/:index": {
    kind: "anyOf",
    actions: ATTACH_MEDIA_ACTIONS,
    guest: "assignedWorkOrder",
    requestOwner: true,
    why: "only the author of a file on permitted work or their own request (issues 160, 176, 304)",
  },
  "GET /api/media/:id/content": { ...readAssigned, requestOwner: true },
  "GET /api/media/:id/peaks": { ...readAssigned, requestOwner: true },
  "POST /api/media/:id/missing": {
    kind: "roles",
    roles: MARK_MEDIA_MISSING_ROLES,
    why: "WO rule 20: a Supervisor, Manager or Admin at the site marks a file Missing",
  },
  "POST /api/media/:id/delete": {
    kind: "roles",
    roles: DELETE_RECORDING_ROLES,
    why: "AI rule 9: an Admin at the site deletes a recording",
  },
  "GET /api/assets/:id/documents": read,
  "GET /api/locations/:id/documents": read,
  "GET /api/asset-types/:id/documents": read,
  "GET /api/pms/:id/documents": read,
  "GET /api/parts/:id/documents": read,
  "POST /api/documents": editDocuments,
  "GET /api/documents/:id": read,
  "POST /api/documents/:id/versions": editDocuments,
  "POST /api/documents/:id/archive": editDocuments,
  "POST /api/documents/:id/notes": {
    kind: "action",
    action: "markDocumentNeedsUpdate",
  },
  "GET /api/document-versions/:id/parts": read,
  "PUT /api/document-versions/:id/parts/:index": editDocuments,
  "GET /api/document-versions/:id/content": read,
  "GET /api/work-orders/:id/documents": read,
  "POST /api/document-versions/:id/approve": {
    kind: "action",
    action: "approveSafetyProcedure",
  },
  "POST /api/work-orders/:id/documents/:documentId/use": {
    kind: "action",
    action: "planWorkOrders",
  },
  "PUT /api/documents/:id/keep-on-phones": {
    kind: "action",
    action: "planWorkOrders",
  },
  "GET /api/phone-documents": {
    kind: "identity",
    why: "the signed-in person's own assigned work, at sites they read (Doc rule 7)",
  },
  "GET /api/public/labels/:token": requestLabel,
  "GET /api/public/labels/:token/photo": requestLabel,
  "POST /api/public/requests": requestLabel,
  "GET /api/public/requests/:token": requestLink,
  "POST /api/public/requests/:token/stop-emails": requestLink,
  "GET /api/public/requests/:token/photos/:id/parts": requestLink,
  "PUT /api/public/requests/:token/photos/:id/parts/:index": requestLink,
  "GET /api/public/requests/:token/photos/:id/content": requestLink,
  "GET /api/sites/:siteId/requests": { ...read, requestOwner: true },
  "GET /api/sites/:siteId/requests/:id": { ...read, requestOwner: true },
  "GET /api/sites/:siteId/my-requests": ownRequests,
  "GET /api/sites/:siteId/my-requests/labels": ownRequests,
  // The spec has no row; DESIGN.md shows a requester's email to an Admin only.
  "GET /api/sites/:siteId/requests/:id/email": siteSettings,
  "GET /api/sites/:siteId/request-codes": siteSettings,
  "PUT /api/assets/:id/requests-paused": siteSettings,
  "PUT /api/locations/:id/requests-paused": siteSettings,
  "POST /api/requests/:id/decision": {
    kind: "action",
    action: "triageRequests",
  },
  "GET /api/public/requests/:token/refusals": {
    kind: "identity",
    why: "the signed-in sender's own refused changes on their own request (issue 304); the link alone shows none",
  },
  "GET /api/requester/labels/:token": {
    kind: "identity",
    why: "a person with a staff role at the label's site, or a current Requester at its sign-in site, sees its form (issue 905); an open public label can redirect an outsider without site or record data",
  },
  // A read sent as POST, for the draft's words (#1693). The service narrows it
  // to staff who read the label's site, and answers anyone else as it would
  // for a label Hum doesn't know.
  "POST /api/requester/labels/:token/matches": {
    kind: "action",
    action: "sendAppRequest",
  },
  // Staff at any site, a Requester only where the site requires sign-in
  // (Roles rule 7, #905): `appRequestSender` reads the row with the setting.
  "POST /api/requester/requests": {
    kind: "action",
    action: "sendAppRequest",
  },
  "POST /api/sync/pull": {
    kind: "identity",
    why: "only records the signed-in person may read, their assigned guest work or their own requests",
  },
  "POST /api/sync/push": { kind: "sync" },
  "POST /api/sync/ended-guest": {
    kind: "endedGuest",
    why: "the session Hum ended with the guest's access; each change must be the guest grant's work on a work order still assigned to them, and goes only to the review queue",
  },
  "GET /api/sites/:siteId/storerooms": read,
  "POST /api/sites/:siteId/storerooms": { kind: "action", action: "editParts" },
  "POST /api/sites/:siteId/storerooms/:storeroomId/bins": {
    kind: "action",
    action: "editParts",
  },
  "PATCH /api/sites/:siteId/storeroom-bins/:binId/count-priority": {
    kind: "action",
    action: "editParts",
  },
  "PATCH /api/sites/:siteId/count-approval-threshold": siteSettings,
  "POST /api/sites/:siteId/part-bins/:binId/counts": {
    kind: "action",
    action: "recordBinCount",
    guest: "assignedBinCount",
  },
  "GET /api/sites/:siteId/parts": read,
  "POST /api/sites/:siteId/parts": {
    kind: "anyOf",
    actions: ["editParts", "editSharedParts"],
    why: "local parts need editParts; shared organisation parts need company-level editSharedParts (Sites 10)",
  },
  "GET /api/sites/:siteId/part-bins/:binId/available-serials": {
    kind: "action",
    action: "issueParts",
  },
  "GET /api/sites/:siteId/work-orders/:orderId/serial-repair": read,
  "GET /api/sites/:siteId/parts/:partId/serial-spares": read,
  "GET /api/sites/:siteId/serial-spare-cycles/:cycleId": read,
  "POST /api/sites/:siteId/serial-spare-cycles/:cycleId/removal": {
    kind: "action",
    action: "inspectSerialSpare",
  },
  "POST /api/sites/:siteId/serial-spare-cycles/:cycleId/repair-cost": {
    kind: "action",
    action: "addOtherCost",
  },
  "POST /api/sites/:siteId/serial-spare-cycles/:cycleId/actions": {
    kind: "anyOf",
    actions: ["inspectSerialSpare", "releaseSerialSpare"],
    why: "inspection and stock release require separate actions (Parts rule 14)",
  },
  "GET /api/sites/:siteId/part-issues": read,
  "GET /api/sites/:siteId/part-issues/:issueId": read,
  "GET /api/sites/:siteId/part-costs": read,
  "POST /api/sites/:siteId/part-issues": {
    kind: "action",
    action: "issueParts",
  },
  "POST /api/sites/:siteId/part-issues/:issueId/returns": {
    kind: "action",
    action: "returnParts",
  },
  "GET /api/sites/:siteId/parts/:id": read,
  "GET /api/sites/:siteId/stock-alerts/:alertId": {
    kind: "action",
    action: "preparePurchases",
  },
  "GET /api/sites/:siteId/parts/:partId/usage": read,
  "GET /api/sites/:siteId/parts/:partId/stock-target-suggestion": {
    kind: "roles",
    roles: ["Manager"],
    why: "Managers review the part usage evidence for proposed levels (Parts rule 6)",
  },
  "PUT /api/sites/:siteId/parts/:id/storerooms/:storeroomId/stock-targets": {
    kind: "action",
    action: "editParts",
  },
  "PATCH /api/sites/:siteId/parts/:id": {
    kind: "anyOf",
    actions: ["editParts", "editSharedParts"],
    why: "local parts need editParts; shared organisation parts need company-level editSharedParts (Sites 10)",
  },
  "POST /api/sites/:siteId/parts/:id/bins": {
    kind: "action",
    action: "editParts",
  },
  "GET /api/sites/:siteId/assets/:assetId/parts": read,
  "POST /api/sites/:siteId/assets/:assetId/parts": {
    kind: "action",
    action: "editSparePartsList",
  },
  "DELETE /api/sites/:siteId/assets/:assetId/parts/:partId": {
    kind: "action",
    action: "editSparePartsList",
  },
  "GET /api/sites/:siteId/asset-types/:assetTypeId/parts": read,
  "POST /api/sites/:siteId/asset-types/:assetTypeId/parts": {
    kind: "action",
    action: "editAssetTypes",
  },
  "DELETE /api/sites/:siteId/asset-types/:assetTypeId/parts/:partId": {
    kind: "action",
    action: "editAssetTypes",
  },
  "GET /api/sites/:siteId/purchase-approval-settings": purchase("configure"),
  "PUT /api/sites/:siteId/purchase-approval-settings": purchase("configure"),
  "GET /api/sites/:siteId/purchase-requests": purchase("read"),
  "POST /api/sites/:siteId/purchase-requests": purchase("submit"),
  "POST /api/sites/:siteId/purchase-requests/preview": purchase("read"),
  "POST /api/sites/:siteId/purchase-requests/direct-preview":
    purchase("submit"),
  "GET /api/sites/:siteId/purchase-requests/:requestId": purchase("read"),
  "GET /api/sites/:siteId/purchase-suggestions/:suggestionId":
    purchase("submit"),
  "GET /api/sites/:siteId/purchase-orders/receivable": purchase("receive"),
  "GET /api/sites/:siteId/purchase-orders/:orderId": purchase("read"),
  "PUT /api/sites/:siteId/purchase-orders/:orderId/service-date": purchase(
    "record_service_date",
  ),
  "PUT /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/service-date":
    purchase("record_service_date"),
  "POST /api/sites/:siteId/purchase-orders/:orderId/receipts":
    purchase("receive"),
  "POST /api/sites/:siteId/purchase-orders/:orderId/balance-closure":
    purchase("resolve_delivery"),
  "POST /api/sites/:siteId/purchase-orders/:orderId/receipts/:receiptId/supplier-return":
    purchase("resolve_delivery"),
  "GET /api/sites/:siteId/purchase-orders/:orderId/receipts/:receiptId/held-amendment":
    purchase("resolve_delivery"),
  "POST /api/sites/:siteId/purchase-orders/:orderId/receipts/:receiptId/held-amendment":
    heldAmendment,
  "GET /api/sites/:siteId/purchase-allocated-orders/:requestId":
    purchase("read"),
  "POST /api/sites/:siteId/purchase-allocated-orders": purchase("create_order"),
  "POST /api/sites/:siteId/purchase-allocated-orders/preview":
    purchase("create_order"),
  "PATCH /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId":
    purchase("edit_order"),
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/preview":
    purchase("edit_order"),
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/receipts":
    purchase("receive"),
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/balance-closure":
    purchase("resolve_delivery"),
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/receipts/:receiptId/supplier-return":
    purchase("resolve_delivery"),
  "GET /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/receipts/:receiptId/held-amendment":
    purchase("resolve_delivery"),
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/receipts/:receiptId/held-amendment":
    heldAmendment,
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/receipts":
    purchase("receive"),
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/dispatch-fixture":
    purchase("dispatch_fixture"),
  "POST /api/sites/:siteId/purchase-allocated-orders/:requestId/decision":
    purchase("decide_order"),
  "POST /api/sites/:siteId/purchase-requests/:requestId/decision":
    purchase("decide_request"),
  "POST /api/sites/:siteId/purchase-requests/:requestId/order":
    purchase("create_order"),
  "PATCH /api/sites/:siteId/purchase-requests/:requestId/order":
    purchase("edit_order"),
  "POST /api/sites/:siteId/purchase-requests/:requestId/order/decision":
    purchase("decide_order"),
  "POST /api/sites/:siteId/purchase-requests/:requestId/order/dispatch-fixture":
    purchase("dispatch_fixture"),
  "GET /api/sites/:siteId/vendors": read,
  "POST /api/sites/:siteId/vendors": {
    kind: "anyOf",
    actions: ["editVendors", "editSharedVendors"],
    why: "local vendors need editVendors; shared organisation vendors need company-level editSharedVendors (Sites 10)",
  },
  "GET /api/sites/:siteId/vendors/:id": read,
  "PATCH /api/sites/:siteId/vendors/:id": {
    kind: "anyOf",
    actions: ["editVendors", "editSharedVendors"],
    why: "local vendors need editVendors; shared organisation vendors need company-level editSharedVendors (Sites 10)",
  },
  "GET /api/sites/:siteId/parts/:id/vendors": read,
  "POST /api/sites/:siteId/parts/:id/vendors": {
    kind: "action",
    action: "editVendors",
  },
  "PATCH /api/sites/:siteId/parts/:id/vendors/:linkId": {
    kind: "action",
    action: "editVendors",
  },
  "DELETE /api/sites/:siteId/parts/:id/vendors/:linkId": {
    kind: "action",
    action: "editVendors",
  },
  "GET /api/sites/:siteId/part-transfers": read,
  "GET /api/sites/:siteId/part-transfers/:id": read,
  "POST /api/sites/:siteId/part-transfers": {
    kind: "action",
    action: "dispatchPartTransfers",
  },
  "POST /api/sites/:siteId/part-transfers/:id/rate": {
    kind: "action",
    action: "recordPartTransferRate",
  },
  "POST /api/sites/:siteId/part-transfers/:id/receive": {
    kind: "action",
    action: "receivePartTransfers",
  },
  "GET /api/sites/:siteId/parts/opening-balances": read,
  "POST /api/sites/:siteId/parts/opening-balances": {
    kind: "action",
    action: "bookOpeningBalances",
  },
} as const satisfies Record<string, RouteRule>;
