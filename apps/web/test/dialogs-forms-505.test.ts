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
    assert.doesNotMatch(rule[0], /display: none|clip|position: absolute/);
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

  it("the shared auth Field uses hum-label and puts the error before help", () => {
    for (const path of ["auth/Field.tsx", "auth/FirstRunSheet.tsx"]) {
      const source = read(path);
      assert.match(source, /className="hum-label auth-label"/, path);
      const error = source.indexOf("<FieldError id=");
      const help = source.indexOf('className="auth-help-text"');
      assert.ok(
        error > 0 && help > error,
        `${path}: help sits above the error`,
      );
    }
    assert.doesNotMatch(read("auth.css"), /\.auth-label[\s,{]/);
  });

  it("stacks label, control, error and help 6px apart", () => {
    assert.match(
      read("primitives.css"),
      /\n\.hum-field \{\s*display: grid;\s*gap: 6px;/,
    );
    assert.match(
      read("work-orders.css"),
      /\n\.wo-time-field \{\s*display: grid;\s*gap: 6px;/,
    );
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
      // One destructive fill, never the primary (Dialogs (web) › Footer).
      assert.equal(confirm[0].match(/"hum-btn is-destructive"/g)?.length, 1);
      assert.doesNotMatch(confirm[0], /hum-btn--primary/);
    });
  }

  it("fills destructive buttons #D73431 with a white label in both themes", () => {
    const primitives = read("primitives.css");
    const rule = primitives.match(/\n\.hum-btn\.is-destructive \{[^}]*\}/);
    assert.ok(rule, "primitives.css has no .hum-btn.is-destructive rule");
    assert.match(rule[0], /--btn-bg: var\(--hum-redline-fill\)/);
    assert.match(rule[0], /--btn-fg: var\(--hum-white\)/);
    // Hover is #C52C2A (DESIGN.md › Hum accents), through @hum/tokens.
    assert.match(
      primitives,
      /is-destructive:hover[^{]*\{\s*--btn-bg: var\(--hum-redline-fill-hover\)/,
    );
    assert.match(
      readFileSync(
        new URL("../../../packages/tokens/tokens.css", import.meta.url),
        "utf8",
      ),
      /--hum-redline-fill-hover: #C52C2A;/i,
    );
    assert.match(
      primitives,
      /is-destructive:active[^{]*,\s*\.hum-btn\.is-destructive\.is-active \{\s*--btn-bg: var\(--hum-redline-text\)/,
    );
    // No sheet swaps the fill per theme (the dark redline is #FEA69C).
    const overrides = css
      .filter((path) =>
        /is-destructive(?![\w-])[^{,]*\{[^}]*--btn-(bg|fg)/.test(
          readFileSync(path, "utf8"),
        ),
      )
      .map(relative);
    assert.deepEqual(overrides, ["primitives.css"]);
  });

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

describe("the Locked badge chip (DESIGN.md Locked badge)", () => {
  it("draws a lock icon and the word through the Badge part", () => {
    const page = read("people/PeoplePage.tsx");
    assert.match(
      page,
      /<Badge icon="lock">\s*<span aria-hidden="true">\{peopleCopy\.lockedBadge\}<\/span>/,
    );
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
    const label = thread.match(
      /<label htmlFor=\{([^}]+)\} className="hum-label/,
    );
    assert.ok(label);
    assert.match(area[0], new RegExp(`id=\\{${label[1]}\\}`), "label names it");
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

  it("finds the heading of the page in front, not one waiting under it", async () => {
    const { pageHeading } = await import("../src/focus-return.ts");
    const heading = (covered: boolean, name = "") => ({
      name,
      tabIndex: 0,
      hasAttribute: () => false,
      closest: (at: string) => (at === "[hidden]" && covered ? {} : null),
    });
    const parts = heading(true, "Parts");
    const order = heading(false, "Replace the seal");
    const said = (inMain: unknown[], all = inMain) =>
      pageHeading({
        querySelectorAll: (at: string) => (at === "main h1" ? inMain : all),
      } as unknown as Document);
    assert.equal(said([parts, order]), order);
    assert.equal(order.tabIndex, -1, "a script may focus it");
    assert.equal(said([parts], [parts, order]), order);
    assert.equal(said([parts]), null);
  });

  it("the side sheet tells its owner which control asked to close", () => {
    const sheet = read("planner/WeekSheet.tsx");
    assert.match(
      sheet,
      /onClick=\{\(event\) => onClose\(event\.currentTarget\)\}/,
    );
    assert.match(sheet, /onCancel=[\s\S]*?activeElement[\s\S]*?onClose\(/);
  });

  it("Draft week's discard prompt hands focus back to whoever opened it", () => {
    const draft = read("planner/DraftWeek.tsx");
    assert.match(draft, /onClose=\{askToClose\}/);
    assert.match(draft, /onClick=\{\(\) => askToClose\(cancelRef\.current\)\}/);
    assert.match(draft, /from\?\.isConnected \? from : cancelRef\.current/);
    assert.doesNotMatch(
      draft,
      /else if \(asked\.current\) cancelRef\.current\?\.focus\(\)/,
    );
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

describe("field stacks measure 6px end to end (#653)", () => {
  it("the field error adds no paragraph margin to the 6px gap", () => {
    assert.match(
      read("work-orders.css"),
      /\.wo-time-field > \.hum-field-error \{\s*margin: 0;/,
    );
  });

  it("the sign-in field group stacks 6px apart", () => {
    assert.match(
      read("auth.css"),
      /\n\.auth-field-group \{\s*display: grid;\s*gap: 6px;/,
    );
  });

  it("the hold reason legend sits 6px above its radios (a legend is no flex item)", () => {
    const css = read("work-orders.css");
    assert.match(
      css,
      /\n\.wo-hold-reasons-fieldset \{[^}]*display: flex;[^}]*gap: 6px;/,
    );
    assert.match(
      css,
      /\n\.wo-hold-reasons-fieldset > legend \{\s*margin: 0 0 6px;\s*padding: 0;/,
    );
  });

  it("hold errors and help use the standard lines with no paragraph margin", () => {
    const hold = read("work-orders/HoldPanel.tsx");
    assert.doesNotMatch(hold, /wo-field-(?:error|help)/);
    assert.match(hold, /<p className="hum-field-help">\{words\.reasonListNote/);
    assert.match(
      read("work-orders.css"),
      /\n\.wo-hold-reasons-fieldset > \.hum-field-error,\n\.wo-hold-note-field > \.hum-field-error,\n\.wo-time-field > \.hum-field-error \{\s*margin: 0;/,
    );
  });

  it("field help is 12px / 17px like the error line", () => {
    const help = read("primitives.css").match(/\n\.hum-field-help \{([^}]*)\}/);
    const rule = help?.[1] ?? "";
    assert.match(rule, /font-size: var\(--helper-size\);/);
    assert.match(rule, /line-height: 17px;/);
  });

  it("settings and hold reason labels use hum-label", () => {
    const offenders = tsx.filter((path) =>
      /className="(?![^"]*\bhum-label\b)[^"]*\bwo-field-label\b/.test(
        readFileSync(path, "utf8"),
      ),
    );
    assert.deepEqual(offenders.map(relative), []);
  });
});
