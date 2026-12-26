import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Role, roles, sampleSession } from "@hum/session";
import { inboxCopy } from "../src/inbox/copy.ts";
import { storeLine, syncError } from "../src/shell/copy.ts";
import {
  fabSize,
  inboxTrayBox,
  messageLayout,
  touchTarget,
} from "../src/shell/layout.ts";
import { previewAs, shortName } from "../src/shell/session.ts";
import { accountLine, sheetGroups, siteDetail } from "../src/shell/sheet.ts";
import {
  type AddAction,
  addActions,
  addButton,
  barSelection,
  defaultTab,
  mayAdd,
  reaches,
  tabAfterChange,
  tabBadges,
  tabLayout,
  tabName,
  type Who,
} from "../src/shell/tabs.ts";

const staff = (...held: Role[]): Who => ({ held, guest: false });
const guest: Who = { held: [], guest: true };

describe("phone tabs by permission (#857)", () => {
  const bars = (who: Who) => {
    const { bar, more } = tabLayout(who);
    return { bar: bar.join(" · "), more: more.join(", ") };
  };

  it("opens on Home", () => {
    assert.equal(defaultTab, "home");
  });

  it("gives every launch preset its DESIGN.md launch bar and More rows", () => {
    const staffBar = {
      bar: "home · work · scan · inbox · more",
      more: "reports, assets",
    };
    const stockBar = {
      bar: "home · work · scan · stock · more",
      more: "inbox, reports, assets",
    };
    assert.deepEqual(
      Object.fromEntries(roles.map((role) => [role, bars(staff(role))])),
      {
        Requester: { bar: "home · scan · requests · more", more: "" },
        Viewer: {
          bar: "home · work · inbox · reports · more",
          more: "assets",
        },
        Technician: stockBar,
        "Team lead": staffBar,
        Planner: stockBar,
        Storekeeper: stockBar,
        Supervisor: stockBar,
        Manager: staffBar,
        Admin: staffBar,
      },
    );
    assert.deepEqual(bars(guest), { bar: "home · work · more", more: "" });
  });

  it("combines roles by permission, with no pecking order", () => {
    // Scan and Requests push Inbox into More, where it is the first row.
    assert.deepEqual(bars(staff("Viewer", "Requester")), {
      bar: "home · work · scan · requests · more",
      more: "inbox, reports, assets",
    });
    assert.deepEqual(
      bars(staff("Storekeeper", "Technician")),
      bars(staff("Storekeeper")),
    );
  });

  it("draws no bar when only Home and More are permitted", () => {
    // A custom role with none of the tabs' permissions (roles rule 6).
    assert.deepEqual(tabLayout(staff()), { bar: [], more: [] });
  });

  it("gives Reports to every role that reads site records, never a guest", () => {
    const has = (who: Who) => reaches(tabLayout(who), "reports");
    assert.deepEqual(
      roles.filter((role) => !has(staff(role))),
      ["Requester"],
    );
    assert.equal(has(staff()), false);
    assert.equal(has(guest), false);
    // A guest login stays out whatever role it holds.
    assert.equal(has({ held: ["Viewer"], guest: true }), false);
  });

  it("leaves an unbuilt module off every bar and More (triage)", () => {
    // A Planner triages requests, but the triage list isn't on the phone yet.
    assert.ok(!tabLayout(staff("Planner")).more.includes("requests"));
  });

  it("goes Home when a site switch takes the current tab away", () => {
    const planner = tabLayout(staff("Planner"));
    const requester = tabLayout(staff("Requester"));
    assert.equal(tabAfterChange("inbox", requester), "home");
    assert.equal(tabAfterChange("assets", requester), "home");
    assert.equal(tabAfterChange("work", requester), "home");
    assert.equal(tabAfterChange("reports", requester), "home");
    assert.equal(tabAfterChange("reports", tabLayout(guest)), "home");
    assert.equal(tabAfterChange("reports", planner), "reports");
    assert.equal(tabAfterChange("scan", requester), "scan");
    assert.equal(tabAfterChange("assets", planner), "assets");
    assert.equal(tabAfterChange("more", tabLayout(staff())), "home");
  });

  it("lights More while a tab opened from More is showing", () => {
    const planner = tabLayout(staff("Planner"));
    assert.equal(barSelection("assets", planner), "more");
    assert.equal(barSelection("reports", planner), "more");
    assert.equal(
      barSelection("reports", tabLayout(staff("Viewer"))),
      "reports",
    );
    assert.equal(barSelection("work", planner), "work");
    assert.equal(barSelection("home", planner), "home");
  });

  it("puts the Inbox badge on More, with its name, while Inbox is in More", () => {
    const review = { count: 3, tone: "crimson" as const };
    const unread = { count: 1, tone: "neutral" as const };
    const both = tabLayout(staff("Viewer", "Requester"));
    assert.deepEqual(tabBadges(both, review), { more: review });
    assert.deepEqual(tabBadges(tabLayout(staff("Planner")), review), {
      more: review,
    });
    assert.deepEqual(tabBadges(tabLayout(staff("Manager")), review), {
      inbox: review,
    });
    assert.deepEqual(tabBadges(tabLayout(staff("Requester")), review), {});
    assert.deepEqual(tabBadges(tabLayout(guest), review), {});
    assert.equal(tabName("more", review), "More, Inbox, 3 need review");
    assert.equal(
      tabName("more", { count: 1, tone: "crimson" }),
      "More, Inbox, 1 needs review",
    );
    assert.equal(tabName("more", unread), "More, Inbox, 1 new");
    assert.equal(tabName("more", undefined), "More");
    assert.equal(tabName("inbox", review), "Inbox");
  });
});

describe("the add sheet (#857)", () => {
  const sheet = (who: Who): readonly AddAction[] => addActions(who);

  it("lists each role's permitted add actions in the fixed order", () => {
    assert.deepEqual(
      Object.fromEntries(roles.map((role) => [role, sheet(staff(role))])),
      {
        Requester: ["request"],
        Viewer: [],
        Technician: ["work-order", "flag"],
        "Team lead": ["flag"],
        Planner: ["work-order", "flag", "asset"],
        Storekeeper: ["flag", "asset"],
        Supervisor: ["flag", "asset"],
        Manager: ["flag", "asset"],
        Admin: ["flag", "asset"],
      },
    );
    assert.deepEqual(sheet(guest), []);
    assert.deepEqual(sheet(staff("Viewer", "Requester")), ["request"]);
    assert.deepEqual(sheet(staff("Requester", "Planner")), [
      "work-order",
      "request",
      "flag",
      "asset",
    ]);
  });

  it("shows no + without an add action, and Request itself when it is the only one", () => {
    assert.deepEqual(addButton(sheet(staff("Viewer"))), { kind: "none" });
    assert.deepEqual(addButton(sheet(guest)), { kind: "none" });
    assert.deepEqual(addButton(sheet(staff("Requester"))), { kind: "request" });
    assert.deepEqual(addButton(sheet(staff("Team lead"))), {
      kind: "one",
      action: "flag",
    });
    assert.deepEqual(addButton(sheet(staff("Technician"))), {
      kind: "sheet",
      actions: ["work-order", "flag"],
    });
  });

  it("keeps Assets' own + for those who may add assets and locations", () => {
    assert.deepEqual(
      roles.filter((r) => mayAdd("assets", [r])),
      ["Planner", "Storekeeper", "Supervisor", "Manager", "Admin"],
    );
    assert.equal(mayAdd("inbox", ["Admin"]), false);
    assert.equal(mayAdd("home", ["Planner"]), false);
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
        ["Planner", ["Locations", "Automation rules"]],
        ["Storekeeper", ["Locations"]],
        ["Supervisor", ["Locations"]],
        [
          "Manager",
          [
            "Locations",
            "Audit trail",
            "Labour and cost",
            "Automation rules",
            "AI settings",
          ],
        ],
        [
          "Admin",
          [
            "Sites",
            "People & roles",
            "Agents and integrations",
            "Audit trail",
            "Labour and cost",
            "Automation rules",
            "AI settings",
          ],
        ],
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
      rolesAt: { D02: ["Supervisor"] } as const,
    };
    assert.equal(sheetGroups(one)[0]?.rows.length, 1);
  });

  it("opens Settings for inbox roles and keeps the Requester’s placeholder", () => {
    const settings = (role: Role) =>
      sheetGroups(previewAs(role))
        .find((group) => group.id === "account")
        ?.rows.find((row) => row.kind === "screen" && row.id === "settings");

    assert.deepEqual(
      roles.filter((role) => settings(role)),
      roles.filter((role) => role !== "Requester"),
    );
    assert.deepEqual(settings("Admin"), {
      kind: "screen",
      id: "settings",
      label: "Settings",
    });
    assert.deepEqual(
      links("Requester").map((row) => [row.label, row.message]),
      [["Settings", "Settings are coming in a later version."]],
    );
  });

  it("opens the audit trail as a screen for Manager and Admin only (#74)", () => {
    const opens = (role: Role) =>
      sheetGroups(previewAs(role))
        .flatMap((g) => g.rows)
        .some((r) => r.kind === "screen" && r.id === "audit");
    assert.deepEqual(roles.filter(opens), ["Manager", "Admin"]);
  });

  it("ends the account group with Sign out, which signs out", () => {
    const account = sheetGroups(previewAs("Technician")).at(-1);
    assert.deepEqual(account?.rows.at(-1), {
      kind: "sign-out",
      label: "Sign out",
    });
  });

  it("opens Locations from a Supervisor's Manage group", () => {
    const manage = sheetGroups(previewAs("Supervisor")).find(
      (g) => g.id === "manage",
    );
    assert.deepEqual(manage?.rows, [
      { kind: "screen", id: "locations", label: "Locations" },
    ]);
  });

  it("combines every role held at the open site (Foundation rule 10, #67)", () => {
    const viewerPlanner = {
      ...sampleSession,
      rolesAt: { D02: ["Viewer", "Planner"], T01: ["Viewer"] },
    } as const;
    const manage = sheetGroups(viewerPlanner).find((g) => g.id === "manage");
    assert.deepEqual(manage?.rows, [
      { kind: "screen", id: "locations", label: "Locations" },
      { kind: "screen", id: "automation", label: "Automation rules" },
    ]);
    const atTulsa = { ...viewerPlanner, currentSiteCode: "T01" };
    assert.equal(
      sheetGroups(atTulsa).some((g) => g.id === "manage"),
      false,
    );
    assert.equal(accountLine(viewerPlanner), "Planner · Dallas Plant 02");
  });

  it("puts role and site under the person's name", () => {
    assert.equal(accountLine(sampleSession), "Supervisor · Dallas Plant 02");
  });

  it("says `all sites` for a company-level role (50-10)", () => {
    const admin = { ...previewAs("Admin"), companyRole: "Admin" as const };
    assert.equal(accountLine(admin), "Admin · all sites");
  });

  it("opens Sites and People & roles from Manage, for an Admin only (51-11, 51-12)", () => {
    const screens = (role: Role) =>
      sheetGroups(previewAs(role))
        .flatMap((g) => g.rows)
        .filter(
          (r) => r.kind === "screen" && (r.id === "sites" || r.id === "people"),
        );
    assert.deepEqual(screens("Admin"), [
      { kind: "screen", id: "sites", label: "Sites" },
      { kind: "screen", id: "people", label: "People & roles" },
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

describe("touch targets", () => {
  it("meet DESIGN.md: 44pt iOS, 48dp Android with 8dp apart, 56 for +", () => {
    assert.deepEqual(touchTarget.ios, { size: 44, gap: 0 });
    assert.deepEqual(touchTarget.android, { size: 48, gap: 8 });
    assert.equal(fabSize, 56);
  });
});

describe("the Inbox tray (#822)", () => {
  it("draws 128 × 79pt, and 88 × 55pt from 1.5× text up, never scaling with text", () => {
    assert.deepEqual(inboxTrayBox(1), { width: 128, height: 79 });
    assert.deepEqual(inboxTrayBox(1.49), { width: 128, height: 79 });
    assert.deepEqual(inboxTrayBox(1.5), { width: 88, height: 55 });
    assert.deepEqual(inboxTrayBox(3.1), { width: 88, height: 55 });
  });
});

describe("copy", () => {
  it("uses the agreed empty-state wording", () => {
    // DESIGN.md "Conflict Inbox (#57)", Empty: the title is the quiet line.
    assert.equal(inboxCopy.listEmpty.conflicts, "Nothing to review");
  });

  it("gives the Inbox Requests list its own empty, not the conflicts one (#822)", () => {
    // DESIGN.md "Request Triage (#147)", States › Empty.
    assert.equal(inboxCopy.listEmpty.requests, "No requests waiting");
  });

  it("says the sync error plainly, with what stays queued on the phone", () => {
    assert.equal(syncError.title, "Couldn’t sync with the Hum server");
    assert.equal(
      syncError.body(0),
      "Nothing on this phone is waiting to upload.",
    );
    assert.equal(
      syncError.body(1),
      "1 change is queued on this phone and stays here until Hum syncs.",
    );
    assert.equal(
      syncError.body(2),
      "2 changes are queued on this phone and stay here until Hum syncs.",
    );
    assert.equal(
      syncError.body(17),
      "17 changes are queued on this phone and stay here until Hum syncs.",
    );
    assert.equal(syncError.action, "Try again");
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
