import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Session, sampleSession, withRole } from "@hum/session";
import {
  type CommandGates,
  catalog,
  commandKeycap,
  commandSections,
  commandStatus,
  commandsFor,
  filterCommands,
  heldByWorkflow,
  isCommandShortcut,
  matchesCommand,
} from "../src/command-menu-model.ts";
import { returnTarget } from "../src/focus-return.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const all: CommandGates = {
  workOrders: true,
  triage: true,
  notifications: true,
  conflictInbox: true,
  notificationSettings: true,
};
const ids = (list: readonly { id: string }[]) => list.map((c) => c.id);
const planner = withRole(sampleSession, "Planner");

describe("command catalog (#871)", () => {
  it("lists the navigation commands in display order, with its labels and icons", () => {
    assert.deepEqual(
      catalog().map((c) => [c.group, c.label, c.icon]),
      [
        ["go-to", "Work orders", "work-order"],
        ["go-to", "Request triage", "doc"],
        ["go-to", "Assets", "asset"],
        ["go-to", "Planner’s week", "planner-week"],
        ["go-to", "PMs", "pm-schedule"],
        ["go-to", "Parts", "part"],
        ["go-to", "Purchases", "receipt"],
        ["go-to", "Reports", "reports"],
        ["go-to", "Notifications", "notifications"],
        ["go-to", "Conflict Inbox", "inbox"],
        ["settings", "Notification settings", "manage"],
      ],
    );
  });

  it("finds each command by the design's English search words", () => {
    assert.deepEqual(
      catalog().map((c) => c.aliases),
      [
        ["work", "jobs", "orders", "wo"],
        ["requests", "triage", "intake"],
        ["assets", "equipment", "locations"],
        ["week", "schedule", "crews", "shifts", "capacity"],
        ["maintenance", "preventive", "inspections", "routes"],
        ["stock", "inventory", "spares", "stores", "bins"],
        ["purchase", "requests", "orders", "vendors", "procurement"],
        ["compliance", "performance", "metrics"],
        ["notifications", "alerts", "mentions"],
        ["conflict", "clashes", "sync", "review", "refusals"],
        ["notifications", "alerts", "settings", "preferences", "email"],
      ],
    );
  });

  it("shows no term DESIGN.md bans", () => {
    // Search words are never shown: "jobs" finds Work orders on purpose.
    assertNoBannedTerms([
      ...catalog().map((c) => c.label),
      ...commandSections(catalog()).map((s) => s.title),
      ...commandStatus(0, 0),
      ...commandStatus(1, 0),
    ]);
  });
});

describe("who sees which command (#871)", () => {
  it("gives a Planner all site commands except purchasing", () => {
    assert.deepEqual(
      ids(commandsFor(planner, all)),
      ids(catalog()).filter((id) => id !== "purchases"),
    );
  });

  it("exposes procurement only at a site with purchase access", () => {
    const buying = commandsFor(withRole(sampleSession, "Storekeeper"), all);
    assert.deepEqual(ids(filterCommands(buying, "vendors")), ["purchases"]);
    assert.deepEqual(
      ids(filterCommands(commandsFor(planner, all), "vendors")),
      [],
    );
    assert.deepEqual(
      ids(filterCommands(commandsFor(planner, all), "capacity")),
      ["planner-week"],
    );
  });

  it("keeps Request triage for a Planner", () => {
    for (const role of [
      "Technician",
      "Supervisor",
      "Manager",
      "Admin",
    ] as const)
      assert.ok(
        !ids(commandsFor(withRole(sampleSession, role), all)).includes(
          "request-triage",
        ),
        role,
      );
  });

  it("gives a Requester no site records, only the shell's notification gates", () => {
    const requester = withRole(sampleSession, "Requester");
    assert.deepEqual(
      ids(
        commandsFor(requester, {
          ...all,
          notifications: false,
          conflictInbox: false,
          notificationSettings: false,
        }),
      ),
      [],
    );
    // A member role elsewhere can bring the account-wide inbox along.
    assert.deepEqual(
      ids(
        commandsFor(requester, {
          ...all,
          conflictInbox: false,
        }),
      ),
      ["notifications", "notification-settings"],
    );
  });

  it("reads site records from the roles at the active site, not another", () => {
    const elsewhere: Session = {
      ...sampleSession,
      rolesAt: { D02: ["Requester"], T01: ["Planner"] },
    };
    assert.deepEqual(
      ids(
        commandsFor(elsewhere, {
          ...all,
          notifications: false,
          conflictInbox: false,
          notificationSettings: false,
        }),
      ),
      [],
    );
    assert.deepEqual(
      ids(
        commandsFor(
          { ...elsewhere, currentSiteCode: "T01" },
          { ...all, notifications: false, notificationSettings: false },
        ),
      ),
      [
        "work-orders",
        "request-triage",
        "assets",
        "planner-week",
        "pms",
        "parts",
        "reports",
        "conflict-inbox",
      ],
    );
  });

  it("follows the shell's modules and gates", () => {
    assert.deepEqual(
      ids(
        commandsFor(planner, {
          workOrders: false,
          triage: false,
          notifications: false,
          conflictInbox: false,
          notificationSettings: false,
        }),
      ),
      ["assets", "pms", "parts", "reports"],
    );
    assert.deepEqual(ids(commandsFor(planner, { ...all, triage: false })), [
      "work-orders",
      "assets",
      "planner-week",
      "pms",
      "parts",
      "reports",
      "notifications",
      "conflict-inbox",
      "notification-settings",
    ]);
  });

  it("gives a guest nothing", () => {
    assert.deepEqual(
      commandsFor({ ...planner, guest: { ends_on: "2026-12-31" } }, all),
      [],
    );
  });
});

describe("command search (#871)", () => {
  const commands = commandsFor(planner, all);
  const found = (query: string) => ids(filterCommands(commands, query));

  it("shows every command for an empty or blank query", () => {
    assert.deepEqual(found(""), ids(commands));
    assert.deepEqual(found("   "), ids(commands));
  });

  it("matches labels and aliases, case and accents alike, trimmed", () => {
    assert.deepEqual(found("  ASSETS "), ["assets"]);
    assert.deepEqual(found("équipment"), ["assets"]);
    assert.deepEqual(found("wo"), ["work-orders"]);
    assert.deepEqual(found("intake"), ["request-triage"]);
  });

  it("accepts letters left out within one word", () => {
    assert.deepEqual(found("wrk"), ["work-orders"]);
    assert.deepEqual(found("cnflct"), ["conflict-inbox"]);
    // Within one word only: "workorders" spans two.
    const [workOrders] = commands;
    assert.ok(workOrders);
    assert.equal(matchesCommand(workOrders, "workorders"), false);
  });

  it("needs every term to match in the same row, in catalog order", () => {
    assert.deepEqual(found("alerts"), [
      "notifications",
      "notification-settings",
    ]);
    assert.deepEqual(found("alerts email"), ["notification-settings"]);
    assert.deepEqual(found("alerts zebra"), []);
  });

  it("groups Go to before Settings and drops an empty group", () => {
    assert.deepEqual(
      commandSections(commands).map((s) => [s.title, ids(s.commands)]),
      [
        [
          "Go to",
          [
            "work-orders",
            "request-triage",
            "assets",
            "planner-week",
            "pms",
            "parts",
            "reports",
            "notifications",
            "conflict-inbox",
          ],
        ],
        ["Settings", ["notification-settings"]],
      ],
    );
    assert.deepEqual(
      commandSections(filterCommands(commands, "assets")).map((s) => s.title),
      ["Go to"],
    );
    assert.deepEqual(
      commandSections(filterCommands(commands, "preferences")).map(
        (s) => s.title,
      ),
      ["Settings"],
    );
  });
});

describe("command menu states and keys (#871)", () => {
  it("says why the list is empty, and nothing while rows show", () => {
    assert.deepEqual(commandStatus(0, 0), ["No commands available."]);
    assert.deepEqual(commandStatus(6, 0), [
      "No matching commands.",
      "Try another word.",
    ]);
    assert.deepEqual(commandStatus(6, 2), []);
  });

  it("shows the platform's keycap", () => {
    assert.equal(commandKeycap("MacIntel"), "⌘K");
    assert.equal(commandKeycap("iPad"), "⌘K");
    assert.equal(commandKeycap("Win32"), "Ctrl+K");
    assert.equal(commandKeycap("Linux x86_64"), "Ctrl+K");
  });

  it("opens on ⌘K or Ctrl+K, not on a repeat or mid-composition", () => {
    const key = (over: Partial<Parameters<typeof isCommandShortcut>[0]>) => ({
      key: "k",
      metaKey: false,
      ctrlKey: false,
      repeat: false,
      isComposing: false,
      ...over,
    });
    assert.equal(isCommandShortcut(key({ metaKey: true })), true);
    assert.equal(isCommandShortcut(key({ ctrlKey: true, key: "K" })), true);
    assert.equal(isCommandShortcut(key({})), false);
    assert.equal(
      isCommandShortcut(key({ metaKey: true, repeat: true })),
      false,
    );
    assert.equal(
      isCommandShortcut(key({ ctrlKey: true, isComposing: true })),
      false,
    );
    assert.equal(isCommandShortcut(key({ metaKey: true, key: "j" })), false);
  });

  it("leaves the shortcut to an open dialog or a menu with focus", () => {
    const at = (inside: string | null, modal = false) => ({
      querySelector: (selector: string) =>
        selector === "dialog:modal" && modal ? {} : null,
      activeElement: {
        closest: (selector: string) =>
          inside !== null && selector.includes(`=${inside}]`) ? {} : null,
      },
    });
    assert.equal(heldByWorkflow(at(null)), false);
    assert.equal(heldByWorkflow(at(null, true)), true);
    assert.equal(heldByWorkflow(at("dialog")), true);
    assert.equal(heldByWorkflow(at("alertdialog")), true);
    assert.equal(heldByWorkflow(at("menu")), true);
    assert.equal(heldByWorkflow(at("listbox")), true);
    assert.equal(
      heldByWorkflow({ querySelector: () => null, activeElement: null }),
      false,
    );
  });
});

describe("focus back after the command menu (#871)", () => {
  const heading = { isConnected: true, name: "heading" };
  const control = (over: object = {}) => ({
    isConnected: true,
    disabled: false,
    getClientRects: () => ({ length: 1 }),
    name: "control",
    ...over,
  });

  it("returns to the control that opened it", () => {
    const opener = control();
    assert.equal(
      returnTarget(opener, () => heading),
      opener,
    );
  });

  it("falls back to the page heading when the control left, hid or is disabled", () => {
    for (const opener of [
      control({ isConnected: false }),
      control({ disabled: true }),
      control({ getClientRects: () => ({ length: 0 }) }),
      null,
    ])
      assert.equal(
        returnTarget(opener, () => heading),
        heading,
      );
  });
});

describe("web packages (#871)", () => {
  const web = fileURLToPath(new URL("..", import.meta.url));
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return files(path);
      return /\.(tsx?|css)$/.test(entry) ? [path] : [];
    });

  it("imports no Radix package: React Aria is the web's one", () => {
    const found = ["src", "test"]
      .flatMap((dir) => files(join(web, dir)))
      .filter((file) =>
        /from\s+["']@radix-ui\/|import\s*\(\s*["']@radix-ui\/|@import\s+["']@radix-ui\//.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map((file) => relative(web, file));
    assert.deepEqual(found, []);
  });

  it("names no Radix package in the web app's dependencies", () => {
    const manifest = JSON.parse(
      readFileSync(join(web, "package.json"), "utf8"),
    ) as Record<string, Record<string, string> | undefined>;
    const names = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ];
    assert.deepEqual(
      names.filter((name) => name.startsWith("@radix-ui/")),
      [],
    );
  });
});
