import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import type { RowTarget } from "../src/inbox/notifications.ts";
import { purchaseTargetOf } from "../src/parts/purchase-target.ts";

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

/** The source of the shell's own `const name = …`, as it ships. */
function shipped(source: ts.SourceFile, name: string): string {
  let found = "";
  const look = (node: ts.Node) => {
    if (
      ts.isVariableStatement(node) &&
      node.declarationList.declarations[0]?.name.getText() === name
    )
      found = node.getText();
    ts.forEachChild(node, look);
  };
  look(source);
  assert.ok(found, name);
  return found;
}

test("the shell opens a pause notice's rule by its id, and waits for nothing (#1760)", () => {
  const shell = ts.createSourceFile(
    "PhoneShell.tsx",
    read("shell/PhoneShell.tsx"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const opened: string[] = [];
  const never = (what: string) => () => assert.fail(what);
  const given = {
    purchaseTargetOf,
    leaveInbox: never("asked to leave"),
    onOpenRule: (id: string) => opened.push(id),
    setFetching: never("waited for a sync"),
    feed: { fetchRecord: never("fetched") },
    assets: { open: never("a place"), openAsset: never("an asset") },
    selectTab: never("left the Inbox"),
  };
  const openTarget = new Function(
    ...Object.keys(given),
    ts.transpile(
      `${shipped(shell, "openInboxRecord")}
       ${shipped(shell, "openTarget")}
       return openTarget;`,
      { target: ts.ScriptTarget.ES2022 },
    ),
  )(...Object.values(given)) as (
    target: RowTarget,
    leave?: (open: () => void) => void,
  ) => void;
  const pause: RowTarget = {
    kind: "open",
    table: "automation_rule",
    id: "rule-1",
    code: null,
    name: "Seal watch",
  };
  // A feed row, then a tapped push.
  openTarget(pause);
  openTarget(pause, (open) => open());
  assert.deepEqual(opened, ["rule-1", "rule-1"]);
});

test("SignedIn opens the rule at the site it was pressed at, and Back lands on the feed", () => {
  const signedIn = read("SignedIn.tsx").replace(/\s+/g, " ");
  assert.ok(
    signedIn.includes(
      'onOpenRule={(id) => { setPausedRule({ id, siteId: currentSite(session).id }); setScreen("automation"); }}',
    ),
  );
  // Opened from Manage later, it shows the list.
  assert.ok(
    signedIn.includes('if (screen !== "automation") setPausedRule(null);'),
  );
  assert.ok(
    signedIn.includes(
      "const noticeRule = pausedRule?.siteId === siteId ? pausedRule.id : undefined;",
    ),
  );
  const screen = signedIn.slice(signedIn.indexOf("<AutomationScreen"));
  assert.match(
    screen.slice(0, screen.indexOf("/>")),
    /held, noticeRule, \]\)\}.*openRule=\{noticeRule\}.*if \(noticeRule\) notifications\.open\(\);/,
  );
});
