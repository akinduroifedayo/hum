import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, it } from "node:test";
import type { GuestWorkRow, Session } from "@hum/session";
import { authCopy } from "../src/auth-copy.ts";
import type { LinkScreen } from "../src/auth-model.ts";
import { guestCopy } from "../src/guest-copy.ts";
import { sitesCopy } from "../src/sites-copy.ts";
import { type CssRule, cssRules, spelledOut } from "./css-rules.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

// The signed-out pages and a contractor's pages (#1363). DESIGN.md
// › Signed-out, report and contractor pages.

const { createElement, Fragment } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), {
    location: { origin: "https://hum.example.test", search: "", hash: "" },
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    history: { replaceState: () => {} },
  }),
});
const { LinkSheet } = await import("../src/auth/LinkSheet.tsx");
const { ForgotSheet } = await import("../src/auth/SignInSheet.tsx");
const { ChooseSiteSheet } = await import("../src/auth/ChooseSiteSheet.tsx");
const { GuestShell } = await import("../src/guest/GuestShell.tsx");

const css = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const rules = {
  auth: cssRules(css("auth.css")),
  sites: cssRules(css("sites.css")),
  guest: cssRules(css("guest.css")),
};
/** What the rules for exactly this selector set, outside any at-rule or in `within`. */
function set(from: CssRule[], selector: string, within = "") {
  return Object.fromEntries(
    from
      .filter(
        (rule) =>
          rule.within.join(" ") === within &&
          rule.selectors.flatMap(spelledOut).includes(selector),
      )
      .flatMap((rule) => rule.declarations),
  );
}
const NARROW = "@media (max-width: 767px)";
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, "|")
    .replace(/\|+/g, "|")
    .replaceAll("&#x27;", "'");

afterEach(unmountAll);

describe("a locked email from an invite or reset link", () => {
  const sheet = (kind: "invite" | "reset", busy = false) =>
    renderToStaticMarkup(
      createElement(LinkSheet, {
        screen: {
          kind: "link",
          route: { kind, token: "tok" },
          step: {
            kind: "form",
            info: {
              state: "ok",
              kind,
              organisation: { name: "Alder Foods" },
              person: {
                name: "Elena Vance",
                email: "elena.vance@example.test",
              },
              added_by: null,
              first_site: null,
            },
            name: "Elena V",
            password: "twelve letters",
            problem: null,
            note: null,
            busy,
          },
        } as LinkScreen,
        dispatch: () => {},
        onSubmit: () => {},
        onRetry: () => {},
      }),
    );

  it("is plain text beside its lock, named Email, and nobody can type in it", () => {
    for (const kind of ["invite", "reset"] as const) {
      const html = sheet(kind);
      const group = html.match(
        /role="group" aria-labelledby="([^"]+)"><span id="\1"[^>]*>([^<]*)<\/span><p class="[^"]*auth-locked"><svg[\s\S]*?<\/svg>([^<]*)<\/p>/,
      );
      assert.equal(group?.[2], authCopy.email, kind);
      assert.equal(group?.[3], "elena.vance@example.test", kind);
      const shown = [...html.matchAll(/<input[^>]*>/g)]
        .map(([tag]) => tag)
        .filter((tag) => !tag.includes(" hidden"));
      assert.equal(shown.length, kind === "invite" ? 2 : 1, kind);
      assert.ok(!shown.some((tag) => tag.includes("elena.vance")), kind);
    }
  });

  it("still tells a password manager whose password it is", () => {
    const [account, more] = [
      ...sheet("invite").matchAll(/<input[^>]*autoComplete="username"[^>]*>/gi),
    ].map(([tag]) => tag);
    assert.ok(account && !more);
    for (const part of [
      / hidden=""/,
      / readOnly=""/i,
      /value="elena\.vance@example\.test"/,
    ])
      assert.match(account, part);
  });

  it("keeps what was typed while the password is saved", () => {
    const html = sheet("invite", true);
    assert.match(html, /value="Elena V"/);
    assert.match(html, /value="twelve letters"/);
    assert.ok(words(html).includes(authCopy.savingPassword));
  });

  it("has no box: no outline, no fill, no height of a field", () => {
    const locked = set(rules.auth, ".auth-locked");
    assert.ok(Object.keys(locked).length > 0);
    for (const name of ["border", "background", "min-height"])
      assert.ok(!(name in locked), name);
  });
});

describe("the icon above a title", () => {
  it("has no tile, and is red only for a link that no longer works", () => {
    const broken = renderToStaticMarkup(
      createElement(LinkSheet, {
        screen: {
          kind: "link",
          route: { kind: "invite", token: "tok" },
          step: { kind: "broken" },
        } as LinkScreen,
        dispatch: () => {},
        onSubmit: () => {},
        onRetry: () => {},
      }),
    );
    const forgot = renderToStaticMarkup(
      createElement(ForgotSheet, { onBack: () => {}, dispatch: () => {} }),
    );
    assert.match(
      broken,
      /<div class="auth-mark is-broken" aria-hidden="true"><svg[^>]*width="20"/,
    );
    assert.match(
      forgot,
      /<div class="auth-mark" aria-hidden="true"><svg[^>]*width="20"/,
    );
    const mark = set(rules.auth, ".auth-mark");
    assert.equal(mark.color, "var(--text-secondary)");
    for (const name of ["width", "height", "border", "background"])
      assert.ok(!(name in mark), name);
    assert.equal(
      set(rules.auth, ".auth-mark.is-broken").color,
      "var(--signal-redline)",
    );
  });
});

describe("a notice in a signed-out sheet", () => {
  it("is an outlined group with no fill, red only in its icon and title", () => {
    const note = set(rules.auth, ".auth-sheet .auth-note");
    assert.equal(note.background, "none");
    assert.equal(note["border-color"], "var(--border-hairline)");
    assert.equal(note.padding, "var(--space-md)");
    assert.equal(
      set(rules.auth, ".auth-note.tone-redline > .shell-icon").color,
      "var(--signal-redline-text)",
    );
    assert.equal(
      set(rules.auth, ".auth-sheet .auth-note.tone-neutral > .shell-icon")
        .color,
      "var(--text-primary)",
    );
  });
});

describe("the signed-out sheet", () => {
  it("is one white panel with a line, 32px inside and 24px on a phone", () => {
    const sheet = set(rules.auth, ".auth-sheet");
    assert.equal(sheet.border, "1px solid var(--border-hairline)");
    assert.equal(sheet["border-radius"], "var(--radius-sheet)");
    assert.equal(sheet.background, "var(--bg-sheet)");
    assert.equal(sheet.padding, "var(--space-3xl)");
    assert.ok(!("box-shadow" in sheet));
    assert.equal(
      set(rules.auth, ".auth-sheet", NARROW).padding,
      "var(--space-2xl)",
    );
  });

  it("wraps a long button label, and has fields of 16px and 44px on a phone", () => {
    const primary = set(rules.auth, ".auth-primary");
    assert.equal(primary["min-height"], "36px");
    assert.equal(primary.height, "auto");
    assert.equal(primary["white-space"], "normal");
    const field = set(rules.auth, ".auth-sheet .auth-input", NARROW);
    assert.equal(field["font-size"], "16px");
    assert.equal(field["min-height"], "44px");
  });

  it("is drawn by its own files: nothing later draws it a second time", () => {
    const later = cssRules(css("workflows.css"))
      .flatMap((rule) =>
        rule.selectors.flatMap(spelledOut).map((selector) => ({
          selector,
          sets: rule.declarations.map(([name]) => name),
        })),
      )
      .filter(({ selector }) =>
        /\.(auth|guest|choose)-(?!bin-assignment)/.test(selector),
      )
      .filter(({ sets }) => sets.some((name) => name !== "transition"));
    assert.deepEqual(later, []);
  });

  it("shows that a row is held, over the tint it has under the pointer", () => {
    const pointer = "@media (hover: hover) and (pointer: fine)";
    for (const [from, row] of [
      [rules.sites, ".choose-row"],
      [rules.guest, "button.guest-row"],
    ] as const) {
      const at = (selector: string) =>
        from.findIndex((rule) => rule.selectors.includes(selector));
      assert.ok(Object.keys(set(from, `${row}:hover`, pointer)).length > 0);
      assert.equal(set(from, `${row}:active`).background, "var(--bg-tray)");
      assert.ok(at(`${row}:active`) > at(`${row}:hover`));
    }
  });
});

describe("choosing a site", () => {
  const site = (id: string, code: string, name: string) => ({ id, code, name });
  const session = {
    sites: [
      site("s1", "D02", "Dallas Plant 02"),
      site("s2", "HOU-NORTH", "Houston North Distribution Center"),
    ],
    rolesAt: { D02: ["planner"], "HOU-NORTH": ["requester"] },
    currentSiteCode: "D02",
  } as unknown as Session;
  const html = renderToStaticMarkup(
    createElement(ChooseSiteSheet, {
      session,
      organisation: "Alder Foods",
      email: "priya.nair@example.test",
      lastSite: "s2",
      message: null,
      onOpen: () => {},
      onSignOut: () => {},
    }),
  );

  it("shows code, name and role in a row, with Last opened beside the role", () => {
    const rows = html.match(/<li>[\s\S]*?<\/li>/g) ?? [];
    assert.equal(rows.length, 2);
    assert.match(
      rows[0] ?? "",
      /class="choose-code" aria-hidden="true">D02<\/span>[\s\S]*class="choose-name">Dallas Plant 02<\/span>[\s\S]*class="choose-role">/,
    );
    assert.ok(!rows[0]?.includes(sitesCopy.lastOpened));
    assert.ok(words(rows[1] ?? "").includes(` · ${sitesCopy.lastOpened}`));
  });

  it("puts the rows in one group, the codes in a column as wide as the longest", () => {
    const list = set(rules.sites, ".choose-list");
    assert.equal(list.border, "1px solid var(--border-hairline)");
    assert.match(list["grid-template-columns"] ?? "", /^fit-content\(/);
    const row = set(rules.sites, ".choose-row");
    assert.equal(row["grid-template-columns"], "subgrid");
    assert.equal(row["min-height"], "56px");
    assert.equal(set(rules.sites, ".is-choose > .record-search").width, "100%");
    assert.equal(
      set(rules.sites, ".choose-list > li + li")["border-top"],
      "1px solid var(--border-hairline)",
    );
  });
});

describe("a contractor's pages", () => {
  const work = (
    id: string,
    status: GuestWorkRow["status"],
    title: string,
  ): GuestWorkRow => ({
    id,
    code: `WO-${id}`,
    title,
    status,
    priority: 3,
    scheduled_day: null,
    place: "Case Packer CP-04",
  });
  const shell = (
    answer: () => Promise<unknown>,
    works: Record<string, unknown> = {},
  ): { at: () => unknown; go: (page: string) => void } => {
    const drawn = mount(GuestShell as Drawn["type"], {
      session: {
        guest: { ends_on: "2027-01-15" },
        person: { id: "g1", name: "Noor Haddad", email: "noor@example.test" },
        sites: [
          { id: "s1", code: "D02", name: "Dallas Plant 02", currency: "USD" },
        ],
        rolesAt: {},
        currentSiteCode: "D02",
      },
      personId: "g1",
      guests: { work: answer },
      works,
      onSignOut: () => {},
    });
    return {
      at: () => drawn.tree(),
      go: (page) => one(drawn.tree(), "GuestDock").props.onPage(page),
    };
  };
  /** Draws a part of the page on its own, as the page asked for it. */
  const part = (tree: unknown, name: string) => {
    const { type, props } = one(tree, name);
    return mount(type, props);
  };
  const html = (tree: unknown) =>
    renderToStaticMarkup(createElement(Fragment, null, tree));
  const settle = () => new Promise((done) => setTimeout(done, 0));

  it("stands on the ground", () => {
    const { props } = one(shell(async () => ({ ok: false })).at(), "main");
    assert.match(props.className, /\bshell-sheet is-washed\b/);
  });

  it("puts guest access first, then a panel of rows under each heading", async () => {
    const today = part(
      shell(async () => ({
        ok: true,
        value: {
          work_orders: [
            work("1", "scheduled", "Realign conveyor drive"),
            work("2", "in_progress", "Replace bearing"),
          ],
        },
      })).at(),
      "Today",
    );
    const waiting = html(today.tree());
    assert.match(
      waiting,
      /class="guest-panel is-plain"[\s\S]*class="guest-list" aria-busy="true"/,
    );
    assert.equal(waiting.match(/class="hum-skeleton"/g)?.length, 6);
    await settle();
    const ready = html(today.tree());
    const order = [
      guestCopy.accessTitle,
      guestCopy.working,
      "Replace bearing",
      "WO-2",
      "Case Packer CP-04",
      guestCopy.upNext,
      "Realign conveyor drive",
    ].map((word) => ready.indexOf(`>${word}<`));
    assert.ok(!order.includes(-1), String(order));
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.equal(ready.match(/class="guest-list"/g)?.length, 2);
  });

  it("shows a work order's estimated cost, with no way to change it (#1469)", async () => {
    for (const [estimated_cost, text] of [
      [null, "None"],
      [0, "$0"],
      [4850, "$4,850"],
    ] as const) {
      const page = shell(async () => ({ ok: false }), {
        detail: async () => ({
          ok: true,
          value: {
            work_order: {
              ...work("1", "closed", "Realign conveyor drive"),
              description: null,
              estimated_cost,
            },
            closeout: null,
            late_closeout: [],
            time: [],
            media: [],
            holds: [],
          },
        }),
      });
      one(page.at(), "Today").props.onOpen("1");
      const { type, props } = one(page.at(), "Work");
      const opened = mount(type, {
        ...props,
        guests: { closeOutSetting: async () => ({ ok: false }) },
      });
      opened.tree();
      await settle();
      const tree = opened.tree();
      assert.equal(words(html(one(tree, "dl"))), `|Estimated cost|${text}|`);
      assert.ok(
        !elements(tree).some(({ props }) => props.children === "Edit estimate"),
      );
    }
  });

  it("says a list that is empty or didn't load in a panel of its own", async () => {
    const none = part(
      shell(async () => ({ ok: true, value: { work_orders: [] } })).at(),
      "Today",
    );
    none.tree();
    await settle();
    assert.match(
      html(none.tree()),
      /<p class="guest-panel is-plain guest-note">/,
    );
    const failed = part(
      shell(async () => ({ ok: false, error: { kind: "network" } })).at(),
      "Today",
    );
    failed.tree();
    await settle();
    assert.match(
      one(part(failed.tree(), "Retry").tree(), "LoadFailed").props.className,
      /\bguest-panel\b/,
    );
  });

  it("keeps the account in one panel, with the way to sign out", () => {
    const page = shell(async () => ({ ok: false }));
    page.go("account");
    const account = part(page.at(), "Account");
    const panels = elements(account.tree()).filter(
      ({ props }) => props.className === "guest-panel is-plain",
    );
    assert.equal(panels.length, 1);
    const shown = words(html(panels[0]));
    for (const word of ["Noor Haddad", guestCopy.badge, guestCopy.boundary])
      assert.ok(shown.includes(word), word);
    assert.equal(
      button(panels[0], guestCopy.signOut).props.className,
      "hum-btn hum-btn--secondary",
    );
  });

  it("gives each part of a work order a white panel with a 48px header", () => {
    for (const panel of [
      ".guest-panel",
      ".guest-list",
      ".guest-main > .co-section",
    ]) {
      const own = set(rules.guest, panel);
      assert.equal(own.background, "var(--bg-sheet)", panel);
      assert.equal(own.border, "1px solid var(--border-hairline)", panel);
      assert.equal(own["border-radius"], "var(--radius-sheet)", panel);
    }
    for (const head of [
      ".guest-panel > .wo-media > h2",
      ".guest-main > .co-section > .co-head",
    ]) {
      const own = set(rules.guest, head);
      assert.equal(own["min-height"], "var(--nq-panel-head)", head);
      assert.equal(
        own.margin,
        "0 calc(-1 * var(--nq-pad)) var(--space-unit)",
        head,
      );
      assert.equal(own["border-bottom"], "1px solid var(--border-hairline)");
    }
    assert.equal(
      set(rules.guest, ".guest-main > .co-section > .state-offline")[
        "margin-top"
      ],
      "var(--nq-pad)",
    );
    const thread = css("comments/Thread.tsx");
    assert.match(
      thread.slice(thread.indexOf("function GuestCommentActivity(")),
      /<section className="guest-panel">\s*<h2 className="guest-group-title">/,
    );
  });

  it("has buttons and links of 44px on a phone", () => {
    for (const name of [".hum-btn", ".guest-link"])
      assert.equal(
        set(rules.guest, `.guest-main ${name}`, NARROW)["min-height"],
        "44px",
        name,
      );
  });
});
