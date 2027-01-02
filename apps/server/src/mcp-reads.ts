import { reportCalendarUnits } from "@hum/session/report-period";
import { workBucketSizes } from "@hum/session/work-movement";
import { keyWorkOrderStatuses } from "./key-status.ts";
import type { ROUTE_RULES } from "./permissions.ts";

type GetPath<T> = T extends `GET ${infer P}` ? P : never;
type ReadPath = GetPath<keyof typeof ROUTE_RULES>;

export interface ReadTool {
  name: string;
  path: ReadPath;
  /** Argument name for a path's unqualified :id. */
  id?: string;
  query?: string[];
  required?: string[];
  /** The only values an argument takes, by its name. */
  values?: Record<string, readonly string[]>;
  description?: string;
}

const site = "/api/sites/:siteId";
const period = ["from", "to"];
const workDates = ["days", "unit", "from", "to"];
const workFilters = ["asset", "location", "priority", "assignee"];
/** One size, or two in the order they come back. */
export const workSeriesChoices = workBucketSizes.flatMap((size) => [
  size,
  ...workBucketSizes.flatMap((next) =>
    next === size ? [] : `${size},${next}`,
  ),
]);
export const workQuietDays = ["1", "2", "3", "4", "5", "6", "7"];
const compliance = ["days", "from", "to", "crew", "location", "asset", "plan"];

// i18n-ignore: MCP protocol names, route patterns and tool descriptions
export const MCP_READS: readonly ReadTool[] = [
  { name: "get_label", path: "/api/labels/:token" },
  {
    name: "list_sites",
    path: "/api/sites",
    description: "The sites this agent can read, with their ids.",
  },
  {
    name: "list_work_orders",
    path: `${site}/work-orders`,
    query: ["status", "break_in"],
    values: { status: keyWorkOrderStatuses },
    description:
      "A site's work orders, or only those in one status. Also returns the site's shifts, crews, people and sub-types, for planning proposals.",
  },
  {
    name: "get_work_order",
    path: "/api/work-orders/:id",
    id: "work_order_id",
    description: "One work order in full.",
  },
  {
    name: "get_similar_fixes",
    path: "/api/work-orders/:id/similar-fixes",
    id: "work_order_id",
    description:
      "Up to three finished work orders most like this one, with what was done, the parts and the time.",
  },
  {
    name: "get_similar_fixes_summary",
    path: "/api/work-orders/:id/similar-fixes/summary",
    id: "work_order_id",
    query: ["sources"],
    values: { sources: ["1"] },
    description:
      "What a work order's similar fixes have in common, in lines already written from the AI's picks, with the fixes they sum up. Empty when none are written, and ai_on says whether this AI feature is on at the site; reading never asks the AI. With sources 1, a separate answer that names the work orders and any manual page behind each line.",
  },
  {
    name: "get_work_order_labour",
    path: "/api/work-orders/:id/labour",
    id: "work_order_id",
    description:
      "Time logged on a work order. Labour cost shows only where this agent's role may see money at the site.",
  },
  {
    name: "list_assets",
    path: `${site}/assets`,
    description: "A site's assets.",
  },
  {
    name: "get_asset",
    path: "/api/assets/:id",
    id: "asset_id",
    description: "One asset in full.",
  },
  {
    name: "list_locations",
    path: `${site}/locations`,
    description: "A site's locations.",
  },
  { name: "get_location", path: `${site}/locations/:id`, id: "location_id" },
  {
    name: "list_requests",
    path: `${site}/requests`,
    description: "A site's maintenance requests.",
  },
  { name: "get_request", path: `${site}/requests/:id`, id: "request_id" },
  {
    name: "list_my_proposals",
    path: "/api/agent-proposals/mine",
    query: ["before"],
    description:
      "This agent's own proposals, newest first, each with its outcome once a person decides.",
  },
  {
    name: "list_asset_types",
    path: `${site}/asset-types`,
    query: ["archived"],
  },
  {
    name: "get_asset_type",
    path: `${site}/asset-types/:id`,
    id: "asset_type_id",
  },
  { name: "list_meters", path: `${site}/assets/:id/meters`, id: "asset_id" },
  {
    name: "get_meter",
    path: `${site}/meters/:id`,
    id: "meter_id",
    description: "Meter details and its readings.",
  },
  { name: "list_pms", path: `${site}/pms` },
  { name: "get_pm", path: `${site}/pms/:id`, id: "pm_id" },
  { name: "list_pm_versions", path: `${site}/pms/:id/versions`, id: "pm_id" },
  {
    name: "get_pm_version",
    path: `${site}/pms/:id/versions/:number`,
    id: "pm_id",
  },
  {
    name: "get_pm_interval_proposal",
    path: `${site}/pms/:id/interval-proposal`,
    id: "pm_id",
  },
  { name: "list_pm_drafts", path: `${site}/pm-drafts` },
  { name: "get_pm_draft", path: `${site}/pm-drafts/:id`, id: "draft_id" },
  { name: "list_routes", path: `${site}/routes` },
  { name: "get_route", path: `${site}/routes/:id`, id: "route_id" },
  { name: "get_pm_tolerance", path: `${site}/pm-tolerance` },
  { name: "get_backlog", path: `${site}/backlog`, query: ["at"] },
  {
    name: "get_backlog_change",
    path: `${site}/backlog/change`,
    required: period,
  },
  {
    name: "get_work_movement",
    path: `${site}/work-movement`,
    query: [...workDates, "compare", ...workFilters, "series", "quiet_days"],
    values: {
      unit: reportCalendarUnits,
      compare: ["previous", "none"],
      series: workSeriesChoices,
      quiet_days: workQuietDays,
    },
    description:
      "How a site's unfinished work changed over chosen dates, by default the last 30 days: opening plus new and returned, minus finished and cancelled, is closing. Also what is unfinished now. With series, the same dates by day, week or month too, in one or two sizes and always whole; with quiet_days, up to 7 days either side, in no total.",
  },
  {
    name: "list_work_movement_jobs",
    path: `${site}/work-movement/jobs`,
    query: [...workDates, ...workFilters],
    values: { unit: reportCalendarUnits },
    description:
      "The work orders behind get_work_movement's figures for the same dates and filters, each once, with every move that counted. Every page has the whole list's figures and total. If the list changes between pages, the next one is refused with records_changed: start again without a cursor.",
  },
  {
    name: "list_work_movement_moves",
    path: `${site}/work-movement/moves`,
    query: [...workDates, ...workFilters, "kind", "as_of", "version"],
    values: { unit: reportCalendarUnits },
    description:
      "The moves behind get_work_movement's figures for the dates, or for one day, week or month of its series, newest first. kind keeps new, returned, finished or cancelled, or several with commas. Every page has the totals of every kind. To open what a series counted, send its as_of, and the version of the bucket or of the whole series: figures_changed means read the series again. records_changed means start again without a cursor.",
  },
  { name: "get_backlog_limits", path: `${site}/backlog-limits` },
  { name: "get_metric_targets", path: `${site}/metric-targets` },
  {
    name: "list_approval_rules",
    path: `${site}/approval-rules`,
    description:
      "A site's approval rules, in order: the first one switched on that matches a work order says who decides. on is the site's own switch.",
  },
  {
    name: "list_automation_rules",
    path: `${site}/automation-rules`,
    description:
      "A site's automation rules, in the order they run, for an agent whose role there may build them: Planner, Manager or Admin. A person makes every change to them.",
  },
  {
    name: "list_automation_rule_runs",
    path: `${site}/automation-rules/:ruleId/runs`,
    description:
      "What one automation rule did, newest first: each record, the time and what was done, in words. Leaves out records this agent can't open.",
  },
  {
    name: "get_cost_report",
    path: `${site}/cost-report`,
    query: [...workDates, "compare"],
    values: { unit: reportCalendarUnits, compare: ["previous", "none"] },
    description:
      "Every maintenance charge at a site over chosen dates, by default the last 30 days, and over the days before. A charge with its own currency is not in that total: never add it to the others. A charge with no_cost has no price or rate, so the total is only what is known so far. excludes_labour means labour is left out for this agent. dates.previous is the earlier range asked for, and previous its figures. The range comes even when the figures are withheld: then previous is null and withheld says why. labour means this agent may not see labour cost; rates means it sees labour cost but may not know which hours have no rate, whether or not any do; records means Hum's records there start after the earlier range did. With compare none, all three are null.",
  },
  { name: "get_performance", path: `${site}/performance` },
  { name: "get_performance_measure", path: `${site}/performance/:measure` },
  {
    name: "get_pm_compliance",
    path: `${site}/pm-compliance`,
    query: compliance,
  },
  {
    name: "list_pm_cycles",
    path: `${site}/pm-compliance/cycles`,
    query: [...compliance, "outcome"],
  },
  {
    name: "get_pm_coverage",
    path: `${site}/pm-coverage`,
    description:
      "The site's in-service machines now, critical first, and whether an active PM or route stop covers each. excepted means nothing covers it and a person said why; gap means nobody has. Separate from PM compliance, which scores the cycles that fell due.",
  },
  {
    name: "list_repeat_breakdowns",
    path: `${site}/repeat-breakdowns`,
    query: ["days", "from", "to", "component"],
    description:
      "Breakdowns in the chosen dates, by default the last 30 days, that had an earlier one in the 30 days before on the same machine with the same recorded problem. Each comes with those earlier jobs and both failed components. outside_period and outside_component mark an earlier job that no total counts. The same problem doesn't mean the same cause.",
  },
  { name: "get_pm_recovery", path: `${site}/pm-compliance/recovery` },
  { name: "list_reports", path: `${site}/reports` },
  { name: "get_report", path: `${site}/reports/:id`, id: "report_id" },
  {
    name: "get_report_numbers",
    path: `${site}/reports/:id/numbers`,
    id: "report_id",
    description:
      "Current results for a shared report's charts and combined records, without saving a run. A chart or combined record Hum can't answer has an error instead of figures, and the rest still answer.",
  },
  {
    name: "list_people",
    path: "/api/people",
    required: ["site_id"],
    description:
      "People and agents for a site Admin. For the planning roster use list_work_orders.",
  },
  { name: "get_person", path: "/api/people/:id", id: "person_id" },
  { name: "get_agent", path: "/api/agents/:id", id: "agent_id" },
  { name: "list_guests", path: `${site}/guests` },
  { name: "list_asset_photos", path: "/api/assets/:id/photos", id: "asset_id" },
  {
    name: "get_asset_activity",
    path: "/api/assets/:id/activity",
    id: "asset_id",
  },
  {
    name: "get_location_activity",
    path: "/api/locations/:id/activity",
    id: "location_id",
  },
  { name: "list_conflicts", path: `${site}/conflicts` },
  { name: "list_flags", path: `${site}/flags` },
  { name: "list_asset_flags", path: "/api/assets/:id/flags", id: "asset_id" },
  { name: "get_week", path: `${site}/weeks/:weekStart` },
  { name: "get_week_draft", path: `${site}/weeks/:weekStart/draft` },
  { name: "get_recovery_plan", path: `${site}/weeks/:weekStart/recovery-plan` },
  { name: "list_week_pms", path: `${site}/weeks/:weekStart/pms` },
  {
    name: "list_week_conflicts",
    path: `${site}/weeks/:weekStart/conflicts`,
  },
  {
    name: "get_bin_count_assignment",
    path: "/api/work-orders/:id/bin-count-assignment",
    id: "work_order_id",
  },
  {
    name: "get_work_order_close_out_settings",
    path: "/api/work-orders/:id/close-out-settings",
    id: "work_order_id",
  },
  { name: "get_proposal", path: "/api/agent-proposals/:id", id: "proposal_id" },
  {
    name: "list_work_order_proposals",
    path: "/api/work-orders/:id/agent-proposals",
    id: "work_order_id",
  },
  {
    name: "list_asset_proposals",
    path: "/api/assets/:id/agent-proposals",
    id: "asset_id",
  },
  {
    name: "list_location_proposals",
    path: "/api/locations/:id/agent-proposals",
    id: "location_id",
  },
  {
    name: "list_request_proposals",
    path: "/api/requests/:id/agent-proposals",
    id: "request_id",
  },
  {
    name: "get_checklist",
    path: "/api/work-orders/:id/checklist",
    id: "work_order_id",
  },
  { name: "list_checklist_templates", path: `${site}/checklist-templates` },
  { name: "get_close_out_settings", path: `${site}/close-out-settings` },
  {
    name: "list_part_suggestions",
    path: `${site}/part-suggestions`,
    query: ["q"],
  },
  { name: "list_hold_reasons", path: `${site}/hold-reasons` },
  { name: "list_time_categories", path: `${site}/time-categories` },
  { name: "get_site_labour", path: `${site}/labour` },
  {
    name: "get_work_order_cost",
    path: "/api/work-orders/:id/cost",
    id: "work_order_id",
  },
  {
    name: "list_time_sheet_people",
    path: `${site}/time-sheet/people`,
    required: period,
  },
  { name: "list_other_cost_categories", path: `${site}/other-cost-categories` },
  {
    name: "list_other_costs",
    path: "/api/work-orders/:id/other-costs",
    id: "work_order_id",
  },
  {
    name: "get_asset_cost",
    path: "/api/assets/:id/cost",
    id: "asset_id",
    required: period,
  },
  {
    name: "list_asset_cost_lines",
    path: "/api/assets/:id/cost/lines",
    id: "asset_id",
    required: period,
    query: ["scope", "kind"],
  },
  {
    name: "get_location_cost",
    path: "/api/locations/:id/cost",
    id: "location_id",
    required: period,
  },
  { name: "get_part_kitting", path: `${site}/part-kitting` },
  { name: "get_pick_list", path: `${site}/pick-list` },
  {
    name: "list_part_reservations",
    path: "/api/work-orders/:id/part-reservations",
    id: "work_order_id",
  },
  {
    name: "get_part_kit",
    path: "/api/work-orders/:id/part-kit",
    id: "work_order_id",
  },
  { name: "get_priority_setting", path: `${site}/priority-setting` },
  { name: "get_schedule_setup", path: `${site}/schedule-setup` },
  {
    name: "list_asset_work_orders",
    path: "/api/assets/:id/work-orders",
    id: "asset_id",
  },
  {
    name: "list_asset_documents",
    path: "/api/assets/:id/documents",
    id: "asset_id",
  },
  {
    name: "list_location_documents",
    path: "/api/locations/:id/documents",
    id: "location_id",
  },
  {
    name: "list_asset_type_documents",
    path: "/api/asset-types/:id/documents",
    id: "asset_type_id",
  },
  { name: "list_pm_documents", path: "/api/pms/:id/documents", id: "pm_id" },
  {
    name: "list_part_documents",
    path: "/api/parts/:id/documents",
    id: "part_id",
  },
  {
    name: "list_work_order_documents",
    path: "/api/work-orders/:id/documents",
    id: "work_order_id",
  },
  { name: "get_document", path: "/api/documents/:id", id: "document_id" },
  {
    name: "list_document_parts",
    path: "/api/document-versions/:id/parts",
    id: "version_id",
  },
  { name: "list_phone_documents", path: "/api/phone-documents" },
  { name: "list_media_parts", path: "/api/media/:id/parts", id: "media_id" },
  { name: "get_media_peaks", path: "/api/media/:id/peaks", id: "media_id" },
  {
    name: "get_request_email",
    path: `${site}/requests/:id/email`,
    id: "request_id",
  },
  { name: "list_request_codes", path: `${site}/request-codes` },
  { name: "list_storerooms", path: `${site}/storerooms` },
  { name: "list_parts", path: `${site}/parts`, query: ["q"] },
  {
    name: "get_part",
    path: `${site}/parts/:id`,
    id: "part_id",
    description: "Part details and stock by bin.",
  },
  {
    name: "list_available_serials",
    path: `${site}/part-bins/:binId/available-serials`,
  },
  {
    name: "get_serial_repair",
    path: `${site}/work-orders/:orderId/serial-repair`,
  },
  { name: "list_serial_spares", path: `${site}/parts/:partId/serial-spares` },
  {
    name: "get_serial_spare_cycle",
    path: `${site}/serial-spare-cycles/:cycleId`,
  },
  {
    name: "list_part_issues",
    path: `${site}/part-issues`,
    query: ["work_order_id", "part_id"],
  },
  { name: "get_part_issue", path: `${site}/part-issues/:issueId` },
  {
    name: "get_part_costs",
    path: `${site}/part-costs`,
    query: ["work_order_id", "asset_id", "location_id"],
    description: "Part costs for exactly one work order, asset or location.",
  },
  { name: "get_stock_alert", path: `${site}/stock-alerts/:alertId` },
  {
    name: "get_part_usage",
    path: `${site}/parts/:partId/usage`,
    required: ["storeroom_id", "from", "until"],
    query: ["mode"],
  },
  {
    name: "get_stock_target_suggestion",
    path: `${site}/parts/:partId/stock-target-suggestion`,
    required: ["storeroom_id"],
  },
  { name: "list_asset_parts", path: `${site}/assets/:assetId/parts` },
  {
    name: "list_asset_type_parts",
    path: `${site}/asset-types/:assetTypeId/parts`,
  },
  {
    name: "get_purchase_approval_settings",
    path: `${site}/purchase-approval-settings`,
  },
  {
    name: "list_purchase_requests",
    path: `${site}/purchase-requests`,
    description:
      "Purchase requests with their orders and combined allocation orders.",
  },
  {
    name: "get_purchase_request",
    path: `${site}/purchase-requests/:requestId`,
  },
  {
    name: "get_purchase_suggestion",
    path: `${site}/purchase-suggestions/:suggestionId`,
  },
  {
    name: "list_receivable_orders",
    path: `${site}/purchase-orders/receivable`,
    query: ["search"],
  },
  { name: "get_purchase_order", path: `${site}/purchase-orders/:orderId` },
  {
    name: "get_allocated_order",
    path: `${site}/purchase-allocated-orders/:requestId`,
  },
  {
    name: "get_held_amendment",
    path: `${site}/purchase-orders/:orderId/receipts/:receiptId/held-amendment`,
  },
  {
    name: "get_allocated_held_amendment",
    path: `${site}/purchase-allocated-orders/:requestId/lines/:lineId/receipts/:receiptId/held-amendment`,
  },
  { name: "list_vendors", path: `${site}/vendors`, query: ["q"] },
  { name: "get_vendor", path: `${site}/vendors/:id`, id: "vendor_id" },
  {
    name: "list_part_vendors",
    path: `${site}/parts/:id/vendors`,
    id: "part_id",
    query: ["order_date", "needed", "available", "maximum"],
  },
  {
    name: "list_part_transfers",
    path: `${site}/part-transfers`,
    query: ["part_id"],
  },
  {
    name: "get_part_transfer",
    path: `${site}/part-transfers/:id`,
    id: "transfer_id",
  },
  {
    name: "list_opening_balances",
    path: `${site}/parts/opening-balances`,
    query: ["part_id"],
  },
  {
    name: "list_audit_entries",
    path: `${site}/audit`,
    query: [
      "q",
      "actor",
      "record",
      "table",
      "kind",
      "source",
      "from",
      "to",
      "activity",
    ],
  },
  { name: "list_audit_exports", path: `${site}/audit/exports` },
  { name: "list_time_sheet_exports", path: `${site}/time-sheet/exports` },
  { name: "get_ai_settings", path: `${site}/ai` },
  { name: "get_ai_acceptance", path: `${site}/ai-acceptance` },
  { name: "get_mail_service", path: `${site}/mail-service` },
  { name: "get_waiting_mail", path: `${site}/mail-service/waiting` },
  { name: "get_notification_defaults", path: `${site}/notification-defaults` },
  {
    name: "list_delivery_log",
    path: `${site}/delivery-log`,
    query: [
      "person_id",
      "recipient",
      "outcome",
      "channel",
      "report_id",
      "schedule_id",
    ],
  },
  {
    name: "list_delivery_recipients",
    path: `${site}/delivery-log/recipients`,
    query: ["q"],
  },
  { name: "get_push_mode", path: "/api/push/mode" },
  {
    name: "list_push_log",
    path: "/api/push/log",
    query: ["person_id", "status"],
  },
  { name: "list_home_defaults", path: `${site}/home-defaults` },
  {
    name: "get_home_default",
    path: `${site}/home-defaults/:id`,
    id: "default_id",
  },
  {
    name: "get_nameplate_availability",
    path: `${site}/nameplate-reads/availability`,
  },
];
