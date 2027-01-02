import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// A program's words keep its name on every phone screen (#1475; DESIGN.md,
// "Never a person's words"). What each row holds, with and without signal, is
// tested in requests.test.ts; this holds each screen to drawing or saying it.

const drawn: Record<string, RegExp[]> = {
  "agent-proposals/ProposalsList.tsx": [/by=\{row\.title_by\}/],
  "agent-proposals/model.ts": [
    /creditedWords\(title, row\.record\?\.title_by\)/,
  ],
  "approvals/ApprovalScreen.tsx": [
    /by=\{row\.work_order\.title_by\}/,
    /<WordsBy by=\{item\.work_order\.title_by\}/,
    /<WordsBy by=\{facts\.description_by\}/,
  ],
  "ask/AskHum.tsx": [/<WordsBy by=\{order\.title_by\}/],
  "asset-types/ui.tsx": [/<WordsBy by=\{by\}/, /creditedWords\(label, by\)/],
  "assets/MainPhotoScreen.tsx": [
    /title=\{creditedWords\(choice\.title, choice\.title_by\)\}/,
  ],
  "audit/AuditTrailScreen.tsx": [
    /creditedWords\(entry\.name, entry\.name_by\)/,
  ],
  "audit/ui.tsx": [
    /<WordsBy by=\{entry\.name_by\}/,
    /by=\{field\.before_by\}/,
    /by=\{field\.after_by\}/,
  ],
  "backlog/BacklogChangeSection.tsx": [/by=\{order\.title_by\}/],
  "backlog/BacklogScreen.tsx": [/by=\{order\.title_by\}/],
  "documents/api.ts": [/nameByOf\(/],
  "home/HomeCards.tsx": [
    /<WordsBy by=\{row\.title_by\}/,
    /by=\{job\.title_by\}/,
  ],
  "home/HomePanels.tsx": [/by: row\.order\.title_by/, /by: job\.title_by/],
  "home/HomeParts.tsx": [/<WordsBy by=\{by\}/],
  "home/RoleTodayScreen.tsx": [/by=\{row\.title_by\}/],
  "inbox/InboxTab.tsx": [
    /by: order\.title_by/,
    /by=\{item\.record\?\.by\}/,
    /<WordsBy by=\{record\.by\}/,
  ],
  "inbox/NotificationFeed.tsx": [
    /<WordsBy by=\{text\.by\}/,
    /<WordsBy by=\{order\.title_by\}/,
    /creditedWords\(name, order\.title_by\)/,
  ],
  "parts/PhoneDeliveryResolution.tsx": [
    /creditedWords\(job\.title, job\.title_by\)/,
  ],
  "parts/PurchaseDraftScreen.tsx": [
    /creditedWords\(job\.title, job\.title_by\)/,
  ],
  "reports/ReportsOverview.tsx": [/by=\{order\.title_by\}/],
  "reports/custom-report-model.ts": [/by: order\.title_by/],
  "requests/RequestsSection.tsx": [/by=\{w\.title_by\}/],
  "work-orders/DraftWeekSheet.tsx": [
    /creditedWords\(title, order\?\.title_by\)/,
    /<WordsBy by=\{title_by\}/,
    /<WordsBy by=\{order\?\.title_by\}/,
  ],
  "work-orders/PartsRequired.tsx": [
    /creditedWords\(host\.order\.title, host\.order\.title_by\)/,
  ],
  "work-orders/PlannerWeekScreen.tsx": [
    /creditedWords\(o\.title, o\.title_by\)/,
  ],
  "work-orders/RecordTop.tsx": [/<AgentName/],
  "work-orders/ScheduleChangesScreen.tsx": [/<WordsBy by=\{row\.title_by\}/],
  "work-orders/SimilarFixes.tsx": [/<WordsBy by=\{fix\.problem_by\}/],
  "work-orders/TodayScreen.tsx": [/<WordsBy by=\{order\.title_by\}/],
  "work-orders/WeekAgendaRows.tsx": [/<WordsBy by=\{order\.title_by\}/],
  "work-orders/WeekBacklogSheet.tsx": [/<WordsBy by=\{order\.title_by\}/],
  "work-orders/WorkOrderList.tsx": [/by=\{running\.order\.title_by\}/],
  "work-orders/WorkOrderRow.tsx": [/<WordsBy by=\{row\.title_by\}/],
  "work-orders/WorkOrdersScreen.tsx": [
    /<WordsBy by=\{w\.title_by\}/,
    /by=\{order\.title_by\}/,
    /creditedWords\(source\.title, source\.title_by\)/,
  ],
  "work-orders/blocks.tsx": [/<WordsBy by=\{by\}/],
};

describe("a program's words on the phone (#1475)", () => {
  for (const [file, marks] of Object.entries(drawn))
    it(`names the program in ${file}`, () => {
      const source = readFileSync(
        new URL(`../src/${file}`, import.meta.url),
        "utf8",
      );
      for (const mark of marks) assert.match(source, mark);
    });
});
