import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  permissionGroups,
  roleMatrixGroups,
  roleMatrixQualifier,
} from "../src/role-matrix.ts";
import {
  type Action,
  type AppRequestSender,
  appRequestSender,
  can,
  type Grant,
  grant,
  type Level,
  level,
  permissions,
  roles,
} from "../src/roles.ts";

const spec = readFileSync(
  new URL("../../../specs/hum-v1.md", import.meta.url),
  "utf8",
);

function specTable(): { header: string[]; rows: string[][] } {
  const start = spec.indexOf("### What each role may do");
  assert.ok(start >= 0, "role table heading missing from specs/hum-v1.md");
  const lines = spec
    .slice(start)
    .split("\n")
    .filter((l) => l.startsWith("|"));
  const cells = (l: string) =>
    l
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
  const [header, , ...rows] = lines.map(cells);
  assert.ok(header);
  return { header, rows };
}

function parseRowLabel(raw: string): {
  label: string;
  level?: Level;
  rule?: string;
  note?: string;
} {
  const match = /^(.*?) \(([^()]+)\)$/.exec(raw);
  if (!match) return { label: raw };
  const [, label = "", qualifier = ""] = match;
  const [scope, ...rest] = qualifier.split(";").map((p) => p.trim());
  if (scope === "company level only") {
    return { label, level: "company", rule: rest.join("; ") || undefined };
  }
  if (qualifier === "assets rule 8") return { label, rule: qualifier };
  // "a guest only on assigned work; Comments rule 2": a note, then its rule.
  const [ruled] = rest;
  if (scope && rest.length === 1 && ruled && /^Comments rule \d+$/.test(ruled))
    return { label, note: scope, rule: ruled };
  const workOrderRule =
    /^(?:(.+), )?((?:WO|Comments|Parts) rule \d+(?:, #\d+)?)$/.exec(qualifier);
  // A row with no rule keeps its whole qualifier as a note (#157's Crews & shifts row).
  if (!workOrderRule) return { label, note: qualifier };
  return { label, note: workOrderRule[1], rule: workOrderRule[2] };
}

const cellGrant: Record<string, Grant> = {
  yes: true,
  no: false,
  "own requests only": "own",
};

describe("role table", () => {
  const { header, rows } = specTable();

  it("lists the nine built-in roles in the spec's order", () => {
    assert.deepEqual(header.slice(1), [...roles]);
  });

  it("matches every cell of the spec table", () => {
    // Collect every difference, so a failure names each spec row to fix.
    const problems: string[] = [];
    // The spec writes marks straight; the catalog uses typographic ones (DESIGN.md).
    const straight = (s: string) =>
      s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
    const byLabel = new Map<string, Action>(
      (Object.keys(permissions) as Action[]).map((a) => [
        straight(permissions[a].specLabel),
        a,
      ]),
    );
    const seen = new Set<Action>();
    for (const [rawLabel = "", ...cells] of rows) {
      const { label, level: specLevel, rule, note } = parseRowLabel(rawLabel);
      const action = byLabel.get(label);
      if (!action) {
        problems.push(`spec row "${rawLabel}" has no action in roles.ts`);
        continue;
      }
      seen.add(action);
      if (level(action) !== specLevel) {
        problems.push(
          `spec row "${rawLabel}": level is ${specLevel ?? "any site"} in the spec, ${level(action) ?? "any site"} in roles.ts (${action})`,
        );
      }
      const row: { specLabel: string; specRule?: string; specNote?: string } =
        permissions[action];
      if (row.specRule !== rule) {
        problems.push(
          `spec row "${rawLabel}": rule is ${rule ?? "none"} in the spec, ${row.specRule ?? "none"} in roles.ts (${action})`,
        );
      }
      if (row.specNote !== note) {
        problems.push(
          `spec row "${rawLabel}": note is ${note ?? "none"} in the spec, ${row.specNote ?? "none"} in roles.ts (${action})`,
        );
      }
      roles.forEach((role, i) => {
        const cell = cells[i] ?? "";
        const expected = cellGrant[cell];
        if (expected === undefined) {
          problems.push(
            `spec row "${rawLabel}" / ${role}: unknown cell "${cell}"`,
          );
          return;
        }
        const actual = grant(role, action);
        if (actual !== expected) {
          problems.push(
            `spec row "${rawLabel}" / ${role}: spec says "${cell}", roles.ts (${action}) gives ${JSON.stringify(actual)}`,
          );
        }
      });
    }
    for (const [label, action] of byLabel) {
      if (!seen.has(action)) {
        problems.push(
          `roles.ts action ${action} ("${label}") is not in the spec table`,
        );
      }
    }
    assert.deepEqual(
      problems,
      [],
      `role table differs from specs/hum-v1.md:\n${problems.join("\n")}`,
    );
  });

  it("does not treat own requests only as a full grant", () => {
    assert.equal(grant("Requester", "readSiteRecords"), "own");
    assert.equal(can("Requester", "readSiteRecords"), false);
    assert.equal(can("Viewer", "readSiteRecords"), true);
  });
});

describe("read-only Roles matrix (#51)", () => {
  it("finds actions across words, sections and role qualifications on both clients", () => {
    assert.deepEqual(permissionGroups("  "), roleMatrixGroups);
    assert.ok(
      permissionGroups("ISSUE parts").some((g) =>
        g.actions.some((a) => a === "issueParts"),
      ),
    );
    assert.ok(
      permissionGroups("company level only").some((g) =>
        g.actions.some((a) => a === "editAssetTypes"),
      ),
    );
    assert.deepEqual(permissionGroups("missing permission"), []);
  });
  it("shows every permission row once and explains company-level grants", () => {
    const displayed = roleMatrixGroups.flatMap(({ actions }) => [...actions]);
    assert.deepEqual(displayed.sort(), Object.keys(permissions).sort());
    assert.equal(roleMatrixQualifier("editAssetTypes"), "Company level only");
    assert.equal(
      roleMatrixQualifier("editSites"),
      "Creating a site requires company-level Admin",
    );
    assert.equal(roleMatrixQualifier("readSiteRecords"), null);
    assert.equal(
      roleMatrixQualifier("sendAppRequest"),
      "A Requester only where the site requires sign-in",
    );
  });
});

describe("who may send a request from the app (Roles rule 7, #905)", () => {
  const staff: AppRequestSender = "staff";
  const expected: Record<
    (typeof roles)[number],
    { signIn: AppRequestSender | null; open: AppRequestSender | null }
  > = {
    Requester: { signIn: "requester", open: null },
    Viewer: { signIn: null, open: null },
    Technician: { signIn: staff, open: staff },
    "Team lead": { signIn: staff, open: staff },
    Planner: { signIn: staff, open: staff },
    Storekeeper: { signIn: staff, open: staff },
    Supervisor: { signIn: staff, open: staff },
    Manager: { signIn: staff, open: staff },
    Admin: { signIn: staff, open: staff },
  };

  for (const role of roles) {
    it(`${role} alone: ${expected[role].signIn} on a sign-in site, ${expected[role].open} on an open site`, () => {
      assert.equal(appRequestSender([role], true), expected[role].signIn);
      assert.equal(appRequestSender([role], false), expected[role].open);
    });
  }

  it("gives a Viewer-only person nothing, wherever they are", () => {
    assert.equal(appRequestSender(["Viewer"], true), null);
    assert.equal(appRequestSender(["Viewer"], false), null);
  });

  it("keeps a Requester who is also a Viewer on Requester rules", () => {
    assert.equal(appRequestSender(["Requester", "Viewer"], true), "requester");
    assert.equal(appRequestSender(["Viewer", "Requester"], false), null);
  });

  it("lets a Requester who is also a Technician send as staff", () => {
    assert.equal(appRequestSender(["Requester", "Technician"], true), "staff");
    assert.equal(appRequestSender(["Requester", "Technician"], false), "staff");
  });

  it("gives no role at the site (a contractor guest, an ended person) nothing", () => {
    assert.equal(appRequestSender([], true), null);
    assert.equal(appRequestSender([], false), null);
  });
});
