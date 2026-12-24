import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// #881: every web status pill (an icon and a word naming a state) is the
// copied Badge part; the old per-screen pill drawings are gone. The record
// header shows the work order's status once, on the ID line (Record header A).

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ["ui", "ui-proof"].includes(entry.name) && dir === src
        ? []
        : filesUnder(path);
    return /\.(tsx?|css)$/.test(entry.name) ? [path] : [];
  });
}

/** The body of the first function or component named `name`. */
function body(file: string, name: string): string {
  const text = read(file);
  const at = text.search(new RegExp(`function ${name}\\b`));
  assert.ok(at >= 0, `${file} has ${name}`);
  const next = text.slice(at + 1).search(/\n(?:export )?function /);
  return next < 0 ? text.slice(at) : text.slice(at, at + 1 + next);
}

describe("status pills are the Badge part (#881)", () => {
  const OLD =
    /\b(?:wo-pill|wk-pill|req-pill|req-state|req-refusal-pill|access-pill|lock-pill|guest-pill|guest-badge|inbox-pill|late-chip|hum-pill|flg-pill|mail-pill|pw-overload-pill|asset-state|doc-badge)\b(?![-"])/;

  it("leaves no old pill class in any screen's markup or CSS", () => {
    const offenders = filesUnder(src).filter((file) =>
      OLD.test(readFileSync(file, "utf8")),
    );
    assert.deepEqual(
      offenders.map((file) => relative(src, file)),
      [],
    );
  });

  it("draws each pill through Badge", () => {
    for (const file of [
      "work-orders/WorkOrderStatusPill.tsx",
      "requests/StatePill.tsx",
      "locations/AssetStatePill.tsx",
      "flags/FlagsUI.tsx",
      "conflicts/SheetParts.tsx",
      "conflicts/ConflictInboxPage.tsx",
      "planner/BreakIn.tsx",
      "planner/DraftWeek.tsx",
      "planner/PlannerWeekPage.tsx",
      "work-orders/HoldPanel.tsx",
      "work-orders/WorkOrdersPage.tsx",
      "requests/RequestLinksPage.tsx",
      "requests/Frame.tsx",
      "requests/StatusPage.tsx",
      "requests/RequestViewPage.tsx",
      "requests/TriagePage.tsx",
      "people/PeoplePage.tsx",
      "people/PersonPage.tsx",
      "labour/TimeSheetExportDialog.tsx",
      "guest/GuestShell.tsx",
      "documents/DocumentDialog.tsx",
      "documents/DocumentsSection.tsx",
      "mail-service/MailServicePage.tsx",
      "shell/States.tsx",
    ])
      assert.match(
        read(file),
        /import \{ Badge[^}]*\} from "@\/badge\.tsx";/,
        file,
      );
  });

  it("keeps each record type's meaning: its word, icon shape and colour role", () => {
    const wo = read("work-orders/WorkOrderStatusPill.tsx");
    assert.match(wo, /icon=\{workOrderStatusIcon\[status\]\}/);
    assert.match(wo, /amber: "amber"/);
    assert.match(wo, /lock: "neutral"/);
    const request = read("requests/StatePill.tsx");
    assert.match(request, /approved: "clear"/);
    assert.match(request, /sent: "focus"/);
    assert.match(request, /rejected: "neutral"/);
    assert.match(read("shell/States.tsx"), /<Badge color="redline"/);
    // Break-in keeps its redline on the week's own blocks and tiles, and is
    // quiet text in the Schedule changes list (#1359).
    const breakIn = read("planner/BreakIn.tsx");
    assert.match(
      breakIn,
      /className="wk-tile-breakin">\s*<Icon id="break-in" size=\{iconSize\.compact\} \/>/,
    );
    assert.match(breakIn, /<Badge icon="break-in" className="pill-start">/);
    assert.match(
      read("planner-week.css"),
      /\n\.wk-tile-breakin \{[^}]*color: var\(--signal-redline-text\);/,
    );
  });

  it("leaves a screen rule nothing to override: the hooks only place the pill", () => {
    const css = read("primitives.css");
    for (const hook of [".pill-start", ".pill-end"]) {
      const at = css.indexOf(`${hook} {`);
      assert.ok(at >= 0, hook);
      const rule = css.slice(at, css.indexOf("}", at));
      assert.match(rule, /^\s*\S+ \{\s*justify-self: (?:start|end);\s*$/);
    }
  });
});

describe("the status shows once on the web work order page (#881, #1345)", () => {
  const css = read("work-orders.css");
  const rule = (selector: string) => {
    const at = css.indexOf(`\n${selector} {`);
    assert.ok(at >= 0, selector);
    return css.slice(at, css.indexOf("}", at));
  };

  it("puts the status on the ID line, straight after the ID", () => {
    const title = body("work-orders/RecordPanels.tsx", "RecordTitle");
    const order = [
      '<p className="nq-record-meta">',
      "{codeOf(order)}",
      "<StatusPill status={order.status} />",
      "{header.chip}",
      "web.workOrders.unplanned",
      "web.orderPage.breakIn",
      "</p>",
    ].map((part) => title.indexOf(part));
    assert.ok(
      order.every((at) => at >= 0),
      String(order),
    );
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
  });

  it("draws no second pill in the details or the cancelled block", () => {
    assert.doesNotMatch(
      body("work-orders/RecordPanels.tsx", "RecordDetails"),
      /<Badge|StatusPill/,
    );
    assert.doesNotMatch(
      body("work-orders/WorkOrdersPage.tsx", "CancelledBlock"),
      /<Badge|StatusPill/,
    );
  });

  it("says how many checks aren't met in their own panel, once", () => {
    assert.match(
      body("work-orders/RecordPanels.tsx", "ChecksPanel"),
      /web\.orderPage\.checksNotMet/,
    );
    assert.doesNotMatch(
      body("work-orders/HoldPanel.tsx", "HoldPanel"),
      /unmet|readiness/i,
    );
  });

  it("is a wrapping row of centred items", () => {
    for (const [selector, gap] of [
      [".nq-record-meta", "gap: 2px 14px;"],
      [".wo-meta", "gap: var(--space-sm);"],
    ] as const) {
      const meta = rule(selector);
      for (const part of [
        "display: flex;",
        "align-items: center;",
        "flex-wrap: wrap;",
        gap,
      ])
        assert.ok(meta.includes(part), `${selector} ${part}`);
    }
    assert.match(rule(".wo-title-block"), /gap: 6px;/);
  });

  it("loads as a title bar over one bar for the line under it", () => {
    assert.match(
      body("work-orders/RecordSkeleton.tsx", "TitleSkeleton"),
      /className="nq-record-title nq-skeleton-title" aria-hidden="true">\s*<span className="hum-skeleton" \/>\s*<span className="hum-skeleton" \/>\s*<\/div>/,
    );
  });
});

describe("Break-in is quiet text on Work Orders (#1345)", () => {
  it("draws no pill for it in the list or on the record", () => {
    for (const file of filesUnder(join(src, "work-orders")))
      assert.doesNotMatch(readFileSync(file, "utf8"), /BreakInPill/, file);
    assert.equal(
      read("work-orders/WorkOrdersPage.tsx").match(
        /breakIn\.has\(w\.id\) \? \(\s*<span>\{t\("web\.orderPage\.breakIn"\)\}<\/span>/g,
      )?.length,
      2,
    );
  });
});

describe("status size and whole labels (#881 C6)", () => {
  const badge = read("ui/badge.tsx");
  const status = badge.match(/status: "([^"]*)"/)?.[1]?.split(" ") ?? [];

  it("draws a status's word at 13px / 500 on an 18px line", () => {
    assert.ok(status.includes("text-[13px]/[18px]"));
    assert.ok(status.includes("font-medium"));
  });

  it("is an icon and a word, with no pill, fill or outline", () => {
    assert.deepEqual(
      status.filter((name) => /^(bg|rounded|shadow|border|p[xy]?)-/.test(name)),
      [],
    );
    assert.match(badge, /amber: "text-signal-amber-text"/);
  });

  it("wraps a long label once it fills its line", () => {
    assert.match(badge, /wrap\s*\?\s*"min-w-0 whitespace-normal"/);
    // A least height, not a fixed one, so the second line has room.
    assert.ok(status.includes("min-h-4.5"));
    assert.deepEqual(
      status.filter((name) => /^h-/.test(name)),
      [],
    );
  });

  it("keeps the planner's Not ready label whole, wrapping when it is long", () => {
    const draft = read("planner/DraftWeek.tsx");
    assert.doesNotMatch(draft, /<Badge[^>]*\btruncate\b/);
    assert.equal(
      draft.match(/<Badge color="amber" wrap className="pill-start">/g)?.length,
      2,
    );
  });
});

describe("a held work order shows On hold once on the web record (#881 product call 3)", () => {
  it("lets the hold panel leave its pill out, and keeps it by default", () => {
    const panel = body("work-orders/HoldPanel.tsx", "HoldPanel");
    assert.match(panel, /pill = true/);
    assert.match(panel, /\{pill \? \(\s*<Badge color="amber" icon="hold">/);
  });

  it("leaves it out on the record, where the ID line already shows it", () => {
    assert.match(
      read("work-orders/WorkOrdersPage.tsx"),
      /<HoldPanel panel=\{holdPanel\} pill=\{false\} \/>/,
    );
  });
});
