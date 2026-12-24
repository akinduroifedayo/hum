import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  appRequestSender,
  type Role,
  roles,
  type Session,
  sampleSession,
} from "@hum/session";
import { assetLeadOf, assetSenderOf } from "../src/asset-report-model.ts";

const holding = (
  held: readonly Role[],
  extra: Partial<Session> = {},
): Session => ({
  ...sampleSession,
  rolesAt: { ...sampleSession.rolesAt, D02: held },
  ...extra,
});

describe("Report a problem on a web asset page (#905)", () => {
  it("shows for every staff role, as staff", () => {
    for (const role of [
      "Technician",
      "Planner",
      "Supervisor",
      "Admin",
    ] as const) {
      assert.equal(assetSenderOf(holding([role]), false), "staff", role);
      assert.equal(assetLeadOf(holding([role]), false), "reportProblem");
    }
  });

  it("follows the shared rule for every role held alone", () => {
    for (const role of roles) {
      const shown = assetSenderOf(holding([role]), false);
      const rule = appRequestSender([role], true);
      // The asset page is a reader's page: a Requester alone never reaches it.
      assert.equal(shown, role === "Requester" ? null : rule, role);
    }
  });

  it("hides for a Viewer alone and a Requester alone", () => {
    assert.equal(assetLeadOf(holding(["Viewer"]), false), null);
    assert.equal(assetLeadOf(holding(["Requester"]), false), null);
  });

  it("shows for a Viewer who is also a Requester, as a requester", () => {
    assert.equal(
      assetSenderOf(holding(["Viewer", "Requester"]), false),
      "requester",
    );
  });

  it("counts a company-level role held at the site", () => {
    assert.equal(
      assetSenderOf(
        holding(["Viewer", "Planner"], { companyRole: "Planner" }),
        false,
      ),
      "staff",
    );
  });

  it("hides for a contractor guest and on a retired asset", () => {
    assert.equal(
      assetLeadOf(holding([], { guest: { ends_on: "2026-12-31" } }), false),
      null,
    );
    assert.equal(assetLeadOf(holding(["Technician"]), true), null);
  });

  it("reads the current site's roles only", () => {
    const session = holding(["Viewer"], {
      rolesAt: { D02: ["Viewer"], T01: ["Supervisor"] },
    });
    assert.equal(assetLeadOf(session, false), null);
  });
});

// The pages are .tsx, which node:test can't import: read their wiring.
const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

describe("the asset page reads the shared rule and sends to triage (#905)", () => {
  it("decides the lead slot from the person's session", () => {
    assert.match(
      read("shell/Shell.tsx"),
      /leadOf: \(retired\) => assetLeadOf\(session, retired\)/,
    );
    const page = read("locations/AssetPage.tsx");
    assert.match(page, /leadOf\?\.\(row\.state === "retired"\)/);
    // It stands in the row of the asset's other actions, last (#1354).
    assert.match(
      page,
      /className="asset-record-actions">\s*\{actions\}\s*\{lead && onReport \? \(\s*<AssetLeadSlot/,
    );
  });

  it("opens the existing form, read and sent through the app routes", () => {
    const report = read("requests/AssetReport.tsx");
    assert.match(report, /labelToken\(\{ kind: "asset", id: assetId \}\)/);
    assert.match(report, /api\.appLabel\(token\)/);
    assert.match(report, /<ReportForm[^>]*via="app"/s);
    assert.match(read("requests/RequestForm.tsx"), /via="link"/);
  });
});
