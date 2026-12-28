import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import type {
  ApprovalItem,
  WordsBy as Program,
  SimilarFix,
  WorkOrder,
} from "@hum/session";
import { parseAuditEntry } from "../src/audit-api.ts";
import { recordLabel } from "../src/audit-model.ts";
import { recordView } from "../src/delivery-log/model.ts";
import { triageResultOf } from "../src/triage-api.ts";
import {
  item as approvalItem,
  queue as approvalQueue,
  GRACE,
} from "./approval-items.ts";
import { elements, mount, type Props, unmountAll } from "./drive-component.ts";

// A program's words keep its name on every web surface (#1475; DESIGN.md,
// "Never a person's words"). The server says whose they are; these check that
// each place draws or says it, and that a person's words gain nothing.

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { WordsBy } = await import("../src/people/WordsBy.tsx");
const { saysNothingSent } = await import("../src/request-view-model.ts");
const { Row } = await import("../src/notifications/NotificationList.tsx");
const { QueueRows } = await import("../src/work-orders/QueueRows.tsx");
const { WorkRow } = await import("../src/home/HomeRow.tsx");
const { SimilarFixes } = await import("../src/work-orders/SimilarFixes.tsx");
const { MachinePanel } = await import("../src/work-orders/RecordPanels.tsx");
const { ApprovalsInbox } = await import("../src/conflicts/ApprovalsInbox.tsx");
const { ApprovalItemView } = await import(
  "../src/conflicts/ApprovalItemView.tsx"
);
const { AuditFields } = await import("../src/audit/AuditEntry.tsx");

const LINE: Program = { agent_name: "Line Watch", kind: "integration" };
const said = (html: string) =>
  html
    .replace(/<svg.*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const order = (over: Partial<WorkOrder> = {}): WorkOrder => ({
  id: "w1",
  site_id: "s1",
  code: "WO-0012",
  asset_id: null,
  location_id: "l1",
  title: "Outfeed bearing is hot",
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: null,
  status: "approved",
  status_since: "2026-12-21T14:12:00.000Z",
  urgency: "normal",
  priority: 3,
  priority_overridden: false,
  target_from: "2026-12-21T14:12:00.000Z",
  finish_by: "2026-12-28T14:12:00.000Z",
  readiness: [],
  unplanned: false,
  follow_up_of: null,
  follow_up_step_id: null,
  lead_id: null,
  assignee_ids: [],
  crew_id: null,
  scheduled_day: null,
  scheduled_shift_id: null,
  scheduled_start_time: null,
  created_by: "p1",
  created_at: "2026-12-21T14:12:00.000Z",
  version: 1,
  ...over,
});

const queue = (row: WorkOrder, stopped = false) =>
  renderToStaticMarkup(
    createElement(QueueRows, {
      label: "Work orders",
      sets: null,
      orders: [row],
      onFold: () => {},
      selected: "",
      tabRow: null,
      now: new Date("2026-12-22T09:00:00.000Z"),
      timeZone: "America/Chicago",
      breakIn: new Set<string>(),
      drawingOf: () => null,
      placeCode: () => (row.asset_id ? "AST-0004" : "LOC-1"),
      isStopped: () => stopped,
      onArrow: () => {},
      onEnter: () => {},
      onOpen: () => {},
    }),
  );

describe("a program's words on work that waits for approval (#1475, #1481)", () => {
  const waiting: WorkOrder["approval"] = {
    state: "waiting",
    id: "a1",
    version: 1,
    emergency: false,
    rule: { id: "r1", name: "Costly work" },
    asked_at: "2026-12-22T08:00:00.000Z",
    waits_for: { kind: "person", id: "p2", name: "Grace Mensah" },
    backup: null,
    started_before: false,
  };

  it("keeps the program and the approval in one queue row", () => {
    const row = said(queue(order({ title_by: LINE, approval: waiting })));
    assert.match(row, /by Integration Line Watch/);
    assert.match(row, /Waiting for approval/);
    assert.ok(row.indexOf("Line Watch") < row.indexOf("Waiting for approval"));
    assert.doesNotMatch(
      said(queue(order({ approval: waiting }))),
      /Line Watch/,
    );
  });

  it("moves Priority 1 up beside the date when the approval needs the line's end", () => {
    const html = queue(
      order({ title_by: LINE, approval: waiting, priority: 1 }),
    );
    assert.match(html, /nq-heading.*nq-priority.*nq-when.*nq-meta/);
    assert.equal(html.match(/nq-priority/g)?.length, 1);
    const own = queue(order({ approval: waiting, priority: 1 }));
    assert.doesNotMatch(own, /nq-heading/);
  });

  it("shares one line between the program and the approval, which breaks only when the name has no room", () => {
    const states: [Partial<WorkOrder>, RegExp][] = [
      [{ approval: waiting }, /Waiting for approval/],
      [
        {
          status: "in_progress",
          approval: { ...waiting, started_before: true },
        },
        /Started before approval/,
      ],
    ];
    for (const [over, words] of states) {
      const line = queue(order({ ...over, title_by: LINE })).split(
        '<span class="nq-line">',
      )[1];
      assert.ok(line);
      assert.match(
        said(line),
        /WO-0012 by Integration Line Watch Priority 3 LOC-1/,
      );
      assert.match(said(line), words);
      assert.doesNotMatch(queue(order(over)), /nq-line/);
    }
    assert.doesNotMatch(queue(order({ title_by: LINE })), /nq-line/);
    const css = readFileSync(
      new URL("../src/work-orders.css", import.meta.url),
      "utf8",
    );
    assert.match(css, /\.nq-line \{[^}]*flex-wrap: wrap;/);
    assert.match(css, /\.nq-line \.words-by > span \{[^}]*min-width: 3em;/);
  });

  it("keeps the approval under a readiness word, as a row without a program does", () => {
    const over: Partial<WorkOrder> = {
      status: "scheduled",
      approval: { ...waiting, emergency: true },
    };
    for (const title_by of [undefined, LINE]) {
      const html = queue(order({ ...over, ...(title_by && { title_by }) }));
      assert.match(
        html,
        /class="nq-wait[^"]*">[^<]+<\/span><span class="nq-approval">/,
      );
      assert.doesNotMatch(html, /nq-line/);
    }
  });

  it("names it after the title in the Approvals queue, and in the row's tooltip", () => {
    const inbox = (title_by?: Program) => {
      const { work_order, ...rest } = approvalItem("a1");
      const items = [
        {
          ...rest,
          work_order: { ...work_order, ...(title_by && { title_by }) },
        },
      ];
      return renderToStaticMarkup(
        createElement(ApprovalsInbox, {
          api: {},
          approvals: {
            queue: approvalQueue(items),
            shown: true,
            known: true,
            failed: false,
            scope: "me",
            reasons: {},
            hold() {},
          },
          personId: GRACE.id,
          siteName: "Dallas Plant 02",
          timeZone: "America/Chicago",
          layout: "wide",
          online: true,
          segments: null,
          opening: null,
          counts: {},
        }),
      );
    };
    const html = inbox(LINE);
    assert.match(
      said(html),
      /Job a1 by Integration Line Watch \d+ \S+ Asked by Priya Nair/,
    );
    assert.match(html, /title="Job a1 · by Integration Line Watch"/);
    assert.match(inbox(), /title="Job a1"/);
    assert.doesNotMatch(inbox(), /words-by|Line Watch/);
  });

  it("names it on the item an approver opens, beside the title and the description", () => {
    const item = (over: Partial<ApprovalItem>) =>
      said(
        renderToStaticMarkup(
          createElement(ApprovalItemView, {
            item: approvalItem("a1", over),
            timeZone: "America/Chicago",
            pushed: false,
            titleRef: null,
            head: null,
            aside: null,
            onOpenOrder: () => {},
          }),
        ),
      );
    const { work_order, facts } = approvalItem("a1");
    const theirs = item({
      work_order: { ...work_order, title_by: LINE },
      facts: { ...facts, description_by: LINE },
    });
    assert.match(theirs, /Job a1 by Integration Line Watch/);
    assert.match(theirs, /It leaks\. by Integration Line Watch/);
    assert.doesNotMatch(item({}), /Line Watch/);
  });
});

describe("a program's words on web (#1475)", () => {
  it("draws a glyph and the name, and reads the kind out", () => {
    const html = renderToStaticMarkup(createElement(WordsBy, { by: LINE }));
    assert.match(html, /<svg/);
    assert.match(said(html), /^by Integration Line Watch$/);
    assert.match(html, /class="sr-only">by Integration/);
    assert.equal(
      renderToStaticMarkup(createElement(WordsBy, { by: undefined })),
      "",
    );
  });

  it("gives it its own line in a queue row, under the title and not the icon", () => {
    const css = readFileSync(
      new URL("../src/conflicts.css", import.meta.url),
      "utf8",
    );
    assert.match(
      css,
      /\.inbox-row \.words-by \{\s*grid-column: 2 \/ -1;\s*grid-row: 2;/,
    );
    assert.match(
      css,
      /\.inbox-row:has\(\.words-by\) \.inbox-row-second \{\s*grid-row: 3;/,
    );
  });

  it("wraps a card's one-line row, whose ellipsis would take the whole name", () => {
    const css = readFileSync(
      new URL("../src/agent-proposals.css", import.meta.url),
      "utf8",
    );
    assert.match(
      css,
      /\.wo-card-meta:has\(> \.words-by\) \{\s*overflow: visible;\s*white-space: normal;/,
    );
  });

  it("promises no request link to a program, which has none", () => {
    assert.equal(saysNothingSent("none"), true);
    const by = { agent_id: "a1", confirmed_by_name: null, edited: false };
    assert.equal(saysNothingSent("none", { ...LINE, ...by }), false);
  });

  it("names it in a mention's row, beside the title that quotes it", () => {
    const at = "2026-12-08T15:41:00Z";
    const mention = (title_by?: Program) =>
      renderToStaticMarkup(
        createElement(Row, {
          row: {
            id: "n1",
            site_id: null,
            kind: "mentioned",
            record_table: "work_order",
            record_id: "wo-1",
            code: "WO-1042",
            title: "Outfeed bearing is hot",
            first_at: at,
            unread: false,
            update_count: 1,
            items: [],
            what: { kind: "mentioned", key: "mentioned", params: {} },
            actor: { name: "Ann Sample", role: "Planner" },
            at,
            comment_id: null,
            ...(title_by && { title_by }),
          },
          now: new Date(at),
          timeZone: "America/Chicago",
          onOpen() {},
        }),
      );
    assert.match(said(mention(LINE)), /by Integration Line Watch/);
    assert.doesNotMatch(mention(), /words-by|Line Watch/);
  });

  it("keeps the full program name while clipping only its text in split rows", () => {
    const agent_name = `Shift Log ${"Synthetic ".repeat(5)}Dispatch`;
    const html = queue(order({ title_by: { ...LINE, agent_name } }));
    assert.ok(said(html).includes(`WO-0012 by Integration ${agent_name}`));
    assert.doesNotMatch(html, /nq-heading/);
    const css = readFileSync(
      new URL("../src/work-orders.css", import.meta.url),
      "utf8",
    );
    assert.match(
      css,
      /\.nq-required > \.words-by > span \{\s*overflow: hidden;\s*text-overflow: ellipsis;\s*white-space: nowrap;/,
    );
    assert.match(css, /\.nq-required \{[^}]*max-width: 100%;/);
    assert.doesNotMatch(css, /\.nq-required \{[^}]*flex-wrap: wrap/);
  });

  it("keeps priority and attribution ahead of the optional asset beside a state", () => {
    for (const agent_name of [
      "Shift Log",
      "Shift Log North Conveyor Dispatch",
    ]) {
      for (const [status, priority, stopped] of [
        ["in_progress", 1, false],
        ["on_hold", 1, true],
        ["on_hold", 3, false],
      ] as const) {
        const row = order({ status, priority, asset_id: "a1" });
        const html = queue(
          { ...row, title_by: { ...LINE, agent_name } },
          stopped,
        );
        const [heading, meta] = html.split('<span class="nq-meta">');
        assert.ok(heading && meta);
        if (priority === 1) {
          assert.match(heading, /nq-heading.*nq-priority">Priority 1.*nq-when/);
          assert.doesNotMatch(meta, /Priority 1/);
        } else {
          assert.doesNotMatch(html, /nq-priority|nq-heading/);
          assert.match(meta, /sr-only">Priority 3/);
        }
        assert.match(
          meta,
          /nq-required.*nq-code.*words-by.*nq-place.*pill-end/,
        );
        assert.ok(said(meta).includes(`by Integration ${agent_name}`));
        assert.equal(said(meta).includes("Machine stopped"), stopped);
        assert.match(
          said(meta),
          status === "on_hold" ? /AST-0004 On hold/ : /AST-0004 In progress/,
        );
        assert.doesNotMatch(
          queue(row, stopped),
          /nq-heading|nq-required|words-by/,
        );
      }
    }
  });

  it("puts the name in a queue row outside the title that is cut", () => {
    const html = queue(order({ title_by: LINE }));
    assert.match(html, /<span class="nq-title">Outfeed bearing is hot<\/span>/);
    assert.match(said(html), /by Integration Line Watch/);
    assert.doesNotMatch(queue(order()), /words-by|Line Watch/);
  });

  it("puts it in a Home row, and in the row's tooltip", () => {
    const row = (of: WorkOrder) =>
      renderToStaticMarkup(createElement(WorkRow, { order: of }));
    const html = row(order({ title_by: LINE }));
    assert.match(said(html), /by Integration Line Watch/);
    assert.match(
      html,
      /title="Outfeed bearing is hot · by Integration Line Watch"/,
    );
    assert.doesNotMatch(row(order()), /words-by| by /);
  });

  it("puts it after a similar past fix's title, outside the heading", async () => {
    const fix: SimilarFix = {
      id: "w1",
      code: "WO-0012",
      problem: "Seal weeps oil",
      cause: null,
      remedy: null,
      parts: [],
      worked_ms: 0,
      completed_at: "2026-12-21T14:12:00.000Z",
      other_asset: null,
    };
    const panel = mount(SimilarFixes as (props: Props) => unknown, {
      api: {
        similarFixes: async () => ({
          ok: true,
          value: [{ ...fix, problem_by: LINE }, fix],
        }),
      },
      workOrderId: "w2",
      siteId: "s1",
      scope: { kind: "asset" },
      timeZone: "America/Chicago",
      online: true,
      onOpen: () => {},
    });
    panel.tree();
    await new Promise((done) => setImmediate(done));
    const heads = elements(panel.tree())
      .filter((e) => e.props.className === "nq-similar-head")
      .map((e) => said(renderToStaticMarkup(createElement("li", e.props))));
    unmountAll();
    assert.deepEqual(heads, [
      "Seal weeps oil by Integration Line Watch WO-0012 21 Dec 2026",
      "Seal weeps oil WO-0012 21 Dec 2026",
    ]);
  });

  it("puts it after the machine's last work order, outside the link that is cut", () => {
    const panel = (last: WorkOrder) =>
      renderToStaticMarkup(
        createElement(MachinePanel, {
          last,
          timeZone: "America/Chicago",
          onOpen: () => {},
        }),
      );
    const html = panel(order({ title_by: LINE }));
    assert.match(
      said(html),
      /WO-0012 Outfeed bearing is hot by Integration Line Watch/,
    );
    assert.match(html, /<\/button><span class="words-by/);
    assert.doesNotMatch(panel(order()), /words-by|Line Watch/);
  });

  it("puts it on the audit page's label and beside a changed title", () => {
    const wire = {
      id: "e1",
      table: "work_order",
      recordId: "w1",
      code: "WO-0012",
      name: "Outfeed bearing is hot",
      kind: "Work orders",
      activityKind: "Field edits",
      action: "Title changed",
      fields: [
        {
          name: "Title",
          before: "Outfeed bearing is hot",
          after: "Swap the bearing",
          before_by: LINE,
        },
      ],
      actorId: "p1",
      actorName: "Priya Sample",
      actorRole: "Planner",
      companyRole: false,
      companyWide: false,
      madeAt: "2026-12-02T15:40:00.000Z",
      receivedAt: "2026-12-02T15:40:01.000Z",
      offline: false,
      clockAhead: false,
      source: "Person",
      reason: null,
    };
    const entry = parseAuditEntry({ ...wire, name_by: LINE });
    assert.match(recordLabel(entry), /hot · by Integration Line Watch/);
    const html = said(
      renderToStaticMarkup(createElement(AuditFields, { entry })),
    );
    assert.match(html, /Outfeed bearing is hot by Integration Line Watch/);
    assert.doesNotMatch(html, /Swap the bearing by/);
    // An older server sends no marks, and the entry reads as it did.
    const { before_by: _, ...field } = wire.fields[0] ?? {};
    const plain = parseAuditEntry({ ...wire, fields: [field] });
    assert.ok(!JSON.stringify(plain).includes("_by"));
    assert.doesNotMatch(recordLabel(plain), / by /);
  });

  it("puts it in the send log's label and in what a triage answer holds", () => {
    const record = {
      kind: "work_order",
      code: "WO-0012",
      title: "Outfeed bearing is hot",
      target: null,
    } as const;
    const view = recordView({ ...record, title_by: LINE });
    assert.equal(
      view?.label,
      "WO-0012 · Outfeed bearing is hot · by Integration Line Watch",
    );
    assert.deepEqual(view?.by, LINE);
    assert.ok(!("by" in (recordView(record) ?? {})));

    const answer = (work_order: object) =>
      triageResultOf({
        request: {
          id: "a0000000-0000-4000-8000-000000000001",
          site_id: "s1",
          asset_id: null,
          location_id: "a0000000-0000-4000-8000-000000000002",
          description: "Outfeed bearing is hot",
          state: "approved",
          work_order_id: "w1",
          reject_reason: null,
          decided_at: "2026-12-21T15:12:00.000Z",
          decided_by: "p1",
          decided_by_name: "Priya Sample",
          created_at: "2026-12-21T14:12:00.000Z",
          created_by: "p9",
          photos: [],
        },
        work_order,
      })?.work_order;
    const work = {
      id: "w1",
      code: "WO-0012",
      title: "Outfeed bearing is hot",
      status: "approved",
      priority: 3,
    };
    assert.deepEqual(answer({ ...work, title_by: LINE })?.title_by, LINE);
    assert.deepEqual(answer(work), work);
  });

  /** Every other screen that draws such words, and the mark it draws or says. */
  const drawn: Record<string, RegExp[]> = {
    "LivePurchaseDraft.tsx": [
      /name: creditedWords\(job\.title, job\.title_by\)/,
      /\{job\.title\} <WordsBy by=\{job\.title_by\}/,
    ],
    "PurchaseDeliveryResolution.tsx": [
      /creditedWords\(job\.title, job\.title_by\)/,
    ],
    "ask/AskHum.tsx": [
      /answer\.draft\.source\.title_by/,
      /<WordsBy by=\{order\.title_by\}/,
    ],
    "audit/AuditTrailPage.tsx": [/<WordsBy by=\{entry\.name_by\}/],
    "audit/EntryRail.tsx": [/<WordsBy by=\{entry\.name_by\}/],
    "checklist-model.ts": [/creditedWords\(w\.title, w\.title_by\)/],
    "conflicts/AgentProposalsInbox.tsx": [
      /<WordsBy by=\{r\.record\?\.title_by\}/,
      /<WordsBy by=\{view\.record\?\.title_by\}/,
    ],
    "conflicts/ConflictInboxPage.tsx": [
      /i\.record\?\.name_by/,
      /<WordsBy by=\{item\.record\.name_by\}/,
    ],
    "conflicts/ProposalBlock.tsx": [/<WordsBy by=\{source\.title_by\}/],
    "conflicts/ReviewQueue.tsx": [
      /creditedWords\(recordName\(item\), item\.record\?\.name_by\)/,
      /<WordsBy by=\{item\.record\?\.name_by\}/,
    ],
    "delivery-log/DeliveryLogPage.tsx": [/<WordsBy by=\{record\.by\}/],
    "documents/DocumentDialog.tsx": [/<WordsBy by=\{detail\.owner\.name_by\}/],
    "guest/GuestShell.tsx": [
      /<WordsBy by=\{row\.title_by\}/,
      /<WordsBy by=\{order\.title_by\}/,
      /<WordsBy by=\{order\.request_raised_by\}/,
    ],
    "home/HomeDuties.tsx": [/creditedWords\(job\.title, job\.title_by\)/],
    "home/HomeWork.tsx": [
      /<WordsBy by=\{order\.title_by\}/,
      /creditedWords\(status\.order\.title, status\.order\.title_by\)/,
    ],
    "locations/MainPhotoDialog.tsx": [/<WordsBy by=\{choice\.title_by\}/],
    "notifications-model.ts": [/by: row\.title_by \}/],
    "notifications/NotificationList.tsx": [/<WordsBy by=\{text\.by\}/],
    "planner/DraftWeek.tsx": [
      /<WordsBy by=\{row\.order\.title_by\}/,
      /<WordsBy by=\{left\.order\.title_by\}/,
    ],
    "planner/PlannerWeekPage.tsx": [
      /creditedWords\(tile\.order\.title, tile\.order\.title_by\)/,
      /creditedWords\(o\.title, o\.title_by\)/,
    ],
    "planner/ScheduleChangesSheet.tsx": [/<WordsBy by=\{row\.title_by\}/],
    "planner/WeekPmTiles.tsx": [
      /<WordsBy by=\{tile\.order\.title_by\}/,
      /<WordsBy by=\{card\.order\.title_by\}/,
    ],
    "reports/BacklogReport.tsx": [/<WordsBy by=\{order\.title_by\}/],
    "reports/builder/plot-model.ts": [
      /creditedWords\(order\.title, order\.title_by\)/,
    ],
    "reports/overview/ReportsOverview.tsx": [/<WordsBy by=\{order\.title_by\}/],
    "reports/overview/overview-file.ts": [
      /creditedWords\(order\.title, order\.title_by\)/,
    ],
    "reports/viewer/RecordsSheet.tsx": [/<WordsBy by=\{row\.by\}/],
    "requests/RequestRecord.tsx": [/<WordsBy by=\{order\.title_by\}/],
    "requests/TriagePage.tsx": [
      /<WordsBy by=\{suggestedMatch\.title_by\}/,
      /<WordsBy by=\{w\.title_by\}/,
    ],
    "approval-rules/EndApprovals.tsx": [/<WordsBy by=\{work\.title_by\}/],
    "conflicts/ApprovalsInbox.tsx": [
      /<WordsBy by=\{row\.work_order\.title_by\}/,
      /creditedWords\(\s*asked\.work_order\.title,\s*asked\.work_order\.title_by,?\s*\)/,
    ],
    "conflicts/ApprovalItemView.tsx": [
      /<WordsBy by=\{work_order\.title_by\}/,
      /<WordsBy by=\{facts\.description_by\}/,
    ],
    "work-orders/AssetWork.tsx": [/<WordsBy by=\{order\.title_by\}/],
    "work-orders/OrderTable.tsx": [
      /creditedWords\(order\.title, order\.title_by\)/,
    ],
    "work-orders/PartKit.tsx": [
      /creditedWords\(host\.order\.title, host\.order\.title_by\)/,
    ],
    "work-orders/PartsRequired.tsx": [
      /creditedWords\(host\.order\.title, host\.order\.title_by\)/,
    ],
    "work-orders/RecordPanels.tsx": [/name=\{order\.title_by\.agent_name\}/],
    "work-orders/WorkOrderDialogs.tsx": [
      /creditedWords\(origin\.title, origin\.title_by\)/,
    ],
    "work-orders/WorkOrdersPage.tsx": [
      /<WordsBy by=\{w\.title_by\}/,
      /creditedWords\(source\.title, source\.title_by\)/,
      /creditedWords\(order\.title, order\.title_by\)/,
    ],
  };
  for (const [file, marks] of Object.entries(drawn))
    it(`names the program in ${file}`, () => {
      const source = readFileSync(
        new URL(`../src/${file}`, import.meta.url),
        "utf8",
      );
      for (const mark of marks) assert.match(source, mark);
    });
});
