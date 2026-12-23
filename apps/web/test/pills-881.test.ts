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
    assert.match(
      read("planner/BreakIn.tsx"),
      /color="redline" icon="break-in"/,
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

describe("Record header A on the web work order page (#881)", () => {
  const page = read("work-orders/WorkOrdersPage.tsx");
  const idLine = (() => {
    const at = page.indexOf('<div className="wo-title-block">');
    assert.ok(at >= 0, "the title block");
    return page.slice(at, page.indexOf("</p>", at));
  })();

  it("puts the status pill on the ID line, straight after the ID", () => {
    const order = [
      "hum-tag-id",
      "<StatusPill status={order.status} />",
      "wo-unplanned",
      "<BreakInPill />",
      "wo-priority-chip",
    ].map((part) => idLine.indexOf(part));
    assert.ok(
      order.every((at) => at >= 0),
      String(order),
    );
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
  });

  it("takes the status pill out of the status block and the cancelled block", () => {
    assert.doesNotMatch(
      body("work-orders/WorkOrdersPage.tsx", "StatusBlock"),
      /StatusPill/,
    );
    assert.doesNotMatch(
      body("work-orders/WorkOrdersPage.tsx", "CancelledBlock"),
      /<Badge|StatusPill/,
    );
  });

  it("drops the rail's read-only Status row: the ID line already shows it", () => {
    const rail = body("work-orders/WorkOrdersPage.tsx", "WorkOrderRail");
    assert.doesNotMatch(rail, /StatusPill/);
    assert.doesNotMatch(rail, /label=\{words\.status\}/);
  });

  it("keeps the readiness pill in the status block", () => {
    assert.match(
      body("work-orders/WorkOrdersPage.tsx", "StatusBlock"),
      /<Badge color="amber">\{readinessCopy\.notReady\}<\/Badge>/,
    );
  });

  it("is a wrapping row of centred items, 8px apart, in a block with 6px lines", () => {
    const css = read("work-orders.css");
    const rule = (selector: string) => {
      const at = css.indexOf(`${selector} {`);
      assert.ok(at >= 0, selector);
      return css.slice(at, css.indexOf("}", at));
    };
    const meta = rule(".wo-meta");
    assert.match(meta, /display: flex;/);
    assert.match(meta, /align-items: center;/);
    assert.match(meta, /flex-wrap: wrap;/);
    assert.match(meta, /gap: var\(--space-sm\);/);
    assert.match(rule(".wo-title-block"), /gap: 6px;/);
  });

  it("loads as a 64x12 ID bar and an 88x22 pill bar on the same line", () => {
    const skeleton = read("work-orders/RecordSkeleton.tsx");
    assert.match(
      skeleton,
      /<span className="wo-meta">\s*<span className="hum-skeleton wo-skel-id" \/>\s*<span className="hum-skeleton wo-skel-pill" \/>\s*<\/span>\s*<span className="hum-skeleton wo-skel-title" \/>/,
    );
    const css = read("work-orders.css");
    assert.match(
      css,
      /\.hum-skeleton\.wo-skel-id \{\s*width: 64px;\s*height: 12px;/,
    );
    assert.match(
      css,
      /\.hum-skeleton\.wo-skel-pill \{\s*width: 88px;\s*height: 22px;/,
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
