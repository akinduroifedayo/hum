import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULT_SITE_REQUESTS } from "@hum/session";
import { asksBeforeLeaving } from "../src/leave-guard.ts";
import { draftOf, isDirty } from "../src/request-links-model.ts";

// The leave prompts Going back (#768) runs browser Back and Forward through
// still work for an in-app leave: Priority's, through Shell's dialog, and
// Request links' own. Keep editing keeps the draft, Discard leaves, and
// closing the tab asks. The rules are tested on the plain modules; the
// wiring reads the source, since tests can't import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const shell = read("shell/Shell.tsx");
const priority = read("priority/PrioritySettingsPage.tsx");
const links = read("requests/RequestLinksPage.tsx");

/** The source from `start` to the first `end` after it. */
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  assert.ok(from >= 0, start);
  return text.slice(from, text.indexOf(end, from + start.length));
};

describe("Priority's leave prompt, through Shell's dialog", () => {
  it("asks only while Priority holds unsaved edits", () => {
    assert.equal(asksBeforeLeaving("priority", {}), false);
    assert.equal(asksBeforeLeaving("priority", { priority: true }), true);
    assert.match(
      priority,
      /const dirty = loaded \? isDirty\(loaded\.draft, loaded\.saved\) : false;\s+useEffect\(\(\) => \{\s+onDirty\(dirty\);/,
    );
    assert.match(shell, /onDirty=\{dirtyFor\.priority\}/);
  });

  it("an in-app leave from Priority asks first", () => {
    const page = between(shell, "<PrioritySettingsPage", "/>");
    assert.match(page, /nav=\{settingsLinks\}/);
    const nav = between(shell, "const settingsLinks = {", "\n  };");
    for (const to of [
      "people",
      "asset-types",
      "hold-reasons",
      "close-out",
      "labour",
      "notification-defaults",
    ])
      assert.match(
        nav,
        new RegExp(`guard\\(\\(\\) => setPage\\("${to}"\\)\\)`),
      );
    const guard = between(
      shell,
      "const guard = useCallback(",
      "[page, dirtyPages]",
    );
    assert.match(
      guard,
      /if \(asksBeforeLeaving\(page, dirtyPages\)\) \{\s+leaveStay\.current = stay \?\? null;\s+setLeaving\(\(\) => go\);\s+\} else go\(\);/,
    );
    assert.match(
      shell,
      /<LeaveDialog\s+intro=\{leaveIntro\(page, site\.name\)\}/,
    );
  });

  it("Keep editing, close or Escape keeps the page and its draft; Discard leaves", () => {
    const dialog = between(shell, "<LeaveDialog", "/>");
    const stay = between(dialog, "onStay={", "onLeave=");
    // Only the dialog closes: the page stays mounted with its draft.
    assert.doesNotMatch(stay, /leaving\(\)|setPage|onDirty/);
    assert.match(stay, /setLeaving\(null\);/);
    assert.match(
      between(dialog, "onLeave={", "}}"),
      /setLeaving\(null\);\s+leaveStay\.current = null;\s+leaving\(\);/,
    );
    const own = between(priority, "export function LeaveDialog", "\n}\n");
    assert.match(own, /onClose=\{onStay\}/);
    assert.match(
      own,
      /onSubmit=\{\(e\) => \{\s+e\.preventDefault\(\);\s+onLeave\(\);/,
    );
    assert.match(
      own,
      /autoFocus\s+className="hum-btn hum-btn--secondary"\s+onClick=\{onStay\}\s+>\s+\{words\.keepEditing\}/,
    );
  });

  it("closing or reloading the tab asks while the edits are unsaved", () => {
    assert.match(
      priority,
      /if \(!dirty\) return;\s+const ask = \(event: BeforeUnloadEvent\) => event\.preventDefault\(\);\s+window\.addEventListener\("beforeunload", ask\);\s+return \(\) => window\.removeEventListener\("beforeunload", ask\);/,
    );
    assert.match(
      priority,
      /useEffect\(\(\) => \(\) => onDirty\(false\), \[onDirty\]\);/,
    );
  });
});

describe("Request links' own leave prompt", () => {
  const saved = DEFAULT_SITE_REQUESTS;

  it("asks only while the draft differs from what Hum holds", () => {
    const draft = draftOf(saved);
    assert.equal(isDirty(draft, saved), false);
    const edited = {
      ...draft,
      request_sign_in_required: !draft.request_sign_in_required,
    };
    assert.equal(isDirty(edited, saved), true);
    assert.match(
      links,
      /const dirty = saved !== null && draft !== null && isDirty\(draft, saved\);/,
    );
  });

  it("an in-app leave asks first, from its own links and from Shell's", () => {
    assert.match(
      links,
      /const guarded = \(open: \(\(\) => void\) \| undefined\) =>\s+open\s+\? \(\) => \{\s+if \(dirty\) \{\s+askToLeave\(open\);\s+return;\s+\}/,
    );
    // Shell's own ways out (the rail, the site switcher, a browser move) go
    // through the guard the page registers while it is dirty.
    assert.match(
      links,
      /if \(!dirty\) return;\s+leaveGuard\.current = askToLeave;/,
    );
    assert.match(
      between(shell, "const leavePage = ", "\n  };"),
      /if \(requestLinksLeaveGuard\.current\)\s+return requestLinksLeaveGuard\.current\(leave, stay\);\s+leave\(\);/,
    );
    assert.match(shell, /leaveGuard=\{requestLinksLeaveGuard\}/);
    assert.match(links, /setLeaving\(\(\) => leave\);/);
  });

  it("Keep editing, close or Escape keeps the draft; Discard leaves", () => {
    const dialog = between(links, "{leaving ? (", ") : null}");
    assert.match(dialog, /cancel=\{words\.keepEditing\}\s+stayFirst/);
    const stay = between(dialog, "onCancel={", "/>");
    assert.doesNotMatch(stay, /setDraft|leaving\(\)/);
    assert.match(stay, /setLeaving\(null\);\s+leaveStay\.current\?\.\(\);/);
    assert.match(
      between(dialog, "onConfirm={", "onCancel="),
      /setLeaving\(null\);\s+leaveStay\.current = null;\s+leaving\(\);/,
    );
    const confirm = between(links, "function Confirm(", "\n}\n");
    assert.match(confirm, /onClose=\{onCancel\}/);
    assert.match(confirm, /if \(!busy\) onConfirm\(\);/);
  });

  it("closing or reloading the tab asks while the draft is unsaved, and stops once it is clean", () => {
    const effect = between(
      links,
      "useLayoutEffect(() => {\n    if (!dirty) return;",
      "}, [askToLeave",
    );
    assert.match(
      effect,
      /const onLeave = \(event: BeforeUnloadEvent\) => event\.preventDefault\(\);\s+window\.addEventListener\("beforeunload", onLeave\);/,
    );
    assert.match(
      effect,
      /return \(\) => \{\s+leaveGuard\.current = null;\s+window\.removeEventListener\("beforeunload", onLeave\);/,
    );
  });
});
