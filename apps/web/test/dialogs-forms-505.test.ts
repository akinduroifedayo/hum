import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The #505 web dialogs and forms bundle (#653 #654 #656 #657 #658 #679):
// DESIGN.md Core Primitives › Inputs and › Optional fields, the Section title
// type role ("sheet titles, dialog titles") and the focus-return rule shared
// by People & roles, Request triage and Notifications.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const mobile = (path: string) =>
  readFileSync(new URL(`../../mobile/src/${path}`, import.meta.url), "utf8");

function filesUnder(dir: string, ext: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, ext);
    return name.endsWith(ext) ? [path] : [];
  });
}
const relative = (path: string) => path.slice(src.length);
const tsx = filesUnder(src, ".tsx");
const css = filesUnder(src, ".css");

describe("one field label style (#653)", () => {
  it("defines hum-label as the Row title role in the primitives", () => {
    const rule = read("primitives.css").match(/\n\.hum-label \{[^}]*\}/);
    assert.ok(rule, "primitives.css has no .hum-label rule");
    assert.match(rule[0], /--type-row-title-size/);
    assert.match(rule[0], /--type-row-title-weight/);
  });

  it("uses hum-label instead of the four local label styles", () => {
    const local =
      /className=(?:"|\{`)[^"`]*\b(at-label|co-label|hum-field-label|wo-hold-note-label)\b/;
    const offenders = tsx
      .filter((path) => local.test(readFileSync(path, "utf8")))
      .map(relative);
    assert.deepEqual(offenders, []);
    const rules = css
      .filter((path) =>
        /\.(at-label|co-label|wo-hold-note-label) \{|\.wo-time-field > label/.test(
          readFileSync(path, "utf8"),
        ),
      )
      .map(relative);
    assert.deepEqual(rules, []);
  });

  it("sets the field error to 12px / 17px in the primitives", () => {
    const rule = read("primitives.css").match(/\n\.hum-field-error \{[^}]*\}/);
    assert.ok(rule, "primitives.css has no .hum-field-error rule");
    assert.match(rule[0], /font-size: 12px/);
    assert.match(rule[0], /line-height: 17px/);
  });

  it("labels the hold panel's time fields with hum-label", () => {
    const hold = read("work-orders/HoldPanel.tsx");
    assert.doesNotMatch(hold, /<label htmlFor=\{(hours|minutes)Id\}>/);
  });

  it("keeps the help line when an error shows, as Row does", () => {
    for (const path of [
      "documents/DocumentDialog.tsx",
      "labels/CodeDialog.tsx",
    ]) {
      const source = read(path);
      assert.doesNotMatch(
        source,
        /\{problem \?\? /,
        `${path} swaps its help line for the error`,
      );
      assert.doesNotMatch(source, /problem \? "hum-field-error" :/, path);
    }
  });
});

describe("confirmations follow Dialogs (web) (#654)", () => {
  // DESIGN.md Dialogs (web), Exception 1 (#700): a confirmation inside a
  // dialog or side sheet stays inline but keeps the dialog's parts.
  for (const path of [
    "documents/DocumentDialog.tsx",
    "planner/DraftWeek.tsx",
  ]) {
    it(`${path} keeps its in-dialog confirmation inline with the dialog's parts`, () => {
      const source = read(path);
      assert.doesNotMatch(source, /<Modal\b/, `${path} stacks a second Modal`);
      const confirm = source.match(
        /role="alertdialog"[\s\S]*?\n {4,6}<\/(?:section|div)>/,
      );
      assert.ok(confirm, `${path}: no inline alertdialog`);
      assert.match(confirm[0], /aria-labelledby=/, "labelled by its title");
      assert.match(confirm[0], /hum-type-title-section/, "Section title");
      assert.match(confirm[0], /"Escape"/, "Esc cancels it");
    });
  }

  it("the Draft week Discard reads as destructive", () => {
    const source = read("planner/DraftWeek.tsx");
    assert.match(
      source,
      /className="hum-btn is-destructive"[^<]*\{words\.discard\}/,
    );
  });

  it("the Documents Use version confirmation is a 480 Modal", () => {
    const source = read("documents/WorkOrderDocuments.tsx");
    assert.doesNotMatch(source, /role="alertdialog"/);
    assert.match(source, /<Modal\b[^>]*\s+width=\{480\}/);
  });

  it("drops the standalone dialogs in Sites, People and Request links", () => {
    for (const path of [
      "sites/SiteForm.tsx",
      "people/PersonPage.tsx",
      "requests/RequestLinksPage.tsx",
    ]) {
      assert.doesNotMatch(read(path), /<dialog\b/, path);
      assert.match(read(path), /<Modal\b/, `${path} has no shared Modal`);
    }
  });
});

describe("dialog titles use title-section (#656)", () => {
  const titles: [string, RegExp][] = [
    ["planner/WeekSheet.tsx", /<h2\s+id=\{labelledBy\}[^>]*>/],
    ["planner/WeekLockDialogs.tsx", /<h2\s+id="wk-lock-title"[^>]*>/],
    ["planner/WeekLockDialogs.tsx", /<h2\s+id="wk-unlock-title"[^>]*>/],
    [
      "labels/PrintLabels.tsx",
      /<h2\s+id=\{titleId\}>\{words\.title\}|<h2\s+id=\{titleId\}\s+className="[^"]*">\s*\{words\.title\}/,
    ],
    [
      "notifications/PushModeSection.tsx",
      /<h2\s+id="notif-push-off-title"[^>]*>/,
    ],
  ];
  for (const [path, title] of titles) {
    it(`${path} ${title.source.slice(0, 30)}`, () => {
      const found = read(path).match(title);
      assert.ok(found, `${path}: title not found`);
      assert.match(found[0], /hum-type-title-section/);
    });
  }

  it("the shared Modal title keeps the title-section size", () => {
    const rule = read("asset-types.css").match(/\n\.at-dialog-title \{[^}]*\}/);
    assert.doesNotMatch(rule?.[0] ?? "", /font-size/);
  });

  it("no web dialog title reads the 18px dialog size", () => {
    const uses = css
      .filter((path) => {
        const sheet = readFileSync(path, "utf8");
        return /(title|head)[^{]*\{[^}]*--dialog-title-size/.test(sheet);
      })
      .map(relative);
    assert.deepEqual(uses, []);
  });
});

describe("comment composer follows Core Primitives › Inputs (#657)", () => {
  const thread = read("comments/Thread.tsx");
  it("is a hum-input with a visible label", () => {
    const area = thread.match(/<textarea[\s\S]*?\/>/);
    assert.ok(area);
    assert.match(area[0], /className="hum-input\b/);
    assert.match(area[0], /id=\{/);
    assert.doesNotMatch(area[0], /aria-label=/);
    assert.match(thread, /<label htmlFor=\{[^}]+\} className="hum-label/);
  });

  it("keeps the strong border and small radius out of its own sheet", () => {
    const rule = read("comments/comments.css").match(
      /\.comment-compose textarea \{[^}]*\}/,
    );
    assert.ok(rule);
    assert.doesNotMatch(rule[0], /--radius-sm|--border-strong/);
  });

  it("uses the secondary button for Cancel, not a link style", () => {
    const cancel = thread.match(
      /<button[^>]*className="([^"]*)"[^>]*onClick=\{closeEdit\}/,
    );
    assert.ok(cancel);
    assert.match(cancel[1] ?? "", /hum-btn hum-btn--secondary/);
  });
});

describe("optional fields read <Label> (optional) (#658)", () => {
  it("no web label adds · optional or an Optional help line", () => {
    const offenders = tsx
      .filter((path) => {
        const source = readFileSync(path, "utf8");
        return (
          /· \{words\.optional\}/.test(source) ||
          /help=\{words\.optional\}/.test(source)
        );
      })
      .map(relative);
    assert.deepEqual(offenders, []);
  });

  it("the phone close-out names its note and reason as optional labels", () => {
    const sheet = mobile("work-orders/CloseOutSheet.tsx");
    assert.doesNotMatch(
      sheet,
      /title=\{words\.note\} trail=\{words\.optional\}/,
    );
    assert.doesNotMatch(
      sheet,
      /reason === "other" \? words\.required : words\.optional/,
    );
  });
});

describe("dialogs give focus back to their opener (#679)", () => {
  it("restores focus only when it fell to the page", async () => {
    const { restoreFocus } = await import("../src/focus-return.ts");
    const focused: string[] = [];
    const opener = { isConnected: true, focus: () => focused.push("opener") };
    const body = { isConnected: true };
    assert.equal(restoreFocus(opener, { activeElement: body, body }), true);
    assert.equal(restoreFocus(opener, { activeElement: null, body }), true);
    const field = { isConnected: true };
    assert.equal(restoreFocus(opener, { activeElement: field, body }), false);
    const gone = { isConnected: false, focus: () => focused.push("gone") };
    assert.equal(restoreFocus(gone, { activeElement: body, body }), false);
    assert.equal(restoreFocus(null, { activeElement: body, body }), false);
    assert.deepEqual(focused, ["opener", "opener"]);
  });

  it("falls back to the page heading when the opener is gone", async () => {
    const { restoreFocus } = await import("../src/focus-return.ts");
    const focused: string[] = [];
    const body = { isConnected: true };
    const gone = { isConnected: false, focus: () => focused.push("gone") };
    const heading = { isConnected: true, focus: () => focused.push("heading") };
    assert.equal(
      restoreFocus(gone, { activeElement: body, body }, () => heading),
      true,
    );
    const field = { isConnected: true };
    assert.equal(
      restoreFocus(gone, { activeElement: field, body }, () => heading),
      false,
    );
    assert.equal(
      restoreFocus(gone, { activeElement: body, body }, () => null),
      false,
    );
    assert.deepEqual(focused, ["heading"]);
    assert.match(read("modal-dialog.ts"), /restoreFocus\(.*pageHeading/);
  });

  it("every dialog opened on mount goes through useModalDialog", () => {
    // These open and close one long-lived <dialog> from state and give focus
    // back by hand when they close.
    const byHand = new Set([
      "audit/ExportDialog.tsx",
      "locations/MoveDialog.tsx",
      "notifications/PushModeSection.tsx",
      "planner/PlannerWeekPage.tsx",
    ]);
    const offenders = tsx
      .filter((path) => readFileSync(path, "utf8").includes(".showModal()"))
      .map(relative)
      .filter((path) => !byHand.has(path));
    assert.deepEqual(offenders, []);
  });
});
