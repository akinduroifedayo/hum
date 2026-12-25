import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { endAccess } from "../src/people/copy.ts";
import { guestAccount } from "../src/shell/copy.ts";
import { largeTextScale } from "../src/shell/layout.ts";
import { type Look, type Part, styleOf } from "./draw-part.ts";
import { said } from "./phone-people-sites-1361-draw.ts";
import { shows } from "./phone-people-sites-1361-samples.ts";
import { holds, isPress, saidBy } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How people, sites and More look on phones (#1361, DESIGN.md, Phones): what
// each part is drawn as, at the phones' text sizes and in both themes.

type Case = Required<Pick<Look, "platform" | "scheme" | "fontScale">>;
type Theme = Case["scheme"];
/**
 * Both phones and both themes at the normal size, the largest text before
 * things go under each other, and the largest of all.
 */
const looks: Case[] = [
  { platform: "ios", scheme: "light", fontScale: 1 },
  { platform: "android", scheme: "dark", fontScale: 1 },
  { platform: "android", scheme: "light", fontScale: 1.45 },
  { platform: "ios", scheme: "dark", fontScale: 3.1 },
];
const plain = looks.slice(0, 2);

const has = (outer: Part, inner: Part) => holds(outer.path, inner.path);
const isSheet = (p: Part) => p.type === "View" && p.props.testID === "sheet";
const named = (name: string) => (p: Part) =>
  typeof p.type === "function" && p.type.name === name;
/** The newest sheet, or the page while none is open. */
const inFront = (drawn: Drawn) => {
  const sheet = drawn.parts.findLast(isSheet);
  return sheet ? drawn.parts.filter((p) => has(sheet, p)) : drawn.parts;
};
/** What is on screen, without words that are only being measured. */
const onScreen = (drawn: Drawn) => {
  const front = inFront(drawn);
  const unseen = front.filter((p) => {
    const { opacity, display } = styleOf(p);
    return opacity === 0 || display === "none";
  });
  return front.filter((p) => !unseen.some((o) => o === p || has(o, p)));
};
const texts = (drawn: Drawn) =>
  onScreen(drawn).filter((p) => p.type === "HumText" && saidBy(p).trim());
const icons = (drawn: Drawn) =>
  onScreen(drawn).filter((p) => p.type === "Icon");
const inkOf = (part: Part) =>
  (part.props.color ?? styleOf(part).color) as string;
const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => saidBy(p) === text);
  assert.ok(
    found,
    `no words ${text} in ${texts(drawn).map(saidBy).join(" | ")}`,
  );
  return found;
};
/** The host parts around `part`, from the nearest out. */
const around = (drawn: Drawn, part: Part) =>
  drawn.parts
    .filter((p) => typeof p.type !== "function" && has(p, part))
    .sort((a, b) => b.path.length - a.path.length);
const labelOf = (p: Part) =>
  String(p.props.label ?? p.props.accessibilityLabel ?? "");
const button = (drawn: Drawn, label: string) => {
  const found = onScreen(drawn).find(
    (p) => isPress(p) && labelOf(p) === label && p.props.style,
  );
  assert.ok(found, `no button ${label} in ${said(drawn).join(" | ")}`);
  return found;
};
/** A row Android puts a ring or a box before, that says if it is chosen. */
const isMark = (p: Part) =>
  ["radio", "checkbox"].includes(String(p.props.role));
/**
 * The buttons with the one coloured fill, of their own or in a circle. The dot
 * of a chosen radio and the box of a ticked row are not one.
 */
const filled = (drawn: Drawn, scheme: Theme) => {
  const { ctaPrimaryBg } = humTheme[scheme];
  const blue = onScreen(drawn).filter(
    (p) =>
      typeof p.type !== "function" &&
      styleOf(p).backgroundColor === ctaPrimaryBg,
  );
  return onScreen(drawn).filter(
    (p) =>
      p.type === "Press" &&
      !isMark(p) &&
      p.props.style &&
      blue.some((fill) => fill === p || has(p, fill)),
  );
};
/** Where a part stands on the phone: a sheet is as wide as the phone. */
const boxOf = (drawn: Drawn, part: Part) => {
  const sheet = drawn.parts.findLast((p) => isSheet(p) && has(p, part));
  const { x, y, width, height } = frame(part.node);
  const left = x - (sheet ? frame(sheet.node).x : 0);
  return { x: left, y, right: left + width, bottom: y + height, width, height };
};
/** The grouped card around `part`: white, one thin line, corners of 18. */
const cardOf = (drawn: Drawn, part: Part, scheme: Theme) => {
  const card = around(drawn, part).find((p) => styleOf(p).borderWidth);
  assert.ok(card, `${labelOf(part) || saidBy(part)} stands in a card`);
  const { surface, hairline } = humTheme[scheme];
  const { backgroundColor, borderColor, borderWidth, borderRadius } =
    styleOf(card);
  assert.deepEqual(
    [backgroundColor, borderColor, borderWidth, borderRadius],
    [surface, hairline, 1, 18],
  );
  return card;
};
/** The 1px lines between a card's rows. */
const linesIn = (drawn: Drawn, card: Part) =>
  drawn.parts.filter((p) => has(card, p) && styleOf(p).height === 1).length;
const outlinedButton = (part: Part, scheme: Theme) => {
  const { surface, hairlineStrong } = humTheme[scheme];
  const { backgroundColor, borderColor, borderWidth } = styleOf(part);
  assert.deepEqual(
    [backgroundColor, borderColor, borderWidth],
    [surface, hairlineStrong, 1],
    `${labelOf(part)} is outlined`,
  );
};
const iconBefore = (drawn: Drawn, part: Part) => {
  const box = boxOf(drawn, part);
  return icons(drawn).find((p) => {
    const at = boxOf(drawn, p);
    const middle = (at.y + at.bottom) / 2;
    return (
      at.right <= box.x + 0.5 &&
      at.right > box.x - 12 &&
      middle > box.y &&
      middle < box.bottom
    );
  });
};
/** A state is its icon and words in one colour, on its card's own ground. */
const isStatusLine = (drawn: Drawn, state: Part, scheme: Theme) => {
  const { canvas, surface } = humTheme[scheme];
  const icon = iconBefore(drawn, state);
  assert.ok(icon, `an icon stands before ${saidBy(state)}`);
  assert.equal(inkOf(icon), inkOf(state));
  for (const p of around(drawn, state))
    assert.ok(
      [undefined, "transparent", canvas, surface].includes(
        styleOf(p).backgroundColor,
      ),
      `${saidBy(state)} has a plate of ${styleOf(p).backgroundColor}`,
    );
};
const show = (name: string, look: Look) => {
  const draw = shows[name];
  assert.ok(draw, `no screen ${name}`);
  return draw(look);
};

describe("every people, sites and More screen, at every size and in both themes", () => {
  for (const name of Object.keys(shows))
    it(name, async () => {
      for (const look of looks) {
        const drawn = await show(name, look);
        const colors = humTheme[look.scheme];
        const { platform, scheme, fontScale } = look;
        const where = `on ${platform}, ${scheme}, at ${fontScale}`;
        const front = inFront(drawn);
        for (const part of texts(drawn)) {
          const { x, right } = boxOf(drawn, part);
          assert.ok(
            x >= -0.5 && right <= 390.5,
            `${saidBy(part)} runs ${x} to ${right} ${where}`,
          );
          const card = around(drawn, part).find(
            (p) => styleOf(p).borderWidth && front.includes(p),
          );
          if (!card) continue;
          const [inner, outer] = [boxOf(drawn, part), boxOf(drawn, card)];
          assert.ok(
            inner.right <= outer.right + 0.5 &&
              inner.bottom <= outer.bottom + 0.5,
            `${saidBy(part)} runs out of its card ${where}`,
          );
        }

        const least = platform === "ios" ? 44 : 48;
        for (const part of onScreen(drawn)) {
          // A segment's target is the whole control it is part of, and what
          // is behind a menu closes it.
          if (!isPress(part) || !part.props.style || !labelOf(part)) continue;
          if (part.props.role === "tab") continue;
          // The shared sheet's own word at the right of its title.
          if (drawn.parts.some((p) => named("SheetBar")(p) && has(p, part)))
            continue;
          const { width, height } = boxOf(drawn, part);
          const spare = 2 * Number(part.props.hitSlop ?? 0) + 0.01;
          assert.ok(
            height + spare >= least && width + spare >= least,
            `${labelOf(part)} is ${width} by ${height} ${where}`,
          );
        }

        for (const part of [...texts(drawn), ...icons(drawn)]) {
          const ink = inkOf(part);
          if (typeof ink !== "string" || ink === colors.textMuted) continue;
          const plate = around(drawn, part).find(
            (p) => typeof styleOf(p).backgroundColor === "string",
          );
          const grounds = plate
            ? [String(styleOf(plate).backgroundColor)]
            : [colors.canvas, colors.surface];
          for (const ground of grounds) {
            if (!/^#[0-9A-F]{6}$/i.test(ground)) continue;
            const got = contrastRatio(ink, ground);
            assert.ok(
              got >= (part.type === "Icon" ? 3 : 4.5),
              `${part.props.name ?? saidBy(part)}: ${ink} on ${ground} is ${got.toFixed(2)} ${where}`,
            );
          }
        }

        const main = filled(drawn, scheme);
        assert.ok(
          main.length <= 1,
          `${main.map(labelOf).join(" and ")} are both filled`,
        );
        for (const part of front) {
          const style = styleOf(part);
          // Only what is chosen has a line of 2, and the ring or box that says
          // whether a row is chosen.
          const mark = around(drawn, part).some(isMark);
          assert.ok(
            (style.borderWidth ?? 0) <=
              (style.borderColor === colors.link || mark ? 2 : 1),
            `${labelOf(part)} has a line of ${style.borderWidth}`,
          );
          // What floats over a page: the shared bar that says what just
          // happened, and Android's button for a new site.
          const floats = drawn.parts.some(
            (p) =>
              (named("Snackbar")(p) || named("NewSiteFab")(p)) && has(p, part),
          );
          for (const shadow of ["boxShadow", "elevation", "shadowOpacity"])
            assert.ok(floats || !style[shadow], `${shadow} on ${part.path}`);
          // No tinted box, and no coloured bar beside a figure.
          // The one red fill is the button that ends somebody's access.
          const { amberBg, redlineBg, clearBg, amberText, redlineText } =
            colors;
          assert.ok(
            ![amberBg, redlineBg, clearBg, amberText, redlineText].includes(
              style.backgroundColor,
            ) || labelOf(part) === endAccess.confirm,
            `${part.path} is filled with ${style.backgroundColor}`,
          );
        }
      }
    });
});

/** The rows and buttons on screen whose spoken words start so. */
const rowsOf = (drawn: Drawn, ...starts: string[]) =>
  onScreen(drawn).filter(
    (p) =>
      isPress(p) &&
      p.props.style &&
      starts.some((start) => labelOf(p).startsWith(start)),
  );
/** A group's name stands above its card, and starts where the card does. */
const under = (drawn: Drawn, name: string, inside: Part, scheme: Theme) => {
  const title = words(drawn, name);
  assert.equal(title.props.accessibilityRole, "header", name);
  const card = cardOf(drawn, inside, scheme);
  assert.ok(!has(card, title), `${name} stands in the card`);
  const [head, box] = [boxOf(drawn, title), boxOf(drawn, card)];
  assert.ok(head.bottom <= box.y, `${name} is not above its card`);
  assert.equal(head.x, box.x, `${name} starts further in than its card`);
  return card;
};

describe("one look for all of them", () => {
  it("warns in amber of a missing connection only, and never on a plate", async () => {
    for (const name of Object.keys(shows))
      for (const look of plain) {
        const drawn = await show(name, look);
        const { amber, amberText } = humTheme[look.scheme];
        const warned = [...texts(drawn), ...icons(drawn)].filter((p) =>
          [amber, amberText].includes(inkOf(p)),
        );
        for (const part of warned)
          assert.equal(part.props.name, "no-connection", name);
      }
  });

  it("keeps the code letters for an invite link and a site's code", async () => {
    let codes = 0;
    for (const name of Object.keys(shows))
      for (const look of plain)
        for (const part of texts(await show(name, look)))
          if (/https:/.test(saidBy(part)))
            assert.ok(part.props.mono, `${name}: a link in plain letters`);
          else if (part.props.mono) {
            // The Inbox's badge is one part for the bar and for More's row.
            if (name === "more: an Inbox with news" && saidBy(part) === "3")
              continue;
            assert.match(saidBy(part), /^[A-Z]\d\d$/, name);
            codes++;
          }
    assert.ok(codes > 0);
  });

  it("keeps every field clear of the keyboard, on both phones", async () => {
    let fields = 0;
    for (const name of Object.keys(shows)) {
      if (!/^(add|site):/.test(name)) continue;
      for (const look of plain) {
        const drawn = await show(name, look);
        const field = inFront(drawn).find((p) => p.props.testID === "input");
        if (!field) continue;
        const room = drawn.parts.find(
          (p) => named("KeyboardRoom")(p) && has(p, field),
        );
        assert.ok(room, `${name} on ${look.platform}: no room`);
        assert.notEqual(room.props.enabled, false, `${name}, ${look.platform}`);
        assert.ok(
          drawn.parts.some((p) => named("SheetScrollView")(p) && has(p, field)),
          `${name} on ${look.platform}: its field isn't scrolled into sight`,
        );
        fields++;
      }
    }
    assert.ok(fields > 40, `${fields} forms have a field`);
  });
});

describe("More", () => {
  it("starts with the person: the name, then their role, in a card with a line", async () => {
    for (const look of looks) {
      const drawn = await show("more: company Admin", look);
      const [first] = rowsOf(drawn, "");
      assert.ok(first);
      assert.equal(labelOf(first), "Dana Reyes, Admin · all sites");
      cardOf(drawn, first, look.scheme);
      const name = boxOf(drawn, words(drawn, "Dana Reyes"));
      const role = boxOf(drawn, words(drawn, "Admin · all sites"));
      assert.ok(role.y >= name.bottom - 0.5);
    }
  });

  /** Help under a card starts on the card's own edge. */
  const helpsBelow = (drawn: Drawn, start: string, card: Part) => {
    const help = texts(drawn).find((p) => saidBy(p).startsWith(start));
    assert.ok(help);
    const [foot, box] = [boxOf(drawn, help), boxOf(drawn, card)];
    assert.equal(foot.x, box.x);
    const { paddingHorizontal = 0, paddingLeft = paddingHorizontal } =
      styleOf(help);
    assert.equal(paddingLeft, 0, "the help starts further in than its card");
    assert.ok(foot.y >= box.bottom);
  };

  it("names a group above its card and helps below, from the card's own edge", async () => {
    for (const look of looks) {
      const drawn = await show("more: company Admin", look);
      const site = rowsOf(drawn, "Tulsa Plant 01")[0] as Part;
      under(drawn, "Site", site, look.scheme);
      const manage = under(
        drawn,
        "Manage",
        rowsOf(drawn, "People & roles")[0] as Part,
        look.scheme,
      );
      helpsBelow(drawn, "Company-level Manager and Admin", manage);
    }
  });

  it("draws every row in a card, its icon in quiet ink, and signs out in red words", async () => {
    for (const name of [
      "more: everything it can lead with",
      "more: Requester",
      "more: company Admin",
    ])
      for (const look of plain) {
        const drawn = await show(name, look);
        const { textSecondary, link, redlineText } = humTheme[look.scheme];
        for (const row of rowsOf(drawn, "")) cardOf(drawn, row, look.scheme);
        for (const icon of icons(drawn)) {
          const chosen = icon.props.name === "check" && look.platform === "ios";
          assert.equal(
            inkOf(icon),
            chosen ? link : textSecondary,
            `${icon.props.name}, ${name}`,
          );
        }
        const out = words(drawn, "Sign out");
        assert.equal(inkOf(out), redlineText);
        assert.equal(iconBefore(drawn, out), undefined);
        assert.deepEqual(filled(drawn, look.scheme), []);
      }
  });

  it("gives a guest their access in one card and an outlined way out", async () => {
    for (const look of looks) {
      const drawn = await show("more: a guest", look);
      const card = under(
        drawn,
        "Your account",
        words(drawn, "Dana Reyes"),
        look.scheme,
      );
      assert.equal(linesIn(drawn, card), 2);
      helpsBelow(drawn, guestAccount.boundary, card);
      outlinedButton(button(drawn, "Sign out"), look.scheme);
    }
  });
});

describe("Sites", () => {
  it("lists the sites in one card with a line between them", async () => {
    for (const look of looks) {
      const drawn = await show("sites: a company Admin", look);
      const rows = rowsOf(drawn, "Dallas Plant 02", "Tulsa Plant 01");
      assert.equal(rows.length, 2);
      const card = cardOf(drawn, rows[0] as Part, look.scheme);
      assert.ok(rows.every((row) => has(card, row)));
      assert.equal(linesIn(drawn, card), 1);
      const box = boxOf(drawn, card);
      assert.deepEqual([box.x, box.right], [16, 374]);
    }
  });

  it("says which one is open in words, with no plate", async () => {
    for (const look of looks) {
      const drawn = await show("sites: a company Admin", look);
      const { canvas, surface, textSecondary } = humTheme[look.scheme];
      const current = words(drawn, "Current");
      assert.equal(inkOf(current), textSecondary);
      for (const p of around(drawn, current))
        assert.ok(
          [undefined, "transparent", canvas, surface].includes(
            styleOf(p).backgroundColor,
          ),
        );
    }
  });

  it("writes New site and Save in the link's blue, quiet without a connection", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const { link, textSecondary } = humTheme[scheme];
      const look = { platform: "ios", scheme, fontScale: 1 } as const;
      const drawn = await show("sites: a company Admin", look);
      assert.equal(inkOf(words(drawn, "New site")), link);
      const off = await show("sites: no signal", look);
      assert.equal(inkOf(words(off, "New site")), textSecondary);
      const form = await show("site: open", look);
      assert.equal(inkOf(words(form, "Save")), link);
      assert.deepEqual(filled(form, scheme), []);
    }
  });

  it("adds a site on Android from one blue button at the foot", async () => {
    const [, android] = plain as [Case, Case];
    const drawn = await show("sites: a company Admin", android);
    assert.deepEqual(filled(drawn, android.scheme).map(labelOf), ["New site"]);
    const reader = await show("sites: an Admin of Dallas", android);
    assert.deepEqual(filled(reader, android.scheme), []);
  });

  it("puts a form's words above its box, a long way down one column", async () => {
    for (const look of looks) {
      const drawn = await show("site: open", look);
      for (const label of ["Name", "Short code", "Time zone", "Currency"]) {
        const head = texts(drawn).filter((p) => saidBy(p) === label);
        const field = onScreen(drawn).find(
          (p) =>
            labelOf(p).startsWith(label) &&
            (p.props.testID === "input" || p.type === "Press"),
        );
        assert.ok(field, `no field ${label}`);
        const box = boxOf(drawn, field);
        assert.ok(
          head.some((p) => boxOf(drawn, p).bottom <= box.y),
          `${label} is not above its box`,
        );
      }
    }
  });
});

describe("People & roles", () => {
  it("lists people in one card, each with a line, their role under the name", async () => {
    for (const look of looks) {
      const drawn = await show("people: a company Admin", look);
      const { textPrimary, textSecondary } = humTheme[look.scheme];
      const people: [string, string][] = [
        ["Sam Whitaker", "Manager · Every site"],
        ["Omar Haddad", "Supervisor"],
        ["Ruth Adeyemi", "Technician · Storekeeper · Access ended"],
      ];
      const rows = people.map(([name]) => rowsOf(drawn, name)[0] as Part);
      const card = cardOf(drawn, rows[0] as Part, look.scheme);
      assert.equal(linesIn(drawn, card), 6);
      for (const [i, [name, role]] of people.entries()) {
        const row = rows[i] as Part;
        assert.ok(has(card, row), name);
        const [first, second] = texts(drawn)
          .filter((p) => has(row, p))
          .filter((p) => saidBy(p) === name || saidBy(p) === role);
        assert.ok(first && second, name);
        assert.ok(boxOf(drawn, second).y >= boxOf(drawn, first).bottom - 0.5);
        assert.equal(inkOf(second), textSecondary);
        assert.equal(
          inkOf(first),
          name === "Ruth Adeyemi" ? textSecondary : textPrimary,
        );
      }
    }
  });

  it("says a state in quiet words, a locked sign-in with its lock", async () => {
    for (const look of looks) {
      const drawn = await show("people: a company Admin", look);
      const { textSecondary } = humTheme[look.scheme];
      for (const state of ["Invited", "Locked", "Guest"])
        assert.equal(inkOf(words(drawn, state)), textSecondary, state);
      const locked = words(drawn, "Locked");
      isStatusLine(drawn, locked, look.scheme);
      assert.equal(iconBefore(drawn, locked)?.props.name, "lock");
    }
  });

  it("searches in the shared box, and counts only what it found", async () => {
    for (const look of looks) {
      for (const name of [
        "people: a company Admin",
        "people: agents",
        "people: what each role may do",
      ]) {
        const drawn = await show(name, look);
        const box = onScreen(drawn).filter((p) => named("SearchField")(p));
        assert.equal(box.length, 1, name);
        assert.ok(!texts(drawn).some((p) => /^\d+ \/ \d+$/.test(saidBy(p))));
      }
      const found = await show("people: found", look);
      const count = texts(found).find((p) => /^\d+ \/ \d+$/.test(saidBy(p)));
      assert.equal(count && saidBy(count), "1 / 7");
    }
  });

  it("adds a person from its one blue button, for whom may add one", async () => {
    for (const look of plain) {
      const drawn = await show("people: a company Admin", look);
      const main = filled(drawn, look.scheme);
      assert.deepEqual(main.map(labelOf), ["Add person"]);
      if (look.platform === "ios") {
        const { x, width, height } = boxOf(drawn, main[0] as Part);
        assert.deepEqual([x, width, height], [16, 358, 56]);
      }
      const reader = await show("people: someone who may add nobody", look);
      assert.deepEqual(filled(reader, look.scheme), []);
    }
  });

  it("shows what each role may do as named cards, a tick or a dash on each line", async () => {
    for (const look of looks) {
      const drawn = await show("people: what each role may do", look);
      const line = words(drawn, "Retire an asset");
      const card = under(drawn, "Assets and locations", line, look.scheme);
      assert.ok(linesIn(drawn, card) > 5);
      // A Requester reads their own requests only: said in words, not a tick.
      const records = under(
        drawn,
        "Records",
        words(drawn, "Read the site’s records"),
        look.scheme,
      );
      assert.ok(has(records, words(drawn, "Own requests")));
      const roles = onScreen(drawn).filter(
        (p) =>
          p.props.role === "radio" &&
          p.props.style &&
          !/^People|^Agents|^Roles$/.test(labelOf(p)),
      );
      assert.equal(roles.length, 9);
      assert.deepEqual(filled(drawn, look.scheme), []);
    }
  });
});

describe("a person's page", () => {
  const NAME = "Sam Whitaker";
  const ROLE = "Manager · Every site";
  const EMAIL = "sam.whitaker@northfieldfoods.example";

  it("starts with the name, then the role, then the email", async () => {
    for (const look of looks) {
      const drawn = await show("person: active, a company Admin", look);
      const [role, email] = [words(drawn, ROLE), words(drawn, EMAIL)];
      const { textPrimary, textSecondary } = humTheme[look.scheme];
      assert.equal(inkOf(role), textPrimary);
      assert.equal(inkOf(email), textSecondary);
      const face = boxOf(drawn, words(drawn, "SW"));
      const large = look.fontScale >= largeTextScale;
      // The largest text puts the initials above the name, not beside it.
      assert.equal(boxOf(drawn, role).x, large ? 16 : 88);
      assert.equal(boxOf(drawn, role).y > face.bottom, large);
      assert.ok(boxOf(drawn, email).y >= boxOf(drawn, role).bottom - 0.5);
      if (!large) {
        const name = texts(drawn).findLast((p) => saidBy(p) === NAME) as Part;
        assert.ok(boxOf(drawn, role).y >= boxOf(drawn, name).bottom - 0.5);
      }
    }
  });

  it("groups roles and sign-in in cards under their names", async () => {
    for (const look of looks) {
      const drawn = await show("person: active, a company Admin", look);
      for (const [name, row] of [
        ["Company-level role", "Manager, Applies at every site"],
        ["Roles by site", "Dallas Plant 02"],
        ["Sign-in and access", "End access"],
      ] as const)
        under(drawn, name, rowsOf(drawn, row)[0] as Part, look.scheme);
      assert.deepEqual(filled(drawn, look.scheme), []);
      const { redlineText } = humTheme[look.scheme];
      assert.equal(inkOf(words(drawn, "End access")), redlineText);
    }
  });

  it("tells of a lock on a plain card, never in red, with an outlined way out", async () => {
    for (const look of looks) {
      const drawn = await show("person: locked out", look);
      const { textPrimary, textSecondary } = humTheme[look.scheme];
      const lock = words(drawn, "Sign-in locked until 09:20");
      const card = cardOf(drawn, lock, look.scheme);
      assert.equal(inkOf(lock), textPrimary);
      const icon = icons(drawn).find((p) => p.props.name === "lock");
      assert.ok(icon && has(card, icon));
      assert.equal(inkOf(icon), textSecondary);
      const open = button(drawn, "Unlock now");
      assert.ok(has(card, open));
      outlinedButton(open, look.scheme);
    }
  });

  it("ends access in a sheet: the one red fill, and Keep access outlined", async () => {
    for (const look of looks) {
      const { redline, inverseBg, textOnFill } = humTheme[look.scheme];
      const drawn = await show("person: ending access", look);
      const end = button(drawn, "End access");
      assert.equal(styleOf(end).backgroundColor, redline);
      assert.equal(
        inkOf(words(drawn, "End access")),
        look.scheme === "dark" ? inverseBg : textOnFill,
      );
      const keep = button(drawn, "Keep access");
      outlinedButton(keep, look.scheme);
      assert.ok(boxOf(drawn, keep).y >= boxOf(drawn, end).bottom);
      assert.deepEqual(filled(drawn, look.scheme), []);
    }
  });

  it("gives a restore the one blue button, what came with it in a card", async () => {
    for (const look of looks) {
      const drawn = await show("person: access ended", look);
      const main = filled(drawn, look.scheme);
      assert.deepEqual(main.map(labelOf), ["Restore access"]);
      const had = words(drawn, "Technician · Storekeeper");
      assert.ok(had);
      cardOf(drawn, words(drawn, "Dallas Plant 02"), look.scheme);
      cardOf(drawn, words(drawn, "Access ended Nov 14"), look.scheme);
    }
  });
});

describe("the sheets of People", () => {
  // An iPhone's sheet has its own room under the clock. The page's room came
  // on top of it, an empty strip over the title.
  it("start Add person with its title, whatever room the page keeps", async () => {
    const extra = { useTopInset: () => 59 };
    for (const look of plain) {
      const drawn = await show("add: first", { ...look, extra });
      const title = texts(drawn).find(
        (p) => p.props.accessibilityRole === "header",
      );
      assert.equal(title && saidBy(title), "Add person");
      const room = look.platform === "ios" ? 0 : 59; // a page of its own
      const top = boxOf(drawn, title as Part).y - room;
      assert.ok(top >= 0 && top < 32, `${look.platform}: ${top}`);
    }
  });

  it("mark a chosen role as each phone does, and never fill its row", async () => {
    for (const look of looks) {
      const drawn = await show(
        "add: a role, another site and a company role",
        look,
      );
      const { link, controlLine } = humTheme[look.scheme];
      const [on] = rowsOf(drawn, "Technician, ");
      const [off] = rowsOf(drawn, "Planner, ");
      assert.ok(on && off);
      assert.ok(!styleOf(on).backgroundColor);
      const mark = (row: Part) =>
        look.platform === "ios"
          ? icons(drawn)
              .filter((p) => has(row, p))
              .map(inkOf)
          : onScreen(drawn)
              .filter((p) => has(row, p) && styleOf(p).borderWidth === 2)
              .map((p) => styleOf(p).borderColor);
      assert.deepEqual(mark(on), [link]);
      assert.deepEqual(mark(off), look.platform === "ios" ? [] : [controlLine]);
      cardOf(drawn, on, look.scheme);
    }
  });

  it("add a person from the one blue button at the foot, help above it", async () => {
    for (const look of plain) {
      const drawn = await show("add: first", look);
      const main = filled(drawn, look.scheme);
      assert.deepEqual(main.map(labelOf), ["Add person"]);
      const { x, width, height } = boxOf(drawn, main[0] as Part);
      assert.deepEqual([x, width, height], [16, 358, 56]);
      const help = words(drawn, "You share an invite link next");
      assert.ok(boxOf(drawn, help).bottom <= boxOf(drawn, main[0] as Part).y);
    }
  });

  it("save roles in the link's blue and take them away in red words", async () => {
    for (const look of plain) {
      const drawn = await show("roles: a site's, changed", look);
      const { link, redlineText } = humTheme[look.scheme];
      assert.equal(inkOf(words(drawn, "Save")), link);
      const remove = words(drawn, "Remove site roles");
      assert.equal(inkOf(remove), redlineText);
      cardOf(drawn, remove, look.scheme);
      assert.deepEqual(filled(drawn, look.scheme), []);
    }
  });

  it("show an invite link once, straight on its card, help below", async () => {
    for (const look of looks) {
      const drawn = await show("added: a new person", look);
      const links = texts(drawn).filter((p) => saidBy(p).includes("https:"));
      const [link] = links;
      assert.ok(link && links.length === 1);
      const boxes = around(drawn, link).filter((p) => styleOf(p).borderWidth);
      assert.equal(boxes.length, 1, "the link has a box inside its card");
      const { hairline, surface } = humTheme[look.scheme];
      const { borderColor, borderWidth, backgroundColor } = styleOf(
        boxes[0] as Part,
      );
      assert.deepEqual(
        [borderColor, borderWidth, backgroundColor],
        [hairline, 1, surface],
      );
      const help = texts(drawn).find((p) =>
        saidBy(p).startsWith("The link works once"),
      ) as Part;
      assert.ok(boxOf(drawn, help).y >= boxOf(drawn, boxes[0] as Part).bottom);
      assert.deepEqual(filled(drawn, look.scheme).map(labelOf), [
        "Copy invite link",
      ]);
    }
  });
});
