import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { readinessOf } from "../src/work-order-readiness.ts";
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

test("a waiting approval stops only a first start, and is given before a permit", () => {
  const permit = readinessOf([{ check: "permit_or_lockout", met: false }]);
  const first = {
    from: "scheduled",
    to: "in_progress",
    hasStarted: false,
    readiness: permit,
  } as const;
  const waits = {
    state: "waiting",
    emergency: false,
    started_before: false,
  } as const;
  const held = { state: "held" } as const;
  const error = (input: Parameters<typeof checkWorkOrderStart>[0]) => {
    const check = checkWorkOrderStart(input);
    return "error" in check ? check.error : check.start;
  };
  for (const approval of [waits, held])
    assert.equal(error({ ...first, approval }), "work_order_waiting_approval");
  assert.equal(
    error({ ...first, approval: null }),
    "work_order_permit_not_met",
  );
  const ready = { ...first, readiness: [] };
  assert.equal(error(ready), "first", "a phone's replay doesn't know it");
  assert.equal(
    error({ ...ready, approval: { ...waits, emergency: true } }),
    "first",
  );
  for (const approval of [waits, held])
    assert.equal(error({ ...ready, approval, offline: true }), "first");
  for (const from of ["on_hold", "complete"] as const)
    for (const approval of [waits, held])
      assert.equal(
        error({ ...ready, from, hasStarted: true, approval }),
        "again",
      );
  assert.equal(
    error({ ...ready, from: "on_hold", to: "scheduled", approval: waits }),
    null,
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

/** Writes the guard can't read, each examined: none can put work In progress. */
const EXAMINED = {
  "Undo restores only the work order fields saved by refreshDetails": [
    "apps/server/src/import-undo.ts values",
  ],
  "the remaining Undo writes exclude work orders and PMs": [
    "apps/server/src/import-undo.ts Object.fromEntries( Object.entries(values).map(([field, value]) => [ isLink(field) ? columnOf[field] : field, value, ]), )",
  ],
  "an imported work order's priority and target dates": [
    "apps/server/src/import-work-order-store.ts given = await givenPriority( tx.client, batch.site_id, order.asset_id, order.urgency, created_on ? new Date(siteDayBoundary(created_on, zone)) : null, )",
  ],
  "an import refreshes only locations and assets": [
    "apps/server/src/imports.ts Object.fromEntries( fields.map((field) => isLink(field) ? [columnOf[field], links[field]] : [field, record[field]], ), )",
  ],
  "only parts and meters reach this detail refresh": [
    "apps/server/src/imports.ts detail.changes",
  ],
  "refreshDetails only writes title, description, hours and finish date": [
    "apps/server/src/imports.ts changes",
  ],
  "the table is one of the report tables": [
    "apps/server/src/report-builder.ts fixed",
    "apps/server/src/report-builder.ts also",
    "apps/server/src/report-builder.ts fixed = { ...within.fixed, person_id: person }",
    "apps/server/src/report-builder.ts also",
  ],
  "a synced update writes only registry fields, and status isn't one": [
    "apps/server/src/sync.ts forDb(write)",
  ],
  "the on-the-spot path refuses a status field and sets its own": [
    "apps/server/src/sync.ts fields",
    "apps/server/src/sync.ts given = await workOrderGiven(tx, change)",
  ],
  "the database refuses a synced create that isn't Approved": [
    "apps/server/src/sync.ts forDb(change.fields)",
    'apps/server/src/sync.ts given = entry.table === "work_order" ? await workOrderGiven(tx, change) : {}',
  ],
  "the record is a close-out": ["apps/server/src/sync.ts forDb(fields)"],
  "a clash is only on a field a phone may update": [
    "apps/server/src/sync.ts forDb({ [conflict.field]: settled.kept })",
    "apps/server/src/sync.ts forDb({ [conflict.field]: latest.before ?? null })",
  ],
  "a schedule, a priority, edited fields or PM fields": [
    "apps/server/src/work-orders.ts unscheduled",
    "apps/server/src/work-orders.ts given = await givenPriority( tx.client, siteId, input.asset_id, input.urgency, madeAt, )",
    "apps/server/src/work-orders.ts stored(fieldsOf(input))",
    "apps/server/src/work-orders.ts pm",
    "apps/server/src/work-orders.ts next = Object.fromEntries( Object.entries(stored(changes)).filter( ([field, value]) => !isDeepStrictEqual( current[field as keyof WorkOrder] ?? null, value ?? null, ), ), )",
  ],
};

const ROOT = new URL("../../../", import.meta.url);
const CHECK = "checkWorkOrderStart";
/** Every helper that writes a record's fields, and where they are in the call. */
const RECORD_WRITERS = new Map([
  ["createRecord", 2],
  ["updateRecord", 3],
  ["removeRecord", 3],
]);

const read = (file: string) => readFileSync(new URL(file, ROOT), "utf8");
const oneLine = (node: ts.Node) => node.getText().replaceAll(/\s+/g, " ");
function nodesIn(root: ts.Node): ts.Node[] {
  const all: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    all.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return all;
}

/** An expression without the wrappers that leave its value as it is. */
function bare(value: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(value) ||
    ts.isAsExpression(value) ||
    ts.isSatisfiesExpression(value) ||
    ts.isTypeAssertionExpression(value) ||
    ts.isNonNullExpression(value)
    ? bare(value.expression)
    : value;
}

/** The value of a const in scope, when its name means only one thing there. */
function constant(name: ts.Identifier): ts.Expression | undefined {
  const around = new Set<ts.Node>();
  for (let node: ts.Node = name; node; node = node.parent) around.add(node);
  const scopeOf = (node: ts.Node): ts.Node =>
    ts.isBlock(node) || ts.isFunctionLike(node) || ts.isSourceFile(node)
      ? node
      : scopeOf(node.parent);
  const [only, ...others] = nodesIn(name.getSourceFile()).filter(
    (node) =>
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isBindingElement(node)) &&
      nodesIn(node.name).some(
        (n) => ts.isIdentifier(n) && n.text === name.text,
      ) &&
      around.has(scopeOf(node.parent)),
  );
  return only &&
    others.length === 0 &&
    ts.isVariableDeclaration(only) &&
    ts.isIdentifier(only.name) &&
    ts.getCombinedNodeFlags(only) & ts.NodeFlags.Const
    ? only.initializer
    : undefined;
}

/** The text a value always is, or null when only a run can tell. */
function fixedText(value: ts.Expression | undefined): string | null {
  if (!value) return null;
  const v = bare(value);
  if (ts.isStringLiteralLike(v)) return v.text;
  return ts.isIdentifier(v) ? fixedText(constant(v)) : null;
}

const isInProgress = (value: ts.Expression) =>
  fixedText(value) === "in_progress";
function neverInProgress(value: ts.Expression): boolean {
  const v = bare(value);
  if (ts.isConditionalExpression(v))
    return neverInProgress(v.whenTrue) && neverInProgress(v.whenFalse);
  return !["in_progress", null].includes(fixedText(v));
}

/** Whether a write takes this as its fields, in a shape `partsOf` reads. */
function writerTaking(fields: ts.Node): boolean {
  const { parent } = fields;
  if (ts.isCallExpression(parent))
    return fields === parent.arguments[fieldsAt(parent) ?? -1];
  const readThrough =
    (ts.isExpression(parent) && bare(parent) !== parent) ||
    ts.isConditionalExpression(parent) ||
    ts.isSpreadAssignment(parent) ||
    ts.isObjectLiteralExpression(parent) ||
    (ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken);
  return readThrough && writerTaking(parent);
}
const fieldsAt = (call: ts.CallExpression) =>
  RECORD_WRITERS.get(
    ts.isPropertyAccessExpression(call.expression)
      ? call.expression.name.text
      : call.expression.getText(),
  );

/** What a write's fields hold: each status, and each part that can't be read. */
type Part = { status: ts.ObjectLiteralElementLike } | { unread: ts.Node };

/** The one reader of a write's fields. A shape it doesn't know is unread. */
function partsOf(fields: ts.Expression): Part[] {
  const value = bare(fields);
  if (ts.isConditionalExpression(value))
    return [...partsOf(value.whenTrue), ...partsOf(value.whenFalse)];
  if (
    ts.isBinaryExpression(value) &&
    value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  )
    return partsOf(value.right);
  if (ts.isObjectLiteralExpression(value))
    return value.properties.flatMap((p): Part[] => {
      if (ts.isSpreadAssignment(p)) return partsOf(p.expression);
      if (!p.name || ts.isComputedPropertyName(p.name)) return [{ unread: p }];
      return "text" in p.name && p.name.text === "status"
        ? [{ status: p }]
        : [];
    });
  const patch = ts.isIdentifier(value) ? constant(value) : undefined;
  const onlyWritten =
    patch &&
    ts.isObjectLiteralExpression(bare(patch)) &&
    nodesIn(value.getSourceFile()).every(
      (n) =>
        !ts.isIdentifier(n) ||
        n.text !== value.getText() ||
        (ts.isVariableDeclaration(n.parent) && n.parent.name === n) ||
        writerTaking(n),
    );
  return onlyWritten ? partsOf(patch) : [{ unread: value }];
}

type Verdict = "guarded" | "unguarded" | "unread";
interface Write {
  file: string;
  writes: string;
  verdict: Verdict;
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
function asksTheCheck(write: ts.Node, target: string): boolean {
  const value = ts.isPropertyAssignment(write) ? bare(write.initializer) : null;
  const conditions =
    value && ts.isConditionalExpression(value) && isInProgress(value.whenTrue)
      ? value.condition.getText().split(/\s*&&\s*/)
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

type Verdicts = Omit<Write, "file">[];
const statusWrite = (
  at: ts.Node,
  writes: string,
  target = writes,
): Verdicts => [
  { writes, verdict: asksTheCheck(at, target) ? "guarded" : "unguarded" },
];
/** A const is listed with its value, so a new value is examined again. */
function unread(node: ts.Node): Verdicts {
  const value = ts.isIdentifier(node) && constant(node);
  const writes = value
    ? `${node.getText()} = ${oneLine(value)}`
    : oneLine(node);
  return [{ writes, verdict: "unread" }];
}

/** A name of a record writer: the call it makes, judged whole. */
function recordWrite(name: ts.Node): Verdicts {
  const callee =
    ts.isPropertyAccessExpression(name.parent) && name.parent.name === name
      ? name.parent
      : name;
  const call = callee.parent;
  if (!ts.isCallExpression(call) || call.expression !== callee)
    return unread(name.parent);
  if (call.arguments.some(ts.isSpreadElement)) return unread(call);
  if (!["work_order", null].includes(fixedText(call.arguments[1]))) return [];
  const fields = call.arguments[fieldsAt(call) ?? -1];
  if (!fields) return [];
  return partsOf(fields).flatMap((part) => {
    if ("unread" in part) return unread(part.unread);
    const { status } = part;
    if (ts.isShorthandPropertyAssignment(status))
      return statusWrite(status, "status");
    if (!ts.isPropertyAssignment(status)) return unread(status);
    const value = status.initializer;
    return neverInProgress(value) ? [] : statusWrite(status, value.getText());
  });
}

/** A write that isn't a record: a phone's own copy, its queue, or raw SQL. */
function otherWrite(node: ts.Node): Verdicts {
  if (
    ts.isPropertyAssignment(node) &&
    /^["']?status["']?$/.test(node.name.getText())
  ) {
    const value = bare(node.initializer);
    const sides = ts.isConditionalExpression(value)
      ? [value.whenTrue, value.whenFalse]
      : [value];
    return sides.some(isInProgress) ? statusWrite(node, '"in_progress"') : [];
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
    /(\.status|\[["']status["']\])$/.test(bare(node.left).getText())
  )
    return neverInProgress(node.right)
      ? []
      : statusWrite(node, node.right.getText());
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "createAndStart"
  )
    return statusWrite(node, "createAndStart", '"in_progress"');
  if (
    (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
    /\b(UPDATE|INSERT\s+INTO)\s+"?work_order"?[\s(]/i.test(node.getText())
  )
    return unread(node);
  return [];
}

/** Every write in a file that isn't harmless, each judged once. */
function writesIn(file: string, code: string): Write[] {
  const source = ts.createSourceFile(
    file,
    code,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const inRecord = (node: ts.Node) =>
    ts.isPropertyAssignment(node) && writerTaking(node.parent);
  return nodesIn(source).flatMap((node) => {
    const namesWriter =
      (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
      RECORD_WRITERS.has(node.text) &&
      !(ts.isImportSpecifier(node.parent) && !node.parent.propertyName);
    const found = namesWriter
      ? recordWrite(node)
      : inRecord(node)
        ? []
        : otherWrite(node);
    return found.map((write) => ({ file, ...write }));
  });
}

const productionWrites = () =>
  execFileSync(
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
    .filter(
      (f) =>
        /\/src\/.*\.tsx?$/.test(f) &&
        !f.includes("/ui-proof/") &&
        !f.startsWith("packages/db/src/"),
    )
    .sort()
    .flatMap((file) => writesIn(file, read(file)));

test("every write that can put work In progress asks the check, or is examined (#1455)", () => {
  const found = productionWrites();
  const listed = (verdict: Verdict) =>
    found
      .filter((w) => w.verdict === verdict)
      .map(({ file, writes }) => `${file} ${writes}`);
  assert.deepEqual(
    listed("guarded"),
    WRITERS.map(({ file, writes }) => `${file} ${writes}`),
    "a path into In progress is new or gone, or lost its check",
  );
  assert.deepEqual(
    listed("unguarded"),
    OTHER_STATUSES,
    "this can put work In progress without asking the check",
  );
  assert.deepEqual(
    listed("unread"),
    Object.values(EXAMINED).flat(),
    "write the fields inline, or examine the write and list it",
  );
});

test("the guard fails for each path whose check is removed or ignored", () => {
  for (const [i, { path, file, writes }] of WRITERS.entries()) {
    const code = read(file);
    const nth = WRITERS.slice(0, i).filter((w) => w.file === file).length;
    const verdict = (changed: string) => {
      const write = writesIn(file, changed).filter(
        (w) =>
          w.verdict !== "unread" &&
          !OTHER_STATUSES.includes(`${w.file} ${w.writes}`),
      )[nth];
      assert.equal(write?.writes, writes, path);
      return write.verdict;
    };
    assert.equal(verdict(code), "guarded", path);
    for (const broken of [
      code.replaceAll(`${CHECK}(`, "unchecked("),
      code.replaceAll(/"error" in \w+/g, "false"),
    ])
      assert.equal(verdict(broken), "unguarded", path);
  }
});

/** Ways to write the same fields that the guard reads through. */
const READ = {
  direct: (o: string) => o,
  parenthesized: (o: string) => `((${o}))`,
  asserted: (o: string) => `${o} as Record<string, unknown>`,
  "asserted before": (o: string) => `<Record<string, unknown>>${o}`,
  satisfying: (o: string) => `(${o} satisfies object)!`,
  conditional: (o: string) => `late ? ${o} : { title: "Check the seal" }`,
  "conditional, other side": (o: string) => `late ? {} : (${o})`,
  spread: (o: string) => `{ ...${o} }`,
  "spread when": (o: string) => `{ title: "a", ...(late && (${o} as object)) }`,
};
/** Ways it doesn't read, so it must refuse them whatever they hold. */
const UNREAD = {
  either: (o: string) => `given ?? ${o}`,
  sequence: (o: string) => `(log(), ${o})`,
  call: (o: string) => `Object.freeze(${o})`,
  awaited: (o: string) => `await ${o}`,
  picked: (o: string) => `[${o}][0]`,
  made: (o: string) => `(() => (${o}))()`,
  computed: (o: string) => `{ ["sta" + "tus"]: ${o} }`,
};

test("the same fields get the same verdict however they are written", () => {
  const file = "apps/server/src/work-orders.ts";
  const code = read(file);
  const real = '  await updateRecord(tx, "work_order", id, next);\n';
  assert.equal(code.split(real).length, 2);
  const before = writesIn(file, code).length;
  const added = (statements: string) =>
    writesIn(file, code.replace(real, `${statements}\n${real}`)).length -
    before;
  const save = (fields: string) =>
    `await updateRecord(tx, "work_order", id, ${fields});`;
  const named = (fields: string) => `const patch = ${fields}; ${save("patch")}`;
  const back = 'nextStatus("complete", "back")!.to';

  for (const status of [
    `{ status: ${back} }`,
    `{ status: (${back} as string) }`,
    `{ "status": late ? "cancelled" : ${back} }`,
    `{ status: ("in_progress") }`,
    `{ status: "in_" + "progress" }`,
    "{ status }",
    "{ get status() { return other; } }",
  ])
    for (const [shape, write] of Object.entries({ ...READ, ...UNREAD }))
      for (const place of [save, named])
        assert.ok(
          added(place(write(status))) > 0,
          `${shape}: ${place(write(status))}`,
        );

  for (const harmless of [
    '{ title: "Check the seal" }',
    '{ status: ("cancelled" as const) }',
  ]) {
    for (const [shape, write] of Object.entries(READ))
      assert.equal(added(save(write(harmless))), 0, shape);
    for (const [shape, write] of Object.entries(UNREAD))
      assert.ok(added(save(write(harmless))) > 0, shape);
    assert.equal(added(named(harmless)), 0, harmless);
  }

  const status = `{ status: ${back} }`;
  for (const hidden of [
    `const patch = {}; patch["status"] = ${back}; ${save("patch")}`,
    `const patch = {}; patch[key] = ${back}; ${save("patch")}`,
    `const patch = {}; Object.assign(patch, ${status}); ${save("patch")}`,
    `const patch = {}; fill(patch); ${save("patch")}`,
    `let patch = {}; patch = ${status}; ${save("patch")}`,
    `const patch = {}; const other = patch; Object.assign(other, ${status}); ${save("patch")}`,
    `const patch = {}; const a = patch; const b = a; Object.assign(b, ${status}); ${save("patch")}`,
    `const patch = {}; const { ...rest } = patch, other = patch; fill(other); ${save("patch")}`,
    `const patch = {}; const held = { patch }; fill(held); ${save("patch")}`,
    `const patch = {}; await updateRecord(tx, "asset", id, (other = patch)); fill(other); ${save("patch")}`,
    `const patch = {}; await updateRecord(tx, "asset", id, { title: fill(patch) }); ${save("patch")}`,
    save("patchFor(id)"),
    `await updateRecord(...[tx, "work_order", id, ${status}]);`,
    `await updateRecord(tx, ("work_order" as string), id, ${status});`,
    `await updateRecord(tx, late ? "asset" : "work_order", id, ${status});`,
    `let table = "asset"; table = "work_order"; await updateRecord(tx, table, id, ${status});`,
    `await createRecord(tx, "work_order", ${status});`,
    `await removeRecord(tx, "work_order", id, ${status});`,
    `await db.updateRecord(tx, "work_order", id, ${status});`,
    `await db["updateRecord"](tx, "work_order", id, ${status});`,
    `await (updateRecord)(tx, "work_order", id, ${status});`,
    `await updateRecord.call(null, tx, "work_order", id, ${status});`,
    `const write = updateRecord; await write(tx, "work_order", id, ${status});`,
    'await tx.client.query("UPDATE work_order SET status = $1", [to]);',
    `order["status"] = (${back});`,
    'order.status ??= "in_progress";',
  ])
    assert.ok(added(hidden) > 0, hidden);
  assert.equal(added('await updateRecord(tx, "asset", id, patchFor(id));'), 0);
});

test("a real path keeps its verdict however its fields are written", () => {
  const file = "apps/server/src/work-order-time.ts";
  const fields = "{ status: open.from_status }";
  const code = read(file);
  assert.equal(code.split(fields).length, 3, "resume and undo");
  for (const [shape, write] of Object.entries(READ)) {
    const verdicts = (changed: string) =>
      writesIn(file, changed.replaceAll(fields, write(fields))).map(
        (w) => w.verdict,
      );
    assert.deepEqual(verdicts(code), ["guarded", "guarded"], shape);
    assert.deepEqual(
      verdicts(code.replaceAll(`${CHECK}(`, "unchecked(")),
      ["unguarded", "unguarded"],
      shape,
    );
  }
});
