import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Role, roles, sampleSession } from "@hum/session";
import {
  comingLater,
  emptyAssets,
  emptyInbox,
  storeLine,
  syncError,
} from "../src/shell/copy.ts";
import {
  fabSize,
  headerLayout,
  messageLayout,
  touchTarget,
} from "../src/shell/layout.ts";
import { previewAs, shortName } from "../src/shell/session.ts";
import { accountLine, sheetGroups, siteDetail } from "../src/shell/sheet.ts";
import { syncPill } from "../src/shell/sync.ts";
import {
  addButton,
  defaultTab,
  hasAddButton,
  tabs,
} from "../src/shell/tabs.ts";

describe("tabs", () => {
  it("keeps Today, Assets, Parts and Inbox in place and opens on Assets", () => {
    assert.deepEqual(
      tabs.map((t) => [t.label, t.built]),
      [
        ["Today", false],
        ["Assets", true],
        ["Parts", false],
        ["Inbox", true],
      ],
    );
    assert.equal(defaultTab, "assets");
  });

  it("says when unbuilt tabs are coming", () => {
    const messages = tabs.flatMap((t) => (t.built ? [] : [t.message]));
    assert.deepEqual(messages, [
      "Work orders are coming in a later version.",
      "Parts are coming in a later version.",
    ]);
  });

  it("shows + on Assets only to roles that may add assets and locations", () => {
    const withAdd = roles.filter((r) => addButton("assets", r) !== null);
    assert.deepEqual(withAdd, [
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
      "Admin",
    ]);
    assert.equal(
      addButton("assets", "Planner")?.message,
      "Adding assets and locations is coming in a later version.",
    );
    assert.equal(addButton("inbox", "Admin"), null);
    assert.equal(hasAddButton("Admin"), true);
    assert.equal(hasAddButton("Technician"), false);
  });
});

describe("site & account sheet", () => {
  const links = (role: Role) =>
    sheetGroups(previewAs(role))
      .flatMap((g) => g.rows)
      .flatMap((r) => (r.kind === "link" ? [r] : []));

  it("shows each role only what it may manage, as DESIGN.md #51", () => {
    const manage = (role: Role) =>
      sheetGroups(previewAs(role))
        .find((g) => g.id === "manage")
        ?.rows.flatMap((r) => (r.kind === "site" ? [] : [r.label])) ?? [];
    assert.deepEqual(
      roles.map((role) => [role, manage(role)]),
      [
        ["Requester", []],
        ["Viewer", []],
        ["Technician", []],
        ["Team lead", []],
        ["Planner", ["Locations"]],
        ["Storekeeper", ["Locations"]],
        ["Supervisor", ["Locations"]],
        ["Manager", ["Locations", "Audit trail"]],
        ["Admin", ["Sites", "People & roles", "Audit trail"]],
      ],
    );
    assert.deepEqual(
      sheetGroups(previewAs("Technician")).map((g) => g.title),
      ["Site", null],
    );
  });

  it("previews the role at every site", () => {
    const [site] = sheetGroups(previewAs("Admin"));
    assert.deepEqual(
      site?.rows.map((r) => (r.kind === "site" ? r.role : r.label)),
      ["Admin", "Admin"],
    );
  });

  it("lists the person's sites with the current one marked and their role", () => {
    const [site] = sheetGroups(sampleSession);
    assert.deepEqual(
      site?.rows.map((r) =>
        r.kind === "site" ? [r.site.code, r.role, r.current] : r.label,
      ),
      [
        ["D02", "Supervisor", true],
        ["T01", "Supervisor", false],
      ],
    );
  });

  it("leaves out sites the person does not belong to", () => {
    const one = {
      ...sampleSession,
      roleAt: { D02: "Supervisor" } as const,
    };
    assert.equal(sheetGroups(one)[0]?.rows.length, 1);
  });

  it("shows later-version messages and no counts on Admin rows", () => {
    assert.deepEqual(
      links("Admin").map((r) => [r.label, "count" in r, r.message]),
      [
        [
          "People & roles",
          false,
          "People & roles are coming in a later version.",
        ],
        ["Audit trail", false, "The audit trail is coming in a later version."],
        ["Settings", false, "Settings are coming in a later version."],
      ],
    );
  });

  it("ends the account group with Sign out, which signs out", () => {
    const account = sheetGroups(previewAs("Technician")).at(-1);
    assert.deepEqual(account?.rows.at(-1), {
      kind: "sign-out",
      label: "Sign out",
    });
  });

  it("says Locations are coming later on a Supervisor's sheet", () => {
    const [locations] = links("Supervisor");
    assert.deepEqual(locations && [locations.id, locations.message], [
      "locations",
      "Locations are coming in a later version.",
    ]);
  });

  it("puts role and site under the person's name", () => {
    assert.equal(accountLine(sampleSession), "Supervisor · Dallas Plant 02");
  });

  it("says `all sites` for a company-level role (50-10)", () => {
    const admin = { ...previewAs("Admin"), companyRole: "Admin" as const };
    assert.equal(accountLine(admin), "Admin · all sites");
  });

  it("opens the Sites screen from Manage, for an Admin only", () => {
    const screens = (role: Role) =>
      sheetGroups(previewAs(role))
        .flatMap((g) => g.rows)
        .filter((r) => r.kind === "screen");
    assert.deepEqual(screens("Admin"), [
      { kind: "screen", id: "sites", label: "Sites" },
    ]);
    assert.deepEqual(
      roles.filter((r) => screens(r).length > 0),
      ["Admin"],
    );
  });

  it("names the current site in words at large text, where the check sits far off (50-11)", () => {
    assert.equal(
      siteDetail({ role: "Admin", current: true }, true),
      "Admin · Current site",
    );
    assert.equal(siteDetail({ role: "Admin", current: true }, false), "Admin");
    assert.equal(siteDetail({ role: "Admin", current: false }, true), "Admin");
  });

  it("shortens the name in the header to the first initial and surname", () => {
    assert.equal(shortName(sampleSession.person.name), "D. Reyes");
  });
});

describe("header layout", () => {
  const at = (
    fontScale: number,
    windowWidth = 390,
    platform: "ios" | "android" = "ios",
    label = syncPill({ kind: "uploading", done: 2, total: 3 }).label,
  ) =>
    headerLayout({
      platform,
      fontScale,
      windowWidth,
      siteCode: "D02",
      pillLabel: label,
    }).pill;

  it("keeps the pill in the top row at default text size", () => {
    assert.equal(at(1), "top-row");
    assert.equal(at(1, 375), "top-row");
    assert.equal(
      at(
        1,
        360,
        "android",
        syncPill({ kind: "synced", ago: "just-now" }).label,
      ),
      "top-row",
    );
  });

  it("gives the pill its own row at 200% text", () => {
    assert.equal(at(2), "own-row");
    assert.equal(at(1.5), "own-row");
  });

  it("moves the pill down before the top row would overflow", () => {
    assert.equal(at(1.3, 375), "own-row");
  });
});

describe("touch targets", () => {
  it("meet DESIGN.md: 44pt iOS, 48dp Android with 8dp apart, 56 for +", () => {
    assert.deepEqual(touchTarget.ios, { size: 44, gap: 0 });
    assert.deepEqual(touchTarget.android, { size: 48, gap: 8 });
    assert.equal(fabSize, 56);
  });
});

describe("copy", () => {
  it("uses the agreed later-version and empty-state wording", () => {
    assert.equal(
      comingLater.scan,
      "Scanning QR labels is coming in a later version.",
    );
    assert.equal(
      comingLater.addLocation,
      "Adding locations is coming in a later version.",
    );
    assert.equal(
      emptyAssets.canAdd("Dallas Plant 02"),
      "Tap + to add the first asset for Dallas Plant 02. It works without signal.",
    );
    assert.equal(
      emptyAssets.readOnly("Dallas Plant 02"),
      "No assets have been added to Dallas Plant 02 yet.",
    );
    assert.deepEqual(emptyInbox, {
      title: "Nothing needs review",
      body: "Changes that need a decision show up here.",
    });
  });

  it("says whether the phone store opened and how many changes wait", () => {
    assert.equal(storeLine({ status: "opening" }), "Phone store: Opening...");
    assert.equal(
      storeLine({ status: "ready", pending: 0 }),
      "Phone store: Ready · 0 changes waiting",
    );
    assert.equal(
      storeLine({ status: "ready", pending: 1 }),
      "Phone store: Ready · 1 change waiting",
    );
    assert.equal(
      storeLine({ status: "ready", pending: 3 }),
      "Phone store: Ready · 3 changes waiting",
    );
    assert.equal(
      storeLine({ status: "failed", error: "disk full" }),
      "Phone store: Failed (disk full)",
    );
  });
});

describe("message layout", () => {
  const error = (fontScale: number, windowWidth: number) =>
    messageLayout({
      platform: "android",
      fontScale,
      windowWidth,
      text: syncError.body(2),
      textRole: "meta",
      action: syncError.action,
    }).action;

  it("keeps the action beside a message that fits on two lines", () => {
    assert.equal(error(1, 412), "inline");
    assert.equal(error(1, 360), "inline");
  });

  it("gives the action its own row when the message runs longer", () => {
    assert.equal(error(2, 412), "own-row");
    assert.equal(error(2, 360), "own-row");
  });
});
