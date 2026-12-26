import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkWorkOrderStart } from "../src/work-order-start.ts";

test("a pre-start hold is not work history, and a return can have earlier starts", () => {
  const state = { readiness: [], to: "in_progress" } as const;
  for (const hasStarted of [false, true]) {
    assert.deepEqual(
      checkWorkOrderStart({ ...state, from: "scheduled", hasStarted }),
      {
        status: "in_progress",
        hasStarted,
      },
    );
    assert.deepEqual(
      checkWorkOrderStart({
        ...state,
        from: "on_hold",
        to: "scheduled",
        hasStarted,
      }),
      {
        status: "scheduled",
        hasStarted,
      },
    );
  }
  for (const from of ["on_hold", "complete", "closed"] as const)
    assert.deepEqual(
      checkWorkOrderStart({ ...state, from, hasStarted: true }),
      {
        status: "in_progress",
        hasStarted: true,
      },
    );
});

test("In progress writers use the checked status (#1455)", () => {
  const root = new URL("../../../", import.meta.url);
  const source = (file: string) => readFileSync(new URL(file, root), "utf8");
  // Moves from Scheduled, Complete and Closed share the lifecycle writer.
  // On-the-spot creation has a server writer and a phone projection.
  // Resume and Undo have separate server writes and one phone projection.
  for (const [file, write, count] of [
    ["apps/server/src/work-orders.ts", "status: start.status", 1],
    ["apps/server/src/sync.ts", "status: startDecision.status", 1],
    ["apps/server/src/work-order-time.ts", "status: start.status", 2],
    ["apps/mobile/src/work-orders/store.ts", "status: initial.status", 1],
    ["packages/session/src/work-orders.ts", "order.status = start.status", 2],
  ] as const) {
    const code = source(file);
    assert.equal(code.split(write).length - 1, count, file);
    const result = write.split(/[=:] /u)[1]?.split(".")[0];
    assert.match(
      code,
      new RegExp(`const ${result} = (?:checkWorkOrderStart|checkResume)\\(`),
      file,
    );
    if (file.endsWith("/work-order-time.ts"))
      assert.match(
        code,
        /const checkResume = \(\) =>\s*checkWorkOrderStart\(/u,
        file,
      );
  }

  const files = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "apps",
      "packages",
    ],
    {
      cwd: root,
      encoding: "utf8",
    },
  ).split("\0");
  const bypasses = new Set<string>();
  for (const file of files) {
    const production =
      /\/src\/.*\.[cm]?[jt]sx?$/u.test(file) &&
      !file.includes("/ui-proof/") &&
      !file.includes("/test/");
    const migration = file.endsWith(".sql") && file.includes("/migrations/");
    if (!production && !migration) continue;
    const code = source(file);
    if (
      /\bstatus["']?\s*(?::|=(?!=))\s*["']in_progress["']/u.test(
        migration ? code.replaceAll(/^(?!.*\b(?:SET|:=)\b).*$/gimu, "") : code,
      ) ||
      /\bstatus\s*:\s*[^\n,]+\?\s*["']in_progress["']/u.test(code) ||
      /\bUPDATE\s+work_order\s+SET\s+status\s*=\s*'in_progress'/iu.test(code)
    )
      bypasses.add(file);
  }
  assert.deepEqual([...bypasses], [], "unchecked In progress writes");
});
