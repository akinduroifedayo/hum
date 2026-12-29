import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { mayHere, type Role, roles } from "@hum/session";
import { editsTypes, mayEditTypes } from "../src/asset-types/list.ts";
import { previewAs } from "../src/shell/session.ts";
import { sheetGroups } from "../src/shell/sheet.ts";
import { platforms } from "./draw-part.ts";
import { NOW } from "./phone-settings-1361-draw.ts";
import { parts, today } from "./phone-settings-1361-today.ts";

// The lists ask again after a while and the agent's page waits before it shows
// its bars; the clock stands still so every screen says the same each time.
mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
const { agentShows, aiSaid, aiShows, labourShows } = await import(
  "./phone-settings-1361-samples.ts"
);
const { typeShows } = await import("./phone-settings-1361-types.ts");

const shows = { ...typeShows, ...agentShows, ...aiShows, ...labourShows };

type Lines = readonly string[];

/** The recording with its named parts written out. */
const recorded = (name: string, platform: string): string[] =>
  (today[platform === "ios" ? name : `${name}, Android`] ?? today[name] ?? "")
    .trim()
    .split("\n")
    .flatMap((line) =>
      line.startsWith("(")
        ? (parts[line.slice(1, -1)]?.trim().split("\n") ?? [line])
        : [line],
    );

const labourForm =
  /^(A person's rate|The (site's|guests') default rate|A time category|The time category that stays|A new (time category|other cost)|Another cost|Who sees labour money)(?!.*, (saved|retired|cancelled|role changed|back to the default)$)/;

/** All that is not as it was, and why. Every other screen says the same. */
const moved: Record<string, (lines: Lines, platform: string) => string[]> = {
  // A field that already has saved values keeps its kind: it was a button that
  // did nothing, and is now the same words without one.
  "Extra field, its menu": (lines) => plain(lines, "Field type, Number"),
  // The page is headed by the agent's name, as a person's page is. `Agent`
  // stood before the name and now opens the line under it, as in the list.
  ...Object.fromEntries(
    Object.keys(agentShows)
      .filter((name) => /^Agent(,|$)/.test(name))
      .map((name) => [name, namedFirst]),
  ),
  // What Save says stands above it, in the bar at the bottom.
  "AI settings, days saved": (lines) => {
    const save = lines.indexOf("[Save] dimmed");
    assert.match(lines[save + 1] ?? "", /^Recording settings saved/);
    return lines
      .with(save, lines[save + 1] ?? "")
      .with(save + 1, "[Save] dimmed");
  },
  // What a form of Labour and cost is for is its heading.
  ...Object.fromEntries(
    Object.keys(labourShows)
      .filter((name) => labourForm.test(name))
      .map((name) => [name, formHeaded]),
  ),
  // Save goes to the first field it can't send, so its error stands there.
  "A time category, no name": (lines) =>
    after(formHeaded(lines), /^Enter a category name/, /^Category name =/),
  "Time sheets, nothing in them": (lines) =>
    after(lines, /^There are no finished/, /^CSV, one row/),
  "Time sheets, a wrong period": (lines) =>
    after(lines, /^Choose a valid start/, /^CSV, one row/),
  "Time sheets, no answer": (lines) =>
    after(lines, /^No connection\. Connect/, /^CSV, one row/),
};

/** The line now follows another. */
function after(lines: Lines, line: RegExp, other: RegExp) {
  const said = lines.filter((words) => line.test(words));
  assert.equal(said.length, 1, String(line));
  assert.equal(lines.filter((words) => other.test(words)).length, 1);
  return lines.flatMap((words) =>
    line.test(words) ? [] : other.test(words) ? [words, ...said] : [words],
  );
}

/** Whose rate, which category or what the form is about, now a heading. */
function formHeaded(lines: Lines) {
  const at = lines.findIndex((line) =>
    /^(Edit\b.*|Add category|Luis Ortega|Site default rate|Default guest rate|Who sees labour money)$/.test(
      line,
    ),
  );
  assert.ok(at > 0, "the form's heading");
  return lines.with(at, `# ${lines[at]}`);
}

/** `Agent` goes from before the name to the start of the line after it. */
function namedFirst(lines: Lines) {
  return lines.flatMap((line, i) =>
    line === "Agent" && lines[i + 1]?.startsWith("# ")
      ? []
      : lines[i - 2] === "Agent" && lines[i - 1]?.startsWith("# ")
        ? [`Agent · ${line}`]
        : [line],
  );
}

/** The button with these words is the words alone. */
function plain(lines: Lines, words: string) {
  assert.ok(lines.includes(`[${words}]`), words);
  return lines.map((line) => (line === `[${words}]` ? words : line));
}

/** A sheet of choices has Cancel on an iPhone; Android closes it with Back. */
const noCancel = (lines: Lines) =>
  lines.filter((line) => !/^\[(Cancel|Close)?\]$/.test(line));
/** One line each, as the recording has them. */
const written = (lines: Lines) =>
  lines.map((line) => line.replaceAll("\n", " / ").trimEnd());

describe("The settings screens keep their words, order and actions", () => {
  it("has every screen it had", () => {
    assert.deepEqual(
      Object.keys(shows),
      Object.keys(today).filter((name) => !name.endsWith(", Android")),
    );
  });
  for (const platform of platforms)
    for (const [name, show] of Object.entries(shows))
      it(`${name}, ${platform}`, async () => {
        const says = written(await show({ platform }));
        const was = recorded(name, platform);
        const before = moved[name]?.(was, platform) ?? was;
        if (platform === "ios") return assert.deepEqual(says, before);
        assert.deepEqual(noCancel(says), noCancel(before));
      });
});

/**
 * What a role is offered: the pages of this ticket under Manage, whether it may
 * change asset types, and which of the two AI pages opens. Who may act on an
 * agent and who may edit labour money is the server's answer; the screens
 * above are drawn with both answers.
 */
const offered = (role: Role) => {
  const session = previewAs(role);
  const ids = sheetGroups(session)
    .flatMap((group) => group.rows)
    .flatMap((row) => (row.kind === "screen" ? [row.id] : []));
  return {
    pages: ids.filter((id) =>
      ["asset-types", "agents", "ai", "labour"].includes(id),
    ),
    types: editsTypes(role) ? "changes" : "reads",
    ai: mayHere(session, "editSites") ? "settings" : "features",
  };
};

const reader = { pages: ["asset-types"], types: "reads", ai: "features" };

describe("Who is offered which settings", () => {
  it("is the same for every role", () => {
    assert.deepEqual(
      Object.fromEntries(roles.map((role) => [role, offered(role)])),
      {
        Requester: { ...reader, pages: [] },
        Technician: reader,
        "Team lead": reader,
        Planner: reader,
        Supervisor: reader,
        Storekeeper: reader,
        Viewer: reader,
        Manager: {
          pages: ["labour", "ai", "asset-types"],
          types: "changes",
          ai: "features",
        },
        Admin: {
          pages: ["agents", "labour", "ai", "asset-types"],
          types: "changes",
          ai: "settings",
        },
      },
    );
  });
  it("takes the server's word over the saved role", () => {
    const reads = { company_role: "Technician" } as never;
    const edits = { company_role: "Admin" } as never;
    assert.equal(mayEditTypes(reads, null), false);
    assert.equal(mayEditTypes(edits, null), true);
    assert.equal(mayEditTypes(edits, { mayEdit: false }), false);
    assert.equal(mayEditTypes(reads, { mayEdit: true }), true);
  });
});

it("reports AI settings as read, then as changed (#1522)", async () => {
  const said = await aiSaid({ platform: "ios" });
  assert.deepEqual(
    said.map(({ features }) => features.ask_hum),
    [true, false],
  );
});
