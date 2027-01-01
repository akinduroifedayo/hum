// Fails when something a person or an agent can do isn't in the HumAI operation
// inventory, or changed since it was mapped (issue 1797). `pnpm lint` runs it.
//
//   node scripts/operation-coverage.mjs
//
// It compares the code with the merged map in specs/:
// - routes: every ROUTE_RULES entry, by method and path, with its rule, the
//   action or roles that rule resolves to, its agent policy and its MCP tools.
// - sync: every operation and command of each writable SYNC_REGISTRY table.
// - MCP: every tool by the route it calls, and every move of the status tool by
//   its own record of where it goes.
// - client controls: every top-level declaration in apps/web/src and
//   apps/mobile/src whose JSX sets a gesture prop (GESTURE_PROPS), and for a
//   mapped one, which props. src/ui and src/ui-proof are copied parts and a dev
//   page, so they don't count.
//
// What it can't see: a button added inside a declaration nobody has mapped, or
// beside one with the same prop; a gesture that isn't one of those JSX props
// (Gesture.Tap(), a DOM listener, props spread from an object); and a client
// operation with no JSX of its own, such as a new offline queue.
//
// Two digests pin what must not drift: the baseline operations' meaning, and
// the controls that had no operation when the check began. They are tripwires:
// changing one on purpose is possible, and shows in the diff.
//
// It judges the map, never behavior: nothing here is evidence that an
// operation works on web, iOS or Android.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const MAPS = {
  register: "specs/hum-ai-register.csv",
  routes: "specs/hum-ai-routes.csv",
  surfaces: "specs/hum-ai-surfaces.csv",
  roles: "specs/hum-ai-roles.csv",
  moves: "specs/hum-ai-moves.csv",
  unreconciled: "specs/hum-ai-unreconciled-controls.csv",
};
const FROM = {
  routes: "apps/server/src/permissions.ts",
  agents: "apps/server/src/agent-policy.ts",
  mcp: "apps/server/src/mcp.ts",
  sync: "packages/sync/src/registry.ts",
  roles: "packages/session/src/roles.ts",
};
const HELP = 'specs/hum-ai-operations.md, "When the coverage check fails"';

export const BASELINE = 670;
/** Each baseline operation's ID, target path and task, as at 24f7fc8d5. */
export const BASELINE_DIGEST =
  "2fb7f4551cb4ff4df8242e5cef86914ca6a48053f14d93b0ec7c55e18d0a0d3f";
/** Each control in the unreconciled list, which nobody edits. */
export const UNRECONCILED_DIGEST =
  "7d27087f998be0e726ea389497877a499966820b0dc5a1d6add31d4b12cf63af";

export const PLATFORMS = ["web", "ios", "android"];
const GESTURE_PROPS =
  /^on(?:Press|PressIn|PressOut|LongPress|Click|DoubleClick|Submit|SubmitEditing|Change|ChangeText|ValueChange|CheckedChange|SelectionChange|Select|Drop|Action|KeyDown|PointerDown|Refresh|BarcodeScanned)$/;
const STATUS_TOOL = "propose_work_order_status";
const BEHAVIORS = ["untested", "pending", "unsupported", "failed"];
const NO_REASON =
  /^(?:n\/?a|none|no|unknown|tbd|todo|excluded|internal|not applicable|not needed|no (?:literal )?(?:match|reference))\.?$/i;

const digest = (entries) =>
  createHash("sha256")
    .update([...entries].sort().join("\n"))
    .digest("hex");
export const baselineDigest = (register) =>
  digest(
    register
      .filter((row) => numberOf(row.operation) <= BASELINE)
      .map((row) => `${row.operation}\t${row["target path"]}\t${row.task}`),
  );
const unreconciledKeys = (rows) =>
  rows.flatMap((row) =>
    splitNames(row.controls).map(
      (name) => `apps/${row.surface}/src/${row.source} ${name}`,
    ),
  );
export const unreconciledDigest = (rows) => digest(unreconciledKeys(rows));

/** @param {string} text */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\n") {
      row.push(cell);
      cell = "";
      if (c === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (c !== "\r") cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const [head = [], ...body] = rows;
  return body.map((cells, i) => {
    if (cells.length !== head.length)
      throw new Error(
        `CSV row ${i + 2} has ${cells.length} cells, not ${head.length}: ${cells.join(",")}`,
      );
    return Object.fromEntries(head.map((name, at) => [name, cells[at]]));
  });
}

/** @param {readonly unknown[]} cells */
export const csvLine = (cells) =>
  cells
    .map((cell) => {
      const text = String(cell ?? "");
      return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    })
    .join(",");

/** Code as its tokens, so comments, line breaks and trailing commas don't count. */
export function tokensOf(code) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true);
  scanner.setText(code);
  const out = [];
  for (
    let kind = scanner.scan();
    kind !== ts.SyntaxKind.EndOfFileToken;
    kind = scanner.scan()
  ) {
    const token = scanner.getTokenText();
    if (/^[}\])]$/.test(token) && out.at(-1) === ",") out.pop();
    out.push(token);
  }
  if (out.at(-1) === ",") out.pop();
  return out.join(" ");
}

const parse = (file, text) =>
  ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
const lineOf = (node) => {
  const file = node.getSourceFile();
  return file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
};

/** Each ROUTE_RULES entry as written: "GET /api/sites" to its code and line. */
export function routeExpressions(text) {
  for (const statement of parse("permissions.ts", text).statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList
      .declarations) {
      if (name.getText() !== "ROUTE_RULES" || !initializer) continue;
      let value = initializer;
      while (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))
        value = value.expression;
      return new Map(
        value.properties.map((entry) => [
          entry.name.text,
          { code: entry.initializer.getText(), line: lineOf(entry) },
        ]),
      );
    }
  }
  throw new Error(`${FROM.routes} no longer declares ROUTE_RULES`);
}

/** What a route rule asks of a person, with named rules resolved. */
export function roleRule(rule) {
  const base = {
    action: () => rule.action,
    anyOf: () => rule.actions.join(" or "),
    roles: () => `roles ${rule.roles.join(", ")}`,
    sync: () => "each sync change",
    public: () => "public",
    identity: () => "any signed-in person",
    endedGuest: () => "ended guest",
  }[rule.kind];
  if (!base) throw new Error(`Unknown kind of route rule: ${rule.kind}`);
  return [
    base(),
    rule.guest && `guest ${rule.guest}`,
    rule.requestOwner && "request owner",
    rule.requires && `purchase grant ${rule.requires}`,
  ]
    .filter(Boolean)
    .join("; ");
}

const needsText = (needs) => [needs].flat().join(" or ");

/** Every operation and command a device may send. */
export function syncEntries(registry) {
  return registry.flatMap((entry) =>
    entry.ops.flatMap((op) =>
      op === "command"
        ? Object.entries(entry.commands ?? {}).map(([action, needs]) => ({
            table: entry.table,
            action,
            roles: needsText(needs),
          }))
        : [
            {
              table: entry.table,
              action: op,
              roles: needsText(
                op === "create" && entry.creates ? entry.creates : entry.needs,
              ),
            },
          ],
    ),
  );
}

const declared = new Map();
/** What a client file declares at its top level, and the gesture props each sets. */
export function declarationsOf(file, text) {
  const key = `${file}\n${text}`;
  const known = declared.get(key);
  if (known) return known;
  const names = new Set();
  const controls = new Map();
  for (const statement of parse(file, text).statements) {
    const made = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations
      : ts.isFunctionDeclaration(statement) ||
          ts.isClassDeclaration(statement) ||
          ts.isExportAssignment(statement)
        ? [statement]
        : [];
    for (const node of made) {
      const name = node.name?.getText() ?? "default";
      names.add(name);
      const gestures = new Set();
      const look = (at) => {
        if (ts.isJsxAttribute(at) && GESTURE_PROPS.test(at.name.getText()))
          gestures.add(at.name.getText());
        ts.forEachChild(at, look);
      };
      look(node);
      if (gestures.size)
        controls.set(name, {
          line: lineOf(node),
          gestures: [...gestures].sort().join("+"),
        });
    }
  }
  const found = { names, controls };
  declared.set(key, found);
  return found;
}

/** `web unverified | ios unknown | android excluded: reason`, as it reads. */
export function readPlatforms(cell) {
  const states = {};
  const wrong = [];
  for (const part of cell.split(" | ").filter((p) => p.trim())) {
    const [, platform, state, reason = ""] =
      /^(\S+) (unverified|unknown|excluded)(?:: *(.*))?$/.exec(part.trim()) ??
      [];
    if (platform === "mobile")
      wrong.push("platform: ios and android each on their own, not mobile");
    else if (!PLATFORMS.includes(platform) || states[platform])
      wrong.push(`platform: "${part.trim()}" can't be read`);
    else {
      states[platform] = state;
      if (state === "excluded" && !isReason(reason))
        wrong.push(`exclusion reason for ${platform}`);
    }
  }
  return { states, wrong };
}

/** @param {string} text */
const isReason = (text) => /\S\s+\S/.test(text) && !NO_REASON.test(text.trim());
const idsOf = (cell) => cell.split(" ").filter(Boolean);
const numberOf = (id) => Number(/^OP-(\d{3,})$/.exec(id)?.[1] ?? Number.NaN);
const idOf = (n) => `OP-${String(n).padStart(3, "0")}`;
const splitNames = (cell) => cell.split(" ").filter(Boolean);

function platformsOfFile(surface, file) {
  if (surface === "web") return ["web"];
  if (/\.ios\.tsx?$/.test(file)) return ["ios"];
  if (/\.android\.tsx?$/.test(file)) return ["android"];
  return ["ios", "android"];
}

/**
 * Everything in the code that the map doesn't hold, holds differently, or
 * holds though it is gone.
 * @param {{ register: string, routes: string, surfaces: string, roles: string, moves: string, unreconciled: string }} maps Each map's text.
 * @param {{ routes: any[], sync: any[], mcp: any[], client: Map<string, string>, roles: Record<string, any>, roleNames: readonly string[] }} sources
 */
export function checkCoverage(maps, sources) {
  /** @type {{ entry: string, from: string, problem: string, missing: string[], fix: string }[]} */
  const problems = [];
  const report = (entry, from, problem, missing, fix) =>
    problems.push({ entry, from, problem, missing, fix });

  const register = parseCsv(maps.register);
  const routeRows = parseCsv(maps.routes);
  const surfaceRows = parseCsv(maps.surfaces);
  const roleRows = parseCsv(maps.roles);
  const moveRows = parseCsv(maps.moves);
  const gapRows = parseCsv(maps.unreconciled);

  const index = (rows, keyOf, file, kind = "") => {
    const found = new Map();
    for (const row of rows) {
      const key = keyOf(row);
      if (found.has(key))
        report(
          `${kind}${key}`,
          file,
          "is mapped twice",
          ["one row for each entry"],
          `Join its rows in ${file}.`,
        );
      found.set(key, row);
    }
    return found;
  };
  const gone = (entry, file, source) =>
    report(
      entry,
      file,
      `is mapped, but ${source} no longer has it`,
      ["the source entry it describes"],
      `Delete or correct its row in ${file}. Its operations stay in the register.`,
    );
  const describe = (rule) =>
    rule
      .split(/ or |; /)
      .map((part) => {
        const row = sources.roles[part];
        return row
          ? `${part}: ${row.allowed.join(", ") || "no role, only people given it"}${row.ownOnly?.length ? `, own records only ${row.ownOnly.join(", ")}` : ""}${row.level ? `, ${row.level} level only` : ""}`
          : part;
      })
      .join(" / ");

  // The register: the baseline stays whole and nothing is called passed.
  const seen = new Map();
  for (const row of register)
    seen.set(row.operation, [...(seen.get(row.operation) ?? []), row]);
  let whole = true;
  for (let n = 1; n <= BASELINE; n++) {
    const rows = seen.get(idOf(n)) ?? [];
    if (rows.length === 1) continue;
    whole = false;

    report(
      `operation ${idOf(n)}`,
      MAPS.register,
      rows.length
        ? `is there ${rows.length} times`
        : "is gone or was renumbered",
      [
        `${idOf(n)} exactly once: the ${BASELINE} baseline operations are fixed`,
      ],
      `Restore the row in ${MAPS.register}. Give a new operation the next free ID.`,
    );
  }
  for (const [id, rows] of seen) {
    const from = MAPS.register;
    const n = numberOf(id);
    if (!(n > 0) || id !== idOf(n)) {
      report(
        `operation ${id}`,
        from,
        "isn't an operation ID",
        ["an ID such as OP-672"],
        `Correct it in ${from}.`,
      );
      continue;
    }
    if (n > BASELINE && rows.length > 1)
      report(
        `operation ${id}`,
        from,
        `is there ${rows.length} times`,
        ["one row for each ID"],
        `Give one of them the next free ID in ${from}.`,
      );
    for (const row of rows) {
      const missing = [];
      if (!/^(?:Read|Propose|Guide)$/.test(row["target path"]))
        missing.push("target path: Read, Propose or Guide");
      if (!row.task.trim()) missing.push("task");
      if (
        !/^(?:route|client or sync|target only|derived or manual · .+)$/.test(
          row.basis,
        )
      )
        missing.push(
          "basis: route, client or sync, target only, or derived or manual · a reason",
        );
      if (!BEHAVIORS.includes(row.behavior))
        missing.push(
          `behavior: one of ${BEHAVIORS.join(", ")}; this map can't hold proof of a pass`,
        );
      if (missing.length)
        report(
          `operation ${id}`,
          from,
          "is incomplete",
          missing,
          `Correct its row in ${from}.`,
        );
    }
  }
  if (whole && baselineDigest(register) !== BASELINE_DIGEST)
    report(
      `operations ${idOf(1)} to ${idOf(BASELINE)}`,
      MAPS.register,
      "no longer mean what they did",
      ["the original ID, target path and task of each baseline operation"],
      `Find the entry with git diff 24f7fc8d581eb8657288bb0641cca7233e9fca22 -- ${MAPS.register} and put it back. A new operation takes the next free ID.`,
    );

  const unknownIds = (ids) =>
    ids
      .filter((id) => !seen.has(id))
      .map((id) => `operation ${id} in ${MAPS.register}`);
  /** For each operation, what its map rows say about roles and platforms. */
  const covered = new Map();
  const cover = (ids, kind, roles, states) => {
    for (const id of ids) {
      const so = covered.get(id) ?? { kinds: new Set(), roles: false, at: {} };
      covered.set(id, so);
      so.kinds.add(kind);
      if (roles && roles !== "unknown") so.roles = true;
      for (const [platform, state] of Object.entries(states))
        if (so.at[platform] !== "unverified" && state !== "unknown")
          so.at[platform] = state;
    }
  };
  /** What a map row leaves out, whatever it maps. */
  const gapsIn = (row, excluded, wanted, real) => {
    const ids = idsOf(row["operation IDs"]);
    const missing = unknownIds(ids);
    if (!ids.length && !excluded.trim())
      missing.push("operation ID, or a reason to exclude it");
    else if (excluded.trim() && !isReason(excluded))
      missing.push("exclusion reason that says what it is");
    if (ids.length && excluded.trim())
      missing.push("either operation IDs or an exclusion, not both");
    if (!row.roles.trim())
      missing.push(
        real ? `role: ${real} (${describe(real)})` : "role: who may use it",
      );
    const { states, wrong } = readPlatforms(row.platforms);
    missing.push(...wrong);
    if (!excluded.trim())
      for (const platform of wanted)
        if (!states[platform])
          missing.push(
            `platform: ${platform} (unverified, unknown or excluded: why)`,
          );
    return { ids, missing, states };
  };

  // Routes.
  const routes = index(
    routeRows,
    (row) => `${row.method} ${row["registered path"]}`,
    MAPS.routes,
    "route ",
  );
  const toolsAt = (key) =>
    new Set(sources.mcp.filter((m) => m.route === key).map((m) => m.tool));
  const routeKeys = new Set();
  for (const route of sources.routes) {
    const key = `${route.method} ${route.path}`;
    routeKeys.add(key);
    const from = `${FROM.routes}:${route.line}`;
    const row = routes.get(key);
    if (!row) {
      const paste = csvLine([
        "",
        route.method,
        route.path,
        route.code.replace(/\s+/g, " "),
        "<operation IDs>",
        "<or why it is excluded>",
        route.agent,
        [...toolsAt(key)].join(" "),
        "<target paths>",
        "untested",
        "",
        "",
        route.roles,
        "web <state> | ios <state> | android <state>",
      ]);
      report(
        `route ${key}`,
        from,
        "isn't mapped",
        [
          "operation ID, or a reason to exclude it",
          `role: ${route.roles} (${describe(route.roles)})`,
          "platform: web, ios and android, each unknown until someone says",
        ],
        `Add a row to ${MAPS.routes}: ${paste}`,
      );
      continue;
    }
    const excluded = row["excluded transport or infrastructure"];
    const { ids, missing, states } = gapsIn(
      row,
      excluded,
      PLATFORMS,
      route.roles,
    );
    if (row.behavior !== (excluded.trim() ? "internal" : "untested"))
      missing.push(
        "behavior: untested, or internal for an excluded route; this map can't hold proof of a pass",
      );
    if (missing.length)
      report(
        `route ${key}`,
        from,
        "has an incomplete mapping",
        missing,
        `Complete its row in ${MAPS.routes}.`,
      );
    cover(ids, "route", row.roles, states);
    const changed = [];
    if (tokensOf(row["permission rule expression"]) !== tokensOf(route.code))
      changed.push(
        `permission rule expression: was ${row["permission rule expression"]}, now ${route.code.replace(/\s+/g, " ")}`,
      );
    if (row.roles.trim() && row.roles !== route.roles)
      changed.push(
        `role: was ${row.roles}, now ${route.roles} (${describe(route.roles)})`,
      );
    if (row["agent policy"] !== route.agent)
      changed.push(
        `agent policy: was ${row["agent policy"] || "blank"}, now ${route.agent} (${FROM.agents})`,
      );
    if (changed.length)
      report(
        `route ${key}`,
        from,
        "changed since it was mapped",
        changed,
        `Check its operations still fit, then update its row in ${MAPS.routes}.`,
      );
  }
  for (const key of routes.keys())
    if (!routeKeys.has(key)) gone(`route ${key}`, MAPS.routes, FROM.routes);

  // MCP tools and the status tool's moves.
  const answers = (route) => {
    const source = sources.routes.find(
      (r) => `${r.method} ${r.path}` === route,
    );
    return [
      `role: ${source ? `${source.roles} (${describe(source.roles)})` : "unknown, no route rule answers it"}`,
      "platform: none of its own; an outside caller is counted apart from web, ios and android",
    ];
  };
  const moves = index(
    moveRows,
    (row) => `${row.tool} ${row.move}`,
    MAPS.moves,
    "MCP move ",
  );
  const moveKeys = new Set();
  for (const { tool, move, route } of sources.mcp) {
    if (!move) {
      if (splitNames(routes.get(route)?.["MCP tools"] ?? "").includes(tool))
        continue;
      report(
        `MCP tool ${tool}`,
        FROM.mcp,
        "isn't mapped",
        [
          routes.has(route)
            ? `its name beside ${route}`
            : `operation ID: ${route ?? "the call it makes"} has no row`,
          ...answers(route),
        ],
        `Put ${tool} under "MCP tools" on the row for the route it calls in ${MAPS.routes}, and check its operation IDs.`,
      );
      continue;
    }
    const key = `${tool} ${move}`;
    moveKeys.add(key);
    const row = moves.get(key);
    const ids = idsOf(row?.["operation IDs"] ?? "");
    const wrong = unknownIds(ids);
    if (!ids.length) wrong.push("operation ID");
    if (row && `${row.method} ${row.path}` !== route)
      wrong.push(
        `its destination: recorded as ${row.method} ${row.path}, now ${route ?? "no known route"}`,
      );
    if (!wrong.length) continue;
    report(
      `MCP move ${key}`,
      FROM.mcp,
      row ? "doesn't match its record" : "isn't mapped",
      [...wrong, ...answers(route)],
      `It calls ${route ?? "no known route"}. ${row ? "Correct" : "Add"} its record in ${MAPS.moves}: ${csvLine([tool, move, ...(route ?? "<method> <path>").split(" "), "<operation IDs>"])}`,
    );
  }
  for (const key of moves.keys())
    if (!moveKeys.has(key)) gone(`MCP move ${key}`, MAPS.moves, FROM.mcp);
  for (const [key, row] of routes)
    for (const tool of splitNames(row["MCP tools"]))
      if (routeKeys.has(key) && !toolsAt(key).has(tool))
        report(
          `MCP tool ${tool}`,
          MAPS.routes,
          `is mapped to ${key}, but doesn't call it`,
          ["a tool that makes this call"],
          `Remove it from that row in ${MAPS.routes}.`,
        );

  // Sync operations and commands, and the client controls.
  const surfaces = index(
    surfaceRows,
    (row) => `${row.surface} ${row["source or table"]} ${row.action}`,
    MAPS.surfaces,
  );
  const syncKeys = new Set();
  for (const { table, action, roles } of sources.sync) {
    const key = `sync ${table} ${action}`;
    syncKeys.add(key);
    const row = surfaces.get(key);
    if (!row) {
      const paste = csvLine([
        "sync",
        table,
        action,
        "<operation IDs>",
        "<or why it is excluded>",
        "",
        "",
        roles,
        "web <state> | ios <state> | android <state>",
      ]);
      report(
        key,
        FROM.sync,
        "isn't mapped",
        [
          "operation ID, or a reason to exclude it",
          `role: ${roles} (${describe(roles)})`,
          "platform: web, ios and android, each unknown until someone says",
        ],
        `Add a row to ${MAPS.surfaces}: ${paste}`,
      );
      continue;
    }
    const { ids, missing, states } = gapsIn(
      row,
      row.excluded,
      PLATFORMS,
      roles,
    );
    if (missing.length)
      report(
        key,
        FROM.sync,
        "has an incomplete mapping",
        missing,
        `Complete its row in ${MAPS.surfaces}.`,
      );
    cover(ids, "surface", row.roles, states);
    if (row.roles.trim() && row.roles !== roles)
      report(
        key,
        FROM.sync,
        "changed since it was mapped",
        [`role: was ${row.roles}, now ${roles} (${describe(roles)})`],
        `Check its operations still fit, then update its row in ${MAPS.surfaces}.`,
      );
  }

  const isRole = (text) =>
    /^(?:unknown|public|any signed-in person)$/.test(text) ||
    (text.startsWith("roles ")
      ? text
          .slice(6)
          .split(", ")
          .every((r) => sources.roleNames.includes(r))
      : text.split(" or ").every((a) => Object.hasOwn(sources.roles, a)));
  const mapped = new Set();
  for (const [key, row] of surfaces) {
    const file = row["source or table"];
    if (row.surface === "sync") {
      if (!syncKeys.has(key)) gone(key, MAPS.surfaces, FROM.sync);
      continue;
    }
    if (row.surface !== "web" && row.surface !== "mobile") {
      report(
        key,
        MAPS.surfaces,
        "has no such surface",
        ["surface: sync, web or mobile"],
        `Correct its row in ${MAPS.surfaces}.`,
      );
      continue;
    }
    const where = `apps/${row.surface}/src/${file}`;
    const text = sources.client.get(where);
    if (text === undefined) {
      report(
        key,
        MAPS.surfaces,
        `names ${where}, which was deleted or renamed`,
        ["the file it maps"],
        `Point its row in ${MAPS.surfaces} at the new file, or delete the row. Its operations stay in the register.`,
      );
      continue;
    }
    const { ids, missing, states } = gapsIn(
      row,
      row.excluded,
      platformsOfFile(row.surface, file),
      null,
    );
    if (row.roles.trim() && !isRole(row.roles))
      missing.push(
        `role: "${row.roles}" is neither an action in ${FROM.roles}, a list such as roles Planner, Admin, nor unknown`,
      );
    if (!row.action.trim()) missing.push("action");
    const names = splitNames(row.controls);
    if (!names.length) missing.push("controls: what the file declares for it");
    const made = declarationsOf(where, text);
    const gestures = names
      .filter((name) => made.controls.has(name))
      .map((name) => `${name}:${made.controls.get(name).gestures}`)
      .join(" ");
    if (row.gestures !== gestures)
      missing.push(
        `gestures: recorded as ${row.gestures || "none"}, now ${gestures || "none"}`,
      );
    for (const name of names) {
      mapped.add(`${where} ${name}`);
      if (!made.names.has(name))
        missing.push(`${name}, which the file no longer declares`);
    }
    if (missing.length)
      report(
        key,
        where,
        "has an incomplete or stale mapping",
        missing,
        `Correct its row in ${MAPS.surfaces}.`,
      );
    cover(ids, "surface", row.roles, states);
  }

  const gaps = new Set(unreconciledKeys(gapRows));
  if (unreconciledDigest(gapRows) !== UNRECONCILED_DIGEST)
    report(
      "the list of unreconciled controls",
      MAPS.unreconciled,
      "was edited",
      ["a mapping for each new or renamed control; the list is frozen"],
      `See what changed with git diff origin/main -- ${MAPS.unreconciled}, put it back, and map the control in ${MAPS.surfaces}.`,
    );
  const open = { web: 0, mobile: 0 };
  let controls = 0;
  for (const [where, text] of sources.client) {
    const [, surface, file] =
      /^apps\/(web|mobile)\/src\/(.+\.tsx)$/.exec(where) ?? [];
    if (!surface || /^ui(?:-proof)?\//.test(file)) continue;
    for (const [name, { line, gestures }] of declarationsOf(where, text)
      .controls) {
      controls++;
      const key = `${where} ${name}`;
      if (mapped.has(key)) continue;
      if (gaps.has(key)) {
        open[surface]++;
        continue;
      }
      const on = platformsOfFile(surface, file);
      const paste = csvLine([
        surface,
        file,
        "<what it does>",
        "<operation IDs>",
        "<or why it is excluded>",
        name,
        `${name}:${gestures}`,
        "<role>",
        on.map((p) => `${p} unverified`).join(" | "),
      ]);
      report(
        `${surface} control ${name}`,
        `${where}:${line}`,
        "isn't mapped",
        [
          "operation ID, or a reason to exclude it",
          "role: who may use it",
          `platform: ${on.join(" and ")}${on.length > 1 ? ", each on its own" : ""}`,
        ],
        `Add a row to ${MAPS.surfaces}: ${paste}`,
      );
    }
  }

  // Who each action lets through.
  const used = new Set(
    [...sources.routes, ...sources.sync]
      .flatMap((s) => s.roles.split(/ or |; /))
      .filter((part) => Object.hasOwn(sources.roles, part)),
  );
  const roleMap = index(roleRows, (row) => row.action, MAPS.roles, "action ");
  for (const action of used) {
    const real = sources.roles[action];
    const now = [
      action,
      real.allowed.join(" | "),
      (real.ownOnly ?? []).join(" | "),
      real.level ?? "",
    ];
    const row = roleMap.get(action);
    if (row && csvLine(Object.values(row)) === csvLine(now)) continue;
    report(
      `action ${action}`,
      FROM.roles,
      row ? "lets other roles through than it did" : "has no roles in the map",
      [
        row
          ? `role: was ${csvLine(Object.values(row).slice(1))}, now ${csvLine(now.slice(1))}`
          : `role: ${describe(action)}`,
      ],
      `Check the operations behind it, then set its row in ${MAPS.roles}: ${csvLine(now)}`,
    );
  }
  for (const action of roleMap.keys())
    if (!used.has(action))
      gone(`action ${action}`, MAPS.roles, "every route and sync rule");

  // Each operation keeps the evidence its basis claims, and a new one is settled.
  const inClients = new Set(
    routeRows
      .filter(
        (row) =>
          row["web path references"].trim() ||
          row["mobile path references"].trim(),
      )
      .flatMap((row) => idsOf(row["operation IDs"])),
  );
  for (const [id, [row]] of seen) {
    const so = covered.get(id);
    const from = MAPS.register;
    if (numberOf(id) > BASELINE) {
      const missing = [];
      // A route no client uses yet is unknown everywhere: pending, never excluded.
      const pending =
        so &&
        !so.kinds.has("surface") &&
        !Object.keys(so.at).length &&
        !inClients.has(id);
      if (!so)
        missing.push("a row that maps a route, sync command or control to it");
      if (!so?.roles) missing.push("role: no row says who may use it");
      for (const platform of PLATFORMS)
        if (!so?.at[platform] && !pending)
          missing.push(
            `platform: ${platform} is unknown; say unverified, or excluded: why`,
          );
      if (missing.length)
        report(
          `operation ${id}`,
          from,
          "is new and its mapping isn't settled",
          missing,
          `Complete its rows in ${MAPS.routes} or ${MAPS.surfaces}.`,
        );
    }
    const kind = { route: "route", "client or sync": "surface" }[row.basis];
    if (kind && !so?.kinds.has(kind) && (so || numberOf(id) <= BASELINE))
      report(
        `operation ${id}`,
        from,
        `rests on "${row.basis}", but no such row maps to it`,
        ["the source entry it was counted from"],
        `Map it in ${kind === "route" ? MAPS.routes : MAPS.surfaces}, or change its basis. Keep the row.`,
      );
  }

  const count = (rows, by) => {
    const out = {};
    for (const row of rows) out[by(row)] = (out[by(row)] ?? 0) + 1;
    return out;
  };
  return {
    problems,
    counts: {
      operations: register.length,
      baseline: [...seen.keys()].filter((id) => numberOf(id) <= BASELINE)
        .length,
      basis: count(register, (row) => row.basis.split(" · ")[0]),
      behavior: count(register, (row) => row.behavior),
      routes: sources.routes.length,
      routesExcluded: routeRows.filter(
        (row) => row["excluded transport or infrastructure"],
      ).length,
      agents: count(sources.routes, (route) => route.agent),
      sync: sources.sync.length,
      syncTables: new Set(sources.sync.map((s) => s.table)).size,
      clientRows: surfaceRows.filter((row) => row.surface !== "sync").length,
      tools: new Set(sources.mcp.map((m) => m.tool)).size,
      moves: sources.mcp.filter((m) => m.move).length,
      controls,
      unreconciled: open,
      unknown: Object.fromEntries(
        PLATFORMS.map((platform) => [
          platform,
          register.filter((row) => !covered.get(row.operation)?.at[platform])
            .length,
        ]),
      ),
    },
  };
}

/** @param {{ entry: string, from: string, problem: string, missing: string[], fix: string }} problem */
export const say = ({ entry, from, problem, missing, fix }) =>
  [
    `${entry} ${problem}. (${from})`,
    ...missing.map((what) => `    missing: ${what}`),
    `    fix: ${fix}`,
  ].join("\n");

/** Every MCP tool and status move, with the route its call reaches or null. */
async function mcpEntries(serveMcp, routes) {
  const ask = async (method, params, callApi) => {
    const res = await serveMcp(
      new Request("http://hum.invalid/api/mcp", {
        method: "POST",
        headers: {
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
        },
      }),
      { jsonrpc: "2.0", id: 1, method, params },
      callApi,
    );
    const text = await res.text();
    const data = text.startsWith("{")
      ? text
      : text
          .split("\n")
          .findLast((line) => line.startsWith("data: "))
          ?.slice(6);
    return JSON.parse(data ?? "null").result;
  };
  const filler = "00000000-0000-4000-8000-000000000000";
  const { tools } = await ask("tools/list", {}, () => {
    throw new Error("listing the tools called the API");
  });
  const entries = [];
  for (const { name: tool, inputSchema } of tools) {
    const moves =
      tool === STATUS_TOOL ? inputSchema.properties.move.enum : [undefined];
    for (const move of moves) {
      let sent;
      const args = Object.fromEntries(
        Object.keys(inputSchema.properties).map((name) => [
          name,
          name === "move" && move ? move : filler,
        ]),
      );
      await ask("tools/call", { name: tool, arguments: args }, async (call) => {
        sent = call;
        return Response.json({});
      });
      const parts = sent
        ? new URL(sent.path, "http://hum.invalid").pathname.split("/")
        : [];
      const route = routes.find(({ method, path: pattern }) => {
        const wanted = pattern.split("/");
        return (
          method === sent?.method &&
          wanted.length === parts.length &&
          wanted.every((w, i) =>
            w.startsWith(":") ? parts[i] === filler : w === parts[i],
          )
        );
      });
      entries.push({
        tool,
        move,
        route: route ? `${route.method} ${route.path}` : null,
      });
    }
  }
  return entries;
}

export const readMaps = (root = ROOT) =>
  Object.fromEntries(
    Object.entries(MAPS).map(([name, file]) => [
      name,
      fs.readFileSync(path.join(root, file), "utf8"),
    ]),
  );

/** Reads the code itself: no database, key, network or AI setting. */
export async function readSources() {
  const load = (file) => import(new URL(`../${file}`, import.meta.url).href);
  const [
    { ROUTE_RULES },
    { agentCall },
    { serveMcp },
    { SYNC_REGISTRY },
    role,
  ] = await Promise.all(
    [FROM.routes, FROM.agents, FROM.mcp, FROM.sync, FROM.roles].map(load),
  );
  const written = routeExpressions(
    fs.readFileSync(path.join(ROOT, FROM.routes), "utf8"),
  );
  const routes = Object.entries(ROUTE_RULES).map(([key, rule]) => {
    const [method, pattern] = key.split(" ");
    const at = written.get(key);
    if (!at) throw new Error(`Can't find ${key} as written in ${FROM.routes}`);
    return {
      method,
      path: pattern,
      ...at,
      roles: roleRule(rule),
      agent: agentCall(method, pattern),
    };
  });
  const client = new Map();
  for (const app of ["web", "mobile"]) {
    const src = `apps/${app}/src`;
    for (const name of fs
      .readdirSync(path.join(ROOT, src), { recursive: true })
      .map((name) => String(name).split(path.sep).join("/"))
      .sort())
      if (/\.tsx?$/.test(name))
        client.set(
          `${src}/${name}`,
          fs.readFileSync(path.join(ROOT, src, name), "utf8"),
        );
  }
  return {
    routes,
    sync: syncEntries(SYNC_REGISTRY),
    mcp: await mcpEntries(serveMcp, routes),
    client,
    roles: { ...role.permissions },
    roleNames: role.roles,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, counts } = checkCoverage(readMaps(), await readSources());
  if (problems.length) {
    console.error(
      `${problems.length} ${problems.length === 1 ? "entry differs" : "entries differ"} from the HumAI operation inventory:\n`,
    );
    for (const problem of problems) console.error(`  ${say(problem)}\n`);
    console.error(`How to map one: ${HELP}.`);
    process.exitCode = 1;
  } else {
    const { unknown, unreconciled } = counts;
    console.log(
      [
        `HumAI operation inventory matches the code: ${counts.operations} operations (${counts.baseline} baseline), ${counts.routes} routes, ${counts.sync} sync actions on ${counts.syncTables} tables, ${counts.clientRows} client mappings, ${counts.tools} MCP tools and ${counts.moves} status moves.`,
        `Still open, and still counted: platform unknown for ${unknown.web} operations on web, ${unknown.ios} on ios and ${unknown.android} on android; ${unreconciled.web} web and ${unreconciled.mobile} mobile controls with no operation (${MAPS.unreconciled}). No behavior is checked here.`,
      ].join("\n"),
    );
  }
}
