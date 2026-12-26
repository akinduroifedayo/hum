// Reads what each API call takes and returns out of the server's own code, with
// the TypeScript checker: which handler answers a route, every answer it can
// give, and the query values it reads. `scripts/api-docs.mjs` turns this into
// the reference.
//
// A handler is followed the way it runs for a key: into the helpers it calls,
// with what each was passed, so `pmRoute(pms.list)` answers what `pms.list`
// does. In `if (caller)`, where `caller` is the agent, only the agent's branch
// counts. Anything it can't follow is an error, never a guess.

import path from "node:path";
import ts from "typescript";

const VERBS = new Set(["get", "post", "put", "patch", "delete"]);
const CONTEXT_ANSWERS = new Set(["json", "body", "text", "html"]);

/** @typedef {{ node: ts.Expression, env: Env }} Bound */

/** What each parameter was passed, by its symbol. */
class Env {
  /** @param {Map<ts.Symbol, Bound>} [held] */
  constructor(held = new Map()) {
    this.held = held;
  }
}
const NOTHING = new Env();

/** @param {ts.Node} node @returns {string} */
const where = (node) => {
  const file = node.getSourceFile();
  const { line } = file.getLineAndCharacterOfPosition(node.getStart());
  return `${path.relative(process.cwd(), file.fileName)}:${line + 1}`;
};

/** @param {ts.Node} node @returns {ts.Expression} */
function bare(node) {
  let at = node;
  while (
    ts.isParenthesizedExpression(at) ||
    ts.isAsExpression(at) ||
    ts.isSatisfiesExpression(at) ||
    ts.isNonNullExpression(at) ||
    ts.isAwaitExpression(at)
  )
    at = at.expression;
  return /** @type {ts.Expression} */ (at);
}

/** @param {string} root */
export function createProgram(root) {
  const config = path.join(root, "apps/server/tsconfig.json");
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
      },
    },
  );
  const src = path.join(root, "apps/server/src/");
  return ts.createProgram(
    parsed.fileNames.filter((file) => file.startsWith(src)),
    parsed.options,
  );
}

/**
 * @typedef {object} Answer
 * @property {string} at
 * @property {ts.Type | null} type JSON body, or null for raw bytes, text or no body.
 * @property {"json" | "raw" | "none"} body
 * @property {(code: string | null) => number[]} status
 * @property {() => string[]} codes The error codes this answer can really carry.
 */

/** @param {ts.Program} program @param {string} root */
export function createAnalyzer(program, root) {
  const checker = program.getTypeChecker();
  const src = path.join(root, "apps/server/src/");
  const files = program
    .getSourceFiles()
    .filter((file) => file.fileName.startsWith(src));

  /** @param {ts.Node} node */
  function symbolOf(node) {
    if (
      ts.isIdentifier(node) &&
      ts.isShorthandPropertyAssignment(node.parent) &&
      node.parent.name === node
    )
      return checker.getShorthandAssignmentValueSymbol(node.parent);
    const symbol = checker.getSymbolAtLocation(node);
    return symbol && symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  }

  /** Follows a name to what it stands for. @param {ts.Expression} node @param {Env} env @returns {Bound} */
  function follow(node, env) {
    const at = bare(node);
    if (!ts.isIdentifier(at)) return { node: at, env };
    const symbol = symbolOf(at);
    const bound = symbol && env.held.get(symbol);
    if (bound) return follow(bound.node, bound.env);
    const made = symbol?.valueDeclaration;
    if (
      made &&
      ts.isVariableDeclaration(made) &&
      made.initializer &&
      ts.isIdentifier(made.name) &&
      made.parent.flags & ts.NodeFlags.Const
    )
      return follow(made.initializer, env);
    return { node: at, env };
  }

  /** @param {any} node */
  const isFunction = (node) =>
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node);

  /** `refusalOf(err: unknown)`: names what the database refused. @param {any} fn */
  const turnsCaughtErrors = (fn) =>
    fn.parameters[0]?.name.getText() === "err" &&
    fn.parameters[0].type?.kind === ts.SyntaxKind.UnknownKeyword;

  /** @param {any} fn @param {boolean} get @param {Set<any>} [seen] @param {Set<string>} [codes] */
  function refusals(fn, get, seen = new Set(), codes = new Set()) {
    if (seen.has(fn) || (get && turnsCaughtErrors(fn))) return codes;
    seen.add(fn);
    const visit = (node) => {
      // Work done on the way (`await finalizeDue()`) decides nothing a read answers.
      if (
        get &&
        ts.isExpressionStatement(node) &&
        ts.isAwaitExpression(node.expression)
      )
        return;
      if (ts.isIdentifier(node)) {
        const { node: made } = follow(node, NOTHING);
        if (ts.isObjectLiteralExpression(made) && !seen.has(made)) {
          seen.add(made);
          visit(made);
        }
      }
      if (
        (ts.isPropertyAssignment(node) ||
          ts.isShorthandPropertyAssignment(node)) &&
        node.name.getText() === "error"
      )
        for (const code of literals(
          ts.isPropertyAssignment(node) ? node.initializer : node.name,
        ))
          codes.add(code);
      if (ts.isCallExpression(node) || ts.isNewExpression(node))
        for (const part of [node.expression, ...(node.arguments ?? [])]) {
          const at = bare(part);
          if (
            !ts.isIdentifier(at) &&
            !(ts.isPropertyAccessExpression(at) && part === node.expression)
          )
            continue;
          const target = functionOf(at, NOTHING);
          if (target?.fn.body) refusals(target.fn, get, seen, codes);
        }
      ts.forEachChild(node, visit);
    };
    visit(fn.body);
    return codes;
  }

  /** @param {ts.Node} node @returns {string[]} */
  function literals(node) {
    const at = bare(node);
    if (ts.isStringLiteralLike(at)) return [at.text];
    if (ts.isConditionalExpression(at))
      return [...literals(at.whenTrue), ...literals(at.whenFalse)];
    const type = checker.getTypeAtLocation(at);
    return (type.isUnion() ? type.types : [type]).flatMap((t) =>
      t.isStringLiteral() ? [t.value] : [],
    );
  }

  /** The function a callee names, with the names it closes over; null outside this server. @param {ts.Expression} callee @param {Env} env */
  function functionOf(callee, env) {
    // A name made from itself (a wrapper around its own old value) leads nowhere.
    if (following.has(callee)) return null;
    following.add(callee);
    try {
      return find(callee, env);
    } finally {
      following.delete(callee);
    }
  }
  const following = new Set();

  /** @param {ts.Expression} callee @param {Env} env @returns {{ fn: any, env: Env } | null} */
  function find(callee, env) {
    const found = follow(callee, env);
    if (isFunction(found.node)) return { fn: found.node, env: found.env };
    if (ts.isCallExpression(found.node)) {
      const maker = functionOf(found.node.expression, found.env);
      if (!maker) return null;
      const inner = bind(maker.fn, found.node.arguments, found.env, maker.env);
      for (const made of returnsOf(maker.fn)) {
        const node = bare(made);
        if (isFunction(node)) return { fn: node, env: inner };
        if (ts.isCallExpression(node)) {
          const wrapped = functionOf(node, inner);
          if (wrapped) return wrapped;
        }
      }
      return null;
    }
    const declared = symbolOf(
      ts.isPropertyAccessExpression(found.node) ? found.node.name : found.node,
    )?.declarations?.find(
      (d) =>
        d.getSourceFile().fileName.startsWith(root) &&
        !d.getSourceFile().isDeclarationFile,
    );
    if (!declared) return null;
    if (ts.isMethodSignature(declared) || ts.isPropertySignature(declared)) {
      const made = implementation(declared);
      return made && functionOf(made, NOTHING);
    }
    if (isFunction(declared) && declared.body)
      return { fn: declared, env: NOTHING };
    if (ts.isPropertyAssignment(declared))
      return functionOf(declared.initializer, NOTHING);
    if (ts.isShorthandPropertyAssignment(declared)) {
      const value = checker.getShorthandAssignmentValueSymbol(declared);
      const made = value?.valueDeclaration;
      if (made && isFunction(made)) return { fn: made, env: NOTHING };
      if (made && ts.isVariableDeclaration(made) && made.initializer)
        return functionOf(made.initializer, NOTHING);
    }
    return null;
  }

  /**
   * The member a service's maker returns for a name its interface declares:
   * `createLabelsService(): LabelsService { return { async print() {} } }`.
   * @param {ts.MethodSignature | ts.PropertySignature} declared
   * @returns {ts.Expression | null}
   */
  function implementation(declared) {
    const name = declared.name.getText();
    const owners = [declared.parent.symbol];
    for (const owner of owners)
      for (const child of heirs().get(owner) ?? []) owners.push(child);
    for (const owner of owners)
      for (const maker of makers().get(owner) ?? [])
        for (const made of returnsOf(maker)) {
          const object = follow(made, NOTHING).node;
          const type = checker.getTypeAtLocation(object);
          const member = type.getProperty(name);
          const at = member?.declarations?.[0];
          if (!at || at === declared || ts.isMethodSignature(at)) continue;
          if (ts.isMethodDeclaration(at)) return /** @type {any} */ (at);
          if (ts.isPropertyAssignment(at)) return at.initializer;
          if (ts.isShorthandPropertyAssignment(at)) return at.name;
        }
    return null;
  }

  /** @type {Map<ts.Symbol, any[]> | undefined} */
  let madeBy;
  /** @type {Map<ts.Symbol, ts.Symbol[]> | undefined} */
  let extendedBy;
  function index() {
    madeBy = new Map();
    extendedBy = new Map();
    const add = (map, key, value) =>
      key && map.set(key, [...(map.get(key) ?? []), value]);
    const visit = (node) => {
      if (
        isFunction(node) &&
        node.body &&
        node.type &&
        ts.isTypeReferenceNode(node.type)
      )
        add(madeBy, symbolOf(node.type.typeName), node);
      if (ts.isInterfaceDeclaration(node))
        for (const clause of node.heritageClauses ?? [])
          for (const type of clause.types)
            add(extendedBy, symbolOf(type.expression), node.symbol);
      ts.forEachChild(node, visit);
    };
    files.forEach(visit);
  }
  const makers = () => {
    if (!madeBy) index();
    return madeBy;
  };
  const heirs = () => {
    if (!extendedBy) index();
    return extendedBy;
  };

  /** @param {ts.SignatureDeclaration} fn @param {readonly ts.Expression[]} args @param {Env} from @param {Env} closed */
  function bind(fn, args, from, closed) {
    const held = new Map(closed.held);
    fn.parameters.forEach((param, i) => {
      const symbol = ts.isIdentifier(param.name) && symbolOf(param.name);
      if (!symbol) return;
      const node = args[i] ?? param.initializer;
      if (node) held.set(symbol, { node, env: args[i] ? from : closed });
      else held.delete(symbol);
    });
    return new Env(held);
  }

  /** The expressions a function returns, its own only. @param {any} fn @returns {ts.Expression[]} */
  function returnsOf(fn) {
    if (!ts.isBlock(fn.body)) return [fn.body];
    /** @type {ts.Expression[]} */
    const found = [];
    const visit = (node) => {
      if (isFunction(node)) return;
      if (ts.isReturnStatement(node)) {
        if (node.expression) found.push(node.expression);
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(fn.body);
    return found;
  }

  /** Too loose to describe an answer: what the caller passed says more. @param {ts.Type} type */
  const isLoose = (type) =>
    type.isUnion()
      ? type.types.some(isLoose)
      : type.isIntersection()
        ? type.types.some(isLoose)
        : Boolean(
            type.flags &
              (ts.TypeFlags.TypeParameter |
                ts.TypeFlags.NonPrimitive |
                ts.TypeFlags.Conditional),
          );

  /** An expression's own type, seen through parameters and wrappers. @param {ts.Expression} node @param {Env} env @returns {ts.Type} */
  function typeOf(node, env) {
    const at = bare(node);
    const own = checker.getTypeAtLocation(at);
    if (ts.isIdentifier(at)) {
      const symbol = symbolOf(at);
      const bound = symbol && env.held.get(symbol);
      if (bound) return typeOf(bound.node, bound.env);
      if (!isLoose(own)) return own;
      const made = symbol?.valueDeclaration;
      if (made && ts.isVariableDeclaration(made) && made.initializer)
        return typeOf(made.initializer, env);
      return own;
    }
    const plain = checker.getAwaitedType(own) ?? own;
    if (ts.isCallExpression(at) && isLoose(plain)) {
      const callee = follow(at.expression, env);
      const calleeType = checker.getTypeAtLocation(callee.node);
      const signature = calleeType.getCallSignatures()[0];
      if (signature) {
        const returned = signature.getReturnType();
        const settled = checker.getAwaitedType(returned) ?? returned;
        if (!isLoose(settled)) return settled;
      }
      const target = functionOf(at.expression, env);
      if (target) {
        const inner = bind(target.fn, at.arguments, env, target.env);
        const types = returnsOf(target.fn).map((r) => typeOf(r, inner));
        if (types.length === 1) return types[0];
      }
    }
    return plain;
  }

  /** The strings an expression can be. @param {ts.Expression} node @param {Env} env @returns {string[]} */
  function stringsOf(node, env) {
    const at = bare(node);
    if (ts.isStringLiteralLike(at)) return [at.text];
    if (ts.isTemplateExpression(at))
      return at.templateSpans.reduce(
        (heads, span) =>
          heads.flatMap((head) =>
            stringsOf(span.expression, env).map(
              (value) => head + value + span.literal.text,
            ),
          ),
        [at.head.text],
      );
    if (ts.isConditionalExpression(at))
      return [...stringsOf(at.whenTrue, env), ...stringsOf(at.whenFalse, env)];
    if (ts.isIdentifier(at)) {
      const found = follow(at, env);
      if (found.node !== at) return stringsOf(found.node, found.env);
    }
    const type = checker.getTypeAtLocation(at);
    const each = (type.isUnion() ? type.types : [type]).filter(
      (t) => !(t.flags & ts.TypeFlags.Undefined),
    );
    return each.every((t) => t.isStringLiteral())
      ? each.map((t) => /** @type {ts.StringLiteralType} */ (t).value)
      : [];
  }

  /** Each pass of a loop over a list written in the code, with its names bound. @param {ts.ForOfStatement} loop @param {Env} env @returns {Env[]} */
  function passes(loop, env) {
    const list = follow(loop.expression, env);
    if (!ts.isArrayLiteralExpression(list.node)) return [env];
    const [made] = /** @type {ts.VariableDeclarationList} */ (loop.initializer)
      .declarations;
    return list.node.elements.map((element) => {
      const held = new Map(env.held);
      const at = bare(element);
      const put = (name, node) => {
        const symbol = ts.isIdentifier(name) && symbolOf(name);
        if (symbol && node) held.set(symbol, { node, env: list.env });
      };
      if (ts.isArrayBindingPattern(made.name))
        made.name.elements.forEach((part, i) => {
          if (ts.isBindingElement(part) && ts.isArrayLiteralExpression(at))
            put(part.name, at.elements[i]);
        });
      else put(made.name, at);
      return new Env(held);
    });
  }

  /** Whether a mount function was handed the gate that refuses every key. @param {ts.Expression} gate */
  function refusesKeys(gate) {
    const param = symbolOf(bare(gate))?.valueDeclaration;
    if (!param || !ts.isParameter(param)) return false;
    const mount = /** @type {any} */ (param.parent);
    const at = mount.parameters.indexOf(param);
    const handed = mountCalls().get(mount.symbol) ?? [];
    return handed.some((call) =>
      /\.forbidAgents\(\)$/.test(call.arguments[at]?.getText() ?? ""),
    );
  }
  /** @type {Map<ts.Symbol, ts.CallExpression[]> | undefined} */
  let mounts;
  function mountCalls() {
    if (mounts) return mounts;
    mounts = new Map();
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const symbol = symbolOf(node.expression);
        if (symbol) mounts.set(symbol, [...(mounts.get(symbol) ?? []), node]);
      }
      ts.forEachChild(node, visit);
    };
    files.forEach(visit);
    return mounts;
  }

  /** Every route the server registers, with its handler. */
  function routes() {
    /** @type {Map<string, { handler: ts.Expression, env: Env, gated: boolean, refusesKeys: boolean, at: string }>} */
    const found = new Map();
    const methodsOf = (node, env) => {
      const at = bare(node);
      return ts.isArrayLiteralExpression(at)
        ? at.elements.flatMap((each) => stringsOf(each, env))
        : stringsOf(at, env);
    };
    const register = (node, env) => {
      if (
        !ts.isCallExpression(node) ||
        !ts.isPropertyAccessExpression(node.expression)
      )
        return;
      const verb = node.expression.name.text;
      if (!VERBS.has(verb) && verb !== "on") return;
      const gate = node.expression.expression;
      const receiver = checker.getTypeAtLocation(gate).symbol?.getName();
      if (receiver !== "Hono" && receiver !== "RouteGate") return;
      const [methods, rest] =
        verb === "on"
          ? [methodsOf(node.arguments[0], env), node.arguments.slice(1)]
          : [[verb.toUpperCase()], [...node.arguments]];
      for (const method of methods)
        for (const route of stringsOf(rest[0], env))
          found.set(`${method} ${route}`, {
            handler: receiver === "Hono" ? rest[rest.length - 1] : rest[1],
            env,
            gated: receiver === "RouteGate",
            refusesKeys: receiver === "RouteGate" && refusesKeys(gate),
            at: where(node),
          });
    };
    const visit = (node, env) => {
      register(node, env);
      if (ts.isForOfStatement(node)) {
        for (const pass of passes(node, env)) visit(node.statement, pass);
        return;
      }
      ts.forEachChild(node, (child) => visit(child, env));
    };
    for (const file of files) visit(file, NOTHING);
    return found;
  }

  /** @param {ts.Expression} node */
  const isContext = (node) =>
    checker.getTypeAtLocation(node).symbol?.getName() === "Context";

  /** A name set from the agent this call acts as. @param {ts.Expression} node @param {Env} env */
  function isAgentCheck(node, env) {
    const at = bare(node);
    if (!ts.isIdentifier(at)) return false;
    const made = follow(at, env).node;
    return (
      ts.isCallExpression(made) &&
      /^agentCallers\.get$/.test(made.expression.getText())
    );
  }

  /** @param {ts.Type} type @returns {number[]} */
  const numbersIn = (type) =>
    (type.isUnion() ? type.types : [type]).flatMap((t) =>
      t.isNumberLiteral() ? [t.value] : [],
    );

  /** A status table's entry for one code, read from its literal. @param {ts.Expression} node @param {string} code @returns {number[]} */
  function tableStatus(node, code) {
    const { node: at } = follow(node, NOTHING);
    if (ts.isObjectLiteralExpression(at)) {
      let held = [];
      for (const part of at.properties) {
        if (ts.isPropertyAssignment(part)) {
          const name = part.name;
          const text =
            ts.isIdentifier(name) || ts.isStringLiteralLike(name)
              ? name.text
              : null;
          if (text === code)
            held = numbersIn(checker.getTypeAtLocation(part.initializer));
        } else if (ts.isSpreadAssignment(part)) {
          const spread = tableStatus(part.expression, code);
          if (spread.length > 0) held = spread;
        }
      }
      return held;
    }
    if (
      ts.isCallExpression(at) &&
      at.expression.getText() === "Object.fromEntries"
    ) {
      const map = bare(at.arguments[0]);
      if (
        ts.isCallExpression(map) &&
        ts.isPropertyAccessExpression(map.expression)
      ) {
        const codes = checker.getTypeAtLocation(map.expression.expression);
        const item = checker.getIndexTypeOfType(codes, ts.IndexKind.Number);
        const pair = bare(/** @type {any} */ (map.arguments[0]).body);
        const each = item?.isUnion() ? item.types : [item];
        if (
          ts.isArrayLiteralExpression(pair) &&
          each.some((t) => t?.isStringLiteral() && t.value === code)
        )
          return [Number(bare(pair.elements[1]).getText())];
      }
      return [];
    }
    const held = checker.getTypeAtLocation(at).getProperty(code);
    return held ? numbersIn(checker.getTypeOfSymbol(held)) : [];
  }

  /** The statuses an answer with this code can have; null for an answer with none. @param {ts.Expression | undefined} node @param {Env} env @returns {(code: string | null) => number[]} */
  function statusOf(node, env) {
    if (!node) return () => [200];
    const at = bare(node);
    if (ts.isNumericLiteral(at)) return () => [Number(at.text)];
    if (ts.isIdentifier(at)) {
      const found = follow(at, env);
      if (found.node !== at) return statusOf(found.node, found.env);
      return () => numbersIn(checker.getTypeAtLocation(at));
    }
    if (
      ts.isBinaryExpression(at) &&
      at.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    ) {
      const left = statusOf(at.left, env);
      const right = statusOf(at.right, env);
      return (code) => (left(code).length > 0 ? left(code) : right(code));
    }
    if (ts.isConditionalExpression(at)) {
      const yes = statusOf(at.whenTrue, env);
      const no = statusOf(at.whenFalse, env);
      return (code) => {
        const holds = codeTest(at.condition, code, env);
        return holds === null
          ? [...new Set([...yes(code), ...no(code)])]
          : holds
            ? yes(code)
            : no(code);
      };
    }
    if (ts.isElementAccessExpression(at))
      return (code) => (code === null ? [] : tableStatus(at.expression, code));
    if (ts.isCallExpression(at)) {
      const target = functionOf(at.expression, env);
      if (target) return (code) => functionStatus(target.fn, code);
    }
    throw new Error(`${where(at)}: can't read this status: ${at.getText()}`);
  }

  /** A function from an error code to its status, run for one code. @param {any} fn @param {string | null} code */
  function functionStatus(fn, code) {
    if (!ts.isBlock(fn.body)) return statusOf(fn.body, NOTHING)(code);
    /** @type {number[]} */
    const all = [];
    for (const statement of fn.body.statements) {
      if (ts.isIfStatement(statement)) {
        const holds = codeTest(statement.expression, code, NOTHING);
        if (holds === false) continue;
        const then = ts.isBlock(statement.thenStatement)
          ? statement.thenStatement.statements[0]
          : statement.thenStatement;
        if (ts.isReturnStatement(then) && then.expression)
          all.push(...statusOf(then.expression, NOTHING)(code));
        if (holds) return all;
      } else if (ts.isReturnStatement(statement) && statement.expression) {
        return [...all, ...statusOf(statement.expression, NOTHING)(code)];
      }
    }
    return all;
  }

  /** Whether a test on an error code holds for `code`; null when it asks something else. @param {ts.Expression} node @param {string | null} code @param {Env} env @returns {boolean | null} */
  function codeTest(node, code, env) {
    const at = bare(node);
    if (ts.isBinaryExpression(at)) {
      const kind = at.operatorToken.kind;
      const name = bare(at.left);
      if (kind === ts.SyntaxKind.InKeyword && ts.isStringLiteralLike(name)) {
        const held = errorsIn(typeOf(at.right, env)).errors.filter((part) =>
          errorsIn(part).codes.some((each) => each === code),
        );
        const having = held.filter((part) => part.getProperty(name.text));
        return having.length === 0
          ? false
          : having.length === held.length || null;
      }
      if (
        kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
      ) {
        const right = bare(at.right);
        if (
          !ts.isStringLiteralLike(right) ||
          !/\b(error|code)$/.test(at.left.getText())
        )
          return null;
        const same = right.text === code;
        return kind === ts.SyntaxKind.EqualsEqualsEqualsToken ? same : !same;
      }
      const left = codeTest(at.left, code, env);
      const right = codeTest(at.right, code, env);
      if (kind === ts.SyntaxKind.BarBarToken)
        return left || right
          ? true
          : left === null || right === null
            ? null
            : false;
      if (kind === ts.SyntaxKind.AmpersandAmpersandToken)
        return left === false || right === false
          ? false
          : left === null || right === null
            ? null
            : true;
    }
    return null;
  }

  /**
   * The query values and headers a call reads, by name.
   * @param {{ call: ts.CallExpression, env: Env }[]} calls
   */
  function inputs(calls) {
    const query = new Set();
    const headers = new Set();
    for (const { call, env } of calls) {
      const text = call.expression.getText();
      if (/\breq\.header$/.test(text) && call.arguments[0])
        for (const name of stringsOf(call.arguments[0], env)) headers.add(name);
      if (/\breq\.quer(?:y|ies)$/.test(text)) {
        const names = call.arguments[0] && stringsOf(call.arguments[0], env);
        if (names?.length === 0)
          throw new Error(`${where(call)}: can't read this query value's name`);
        for (const name of names ?? readFrom(call, env)) query.add(name);
      }
      // Its own cursor and size arrive as every list's `cursor` and `limit`.
      if (text === "ownPage") {
        const cursor = stringsOf(call.arguments[1], env);
        const made = call.parent;
        if (
          !ts.isVariableDeclaration(made) ||
          !ts.isObjectBindingPattern(made.name)
        )
          throw new Error(`${where(call)}: can't follow this page's query`);
        const held = made.name.elements.find(
          (e) => (e.propertyName ?? e.name).getText() === "query",
        );
        if (held)
          for (const name of patternNames(held.name, env))
            if (name !== "limit" && !cursor.includes(name)) query.add(name);
      }
    }
    return { query, headers };
  }

  /** The names read where an object of query values goes: the call it is passed to, or the name it is given. @param {ts.Node} node @param {Env} env @returns {string[]} */
  function readFrom(node, env) {
    let at = node;
    let parent = node.parent;
    while (
      ts.isParenthesizedExpression(parent) ||
      ts.isAwaitExpression(parent) ||
      (ts.isConditionalExpression(parent) && parent.condition !== at) ||
      (ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      at = parent;
      parent = parent.parent;
    }
    if (ts.isPropertyAccessExpression(parent)) return [parent.name.text];
    if (ts.isElementAccessExpression(parent) && parent.expression === at)
      return stringsOf(parent.argumentExpression, env);
    if (ts.isVariableDeclaration(parent)) return patternNames(parent.name, env);
    if (ts.isSpreadAssignment(parent)) return readFrom(parent.parent, env);
    if (ts.isAsExpression(parent)) return readFrom(parent, env);
    if (ts.isCallExpression(parent)) {
      const i = parent.arguments.indexOf(/** @type {ts.Expression} */ (at));
      if (i < 0) return [];
      if (/^Object\.(entries|keys)$/.test(parent.expression.getText()))
        return casesIn(parent);
      const target = functionOf(parent.expression, env);
      const param = target?.fn.parameters[i];
      if (param) return patternNames(param.name, target.env);
      if (target || !functionOf(parent.expression, env)) {
        const type = checker.getResolvedSignature(parent);
        if (type?.declaration?.getSourceFile().isDeclarationFile) return [];
      }
      throw new Error(`${where(parent)}: can't follow this query`);
    }
    return [];
  }

  /** @param {ts.BindingName} name @param {Env} env @returns {string[]} */
  function patternNames(name, env) {
    if (ts.isIdentifier(name)) {
      const symbol = symbolOf(name);
      /** @type {string[]} */
      const names = [];
      const visit = (node) => {
        if (ts.isIdentifier(node) && node !== name && symbolOf(node) === symbol)
          names.push(...readFrom(node, env));
        ts.forEachChild(node, visit);
      };
      let scope = /** @type {ts.Node} */ (name);
      while (!isFunction(scope) && !ts.isSourceFile(scope))
        scope = scope.parent;
      if (following.has(symbol)) return [];
      following.add(symbol);
      visit(scope);
      following.delete(symbol);
      return names;
    }
    return name.elements.flatMap((part) => {
      if (!ts.isBindingElement(part)) return [];
      if (part.dotDotDotToken) return patternNames(part.name, env);
      return [(part.propertyName ?? part.name).getText()];
    });
  }

  /** @param {ts.Node} node */
  function casesIn(node) {
    let loop = node;
    while (!ts.isForOfStatement(loop)) {
      if (isFunction(loop)) return [];
      loop = loop.parent;
    }
    /** @type {string[]} */
    const names = [];
    const visit = (at) => {
      if (ts.isCaseClause(at) && ts.isStringLiteralLike(at.expression))
        names.push(at.expression.text);
      ts.forEachChild(at, visit);
    };
    visit(loop);
    return names;
  }

  /** @param {ts.Expression} node @param {Env} env @param {boolean} get @returns {string[]} */
  function codesOf(node, env, get) {
    const at = bare(node);
    if (ts.isConditionalExpression(at))
      return [
        ...codesOf(at.whenTrue, env, get),
        ...codesOf(at.whenFalse, env, get),
      ];
    if (ts.isObjectLiteralExpression(at)) {
      const spread = at.properties.flatMap((p) =>
        ts.isSpreadAssignment(p) ? codesOf(p.expression, env, get) : [],
      );
      const own = at.properties.find((p) => p.name?.getText() === "error");
      const value =
        own && ts.isPropertyAssignment(own) && bare(own.initializer);
      if (
        value &&
        ts.isPropertyAccessExpression(value) &&
        value.name.text === "error" &&
        ts.isIdentifier(value.expression) &&
        env.held.has(symbolOf(value.expression))
      ) {
        const possible = errorsIn(typeOf(value.expression, env)).codes;
        return literals(value).filter((code) => possible.includes(code));
      }
      return value
        ? literals(value)
        : own
          ? literals(/** @type {ts.Node} */ (own.name))
          : spread;
    }
    if (ts.isIdentifier(at)) {
      const bound = follow(at, env);
      if (bound.node !== at) {
        const declared = errorsIn(checker.getTypeAtLocation(at)).codes;
        const made = codesOf(bound.node, bound.env, get);
        // A test such as `"error" in result` may leave fewer than were made.
        return declared.length > 0
          ? made.filter((c) => declared.includes(c))
          : made;
      }
    }
    const declared = errorsIn(typeOf(at, env)).codes;
    if (ts.isCallExpression(at)) {
      const target = functionOf(at.expression, env);
      if (target?.fn.body) {
        const reached = [...refusals(target.fn, get)];
        const inner = bind(target.fn, at.arguments, env, target.env);
        const [only, ...more] = returnsOf(target.fn);
        if (
          only &&
          more.length === 0 &&
          ts.isCallExpression(bare(only)) &&
          reached.length === 0
        )
          return codesOf(only, inner, get);
        return declared.length > 0
          ? reached.filter((code) => declared.includes(code))
          : reached;
      }
    }
    return declared;
  }

  /** The refusals in an answer's type, and what is left of it. @param {ts.Type} type */
  function errorsIn(type) {
    const parts = type.isUnion() ? type.types : [type];
    /** @type {ts.Type[]} */
    const errors = [];
    /** @type {ts.Type[]} */
    const others = [];
    for (const part of parts) {
      const error = part.getProperty("error");
      const optional = error && error.flags & ts.SymbolFlags.Optional;
      (error && !optional ? errors : others).push(part);
    }
    const codes = errors.flatMap((part) => {
      const held = checker.getTypeOfSymbol(
        /** @type {ts.Symbol} */ (part.getProperty("error")),
      );
      return (held.isUnion() ? held.types : [held]).flatMap((t) =>
        t.isStringLiteral() ? [t.value] : [],
      );
    });
    return { errors, others, codes: [...new Set(codes)] };
  }

  /**
   * Every answer a handler can give a key.
   * @param {ts.Expression} handler
   * @param {Env} closed
   * @param {string} method
   */
  function answers(handler, closed, method) {
    /** @type {Answer[]} */
    const found = [];
    /** @type {{ call: ts.CallExpression, env: Env }[]} */
    const calls = [];
    const target = functionOf(handler, closed);
    if (!target) throw new Error(`${where(handler)}: can't find this handler`);
    /** @type {any[]} */
    const running = [];
    const noting = new Set();

    /** @param {any} fn @param {Env} env */
    function run(fn, env) {
      if (running.includes(fn)) return;
      running.push(fn);
      if (ts.isBlock(fn.body)) block(fn.body.statements, env);
      else {
        note(fn.body, env);
        answer(fn.body, env);
      }
      running.pop();
    }

    /** Statements in order; true once one always returns. @param {readonly ts.Statement[]} statements @param {Env} env @returns {boolean} */
    function block(statements, env) {
      for (const statement of statements) if (step(statement, env)) return true;
      return false;
    }

    /** @param {ts.Statement} statement @param {Env} env @returns {boolean} */
    function step(statement, env) {
      if (ts.isBlock(statement)) return block(statement.statements, env);
      if (ts.isReturnStatement(statement)) {
        if (statement.expression) {
          note(statement.expression, env);
          answer(statement.expression, env);
        }
        return true;
      }
      if (ts.isIfStatement(statement)) {
        if (isAgentCheck(statement.expression, env))
          return step(statement.thenStatement, env);
        const test = bare(statement.expression);
        if (
          ts.isBinaryExpression(test) &&
          ts.isStringLiteral(test.right) &&
          /\.req\.method$/.test(test.left.getText()) &&
          [
            ts.SyntaxKind.EqualsEqualsEqualsToken,
            ts.SyntaxKind.ExclamationEqualsEqualsToken,
          ].includes(test.operatorToken.kind)
        ) {
          const matches = method === test.right.text;
          const selected =
            matches ===
            (test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken)
              ? statement.thenStatement
              : statement.elseStatement;
          return selected ? step(selected, env) : false;
        }
        note(statement.expression, env);
        if (
          ts.isPrefixUnaryExpression(statement.expression) &&
          statement.expression.operand.getText().startsWith("agentCallers.has(")
        )
          return false;
        const then = step(statement.thenStatement, env);
        const other =
          statement.elseStatement !== undefined &&
          step(statement.elseStatement, env);
        return then && other;
      }
      if (ts.isTryStatement(statement)) {
        const tried = block(statement.tryBlock.statements, env);
        if (statement.catchClause)
          block(statement.catchClause.block.statements, env);
        return tried;
      }
      if (ts.isForOfStatement(statement) || ts.isWhileStatement(statement)) {
        step(statement.statement, env);
        return false;
      }
      if (ts.isSwitchStatement(statement)) {
        for (const clause of statement.caseBlock.clauses)
          block(clause.statements, env);
        return false;
      }
      note(statement, env);
      return false;
    }

    /** Keeps the calls in an expression, for the query values they read. @param {ts.Node} node @param {Env} env */
    function note(node, env) {
      if (isFunction(node)) return;
      if (ts.isCallExpression(node)) {
        calls.push({ call: node, env });
        // A helper or callback handed the request may read it too.
        const callee = bare(node.expression);
        const symbol = ts.isIdentifier(callee) && symbolOf(callee);
        // `ownPage` reads the page every list takes, which the reference
        // states once.
        if (
          symbol &&
          symbol.name !== "ownPage" &&
          (env.held.has(symbol) || node.arguments.some(isContext))
        ) {
          const helper = functionOf(callee, env);
          if (helper?.fn.body && !noting.has(helper.fn)) {
            noting.add(helper.fn);
            const inner = bind(helper.fn, node.arguments, env, helper.env);
            note(helper.fn.body, inner);
            noting.delete(helper.fn);
          }
        }
      }
      ts.forEachChild(node, (child) => note(child, env));
    }

    /** @param {ts.Expression} node @param {Env} env */
    function answer(node, env) {
      const at = bare(node);
      if (ts.isConditionalExpression(at)) {
        answer(at.whenTrue, env);
        answer(at.whenFalse, env);
        return;
      }
      if (
        ts.isBinaryExpression(at) &&
        [
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken,
        ].includes(at.operatorToken.kind)
      ) {
        answer(at.left, env);
        answer(at.right, env);
        return;
      }
      if (ts.isCallExpression(at)) {
        const callee = at.expression;
        if (
          ts.isPropertyAccessExpression(callee) &&
          CONTEXT_ANSWERS.has(callee.name.text) &&
          isContext(callee.expression)
        ) {
          const [body, status] = at.arguments;
          const json = callee.name.text === "json";
          const none = !body || body.kind === ts.SyntaxKind.NullKeyword;
          found.push({
            at: where(at),
            body: json ? "json" : none ? "none" : "raw",
            type: json ? typeOf(body, env) : null,
            status: statusOf(status, env),
            codes: json ? () => codesOf(body, env, method === "GET") : () => [],
          });
          return;
        }
        const target = functionOf(callee, env);
        if (target?.fn.body) {
          run(target.fn, bind(target.fn, at.arguments, env, target.env));
          return;
        }
      }
      if (ts.isPropertyAccessExpression(at)) {
        const source = follow(at.expression, env);
        if (ts.isCallExpression(source.node)) {
          const target = functionOf(source.node.expression, source.env);
          if (target) {
            const inner = bind(
              target.fn,
              source.node.arguments,
              source.env,
              target.env,
            );
            for (const made of returnsOf(target.fn))
              held(made, at.name.text, inner);
            return;
          }
        }
      }
      if (ts.isIdentifier(at)) {
        const made = follow(at, env);
        if (made.node !== at) {
          answer(made.node, made.env);
          return;
        }
      }
      if (ts.isNewExpression(at) && at.expression.getText() === "Response") {
        found.push({
          at: where(at),
          body: "raw",
          type: null,
          status: () => [200],
          codes: () => [],
        });
        return;
      }
      throw new Error(
        `${where(at)}: can't read this answer: ${at.getText().slice(0, 80)}`,
      );
    }

    /** @param {ts.Expression} node @param {string} name @param {Env} env */
    function held(node, name, env) {
      const at = bare(node);
      if (ts.isConditionalExpression(at)) {
        held(at.whenTrue, name, env);
        held(at.whenFalse, name, env);
      }
      if (!ts.isObjectLiteralExpression(at)) return;
      for (const part of at.properties)
        if (ts.isPropertyAssignment(part) && part.name.getText() === name)
          answer(part.initializer, env);
    }

    run(target.fn, target.env);
    return { answers: found, calls };
  }

  /** A type the server's code or its packages export, by name. @param {string} name */
  function typeNamed(name) {
    for (const file of program.getSourceFiles()) {
      if (file.fileName.includes("node_modules")) continue;
      const module = checker.getSymbolAtLocation(file);
      const found = module && checker.tryGetMemberInModuleExports(name, module);
      if (!found) continue;
      return checker.getDeclaredTypeOfSymbol(
        found.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(found)
          : found,
      );
    }
    throw new Error(`no type is named ${name}`);
  }

  return { checker, routes, answers, inputs, errorsIn, typeNamed };
}
