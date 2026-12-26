import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { checkWorkOrderStart } from "../src/work-order-start.ts";

test("the check tells a first start from work that has started before", () => {
  const start = { to: "in_progress", readiness: [] } as const;
  for (const from of [
    null,
    "scheduled",
    "on_hold",
    "complete",
    "closed",
  ] as const)
    for (const hasStarted of [false, true])
      assert.deepEqual(checkWorkOrderStart({ ...start, from, hasStarted }), {
        start: hasStarted ? "again" : "first",
      });
  assert.deepEqual(
    checkWorkOrderStart({
      from: "on_hold",
      to: "scheduled",
      hasStarted: false,
      readiness: [],
    }),
    { start: null },
    "a hold from before any start ends without a start",
  );
});

const WRITERS = [
  {
    path: "on the spot, shown on the phone before it syncs",
    file: "apps/mobile/src/work-orders/store.ts",
    writes: '"in_progress"',
  },
  {
    path: "on the spot, queued on the phone",
    file: "apps/mobile/src/work-orders/today.ts",
    writes: "createAndStart",
  },
  {
    path: "on the spot, arriving from a phone",
    file: "apps/server/src/sync.ts",
    writes: '"in_progress"',
  },
  {
    path: "undo a hold",
    file: "apps/server/src/work-order-time.ts",
    writes: "open.from_status",
  },
  {
    path: "resume",
    file: "apps/server/src/work-order-time.ts",
    writes: "open.from_status",
  },
  {
    path: "start, back from Complete and reopen",
    file: "apps/server/src/work-orders.ts",
    writes: "step.to",
  },
  {
    path: "resume or undo a hold, queued on the phone",
    file: "packages/session/src/work-orders.ts",
    writes: "hold.from_status",
  },
  {
    path: "start, back from Complete and reopen, queued on the phone",
    file: "packages/session/src/work-orders.ts",
    writes: "to",
  },
];

/** Non-literal `.status =` writes on something other than a work order. */
const OTHER_STATUSES = [
  "apps/server/src/notification-inbox.ts p.to as WorkOrderStatus",
  "apps/server/src/push-relay.ts status",
  "apps/server/src/push-relay.ts body.error.status",
  "packages/session/src/notification-inbox.ts v.status",
  "packages/sync/src/device/transport.ts status",
];

const ROOT = new URL("../../../", import.meta.url);
const CHECK = "checkWorkOrderStart";
const read = (file: string) => readFileSync(new URL(file, ROOT), "utf8");
const parse = (file: string, code: string) =>
  ts.createSourceFile(
    file,
    code,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
const nodesIn = (root: ts.Node): ts.Node[] => {
  const all: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    all.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return all;
};

/** What a write may store: both sides of a conditional, or the value itself. */
function outcomes(value: ts.Expression): ts.Expression[] {
  if (ts.isConditionalExpression(value))
    return [...outcomes(value.whenTrue), ...outcomes(value.whenFalse)];
  if (ts.isParenthesizedExpression(value) || ts.isAsExpression(value))
    return outcomes(value.expression);
  return [value];
}
const isInProgress = (value: ts.Expression) =>
  ts.isStringLiteralLike(value) && value.text === "in_progress";
const mayBeInProgress = (value: ts.Expression) =>
  outcomes(value).some((v) => isInProgress(v) || !ts.isStringLiteralLike(v));

function storesWorkOrder(property: ts.Node): boolean {
  const call = property.parent.parent;
  return (
    ts.isCallExpression(call) &&
    /^(create|update)Record$/.test(call.expression.getText()) &&
    call.arguments.some(
      (arg) => ts.isStringLiteralLike(arg) && arg.text === "work_order",
    )
  );
}

/** The written value when `node` can put a work order In progress. */
function writtenBy(node: ts.Node): string | null {
  if (
    ts.isPropertyAssignment(node) &&
    /^["']?status["']?$/.test(node.name.getText())
  ) {
    const value = node.initializer;
    const literal = outcomes(value).find(isInProgress);
    if (literal) return literal.getText();
    return storesWorkOrder(node) && mayBeInProgress(value)
      ? value.getText()
      : null;
  }
  if (ts.isShorthandPropertyAssignment(node))
    return node.name.text === "status" && storesWorkOrder(node)
      ? "status"
      : null;
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    /\.status$/.test(node.left.getText()) &&
    mayBeInProgress(node.right)
  )
    return node.right.getText();
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "createAndStart"
  )
    return "createAndStart";
  if (
    (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
    /\bUPDATE\s+work_order\s+SET\b[^;]*\bstatus\s*=/i.test(node.getText())
  )
    return "SQL";
  return null;
}

/** The name a statement gives the check's answer for a move to `target`. */
function checkNamed(statement: ts.Statement, target: string): string | null {
  if (!ts.isVariableStatement(statement)) return null;
  for (const { name, initializer } of statement.declarationList.declarations) {
    if (
      !initializer ||
      !ts.isCallExpression(initializer) ||
      initializer.expression.getText() !== CHECK
    )
      continue;
    const input = initializer.arguments[0];
    if (!input || !ts.isObjectLiteralExpression(input)) continue;
    const asked = input.properties.find((p) => p.name?.getText() === "to");
    const to =
      asked && ts.isPropertyAssignment(asked)
        ? asked.initializer.getText()
        : asked?.name?.getText();
    if (to === target) return name.getText();
  }
  return null;
}

function leavesWhenRefused(statement: ts.Statement, check: string): boolean {
  if (
    !ts.isIfStatement(statement) ||
    statement.expression.getText() !== `"error" in ${check}`
  )
    return false;
  const then = statement.thenStatement;
  const last = ts.isBlock(then) ? then.statements.at(-1) : then;
  return !!last && (ts.isReturnStatement(last) || ts.isContinueStatement(last));
}

/** Whether a refusal always stops this write: the check comes first and leaves. */
function asksTheCheck(write: ts.Node, value: string): boolean {
  const target = value === "createAndStart" ? '"in_progress"' : value;
  const conditions =
    ts.isPropertyAssignment(write) &&
    ts.isConditionalExpression(write.initializer) &&
    isInProgress(write.initializer.whenTrue)
      ? write.initializer.condition.getText().split(/\s*&&\s*/)
      : [];
  for (
    let node = write;
    !ts.isFunctionLike(node) && node.parent;
    node = node.parent
  ) {
    const block = node.parent;
    if (!ts.isBlock(block)) continue;
    const before = block.statements.slice(
      0,
      block.statements.indexOf(node as ts.Statement),
    );
    for (const [i, statement] of before.entries()) {
      const check = checkNamed(statement, target);
      if (!check) continue;
      if (conditions.includes(`!("error" in ${check})`)) return true;
      if (before.slice(i + 1).some((s) => leavesWhenRefused(s, check)))
        return true;
    }
  }
  return false;
}

const writersIn = (file: string, code: string) =>
  nodesIn(parse(file, code)).flatMap((node) => {
    const writes = writtenBy(node);
    return writes === null
      ? []
      : [{ file, writes, asks: asksTheCheck(node, writes) }];
  });

test("every place that sets In progress asks the check first (#1455)", () => {
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "apps",
      "packages",
    ],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\n")
    .filter((f) => /\/src\/.*\.tsx?$/.test(f) && !f.includes("/ui-proof/"));
  const found = files
    .sort()
    .flatMap((file) => writersIn(file, read(file)))
    .filter(
      ({ file, writes }) => !OTHER_STATUSES.includes(`${file} ${writes}`),
    );
  assert.deepEqual(
    found,
    WRITERS.map(({ file, writes }) => ({ file, writes, asks: true })),
    "a place that sets In progress is new, gone or doesn't ask the check",
  );
});

test("the guard fails for each path whose check is removed or ignored", () => {
  for (const [i, { path, file, writes }] of WRITERS.entries()) {
    const code = read(file);
    const nth = WRITERS.slice(0, i).filter((w) => w.file === file).length;
    const asks = (changed: string) => {
      const writer = writersIn(file, changed)[nth];
      assert.equal(writer?.writes, writes, path);
      return writer.asks;
    };
    assert.equal(asks(code), true, path);
    assert.equal(asks(code.replaceAll(`${CHECK}(`, "unchecked(")), false, path);
    assert.equal(
      asks(code.replaceAll(/"error" in \w+/g, "false")),
      false,
      path,
    );
  }
  const bypass = `async function f(tx, id, status) {
    await updateRecord(tx, "work_order", id, { status: "in_progress" });
    await updateRecord(tx, "work_order", id, { status });
    await tx.query("UPDATE work_order SET status = $1");
    order.status = "in_progress";
  }`;
  assert.deepEqual(
    writersIn("bypass.ts", bypass).map((w) => w.asks),
    [false, false, false, false],
  );
});
