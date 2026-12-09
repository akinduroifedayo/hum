import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Settings › Mail service (#413), design review on #744. DESIGN.md › Mail
// service (#413): the *Narrow web, 200%* and *No connection* rows of its state
// table, and Components › Dialogs (web) with the #721 narrow confirm sheet.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const page = read("mail-service/MailServicePage.tsx");
const mailCss = bare(read("mail-service.css"));
const dialogCss = bare(read("asset-types.css"));

/** The source of the function or component that starts at `marker`. */
const fn = (source: string, marker: string) => {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `${marker} is in the source`);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start, end);
};

/** The bodies of every `@media <query> {` block in `css`. */
const mediaBlocks = (css: string, query: string) => {
  const blocks: string[] = [];
  let at = css.indexOf(`@media ${query} {`);
  while (at >= 0) {
    let depth = 1;
    let i = at + `@media ${query} {`.length;
    const from = i;
    while (depth > 0 && i < css.length) {
      if (css[i] === "{") depth++;
      if (css[i] === "}") depth--;
      i++;
    }
    blocks.push(css.slice(from, i - 1));
    at = css.indexOf(`@media ${query} {`, i);
  }
  return blocks;
};
const rule = (block: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    block.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ??
    ""
  );
};
/** The narrow (max-width: 767px) rules for `.at-confirm-sheet` from #721. */
const confirmSheet = () =>
  mediaBlocks(dialogCss, "(max-width: 767px)").find((b) =>
    b.includes(".at-dialog.at-confirm-sheet"),
  ) ?? "";

describe("below 768px the mail service confirms in the #721 bottom sheet", () => {
  it("the shared sheet anchors at the bottom and stacks the buttons, action on top", () => {
    const block = confirmSheet();
    assert.ok(block, "asset-types.css styles .at-confirm-sheet below 768px");
    assert.match(
      rule(block, ".at-dialog.at-confirm-sheet"),
      /inset:\s*auto 0 0/,
    );
    const foot = rule(block, ".at-confirm-sheet .at-dialog-foot");
    assert.match(foot, /flex-direction:\s*column-reverse/);
    assert.match(foot, /align-items:\s*stretch/);
    assert.match(
      rule(block, ".at-confirm-sheet .at-dialog-foot .hum-btn"),
      /width:\s*100%/,
    );
  });

  it("Turn off… uses that sheet, with Turn off and delete settings on top", () => {
    const dialog = fn(page, "function TurnOffDialog");
    const modal = dialog.match(/<Modal\s[\s\S]*?className="([^"]*)"/)?.[1];
    assert.ok(
      modal?.split(/\s+/).includes("at-confirm-sheet"),
      `TurnOffDialog's Modal takes at-confirm-sheet (got "${modal}")`,
    );
    // column-reverse puts the last button on top: Keep stays first in order.
    assert.ok(
      dialog.indexOf("{words.keep()}") < dialog.indexOf("{words.confirm()}"),
    );
    assert.doesNotMatch(mailCss, /\.mail-dialog[^{]*\.at-dialog-foot/);
  });

  it("the leave prompt for unsaved mail settings uses that sheet", () => {
    const shell = read("shell/Shell.tsx");
    assert.match(shell, /<LeaveDialog\s+intro=\{leaveIntro\(/);
    assert.match(read("leave-guard.ts"), /"mail-service"/);
    const leave = fn(
      read("priority/PrioritySettingsPage.tsx"),
      "export function LeaveDialog(",
    );
    assert.match(leave, /<Modal\s[\s\S]*?className="at-confirm-sheet"/);
  });
});

describe("Port and Security at 200% (Narrow web, 200%)", () => {
  // 200% on a wide window (1280px and up) lays out at 640 CSS px or more in
  // the compact layout; a phone-width window stays under 640, still paired.
  it("stack in the compact layout from 640 CSS px", () => {
    const stacked = mediaBlocks(mailCss, "(min-width: 640px)")
      .map((b) => rule(b, ".is-compact .mail-pair"))
      .find((r) => r !== "");
    assert.ok(stacked, "a (min-width: 640px) rule restyles the compact pair");
    assert.match(stacked, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
  });

  it("stay paired at narrow web widths", () => {
    assert.match(
      rule(mailCss, ".mail-pair"),
      /grid-template-columns:\s*120px minmax\(0,\s*1fr\)/,
    );
    for (const query of ["(max-width: 720px)", "(max-width: 767px)"]) {
      for (const block of mediaBlocks(mailCss, query))
        assert.doesNotMatch(block, /\.mail-pair/);
    }
  });
});

describe("offline before the settings load, the tray shows no meta", () => {
  it("a failed load reports an unknown status to the Shell", () => {
    const load = page.slice(
      page.indexOf("const load = useCallback("),
      page.indexOf("useEffect(load, [load]);"),
    );
    const failed = load.slice(load.indexOf("onFailure(result.error)"));
    assert.match(failed, /status\.current\(null\)/);
    assert.match(
      page,
      /onStatus: \(view: MailServiceView \| null\) => void;/,
      "onStatus takes null for a status that isn't known",
    );
  });

  it("the Shell's tray meta follows that unknown status", () => {
    const shell = read("shell/Shell.tsx");
    assert.match(
      shell,
      /\(view: MailServiceView \| null\) =>\s*setMailTray\(\{ siteId: site\.id, meta: mailServiceTray\(view\) \}\)/,
    );
  });
});

describe("the no-connection note is the spec's one line", () => {
  it("shows the offline sentence with no separate No connection title", () => {
    const form = page.slice(page.indexOf("{!online ? ("));
    const note = form.slice(0, form.indexOf("</fieldset>"));
    assert.match(note, /<SheetNote[\s\S]*?body=\{words\.offline\(\)\}/);
    assert.doesNotMatch(note, /title=/);
    assert.doesNotMatch(note, /noConnection/);
  });

  it("SheetNote leaves the title paragraph out when there is no title", () => {
    const sheetNote = fn(read("auth/Field.tsx"), "export function SheetNote(");
    assert.match(sheetNote, /title\?: string;/);
    assert.match(sheetNote, /\{title \? \(?\s*<p className="auth-note-title">/);
  });
});
