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
  defaultTab,
  guestTabs,
  hasAddButton,
  mayAdd,
  tabById,
  tabs,
  tabsFor,
} from "../src/shell/tabs.ts";

describe("tabs", () => {
  it("keeps Today, Assets, Parts and Inbox in place and opens on Assets", () => {
    assert.deepEqual(
      tabs.map((t) => [t.label, t.built]),
      [
        ["Today", true],
        ["Assets", true],
        ["Parts", false],
        ["Inbox", true],
      ],
    );
    assert.equal(defaultTab, "assets");
  });

  it("gives a guest only Today and Your account (#176)", () => {
    assert.deepEqual(
      guestTabs.map((t) => [t.id, t.label]),
      [
        ["today", "Today"],
        ["account", "Your account"],
      ],
    );
    assert.equal(tabById("account").label, "Your account");
    assert.ok(!tabsFor(["Admin"]).some((t) => t.id === "account"));
  });

  it("gives a Requester no Inbox tab; a Viewer and settlers keep it (#259)", () => {
    const ids = (held: Role[]) => tabsFor(held).map((t) => t.id);
    assert.deepEqual(ids(["Requester"]), ["today", "assets", "parts"]);
    assert.deepEqual(
      roles.filter((r) => !ids([r]).includes("inbox")),
      ["Requester"],
    );
    assert.ok(ids(["Requester", "Viewer"]).includes("inbox"));
    assert.ok(ids(["Requester", "Technician"]).includes("inbox"));
  });

  it("says when unbuilt tabs are coming", () => {
    const messages = tabs.flatMap((t) => (t.built ? [] : [t.message]));
    assert.deepEqual(messages, ["Parts are coming in a later version."]);
  });

  it("shows + on Today only to a Planner, who makes work orders (#155)", () => {
    assert.deepEqual(
      roles.filter((r) => mayAdd("today", [r])),
      ["Planner"],
    );
  });

  it("shows + on Assets only to roles that may add assets and locations", () => {
    const withAdd = roles.filter((r) => mayAdd("assets", [r]));
    assert.deepEqual(withAdd, [
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
      "Admin",
    ]);
    assert.equal(mayAdd("inbox", ["Admin"]), false);
    assert.equal(hasAddButton(["Admin"]), true);
    assert.equal(hasAddButton(["Technician"]), false);
    assert.equal(hasAddButton(["Viewer"]), false);
    assert.equal(hasAddButton(["Viewer", "Planner"]), true, "roles combine");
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
        ["Manager", ["Locations", "Audit trail", "Labour and cost"]],
        [
          "Admin",
          [
            "Sites",
            "People & roles",
            "Audit trail",
            "Labour and cost",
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
    // DESIGN.md "Conflict Inbox (#57)", Empty.
    assert.equal(inboxCopy.listEmpty.conflicts.title, "Nothing to review");
    assert.equal(
      inboxCopy.listEmpty.conflicts.body,
      "When two values clash, or Hum can’t apply a change, it shows here. Nothing changes until someone chooses.",
    );
  });

  it("gives the Inbox Requests list its own empty, not the conflicts one (#822)", () => {
    // DESIGN.md "Request Triage (#147)", States › Empty.
    assert.equal(inboxCopy.listEmpty.requests.title, "No requests waiting");
    assert.equal(
      inboxCopy.listEmpty.requests.body,
      "New ones show up here within seconds of being sent.",
    );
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
