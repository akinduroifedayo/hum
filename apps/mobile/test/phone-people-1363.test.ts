import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme, phoneSizes, phoneType } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import * as agentCopy from "../src/agents/copy.ts";
import * as agentModel from "../src/agents/model.ts";
import { chooseSite } from "../src/auth/copy.ts";
import { formLook } from "../src/auth/look.ts";
import * as peopleCopy from "../src/people/copy.ts";
import { firstName, rowMeta, shortDate } from "../src/people/model.ts";
import { sheet } from "../src/shell/copy.ts";
import { rowMark } from "../src/shell/layout.ts";
import { siteDetail } from "../src/shell/sheet.ts";
import { sitesScreen } from "../src/sites/copy.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  stage,
  styleOf,
} from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame, stylesOf } from "./yoga-style.ts";

// People, agents, sites, documents and the last buttons of #1363, drawn from
// their shipped source: DESIGN.md "Phones", "Registers and lists" and
// "Documents".

const sizes = [1, 1.5, 3.1];
const looks: Required<Pick<Look, "platform" | "scheme" | "fontScale">>[] =
  platforms.flatMap((platform) =>
    schemes.flatMap((scheme) =>
      sizes.map((fontScale) => ({ platform, scheme, fontScale })),
    ),
  );

const press = () => {};

const said = (part: Part): string => {
  const read = (el: unknown): string =>
    Array.isArray(el)
      ? el.map(read).join("")
      : typeof el === "string" || typeof el === "number"
        ? String(el)
        : el && typeof el === "object" && "props" in el
          ? read((el as { props: { children?: unknown } }).props.children)
          : "";
  return read(part.props.children);
};
const texts = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "HumText");
const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => said(p) === text);
  assert.ok(found, `no words ${text} in ${texts(drawn).map(said).join(" | ")}`);
  return found;
};
const icons = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Icon");
const icon = (drawn: Drawn, name: string) => {
  const found = icons(drawn).find((p) => p.props.name === name);
  assert.ok(found, `no icon ${name}`);
  return found;
};
const iconNames = (drawn: Drawn) => icons(drawn).map((p) => p.props.name);
const pressable = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Press");
const button = (drawn: Drawn, label: string) => {
  const found = pressable(drawn).find((p) => p.props.label === label);
  assert.ok(
    found,
    `no button ${label} in ${pressable(drawn)
      .map((p) => p.props.label)
      .join(" | ")}`,
  );
  return found;
};
const tap = (part: Part) => (part.props.onPress as () => void)();
const hosts = (drawn: Drawn) =>
  drawn.parts.filter((p) => typeof p.type !== "function");
const has = (outer: Part, inner: Part) =>
  inner.path !== outer.path && inner.path.startsWith(outer.path);
const named = (drawn: Drawn, name: string) => {
  const found = drawn.parts.find(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
  assert.ok(found, `no ${name}`);
  return found;
};

const right = (box: { x: number; width: number }) => box.x + box.width;
const bottom = (box: { y: number; height: number }) => box.y + box.height;
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) <= 0.51, `${what}: ${a}, not ${b}`);
const isTarget = (part: Part, platform: string) => {
  const { height } = frame(part.node);
  assert.ok(
    height >= (platform === "ios" ? 44 : 48) - 0.01,
    `${part.props.label} is ${height} high`,
  );
};
const inside = (drawn: Drawn) => {
  for (const part of texts(drawn)) {
    const box = frame(part.node);
    assert.ok(
      box.x >= -0.5 && right(box) <= 390.5,
      `${said(part)} is cut: ${box.x} to ${right(box)}`,
    );
  }
};
/** Nothing with a fill, an outline or a corner of its own. */
const noBox = (parts: Part[]) => {
  for (const part of parts) {
    const style = styleOf(part);
    assert.equal(style.backgroundColor, undefined);
    assert.equal(style.borderWidth, undefined);
    assert.equal(style.borderRadius, undefined);
    assert.equal(style.textTransform, undefined);
  }
};
const readable = (ink: unknown, grounds: string[], ratio = 4.5) => {
  for (const ground of grounds) {
    const got = contrastRatio(ink as string, ground);
    assert.ok(got >= ratio, `${ink} on ${ground} is ${got.toFixed(2)}`);
  }
};

const types = "asset-types/ui.tsx";
const auth = "auth/ui.tsx";
const people = "people/ui.tsx";
const agents = "agents/ui.tsx";
const documents = "documents/ui.tsx";

/** What every file here draws its parts from. */
const more = [types, auth, people, agents, documents, "shell/SiteSheet.tsx"];
const base = {
  ...session,
  ...peopleCopy,
  ...agentCopy,
  ...agentModel,
  rowMeta,
  firstName,
  shortDate,
  t,
  useFormLook: () => formLook(false),
};
const at = (
  file: string,
  name: string,
  look: Look = {},
  extra: Record<string, unknown> = {},
) => stage(file, name, { ...look, more, extra: { ...base, ...extra } });

const person = (over: Partial<session.PersonRow> = {}): session.PersonRow => ({
  id: "p1",
  name: "Marta Reyes",
  email: "marta@example.com",
  initials: "MR",
  roles: ["Technician"],
  company_role: null,
  access: "active",
  link: null,
  locked_until: null,
  you: false,
  may_act: true,
  ...over,
});

describe("a person", () => {
  const row = (over: Partial<session.PersonRow>, look?: Look) =>
    at(
      "people/PeopleScreen.tsx",
      "Row",
      look,
    )({ row: person(over), timeZone: "America/Chicago", onPress: press });

  it("has their initials at 40 beside the name, on both phones", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = row({}, look);
      const circle = hosts(drawn).find(
        (p) => styleOf(p).borderRadius === rowMark / 2,
      );
      assert.ok(circle, "no circle");
      const box = frame(circle.node);
      assert.deepEqual([box.width, box.height], [40, 40]);
      const style = styleOf(circle);
      assert.equal(style.backgroundColor, colors.surfaceElevated);
      assert.equal(style.borderColor, colors.hairline);
      assert.equal(style.borderStyle, "solid");
      const initials = words(drawn, "MR");
      // The circle keeps its size, so its letters do too.
      assert.equal(initials.props.maxScale, 1);
      readable(initials.props.color, [colors.surface]);
      const name = words(drawn, "Marta Reyes");
      assert.deepEqual(name.props.text, phoneType[look.platform].rowTitle);
      assert.equal(name.props.color, colors.textPrimary);
      const meta = words(drawn, "Technician");
      assert.equal(meta.props.color, colors.textSecondary);
      const press = button(drawn, "Marta Reyes, Technician");
      isTarget(press, look.platform);
      if (look.fontScale === 1) {
        near(frame(press.node).height, 64, "a row of two lines");
        near(frame(name.node).x, 16 + 40 + 12, "the name");
      } else
        assert.ok(
          frame(name.node).y >= bottom(box),
          "the name goes under the circle at large text",
        );
      assert.equal(
        iconNames(drawn).includes("chevron-right"),
        look.platform === "ios",
      );
      inside(drawn);
    }
  });

  it("says Guest, Invited and Locked in words, seen and spoken", () => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const invited = row({ access: "invited" }, look);
      const circle = hosts(invited).find(
        (p) => styleOf(p).borderStyle === "dashed",
      );
      assert.ok(circle, "an invited person's circle is dashed");
      button(invited, "Marta Reyes, Technician, Invited");
      const guest = row({ roles: [], login: "guest" }, look);
      button(guest, "Marta Reyes, Guest");
      // Someone with no role has no empty line, and Guest starts at the name.
      assert.ok(texts(guest).every((p) => said(p) !== ""));
      assert.equal(
        frame(words(guest, "Guest").node).x,
        frame(words(guest, "Marta Reyes").node).x,
      );
      const locked = row({ locked_until: until }, look);
      const lock = icon(locked, "lock");
      assert.equal(lock.props.color, colors.textSecondary);
      assert.match(
        String(pressable(locked)[0]?.props.label),
        /^Marta Reyes, Technician, .*locked/i,
      );
      for (const [drawn, word] of [
        [invited, "Invited"],
        [guest, "Guest"],
        [locked, peopleCopy.personScreen.locked.badge],
      ] as const) {
        const state = words(drawn, word);
        assert.equal(state.props.color, colors.textSecondary);
        readable(state.props.color, [colors.surface, colors.canvas]);
        noBox([
          state,
          ...hosts(drawn).filter((p) => p.type === "View" && has(p, state)),
        ]);
        inside(drawn);
      }
    }
  });

  it("is quieter once their access ended, and still readable", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = row({ access: "ended" }, look);
      const name = words(drawn, "Marta Reyes");
      assert.equal(name.props.color, colors.textSecondary);
      readable(name.props.color, [colors.surface]);
      assert.ok(hosts(drawn).some((p) => styleOf(p).opacity === 0.6));
      button(
        drawn,
        `Marta Reyes, Technician · ${peopleCopy.peopleScreen.accessEnded}`,
      );
    }
  });

  it("shows all the roles they hold as words, the company's on its own line", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const chips = [
        { label: "Technician", inherited: false },
        { label: "Planner", inherited: false },
        { label: "Admin at every site", inherited: true },
      ];
      const drawn = at(people, "RoleWords", look)({ chips });
      const own = words(drawn, "Technician · Planner");
      const inherited = words(drawn, "Admin at every site");
      assert.equal(own.props.color, colors.textPrimary);
      assert.equal(inherited.props.color, colors.textSecondary);
      assert.ok(frame(inherited.node).y >= bottom(frame(own.node)) - 0.51);
      noBox(hosts(drawn));
      const had = at(people, "RoleWords", look)({ chips, muted: true });
      assert.equal(
        words(had, "Technician · Planner").props.color,
        colors.textSecondary,
      );
      inside(drawn);
    }
  });

  it("has a site's code, name and roles on one row that says what it changes", () => {
    const site = { code: "NORTH", name: "North River Packaging" };
    const chips = [{ label: "Technician", inherited: false }];
    for (const look of looks) {
      const open = at(
        "people/PersonScreen.tsx",
        "SiteRow",
        look,
      )({
        site,
        chips,
        onChange: press,
      });
      const row = button(open, "North River Packaging, Technician");
      assert.equal(
        row.props.hint,
        peopleCopy.roleSheet.changeAt("North River Packaging"),
      );
      isTarget(row, look.platform);
      const code = words(open, "NORTH");
      assert.equal(code.props.mono, true);
      noBox([code]);
      // A code of any length stands whole beside the name, never over it.
      if (look.fontScale === 1)
        assert.ok(
          right(frame(code.node)) <=
            frame(words(open, "North River Packaging").node).x,
        );
      inside(open);
      // With no right to change it, it is a line to read and not a button.
      const read = at(
        "people/PersonScreen.tsx",
        "SiteRow",
        look,
      )({
        site,
        chips,
      });
      assert.equal(pressable(read).length, 0);
      assert.ok(
        hosts(read).some(
          (p) =>
            p.props.accessible === true &&
            p.props.accessibilityLabel === "North River Packaging, Technician",
        ),
      );
      assert.deepEqual(iconNames(read), []);
    }
  });
});

describe("an action in a card", () => {
  const action = (props: Record<string, unknown>, look?: Look) =>
    at(
      people,
      "ActionRow",
      look,
    )({ icon: "link", label: "Copy password reset link", ...props });

  it("is an icon and words as high as a finger needs", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const calm = action({ onPress: press }, look);
      const row = button(calm, "Copy password reset link");
      isTarget(row, look.platform);
      assert.equal(icon(calm, "link").props.color, colors.textPrimary);
      const red = action({ onPress: press, danger: true }, look);
      const label = words(red, "Copy password reset link");
      assert.equal(label.props.color, colors.redlineText);
      assert.equal(icon(red, "link").props.color, colors.redlineText);
      readable(label.props.color, [colors.surface]);
      const done = action({ onPress: press, done: true }, look);
      assert.deepEqual(iconNames(done), ["check"]);
      inside(calm);
    }
  });

  it("does nothing while it runs, says so, and works again after", () => {
    let taps = 0;
    const show = at(people, "ActionRow");
    const props = {
      icon: "link",
      label: "End access",
      onPress: () => taps++,
    };
    const running = button(show({ ...props, busy: true }), "End access");
    assert.equal(running.props.onPress, undefined);
    assert.deepEqual(running.props.state, { busy: true });
    const after = button(show({ ...props, busy: false }), "End access");
    assert.equal(after.props.state, undefined);
    assert.equal(after.path, running.path);
    tap(after);
    assert.equal(taps, 1);
  });
});

describe("the roles to pick from", () => {
  const roles = ["Technician", "Planner"] as session.Role[];
  const list = (props: Record<string, unknown>, look?: Look) =>
    at("people/AddPersonSheet.tsx", "RoleList", look, {
      REQUESTER: "Requester",
    })({ roles, chosen: ["Planner"], onToggle: press, ...props });
  const label = (role: session.Role) =>
    `${session.roleName(role)}, ${session.ROLE_SUMMARIES[role]}`;

  it("are one grouped card whose rows say what is chosen", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const picked: unknown[] = [];
      const drawn = list({ onToggle: (r: unknown) => picked.push(r) }, look);
      const card = hosts(drawn).find(
        (p) => styleOf(p).borderRadius === phoneSizes.card.radius,
      );
      assert.ok(card, "no card");
      assert.equal(styleOf(card).borderColor, colors.hairline);
      const rows = roles.map((role) => button(drawn, label(role)));
      assert.deepEqual(
        rows.map((r) => [r.props.role, r.props.state]),
        [
          ["checkbox", { checked: false }],
          ["checkbox", { checked: true }],
        ],
      );
      for (const row of rows) {
        assert.ok(has(card, row));
        isTarget(row, look.platform);
      }
      tap(rows[0] as Part);
      assert.deepEqual(picked, ["Technician"]);
      inside(drawn);
    }
  });

  it("take no press while the form around them is being sent", () => {
    for (const platform of platforms) {
      const drawn = at(
        "people/AddPersonSheet.tsx",
        "RoleList",
        { platform },
        { REQUESTER: "Requester", useFormLook: () => formLook(true) },
      )({ roles, chosen: ["Planner"], onToggle: press });
      for (const role of roles) {
        const row = button(drawn, label(role));
        assert.equal(row.props.onPress, undefined);
        assert.equal(styleOf(row).opacity, formLook(true).opacity);
      }
    }
  });

  it("are a set of radios when only one may be held", () => {
    for (const platform of platforms) {
      const drawn = list({ single: true }, { platform });
      const row = button(drawn, label("Planner"));
      assert.equal(row.props.role, "radio");
      const group = hosts(drawn).find(
        (p) => p.props.accessibilityRole === "radiogroup",
      );
      if (platform === "ios") {
        assert.deepEqual(row.props.state, { selected: true });
        assert.equal(group, undefined);
      } else {
        assert.deepEqual(row.props.state, { checked: true });
        assert.ok(group && has(group, row));
        assert.equal(
          group.props.accessibilityLabel,
          peopleCopy.addPerson.companyRole,
        );
      }
    }
  });

  it("name the person who already has the email in one card", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = at(
        "people/AddPersonSheet.tsx",
        "TakenCard",
        look,
      )({
        organisation: "North River",
        person: {
          id: "p1",
          name: "Marta Reyes",
          access: "ended",
          ended_at: "2026-12-01T12:00:00Z",
          company_role: null,
          sites: [
            { id: "s1", code: "NRP", name: "North River", roles: ["Planner"] },
          ],
        },
      });
      assert.equal(words(drawn, "NRP").props.mono, true);
      assert.equal(words(drawn, "Planner").props.color, colors.textSecondary);
      const roles = words(drawn, "Planner");
      const cards = hosts(drawn).filter(
        (p) => styleOf(p).borderRadius !== undefined && has(p, roles),
      );
      assert.equal(cards.length, 1);
      assert.equal(styleOf(cards[0]).borderColor, colors.hairline);
      inside(drawn);
    }
  });
});

const agent = (over: Partial<session.AgentRow> = {}): session.AgentRow => ({
  id: "a1",
  name: "Parts watcher",
  acts_for: null,
  company_role: null,
  roles: ["Technician"],
  key_endings: ["7Q2m"],
  may_act: true,
  ...over,
});

describe("an agent", () => {
  const row = (over: Partial<session.AgentRow>, look?: Look) =>
    at(agents, "AgentRowView", look, {
      rowMeta: agentModel.rowMeta,
    })({ row: agent(over), timeZone: "America/Chicago", onPress: press });

  it("has its mark, its name and its key as plain words", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = row({}, look);
      const mark = icon(drawn, "source-agent");
      assert.equal(mark.props.color, colors.textSecondary);
      noBox(hosts(drawn).filter((p) => p.type === "View" && has(p, mark)));
      words(drawn, `Agent · ${agentCopy.agentRow.serviceAccount}`);
      const key = words(drawn, "…7Q2m");
      assert.equal(key.props.mono, true);
      const press = button(
        drawn,
        `Agent, Parts watcher, ${agentCopy.agentRow.serviceAccount}, Technician, …7Q2m`,
      );
      isTarget(press, look.platform);
      inside(drawn);
      const revoked = row({ key_endings: [] }, look);
      const lock = icon(revoked, "lock");
      assert.equal(lock.props.color, colors.textSecondary);
      noBox([words(revoked, agentCopy.agentRow.keyRevoked)]);
      assert.match(
        String(pressable(revoked)[0]?.props.label),
        new RegExp(`${agentCopy.agentRow.keyRevoked}$`),
      );
      inside(revoked);
    }
  });

  it("is named Agent before its name, which wraps whole", () => {
    const name = "Compressor vibration and temperature watcher";
    for (const look of looks) {
      const drawn = at(agents, "AgentName", look)({ name });
      const badge = words(drawn, "Agent");
      const title = words(drawn, name);
      assert.equal(title.props.lines, undefined);
      if (look.fontScale === 1)
        assert.ok(right(frame(badge.node)) <= frame(title.node).x);
      else assert.ok(bottom(frame(badge.node)) <= frame(title.node).y + 0.51);
      noBox([badge, title]);
      inside(drawn);
    }
  });

  it("keeps its badge whole beside a name that wraps (#1475)", () => {
    for (const kind of ["agent", "integration"] as const)
      for (const look of looks) {
        const named = at(agents, "AgentName", look);
        const badge = (name: string) =>
          frame(
            words(named({ kind, name }), agentCopy.agentRow.badge(kind)).node,
          );
        const short = badge("Line Watch");
        const long = badge(
          "Northfield Palletizer Vibration and Temperature Monitoring Gateway",
        );
        near(long.width, short.width, "the badge's width");
        near(long.height, short.height, "the badge's height");
      }
  });
});

describe("a site", () => {
  const long = { code: "WNTR", name: "Winterbourne Bottling and Distribution" };

  it("has its code in plain letters before its name, wherever it is listed", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const lists = (site: typeof long) => [
        at("auth/ChooseSiteScreen.tsx", "Row", look, { chooseSite })({
          choice: { ...site, role: "Planner", lastOpened: true },
          onPress: press,
        }),
        at("sites/SitesScreen.tsx", "Row", look, {
          sitesScreen,
          timeZoneLabel: () => "Central Time",
        })({
          row: {
            ...site,
            id: "s1",
            time_zone: "America/Chicago",
            currency: "USD",
            current: true,
          },
          people: 12,
          onPress: press,
        }),
        at("shell/SiteSheet.tsx", "Row", look, {
          siteDetail,
          linkIcons: {},
        })({
          row: { kind: "site", site, role: "Planner", current: true },
          choosing: true,
          onSelectSite: press,
        }),
      ];
      const drawings = lists(long);
      const short = lists({ ...long, code: "WB" });
      for (const [i, drawn] of drawings.entries()) {
        const code = words(drawn, long.code);
        assert.equal(code.props.mono, true);
        assert.equal(code.props.color, colors.textSecondary);
        readable(code.props.color, [colors.surface, colors.canvas]);
        noBox([
          code,
          ...hosts(drawn).filter((p) => p.type === "View" && has(p, code)),
        ]);
        const name = words(drawn, long.name);
        // The code stands whole: beside the name, or over it at large text.
        assert.ok(
          right(frame(code.node)) <= frame(name.node).x + 0.51 ||
            bottom(frame(code.node)) <= frame(name.node).y + 0.51,
        );
        // Names stand on one line down the list, whatever the length of the code.
        if (look.fontScale === 1)
          near(
            frame(words(short[i] as Drawn, long.name).node).x,
            frame(name.node).x,
            "the names",
          );
        const row = pressable(drawn)[0] as Part;
        assert.match(
          String(row.props.label),
          new RegExp(`^${long.name}, WNTR`),
        );
        isTarget(row, look.platform);
        inside(drawn);
      }
      const current = words(drawings[1] as Drawn, sitesScreen.current);
      noBox([current]);
      assert.match(
        String(pressable(drawings[1] as Drawn)[0]?.props.label),
        new RegExp(`${sitesScreen.current}$`),
      );
      assert.equal(
        texts(drawings[2] as Drawn).some((p) =>
          said(p).includes(sheet.currentSite),
        ),
        look.fontScale > 1,
      );
    }
  });
});

describe("a document", () => {
  const props = {
    icon: "file",
    title: "Compressor service manual",
    detail: "Version 4",
    onPress: press,
  };
  const row = (over: Record<string, unknown>, look?: Look) =>
    at(documents, "DocumentRow", look)({ ...props, ...over });

  it("is its type, its title and its state in words", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = row(
        {
          chip: "Safety procedure",
          badge: "Needs update",
          availability: "Saved on this phone",
          trailing: "3 notes",
          status: [{ text: "Waiting for review", icon: "approval" }],
        },
        look,
      );
      const press = button(
        drawn,
        "Compressor service manual, Version 4, Waiting for review, Safety procedure, Needs update, Saved on this phone, 3 notes",
      );
      isTarget(press, look.platform);
      const mark = icon(drawn, "document-file");
      assert.equal(mark.props.color, colors.textSecondary);
      // The line isn't a code, so it is in plain letters (#1363).
      assert.ok(!words(drawn, "Version 4").props.mono);
      const update = icon(drawn, "warning");
      assert.equal(update.props.color, colors.amberText);
      readable(update.props.color, [colors.surface, colors.canvas]);
      const amber = texts(drawn).filter(
        (p) => p.props.color === colors.amberText,
      );
      assert.deepEqual(amber.map(said), ["Needs update"]);
      assert.equal(
        words(drawn, "Safety procedure").props.color,
        colors.textPrimary,
      );
      assert.equal(icon(drawn, "approval").props.color, colors.textSecondary);
      // What doesn't fit beside the first states goes on to the next line.
      assert.ok(
        bottom(frame(words(drawn, "Safety procedure").node)) <=
          frame(words(drawn, "3 notes").node).y,
      );
      // No tag has a box: the row itself is the only part with a fill to come.
      noBox(hosts(drawn).filter((p) => p.type !== "Press"));
      inside(drawn);
    }
  });

  it("is quieter when only those who manage documents see it", () => {
    const { textPrimary, textSecondary } = humTheme.light;
    const title = (over: Record<string, unknown>) =>
      words(row(over), props.title).props.color;
    assert.equal(title({}), textPrimary);
    assert.equal(title({ muted: true }), textSecondary);
  });

  it("says it needs a connection with its icon, in quiet words", () => {
    const { textPrimary, textSecondary } = humTheme.light;
    const away = row({ availability: "Needs a connection", offline: true });
    assert.equal(icon(away, "no-connection").props.color, textSecondary);
    assert.equal(words(away, "Needs a connection").props.color, textSecondary);
    const here = row({ availability: "Saved on this phone" });
    assert.ok(!iconNames(here).includes("no-connection"));
    assert.equal(words(here, "Saved on this phone").props.color, textPrimary);
  });

  it("has a problem as an icon and words, with one way to try again", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      let tries = 0;
      const text = "Couldn’t open this file. The connection dropped.";
      const problem = at(documents, "DocumentProblem", look);
      const drawn = problem({ text, retry: () => tries++ });
      const again = button(
        drawn,
        t("mobile.documents.ui.DocumentProblem.label"),
      );
      isTarget(again, look.platform);
      tap(again);
      assert.equal(tries, 1);
      assert.equal(icon(drawn, "alert").props.color, colors.redlineText);
      words(drawn, text);
      // One card with a line and no tint: the outermost part.
      const [card, ...within] = hosts(drawn)
        .filter((p) => p !== again && !has(again, p))
        .reverse();
      assert.equal(styleOf(card).backgroundColor, colors.surface);
      assert.equal(styleOf(card).borderColor, colors.hairline);
      noBox(within);
      inside(drawn);
      const offline = at(
        documents,
        "DocumentProblem",
        look,
      )({
        text,
        offline: true,
      });
      assert.deepEqual(iconNames(offline), ["no-connection"]);
      assert.equal(pressable(offline).length, 0);
    }
  });

  it("stands in a card with one side margin on Android, not two", () => {
    for (const platform of platforms) {
      const left = (flush: boolean) => {
        const drawn = at(types, "Section", { platform })({
          title: "Technical documents",
          count: 1,
          flush,
          children: h("View", { style: { height: 44 } }),
        });
        const card = hosts(drawn).find(
          (p) => styleOf(p).borderRadius === phoneSizes.card.radius,
        );
        assert.ok(card);
        return frame(card.node).x;
      };
      // Documents sit in a page that has its margin already.
      assert.equal(left(true), 0);
      assert.equal(left(false), platform === "ios" ? 0 : 16);
    }
  });

  it("can be saved to the phone again from a whole row", () => {
    const text = "Couldn’t save to this phone. Try again.";
    for (const look of looks) {
      let tries = 0;
      const drawn = at("documents/WorkOrderDocuments.tsx", "RetryLine", look, {
        retryPhoneCopies: () => tries++,
      })({ text });
      const row = button(drawn, text);
      isTarget(row, look.platform);
      tap(row);
      assert.equal(tries, 1);
      assert.equal(
        icon(drawn, "alert").props.color,
        humTheme[look.scheme].redlineText,
      );
      inside(drawn);
    }
  });
});

describe("a button", () => {
  const action = (props: Record<string, unknown>, look?: Look) =>
    at(
      "shell/action-button.tsx",
      "ActionButton",
      look,
    )({ label: "Discard note", onPress: press, ...props });

  it("that ends or removes something is outlined with red words", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = action({ tone: "danger", size: "list" }, look);
      const style = styleOf(button(drawn, "Discard note"));
      assert.equal(style.backgroundColor, colors.surface);
      assert.equal(style.borderColor, colors.controlLine);
      const label = words(drawn, "Discard note");
      assert.equal(label.props.color, colors.redlineText);
      readable(label.props.color, [colors.surface]);
    }
  });

  it("of an icon alone is a square that says its name", () => {
    for (const look of looks) {
      const drawn = action(
        { icon: "plus", iconOnly: true, tone: "secondary", size: "list" },
        look,
      );
      const box = frame(button(drawn, "Discard note").node);
      assert.deepEqual([box.width, box.height], [48, 48]);
      assert.equal(texts(drawn).length, 0);
      icon(drawn, "plus");
    }
  });

  it("wraps in its row, and no label is cut", () => {
    const labels = [
      "Use version 4 on this work order",
      "Download the original drawing file",
      "Archive",
    ];
    const { actions } = stylesOf(documents, "documentStyles");
    for (const look of looks) {
      const Button = named(action({}, look), "ActionButton").type;
      const drawn = at(
        "work-orders/blocks.tsx",
        "Panel",
        look,
      )({
        children: h("View", {
          style: [actions, { padding: 16 }],
          children: labels.map((label) =>
            h(Button, {
              label,
              size: "list",
              tone: "secondary",
              onPress: press,
            }),
          ),
        }),
      });
      for (const label of labels) {
        const box = frame(button(drawn, label).node);
        const text = words(drawn, label);
        const own = frame(text.node);
        assert.equal(text.props.lines, undefined);
        assert.ok(box.x >= 16 && right(box) <= 390 - 16 + 0.5, label);
        assert.ok(own.x >= box.x && right(own) <= right(box) + 0.5, label);
        assert.ok(own.height <= box.height + 0.5, label);
        assert.ok(box.height >= 48);
      }
      inside(drawn);
    }
  });
});

describe("a text button", () => {
  const text = (props: Record<string, unknown>, look?: Look) =>
    at(
      auth,
      "TextButton",
      look,
    )({
      label: "Restore access",
      onPress: press,
      ...props,
    });

  it("has one look, with its icon and its place", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = text({ icon: "plus" }, look);
      const label = words(drawn, "Restore access");
      assert.equal(label.props.color, colors.link);
      assert.equal(styleOf(label).fontWeight, "500");
      readable(label.props.color, [colors.surface, colors.canvas]);
      assert.equal(icon(drawn, "plus").props.color, colors.link);
      noBox([label]);
      isTarget(button(drawn, "Restore access"), look.platform);
      inside(drawn);
    }
  });

  it("stands where it is put: at an edge, in the middle or across", () => {
    const { content } = stylesOf(documents, "documentStyles");
    const box = (align: string, look: Look) => {
      const Button = named(text({}, look), "TextButton").type;
      const drawn = at(
        "work-orders/blocks.tsx",
        "Panel",
        look,
      )({
        kind: "lead",
        style: content,
        children: h(Button, { label: "Back", align, onPress: press }),
      });
      return {
        ...frame(button(drawn, "Back").node),
        words: frame(words(drawn, "Back").node),
      };
    };
    for (const platform of platforms) {
      const look = { platform };
      const start = box("start", look);
      const end = box("end", look);
      const middle = box("center", look);
      const across = box("stretch", look);
      assert.ok(start.x < middle.x && middle.x < end.x);
      // Its words, not its touch area, stand on the line of the text above.
      near(start.words.x, across.x, "the start");
      near(right(end.words), right(across), "the end");
      near(middle.x + middle.width / 2, 195, "the middle");
      assert.ok(across.width > middle.width);
    }
    const { canvas, surface, textMuted } = humTheme.light;
    const back = words(text({ tone: "neutral" }), "Restore access");
    assert.equal(back.props.color, textMuted);
    readable(textMuted, [canvas, surface]);
    readable(humTheme.dark.textMuted, [
      humTheme.dark.canvas,
      humTheme.dark.surface,
    ]);
  });

  it("does nothing while it is sent, and says so", () => {
    let taps = 0;
    const show = at(auth, "TextButton");
    const props = { label: "Restore access", onPress: () => taps++ };
    const sending = show({ ...props, busy: true });
    const held = button(sending, "Restore access");
    assert.deepEqual(held.props.state, { disabled: true, busy: true });
    assert.equal(held.props.onPress, undefined);
    named(sending, "ActivityIndicator");
    tap(button(show(props), "Restore access"));
    assert.equal(taps, 1);
  });

  it("says more than it shows where the words alone are not enough", () => {
    const drawn = at(
      types,
      "TextAction",
    )({
      label: "Edit",
      spoken: "Edit the site’s name",
      onPress: press,
    });
    button(drawn, "Edit the site’s name");
    words(drawn, "Edit");
  });
});
