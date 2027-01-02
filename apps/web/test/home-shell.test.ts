import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type ShortageDelivery,
  shortageRowKeys,
  shortageView,
} from "@hum/session";
import { screenOf } from "../src/activity-return.ts";
import { createHomeVisits, takeShortageReturn } from "../src/home/useHome.ts";
import { modules, pageSection } from "../src/shell-model.ts";

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const shell = read("shell/Shell.tsx");
const between = (from: string, to: string) => {
  const start = shell.indexOf(from);
  assert.ok(start >= 0, `Shell has ${from}`);
  const end = shell.indexOf(to, start);
  assert.ok(end > start, `Shell has ${to} after ${from}`);
  return shell.slice(start, end);
};

describe("Home as the first page", () => {
  it("opens first, and the preview without work orders keeps Assets", () => {
    assert.match(
      shell,
      /firstPage: ShellPage = workOrders \? "home" : "assets";\s+(?:\/\*\*.*\*\/\s+const \[costLink\][^;]*;\s+)const \[page, setPageState\] = useState<ShellPage>\(\s+costLink \? "reports" : firstPage,\s+\);/,
    );
    assert.match(
      shell,
      /\(page === "home" \|\| page === "work-orders"\) && !workOrders/,
    );
  });

  it("gives every module a page the dock can select", () => {
    for (const { id } of modules) assert.equal(pageSection[id], id);
  });

  it("is a page the browser's Back can show again", () => {
    assert.deepEqual(screenOf("home"), { kind: "page", page: "home" });
  });

  it("takes the whole width beside the sidebar", () => {
    assert.match(
      read("home/home.css"),
      /\.shell:not\(\.is-compact\):has\(> \.home-sheet\) \{\s+grid-template-columns: var\(--dock-width\) minmax\(0, 1fr\);/,
    );
  });
});

describe("coming back to Home", () => {
  it("keeps one visit for each person at each site", () => {
    const visitOf = createHomeVisits();
    const mine = visitOf("p-1", "site-1");
    mine.offset = 480;
    mine.job = "wo-1";
    assert.equal(visitOf("p-1", "site-1"), mine);
    assert.equal(visitOf("p-1", "site-2").offset, 0);
    assert.equal(visitOf("p-2", "site-1").job, null);
  });

  const screen = between("<HomeScreen", "/>");

  it("starts Home again under other roles, so no chart it read before stays", () => {
    assert.match(screen, /<HomeScreen\s+key=\{visitKey\}/);
    assert.match(
      shell,
      /const visitKey = siteVisitKey\(session, assetTypes\.identity\.personId\);/,
    );
  });

  const delivery = (id: string): ShortageDelivery => ({
    id,
    kind: "allocation",
    code: `PO-${id}`,
    vendor: "Example Supply",
    lines: [
      { part_id: "seal", storeroom_id: "main", due: 4, expected_date: null },
    ],
  });
  const stock = (...ids: string[]) =>
    shortageView({
      today: "2026-12-22",
      shortages: [],
      kits: [],
      deliveries: ids.map(delivery),
    });
  const leaving = (row: string) => {
    const visit = createHomeVisits()("p-1", "site-1");
    visit.stock = {
      place: { row, expanded: [], offset: 320 },
      rows: shortageRowKeys(stock("a", "b", "c")),
    };
    return visit;
  };

  it("lands once on the delivery the Storekeeper opened", () => {
    const visit = leaving("receipt:b");
    assert.deepEqual(takeShortageReturn(visit, stock("a", "b", "c")), {
      row: "receipt:b",
      offset: 320,
    });
    assert.equal(takeShortageReturn(visit, stock("a", "b", "c")), null);
  });

  it("lands on the nearest row once the delivery is received", () => {
    assert.equal(
      takeShortageReturn(leaving("receipt:b"), stock("a", "c"))?.row,
      "receipt:c",
    );
    assert.equal(takeShortageReturn(leaving("receipt:b"), stock())?.row, null);
  });

  it("returns from a combined order to Home, not to the Purchases list", () => {
    assert.match(
      between("const openHomeReceipt = ", "\n  };"),
      /if \(allocated\)\s+openFromHome\("purchases", \(\) => openCostPurchaseOrder\(id, true\)\);/,
    );
    assert.match(
      screen,
      /onReceipt=\{mayPurchase \? openHomeReceipt : undefined\}/,
    );
    assert.match(
      between("<LivePurchases", "viewer={{"),
      /onHome=\{fromHome\?\.opened === "purchases" \? returnHome : undefined\}/,
    );
    assert.match(
      read("LivePurchases.tsx"),
      /if \(onHome && allocated === allocatedId && !opener\.current\) \{\s+onHome\(\);\s+return;/,
    );
  });

  it("opens Backlog on the change's own dates and view, until it is left", () => {
    assert.match(
      screen,
      /openHomeReport\("backlog"\);\s+if \("view" in from\) backlogChange\.compare\(from, from\.view\);/,
    );
    assert.match(
      shell,
      /leftBacklog = settings === "reports" && reportView !== "backlog";\s+useEffect\(\(\) => \{\s+if \(leftBacklog\) compareBacklogNow\(\);/,
    );
    for (const way of [
      between("const openHomeReport = ", "\n    });"),
      between("const goTo = ", "\n  };"),
      between("onOpenBacklogView=", "onOpenPmView="),
    ])
      assert.match(way, /compareBacklogNow\(\);/);
  });

  it("stamps the tab's history for a work order and for each report", () => {
    assert.match(
      shell,
      /openFromHome\(`work_order:\$\{id\}`, \(\) => openWorkOrder\(id\)\)/,
    );
    assert.match(screen, /onOpenOrder=\{openHomeOrder\}/);
    assert.match(screen, /openHomeReport\("backlog"\)/);
    assert.match(screen, /openHomeReport\("pm-compliance"\)/);
    // Opening the page clears every source, so Home's is set after it.
    assert.match(
      between("const openFromHome = ", "\n  };"),
      /openedScreens\("home", opened\);\s+open\(\);\s+setHomeSource\(/,
    );
  });

  it("returns through the browser's history, or the leave checks without it", () => {
    assert.match(
      between("const returnHome = ", "\n  };"),
      /if \(fromHome\?\.stamped\) history\.back\(\);\s+else guard\(\(\) => leavePage\(\(\) => setPage\("home"\)\)\);/,
    );
    assert.match(shell, /onHome=\{fromHome\?\.opened === "reports"/);
    assert.match(
      between("<WorkOrdersPage", "kept={{"),
      /label: t\("web\.home\.back"\),\s+onBack: returnHome,/,
    );
  });

  it("still offers Home after a work order opened from that report", () => {
    // From the overview, Backlog, PM compliance, Work, Cost, a custom report and a handover's records.
    assert.equal(shell.match(/fromHome: fromHome !== null,/g)?.length, 7);
    assert.doesNotMatch(
      shell,
      /showReportPlace\(reportSource\.place\);\s+return;/,
    );
    // The builder closes to its report without setPage, which forgets Home.
    assert.match(
      between("<ReportAuthoringPage", "onOpenReport="),
      /setReportPlace\(\{ kind: "report", siteId: site\.id \}\);\s+void viewer\.recheck\(\);/,
    );
    assert.match(
      shell,
      /if \(reportSource\.fromHome\)\s+setHomeSource\(\{\s+siteId: site\.id,\s+opened: "reports",/,
    );
  });

  it("opens each report on the records behind Home's own count", () => {
    assert.match(
      screen,
      /if \(from\)\s+backlog\.show\(\{\s+\.\.\.backlog\.view,\s+filters: from\.filters,\s+listed: null,/,
    );
    assert.match(
      screen,
      /pmCompliance\.openView\(\{\s+\.\.\.openingPmComplianceView,/,
    );
  });

  it("opens a pin's report from Home, with the way back on the report", () => {
    assert.match(
      screen,
      /onPinReport=\{pms\.may\.read \? openPinReport : undefined\}/,
    );
    const open = between("const openPinReport = ", "\n  };");
    assert.match(
      open,
      /backlog\.show\(report\.view\);\s+openHomeReport\("backlog"\);/,
    );
    assert.match(
      open,
      /pmCompliance\.openView\(report\.settings\);\s+openHomeReport\("pm-compliance"\);/,
    );
    assert.match(
      open,
      /openFromHome\("reports", \(\) => \{\s+setPage\("reports"\);\s+showSavedReport\(report\.report_id, null, report\.pinned\);/,
    );
    assert.match(
      between("<ReportPage", "<ReportAuthoringPage"),
      /onHome=\{fromHome\?\.opened === "reports" \? returnHome : undefined\}/,
    );
  });

  it("asks in the shell's one conversation, about the change on show", () => {
    assert.match(
      screen,
      /onAsk=\{\s+ask\.enabled\s+\? \(from\) => ask\.open\(homeChangeScope\(from\)\)\s+: undefined/,
    );
    assert.match(
      read("home/HomePage.tsx"),
      /const askHere = ai && !presenting \? onAsk : undefined;/,
    );
  });

  it("keeps the way back for a job Ask Hum cites", () => {
    const cited = between("const showAskedOrder = ", "\n  };");
    assert.match(cited, /askPage === "home"\) openHomeOrder\(orderId\);/);
    assert.match(
      cited,
      /!reportPage &&\s+reportView === "overview" &&\s+openOverviewOrder\s+\)\s+openOverviewOrder\(orderId\);/,
    );
  });
});
