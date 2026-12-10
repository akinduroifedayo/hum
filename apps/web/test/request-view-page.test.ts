import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// DESIGN.md "Read-only request view (#706)": the page's wiring and states.
// The rules are tested in request-view-model.test.ts; these checks read the
// page's and the shell's source, since tests can't import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const page = read("requests/RequestViewPage.tsx");
const shell = read("shell/Shell.tsx");
const css = read("request-view.css");
const guestShell = read("guest/GuestShell.tsx");

/** The text from `start` up to the next top-level function. */
function fn(source: string, start: string): string {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `${start} not found`);
  const end = source.indexOf("\nfunction ", at + start.length);
  return source.slice(at, end > 0 ? end : undefined);
}

describe("who reaches the page", () => {
  it("routes request targets through requestRoute: Planners keep Triage", () => {
    const target = shell.slice(
      shell.indexOf('case "request": {'),
      shell.indexOf('case "conflicts":'),
    );
    assert.match(target, /requestRoute\(session, !!workOrders\?\.triage\)/);
    assert.match(
      target,
      /route === "triage"[\s\S]*setRequestsOpening\(target\.id\)/,
    );
    assert.match(target, /setRequestView\(/);
    assert.match(target, /commentId: target\.commentId \?\? null/);
  });

  it("checks the site again every time the page opens, email links included", () => {
    const top = fn(page, "export function RequestViewPage(");
    assert.match(top, /requestRoute\(session, false\) === "refused"/);
    assert.match(top, /open\.kind === "email"/);
  });

  it("a request missing from the open site's list is the refusal (S5)", () => {
    const view = fn(page, "function RequestView(");
    assert.match(view, /if \(refused\)\s+return \(?\s*<RequestRefused/);
  });
});

describe("a Guest's request link", () => {
  it("shows S5, never looks the request up, and Back opens Today", () => {
    // Roles rule 8: a Guest reads only their own work orders. The guest shell
    // used to ignore the link and land on Today with no refusal.
    assert.match(
      guestShell,
      /link\?\.kind === "notification" && link\.request !== undefined/,
    );
    assert.match(
      guestShell,
      /requestLink \? \(\s*<RequestRefused\s+onBack=\{\(\) => setRequestLink\(false\)\}/,
    );
    assert.ok(!guestShell.includes("notificationsApi"));
    assert.match(css, /\.guest-main \.rv-page \{\s*grid-column: auto;/);
  });
});

describe("what a reader never sees", () => {
  it("has no triage action, key, suggestion or primary button", () => {
    assert.ok(
      !/\bdecide\(/.test(page),
      "a triage decision on the read-only page",
    );
    for (const word of [
      "aria-keyshortcuts",
      "hum-btn--primary",
      "suggestion",
      "Likely",
      "to_requester",
    ])
      assert.ok(!page.includes(word), `${word} on the read-only page`);
  });

  it("S5 names no site, asset, place or request and starts focus on Back", () => {
    const refused = fn(page, "export function RequestRefused(");
    for (const name of [
      "request.",
      "asset",
      "site.",
      "place",
      "words.crumb",
      "subject",
    ])
      assert.ok(!refused.includes(name), `${name} in the refusal`);
    assert.match(
      refused,
      /useEffect\(\(\) => back\.current\?\.focus\(\), \[\]\)/,
    );
    assert.match(refused, /requestsCopy\.noAccessTitle/);
    assert.match(refused, /requestsCopy\.noAccessBody/);
    assert.match(refused, /<h1/);
  });
});

describe("states", () => {
  it("S1 is a static skeleton whose one h1 is Loading request", () => {
    const skeleton = fn(page, "function SheetSkeleton(");
    assert.match(skeleton, /aria-busy="true"/);
    assert.match(skeleton, /<h1 className="sr-only">\{words\.loading\}<\/h1>/);
  });

  it("S1 takes #147's timing: no skeleton bar before 300ms, the h1 and back link at once", () => {
    const due = fn(page, "function useSkeletonDue(");
    assert.match(due, /useState\(false\)/);
    assert.match(
      due,
      /setTimeout\(\(\) => setDue\(true\), SKELETON_DELAY_MS\)/,
    );
    assert.match(due, /clearTimeout/);
    // Every skeleton bar on the page sits behind the delay.
    for (const name of ["CrumbSkeleton", "SheetSkeleton", "RailSkeleton"]) {
      const body = fn(page, `function ${name}(`);
      assert.match(body, /const due = useSkeletonDue\(\);/, name);
      assert.ok(
        body.indexOf("due") < body.indexOf("hum-skeleton"),
        `${name} draws a bar before the delay`,
      );
    }
    const bars = page.match(/className="hum-skeleton/g) ?? [];
    assert.equal(
      bars.length,
      1 + 4 + 3,
      "a skeleton bar outside the delayed parts",
    );
    // The hidden h1 is outside the delay.
    const sheet = fn(page, "function SheetSkeleton(");
    assert.ok(sheet.indexOf("words.loading") < sheet.indexOf("due ?"));
  });

  it("S2 and S3's nothing-loaded state are the shared error block with the page's h1", () => {
    const blocks = page.match(/<LoadFailed\b[\s\S]*?\/>/g) ?? [];
    assert.equal(blocks.length, 2);
    for (const block of blocks) {
      assert.match(block, /level=\{1\}/);
      assert.match(block, /title=\{words\.failedTitle\}/);
      assert.match(block, /offline=/);
      assert.match(block, /onRetry=/);
      assert.match(block, /<StillFailing/);
    }
  });

  it("S2 shows no rail and names only Request in the crumb", () => {
    const view = fn(page, "function RequestView(");
    const failed = view.slice(view.indexOf('view.kind === "offline"'));
    assert.match(failed, /crumb=\{words\.request\}/);
    assert.ok(
      !failed.slice(0, failed.indexOf("<LoadFailed")).includes("rail="),
    );
  });

  it("S2 online replaces a shown request: only the error shows, the draft is kept out of sight", () => {
    const view = fn(page, "function RequestView(");
    assert.match(
      view,
      /\{errorSheet\}\s*<div\s+hidden=\{errorSheet !== null\}/,
    );
    assert.match(view, /draft && kept \? <p>\{words\.draftKept\}<\/p> : null/);
    const shown = fn(page, "function ShownRequest(");
    assert.ok(!shown.includes('role="alert"'), "an error banner over old data");
    assert.ok(!shown.includes("words.failedTitle"));
    assert.match(css, /\.rv-kept \{\s*display: contents;/);
  });

  it("S5's card counts its padding inside its width, so it fits at 375", () => {
    const body = css.slice(css.indexOf(".rv-refused-body {"));
    const rule = body.slice(0, body.indexOf("}"));
    assert.match(rule, /width: 100%;/);
    assert.match(rule, /box-sizing: border-box;/);
  });

  it("S3 with the request shown keeps it with the offline note and its draft line", () => {
    const shown = fn(page, "function ShownRequest(");
    assert.match(shown, /words\.offlineShowing\(/);
    assert.match(shown, /draft \? <p>\{words\.offlineDraft\}<\/p> : null/);
  });

  it("an email link's failure counts toward the third-failure line and retries the whole open", () => {
    const email = fn(page, "function EmailOpen(");
    assert.match(email, /emailOpenState\(result\.error\)/);
    assert.match(email, /setAttempt\(\(n\) => n \+ 1\)/);
    assert.match(email, /<RequestRefused/);
  });
});

describe("thread and landing", () => {
  it("opens the request's thread with the request helper and keeps a draft flag", () => {
    const shown = fn(page, "function ShownRequest(");
    assert.match(shown, /useRecordActivity\("request", request\.id/);
    assert.match(shown, /helper=\{helper\}/);
    assert.match(shown, /onDraftChange=\{setDraft\}/);
  });

  it("lands on a mention: All, Activity, side sheet at 768–1279, announced", () => {
    const shown = fn(page, "function ShownRequest(");
    assert.match(shown, /mentionTarget\(/);
    assert.match(shown, /setKind\?\.\(null\)/);
    assert.match(shown, /setTab\("activity"\)/);
    assert.match(shown, /if \(where === "sheet"\) setSideOpen\(true\)/);
    assert.match(shown, /words\.mentionLanded\(target\.author\.name\)/);
    assert.match(shown, /aria-live="polite"/);
    assert.match(shown, /10_000/);
  });

  it("the tint fades over 200ms and not at all with Reduce Motion", () => {
    assert.match(css, /transition: background-color var\(--duration-fade\)/);
    assert.match(css, /prefers-reduced-motion: reduce[\s\S]*transition: none/);
    assert.match(css, /--rv-landed-bg: var\(--bg-tray\)/);
    assert.match(
      css,
      /\[data-theme="dark"\][\s\S]*--rv-landed-bg: var\(--bg-elevated\)/,
    );
  });

  it("closing the Activity side sheet returns focus to Activity · N", () => {
    const shown = fn(page, "function ShownRequest(");
    assert.match(shown, /activityButton\.current\?\.focus\(\)/);
    assert.match(shown, /aria-expanded=\{sideOpen\}/);
  });
});

describe("shell wiring", () => {
  it("keeps Dock.tsx untouched: the page sits over the page it opened from", () => {
    assert.match(shell, /settings = requestView\s*\? \("request" as const\)/);
    assert.match(shell, /if \(next !== page \|\| requestView\)/);
  });

  it("an email link to a request opens the page, which looks the notification up", () => {
    assert.match(shell, /if \(link\.request && notificationsApi\)/);
    assert.match(shell, /open: \{ kind: "email", notificationId: link\.id \}/);
    // An email lands only on its own comment: a malformed `comment=` is no
    // target, never the notification's latest mention.
    assert.match(shell, /comment_id: emailCommentRef\.current,/);
    assert.ok(!shell.includes("emailCommentRef.current ?? row.comment_id"));
  });

  it("a site switch closes the page before a pending record opens", () => {
    const close = shell.indexOf("setRequestView(null);\n  }, [site.id]);");
    const pending = shell.indexOf(
      "openTargetRef.current(pendingRecord.target)",
    );
    assert.ok(close > 0 && close < pending);
  });

  it("only a real site switch closes it, so a remount keeps an email link's page", () => {
    // React's dev double run remounts effects; an unconditional reset there
    // dropped the page an email link had just opened (found in the browser).
    const at = shell.indexOf("const requestSiteRef = useRef(site.id);");
    assert.ok(at > 0);
    const effect = shell.slice(at, shell.indexOf("}, [site.id]);", at));
    assert.match(
      effect,
      /if \(requestSiteRef\.current === site\.id\) return;[\s\S]*requestSiteRef\.current = site\.id;[\s\S]*setRequestView\(null\);/,
    );
  });
});
