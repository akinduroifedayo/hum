import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import type {
  AgentDetail,
  AgentWithKey,
  PeopleAndAgentsView,
  PersonDetail,
  PersonWithLink,
  Session,
  Site,
  SiteDetails,
} from "@hum/session";
import {
  cloneElement,
  createElement,
  Fragment,
  isValidElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// #1361: the people half of Settings in the new look. What each person sees
// and may do, and what each form sends, is written down here from the screens
// as they were before: the new look changes none of it. All names invented.

const { AddAgent } = await import("../src/people/AddAgent.tsx");
const { AddPerson, PersonAdded } = await import("../src/people/AddPerson.tsx");
const { AgentPage } = await import("../src/people/AgentPage.tsx");
const { PeoplePage } = await import("../src/people/PeoplePage.tsx");
const { PersonPage } = await import("../src/people/PersonPage.tsx");
const { LimitField, SiteBacklogLimits } = await import(
  "../src/sites/SiteBacklogLimits.tsx"
);
const { SiteForm } = await import("../src/sites/SiteForm.tsx");
const { SitesPage } = await import("../src/sites/SitesPage.tsx");
const { SiteTolerance } = await import("../src/pms/SiteTolerance.tsx");

const HERE: Site = {
  id: "site-1",
  code: "QX1",
  name: "Quarry Yard",
  time_zone: "America/Chicago",
  currency: "USD",
};
const THERE: Site = { ...HERE, id: "site-2", code: "QX2", name: "River Depot" };
const FAR: Site = { ...HERE, id: "site-3", code: "QX3", name: "Hill Works" };
const later = new Date(Date.now() + 15 * 60_000).toISOString();

/** What the screens showed and sent before the new look. */
const RECORD = JSON.parse(
  readFileSync(new URL("./people-screens-1361.json", import.meta.url), "utf8"),
);
const got: Props = {};
function held(name: string, now: unknown) {
  const seen = JSON.parse(
    JSON.stringify(now).replace(/\b\d\d?:\d\d\b/g, "HH:MM"),
  );
  assert.ok(!(name in got), `${name} is held twice`);
  got[name] = seen;
  assert.deepEqual(seen, RECORD[name]);
}

type Any = Props;
const win = { location: { origin: "https://hum.example" } };
function tree(page: Mounted): unknown {
  Object.assign(globalThis, { window: win });
  try {
    return page.tree();
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
}
/** The record's activity has its own tests and needs a browser. */
const plain = (node: unknown): unknown =>
  Array.isArray(node)
    ? node.map(plain)
    : !isValidElement<Any>(node)
      ? node
      : /^(Agent)?Activity(Panel)?$/.test(nameOf(node as Drawn))
        ? null
        : cloneElement(
            node,
            {},
            ...([node.props.children].flat().map(plain) as ReactNode[]),
          );
/** One screen, drawn whole: its own hooks run, and every part inside it is drawn. */
const draw = (page: Mounted) =>
  renderToStaticMarkup(plain(tree(page)) as never);
const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
const words = (html: string) =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
/**
 * What the screen says, without a list's own words: they are held as what the
 * form offers. Codes and initials hidden from a screen reader are looks.
 */
const says = (html: string) =>
  words(
    html
      .replace(/<select\b[\s\S]*?<\/select>/g, "")
      .replace(/<button\b[^>]*role="combobox"[\s\S]*?<\/button>/g, "")
      .replace(/<(\w+)\b[^>]*aria-hidden="true"[^>]*>[^<]*<\/\1>/g, ""),
  );
const attr = (attrs: string, name: string) =>
  new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];

/**
 * Every button on the screen in reading order. The button that only opens a
 * field's own list, a filter's choices or a date's calendar isn't one.
 */
function buttons(html: string): string[] {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    .filter(
      ([, attrs = ""]) =>
        !/role="(combobox|switch|radio)"|aria-haspopup="listbox"/.test(attrs) &&
        !/class="audit-chip"|aria-label="Calendar"/.test(attrs) &&
        !attrs.includes("index-trigger"),
    )
    .map(([, attrs = "", inside = ""]) => {
      const name = attr(attrs, "aria-label") ?? words(inside);
      const off = /(?:^|\s)disabled=""/.test(attrs) ? " (off)" : "";
      const busy = attr(attrs, "aria-busy") === "true" ? " (busy)" : "";
      return `${words(name)}${off}${busy}`;
    });
}
const heads = (html: string) =>
  [...html.matchAll(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/g)].map(([, inside]) =>
    words(inside ?? ""),
  );
/** The sentences on the screen: who may change this, and why not now. */
const notes = (html: string) =>
  [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(([, inside = ""]) =>
    words(inside),
  );
/** Parts drawn by the screen itself, opened to press what is inside. */
const OPEN = new Set([
  "RolesSection",
  "RoleEditor",
  "AgentRoles",
  "RolePicker",
  "SitePicker",
  "AccessRow",
  "LinkCard",
  "LockCard",
  "TakenCard",
  "EndConfirm",
  "RevokeConfirm",
  "KeyOnce",
  "AgentReadOnly",
  "AgentGrants",
  "ChangeButton",
]);
const deep = (drawn: unknown): Drawn[] =>
  elements(drawn).flatMap((e) =>
    typeof e.type === "function" && OPEN.has(nameOf(e))
      ? [e, ...deep(mount(e.type, e.props).tree())]
      : [e],
  );
const named = (page: Mounted, name: string) =>
  deep(tree(page)).filter((element) => nameOf(element) === name);
const press = (page: Mounted, name: string) => {
  const copy = named(page, "CopyButton").find((e) => e.props.label === name);
  if (copy) return void copy.props.onCopy();
  const found = deep(tree(page)).find(
    (e) =>
      e.type === "button" &&
      (e.props["aria-label"] === name ||
        [e.props.children].flat(9).includes(name)),
  );
  assert.ok(found, `no ${name} button`);
  found.props.onClick();
};
/** Types into, or picks in, the field with this label. */
const fill = (page: Mounted, label: string, value: string) => {
  const field = named(page, "Field").find((e) => e.props.label === label);
  assert.ok(field, `no ${label} field`);
  const input = elements(field.props.children({ id: "x" })).find(
    (e) => e.props.onChange,
  );
  assert.ok(input);
  input.props.onChange(
    nameOf(input) === "TimeZoneInput" ? value : { target: { value } },
  );
};
/** The choices a field offers in its list, by its label. */
const offered = (page: Mounted, label: string): string[] => {
  const field = named(page, "Field").find((e) => e.props.label === label);
  assert.ok(field, `no ${label} field`);
  return elements(field.props.children({ id: "x" }))
    .filter((e) => e.type === "option")
    .map((e) => words([e.props.children].flat().join("")));
};
const pickKind = (page: Mounted, kind: string) =>
  named(page, "RadioGroup")[0]?.props.onChange(kind);
const pickSite = (page: Mounted, at: Site, i = 0) =>
  named(page, "SitePicker")[i]?.props.onPick(at.id);
const pickRole = (page: Mounted, role: string, i = 0) =>
  named(page, "RolePicker")[i]?.props.onPick(role);
const pickDate = (page: Mounted, value: string) =>
  deep(tree(page))
    .find((e) => e.props.type === "date" || nameOf(e) === "DateField")
    ?.props.onChange({ target: { value } });
const submit = (page: Mounted) =>
  deep(tree(page))
    .find((e) => e.props.onSubmit)
    ?.props.onSubmit({ preventDefault() {} });
/** Names only: which of them wait while a form is sending is the new look's. */
const names = (html: string) =>
  buttons(html).map((b) => b.replace(" (off)", ""));
/**
 * Every field, list, tick, choice and button that still answers. The button
 * that was pressed keeps the focus and says it is busy; pressed again, it
 * sends nothing, as the forms' own tests hold.
 */
const free = (html: string): string[] =>
  [...html.matchAll(/<(input|select|textarea|button)\b([^>]*)>/g)]
    .filter(
      ([, , attrs = ""]) =>
        !/(?:^|\s)(disabled|readonly|aria-(disabled|busy)="true"|type="hidden")/i.test(
          attrs.replace(/="(?!true"|hidden")[^"]*"/g, ""),
        ),
    )
    .map(([, tag, attrs = ""]) => `${tag} ${attrs.trim()}`);
const ok = (value: unknown) => Promise.resolve({ ok: true, value });
const no = (error: string, more: Any = {}) =>
  Promise.resolve({ ok: false, error: { error, ...more } });
const noop = () => {};
const never = () => new Promise<never>(() => {});

afterEach(unmountAll);

const site = (at: Site, over: Any = {}) => ({
  id: at.id,
  code: at.code,
  name: at.name,
  roles: ["Technician"],
  may_edit: true,
  ...over,
});
const ref = ({ id, code, name }: Site) => ({ id, code, name });
/** As an Admin for the whole company sees them. */
const person = (over: Any = {}): PersonDetail =>
  ({
    id: "person-1",
    name: "Imani Okello",
    email: "imani@example.com",
    initials: "IO",
    company_role: null,
    access: "active",
    link: null,
    locked_until: null,
    you: false,
    may_act: true,
    may_end: true,
    may_edit_company_role: true,
    ended: null,
    sites: [site(HERE)],
    addable_sites: [ref(THERE), ref(FAR)],
    sign_in_sites: [],
    ...over,
  }) as unknown as PersonDetail;
/** As someone who can only read them sees the same person. */
const readOnly = {
  may_act: false,
  may_end: false,
  may_edit_company_role: false,
  addable_sites: [],
};
const reader = (over: Any = {}) =>
  person({ sites: [site(HERE, { may_edit: false })], ...readOnly, ...over });
const live = { expired: false, expires_at: "2025-01-04T12:00:00Z" };
const states: Record<string, Any> = {
  active: {},
  invited: { access: "invited", link: live },
  "invited, link expired": {
    access: "invited",
    link: { ...live, expired: true },
  },
  ended: {
    access: "ended",
    ended: { at: "2025-12-01T12:00:00Z", by_name: "Tomasz Lind" },
  },
  locked: { locked_until: later },
  guest: {
    login: "guest",
    sites: [],
    guest: { site: ref(HERE), ends_on: "2025-02-01", ended_reason: null },
  },
  "guest, ended": {
    login: "guest",
    sites: [],
    access: "ended",
    ended: { at: "2025-12-01T12:00:00Z", by_name: null },
    guest: { site: ref(HERE), ends_on: "2025-12-01", ended_reason: "date" },
  },
};

function personPage(
  shown: PersonDetail,
  over: Any = {},
  calls: unknown[] = [],
) {
  const answer =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return never();
    };
  const props = {
    id: shown.id,
    issued: null,
    site: HERE,
    online: true,
    compact: false,
    notify: noop,
    onFailure: noop,
    onChanged: noop,
    onRolesChanged: noop,
    ...over,
    api: {
      detail: () => Promise.resolve({ ok: true, value: shown }),
      mailOn: () => Promise.resolve(false),
      issueLink: answer("issueLink"),
      endAccess: answer("endAccess"),
      unlock: answer("unlock"),
      restore: answer("restore"),
      changeRoles: answer("changeRoles"),
      ...over.api,
    },
  };
  const page = mount(PersonPage as Drawn["type"], props);
  return { ...page, again: (now: Any) => page.update({ ...props, ...now }) };
}
const ready = async (page: Mounted) => {
  tree(page);
  await settle();
  return draw(page);
};

describe("a person's page: who sees and may do what (#1361)", () => {
  for (const [state, over] of Object.entries(states))
    it(state, async () => {
      const admin = await ready(personPage(person(over)));
      const read = await ready(personPage(reader(over)));
      const offline = await ready(personPage(person(over), { online: false }));
      held(`person, ${state}`, {
        admin: buttons(admin),
        read: buttons(read),
        offline: buttons(offline),
        heads: heads(admin),
        readHeads: heads(read),
        offlineHeads: heads(offline),
      });
    });

  // Each right on its own: every other test takes them away together.
  for (const right of ["may_end", "may_edit_company_role"])
    it(`without ${right}`, async () => {
      const over = { company_role: "Viewer", [right]: false };
      const html = await ready(personPage(person(over)));
      held(`person, without ${right}`, {
        buttons: buttons(html),
        heads: heads(html),
      });
    });

  it("an Admin at one of their sites", async () => {
    const shown = person({
      sites: [site(HERE), site(FAR, { may_edit: false })],
      ...readOnly,
      addable_sites: [ref(THERE)],
    });
    const html = await ready(personPage(shown));
    held("person, one site's Admin", {
      buttons: buttons(html),
      heads: heads(html),
    });
  });
});

describe("changing roles on a person's page (#1361)", () => {
  /** The editor's own buttons: everything the open editor adds. */
  const editor = (page: Mounted) => buttons(draw(page));
  const open = async (shown = person(), over: Any = {}) => {
    const calls: unknown[] = [];
    const page = personPage(shown, over, calls);
    await ready(page);
    return { page, calls };
  };

  it("at a site", async () => {
    const { page, calls } = await open();
    press(page, "Change roles at Quarry Yard");
    const seen: Any = { opened: editor(page) };
    pickRole(page, "Technician");
    seen["no role left"] = editor(page);
    pickRole(page, "Planner");
    seen.changed = editor(page);
    press(page, "Save roles");
    seen["while saving"] = names(draw(page));
    held("roles at a site", { ...seen, calls });
  });

  it("taking every role at a site away", async () => {
    const { page, calls } = await open(
      person({ sites: [site(HERE), site(FAR)] }),
    );
    press(page, "Change roles at Quarry Yard");
    press(page, "Remove site roles");
    held("site roles removed", calls);
  });

  it("at one more site", async () => {
    const { page, calls } = await open();
    press(page, "Give a role at another site");
    const seen: Any = {
      opened: editor(page),
      sites: named(page, "SitePicker").map((e) =>
        e.props.sites.map((s: Site) => s.code),
      ),
    };
    pickSite(page, FAR);
    pickRole(page, "Storekeeper");
    seen.changed = editor(page);
    press(page, "Save roles");
    held("roles at one more site", { ...seen, calls });
  });

  it("for the whole company", async () => {
    const { page, calls } = await open(person({ company_role: "Manager" }));
    press(page, "Change company-level role");
    const seen: Any = {
      opened: editor(page),
      roles: named(page, "RolePicker").map((e) => e.props.roles),
    };
    pickRole(page, "Admin");
    seen.changed = editor(page);
    press(page, "Save roles");
    held("company-level role", { ...seen, calls });
  });

  it("locks while it saves, and says why Save is off beside it", async () => {
    const reason = (page: Mounted) =>
      /<p class="role-editor-reason" role="status">([^<]*)<\/p>/.exec(
        draw(page),
      )?.[1];
    const { page } = await open();
    press(page, "Change roles at Quarry Yard");
    assert.equal(reason(page), "");
    pickRole(page, "Technician");
    assert.equal(reason(page), "Pick at least one role.");
    pickRole(page, "Planner");
    assert.equal(reason(page), "");
    const ticks = (html: string) =>
      free(html).filter((e) => e.includes('type="checkbox"')).length;
    assert.ok(ticks(draw(page)) > 4);
    press(page, "Save roles");
    assert.equal(ticks(draw(page)), 0);
    assert.equal(reason(page), "");

    const company = (await open(person({ company_role: "Manager" }))).page;
    press(company, "Change company-level role");
    assert.equal(reason(company), "Nothing to save yet.");
    pickRole(company, "Admin");
    assert.equal(reason(company), "");
  });

  it("keeps the edit when the save fails, and says no without a connection", async () => {
    const failures: unknown[] = [];
    const { page } = await open(person(), {
      onFailure: (...args: unknown[]) => failures.push(args),
      api: { changeRoles: () => no("no_connection") },
    });
    press(page, "Change roles at Quarry Yard");
    pickRole(page, "Planner");
    press(page, "Save roles");
    await settle();
    const picked = named(page, "RolePicker").map((e) => e.props.picked);
    const seen = editor(page);
    page.again({ online: false });
    held("a role save that failed", {
      failures,
      picked,
      buttons: seen,
      offline: editor(page),
    });
  });
});

describe("what a person's page sends (#1361)", () => {
  const sent = async (shown: PersonDetail, ...presses: string[]) => {
    const calls: unknown[] = [];
    const page = personPage(shown, {}, calls);
    await ready(page);
    const seen: string[][] = [];
    for (const name of presses) {
      press(page, name);
      seen.push(names(draw(page)));
    }
    return { calls, seen };
  };
  for (const [name, over, ...presses] of [
    ["unlock", states.locked, "Unlock now"],
    ["invite link", states.invited, "Copy new invite link"],
    ["reset link", {}, "Copy password reset link"],
    ["restore", states.ended, "Restore access"],
  ] as [string, Any, string][])
    it(name, async () =>
      held(`sends, ${name}`, await sent(person(over), ...presses)),
    );

  it("ends access after asking", async () => {
    const calls: unknown[] = [];
    const page = personPage(person(), {}, calls);
    await ready(page);
    press(page, "End access");
    const asked = heads(draw(page));
    const before = [...calls];
    submit(page);
    held("sends, end access", {
      asked,
      before,
      calls,
      buttons: names(draw(page)),
    });
  });

  it("restores a guest up to a day", async () => {
    const calls: unknown[] = [];
    const page = personPage(person(states["guest, ended"]), {}, calls);
    await ready(page);
    pickDate(page, "2020-01-01");
    const past = buttons(draw(page));
    pickDate(page, "2090-01-01");
    const future = buttons(draw(page));
    press(page, "Restore access");
    held("sends, restore a guest", { past, future, calls });
  });
});

/** A form's node that keeps what was brought into view. */
const watched = () => {
  const seen: string[] = [];
  const node = {
    querySelector: (selector: string) => ({
      focus: noop,
      scrollIntoView: () => seen.push(selector),
    }),
  };
  return {
    seen,
    nodeOf: (element: Drawn) => (element.type === "form" ? node : null),
  };
};

describe("adding a person (#1361)", () => {
  const taken = (access: string) => ({
    person: {
      id: "person-9",
      name: "Imani Okello",
      access,
      ended_at: access === "ended" ? "2025-12-01T12:00:00Z" : null,
      company_role: null,
      sites: [site(HERE)],
    },
  });
  function adding(
    over: Any = {},
    add: () => unknown = never,
    nodeOf?: (element: Drawn) => unknown,
  ) {
    const calls: unknown[] = [];
    const props = {
      site: HERE,
      sites: [HERE, THERE, FAR],
      organisation: "Quarry Works",
      mayGiveCompanyRole: true,
      signInSites: [HERE.id],
      online: true,
      onDone: (outcome: unknown) => calls.push(["done", outcome]),
      onOpen: (id: string) => calls.push(["open", id]),
      onCancel: () => calls.push(["cancel"]),
      ...over,
      api: {
        mailOn: () => Promise.resolve(false),
        add: (...args: unknown[]) => {
          calls.push(["add", ...args]);
          return add();
        },
        restore: (...args: unknown[]) => {
          calls.push(["restore", ...args]);
          return never();
        },
      },
    };
    const page = mount(AddPerson as Drawn["type"], props, nodeOf);
    return { page, calls };
  }
  const typed = (page: Mounted) => {
    fill(page, "Full name", " Imani Okello ");
    fill(page, "Email", " imani@example.com ");
    pickRole(page, "Technician");
  };
  const offered = (page: Mounted) => ({
    sites: named(page, "SitePicker").map((e) => [
      e.props.value,
      e.props.sites.map((s: Site) => s.id),
    ]),
    roles: named(page, "RolePicker").map((e) => ({
      pick: e.props.pick,
      roles: e.props.roles,
      picked: e.props.picked,
      removable: !!e.props.onRemove,
    })),
  });

  it("offers what the person adding may give", () => {
    const all = adding().page;
    const few = adding({ mayGiveCompanyRole: false, sites: [HERE] }).page;
    held("add person, opened", {
      buttons: buttons(draw(all)),
      ...offered(all),
      "one site, no company-level role": {
        buttons: buttons(draw(few)),
        ...offered(few),
      },
    });
  });

  it("sends name, email and roles at each site once", () => {
    const { page, calls } = adding();
    typed(page);
    press(page, "Give a role at another site");
    pickSite(page, FAR, 1);
    pickRole(page, "Planner", 1);
    press(page, "Give a company-level role");
    pickRole(page, "Viewer", 2);
    const before = { buttons: buttons(draw(page)), ...offered(page) };
    submit(page);
    submit(page);
    held("add person, sent", { before, calls, during: names(draw(page)) });
  });

  it("brings the note into view when it was not added", async () => {
    for (const code of ["no_connection", "server_error"]) {
      const { seen, nodeOf } = watched();
      const { page } = adding({}, () => no(code), nodeOf);
      typed(page);
      submit(page);
      draw(page);
      assert.deepEqual(seen, []);
      await settle();
      draw(page);
      assert.deepEqual(seen, [".auth-note"], code);
    }
  });

  it("locks every field, list, tick and button while it sends", () => {
    const { page } = adding();
    assert.ok(free(draw(page)).some((e) => e.includes('type="checkbox"')));
    typed(page);
    press(page, "Give a role at another site");
    pickSite(page, FAR, 1);
    pickRole(page, "Planner", 1);
    press(page, "Give a company-level role");
    pickRole(page, "Viewer", 2);
    submit(page);
    assert.deepEqual(free(draw(page)), []);
  });

  it("asks for what is missing before it sends", () => {
    const { page, calls } = adding();
    submit(page);
    held("add person, nothing typed", { calls, says: says(draw(page)) });
  });

  for (const [name, add] of [
    ["no connection", () => no("no_connection")],
    ["server error", () => no("server_error")],
    ["taken, active", () => no("email_taken", taken("active"))],
    ["taken, ended", () => no("email_taken", taken("ended"))],
    ["taken, not theirs", () => no("email_taken")],
    ["not allowed", () => no("not_allowed")],
  ] as const)
    it(name, async () => {
      const { page, calls } = adding({}, add);
      typed(page);
      submit(page);
      await settle();
      const html = draw(page);
      const seen = {
        buttons: buttons(html),
        ...offered(page),
        says: says(html),
      };
      if (name === "taken, ended") submit(page);
      if (name === "taken, active") press(page, "Open Imani’s page");
      held(`add person, ${name}`, { ...seen, calls: calls.slice(1) });
    });
});

describe("the link shown once (#1361)", () => {
  const answer = (over: Any = {}) =>
    ({
      person: person(states.invited),
      link: {
        kind: "invite",
        token: "invented-token",
        expires_at: "2025-01-04T12:00:00Z",
      },
      emailing: null,
      ...over,
    }) as unknown as PersonWithLink;
  for (const [name, over] of [
    ["copied by hand", {}],
    ["emailed", { emailing: { to: "imani@example.com" } }],
  ] as const)
    it(name, () => {
      const pressed: string[] = [];
      const page = mount(PersonAdded as Drawn["type"], {
        answer: answer(over),
        onAddAnother: () => pressed.push("another"),
        onOpen: () => pressed.push("open"),
      });
      const html = draw(page);
      held(`link once, ${name}`, {
        buttons: buttons(html),
        says: says(html),
        shown: html.includes("https://hum.example/"),
      });
    });

  it("not for someone who may not make one", async () => {
    const shown = reader(states.invited);
    const page = personPage(shown, { issued: answer({ person: shown }) });
    assert.doesNotMatch(await ready(page), /https:\/\/hum\.example\//);
  });

  it("on the person's own page after restoring", async () => {
    const html = await ready(
      personPage(person(states.invited), { issued: answer() }),
    );
    held("link once, own page", { buttons: buttons(html), heads: heads(html) });
  });
});

const agent = (over: Any = {}): AgentDetail =>
  ({
    id: "agent-1",
    name: "Shift Helper",
    acts_for: null,
    added_by: "Tomasz Lind",
    added_at: "2025-12-01T12:00:00Z",
    company_role: null,
    sites: [site(HERE, { roles: ["Planner"] })],
    keys: [
      {
        id: "key-1",
        last_four: "a1b2",
        issued_at: "2025-12-01T12:00:00Z",
        issued_by_name: "Tomasz Lind",
        last_used_at: null,
      },
    ],
    revoked: null,
    may_act: true,
    may_edit_company_role: true,
    addable_sites: [ref(THERE)],
    sign_in_sites: [],
    admins: {
      sites: [ref(HERE)],
      hidden_sites: 0,
      company: false,
      yours: [ref(HERE)],
    },
    read_only: null,
    grants: [
      {
        site_id: HERE.id,
        code: HERE.code,
        grants: [
          {
            action: "planWorkOrders",
            given_at: "2025-12-02T12:00:00Z",
            given_by_name: "Tomasz Lind",
            given_by_you: false,
          },
        ],
      },
    ],
    waiting_proposals: 0,
    ...over,
  }) as unknown as AgentDetail;
const agentStates: Record<string, Any> = {
  working: {},
  "read-only": {
    read_only: { at: "2025-12-03T12:00:00Z", by_name: "Tomasz Lind" },
  },
  revoked: {
    keys: [],
    revoked: { at: "2025-12-03T12:00:00Z", by_name: "Tomasz Lind" },
  },
  "keys off": {
    acts_for: {
      id: "person-1",
      name: "Imani Okello",
      access_ended_at: "2025-12-03T12:00:00Z",
    },
  },
};
const agentReader = {
  may_act: false,
  may_edit_company_role: false,
  addable_sites: [],
  sites: [site(HERE, { roles: ["Planner"], may_edit: false })],
  grants: [],
  admins: {
    sites: [ref(HERE)],
    hidden_sites: 1,
    company: false,
    yours: [],
  },
};

function agentPage(shown: AgentDetail, over: Any = {}, calls: unknown[] = []) {
  const answer =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return never();
    };
  return mount(AgentPage as Drawn["type"], {
    id: shown.id,
    issued: null,
    site: HERE,
    online: true,
    compact: false,
    notify: noop,
    onFailure: noop,
    onTaken: noop,
    onShown: noop,
    onChanged: noop,
    onGone: noop,
    ...over,
    api: {
      detail: () => ok(shown),
      changeRoles: answer("changeRoles"),
      issueKey: answer("issueKey"),
      revokeKey: answer("revokeKey"),
      setGrant: answer("setGrant"),
      setReadOnly: answer("setReadOnly"),
    },
  });
}
/** Every switch, in reading order, with whether it is on and can be pressed. */
const switches = (html: string) =>
  [...html.matchAll(/<input\b([^>]*role="switch"[^>]*)>/g)].map(
    ([, attrs = ""]) =>
      `${attr(attrs, "aria-label")}: ${/(?:^|\s)checked=""/.test(attrs) ? "on" : "off"}${/(?:^|\s)disabled=""/.test(attrs) ? ", locked" : ""}`,
  );

describe("an agent's page: who sees and may do what (#1361)", () => {
  for (const [state, over] of Object.entries(agentStates))
    it(state, async () => {
      const see = async (page: Mounted) => {
        const html = await ready(page);
        return {
          buttons: buttons(html),
          switches: switches(html),
          heads: heads(html),
        };
      };
      held(`agent, ${state}`, {
        admin: await see(agentPage(agent(over))),
        read: await see(agentPage(agent({ ...agentReader, ...over }))),
        offline: await see(agentPage(agent(over), { online: false })),
      });
    });

  it("sends each action as it did", async () => {
    const calls: unknown[] = [];
    const fresh = async (over: Any = {}) => {
      const page = agentPage(agent(over), {}, calls);
      await ready(page);
      return page;
    };
    const roles = await fresh();
    press(roles, "Change roles at Quarry Yard");
    pickRole(roles, "Technician");
    press(roles, "Save roles");
    const key = await fresh(agentStates.revoked);
    press(key, "Issue new key");
    const revoke = await fresh();
    press(revoke, "Revoke key");
    const asked = heads(draw(revoke));
    submit(revoke);
    for (const [at, on] of [
      [0, true],
      [1, false],
    ] as const)
      named(await fresh(), "AiSwitch")[at]?.props.onChange(on);
    held("agent, sent", { asked, calls });
  });

  it("issues no key without a connection", async () => {
    const calls: unknown[] = [];
    const over = { online: false };
    const page = agentPage(agent(agentStates.revoked), over, calls);
    await ready(page);
    press(page, "Issue new key");
    assert.deepEqual(calls, []);
  });

  it("shows a new key once", async () => {
    const issued: AgentWithKey = {
      agent: agent(),
      key: {
        id: "key-1",
        key: "invented-key-a1b2",
        last_four: "a1b2",
        issued_at: "2025-12-01T12:00:00Z",
      },
    };
    const page = agentPage(agent(), { issued });
    const html = await ready(page);
    press(page, "Done");
    const after = draw(page);
    held("agent, key once", {
      buttons: buttons(html),
      heads: heads(html),
      shown: html.includes("invented-key-a1b2"),
      after: after.includes("invented-key-a1b2"),
    });
  });
});

const row = (over: Any = {}) => ({
  id: "person-1",
  name: "Imani Okello",
  email: "imani@example.com",
  initials: "IO",
  roles: ["Technician"],
  company_role: null,
  access: "active",
  link: null,
  locked_until: null,
  you: false,
  may_act: true,
  ended_at: null,
  ...over,
});
const you = row({
  id: "person-0",
  name: "Tomasz Lind",
  initials: "TL",
  you: true,
});
const agentRow = (over: Any = {}) => ({
  id: "agent-1",
  name: "Shift Helper",
  acts_for: null,
  company_role: null,
  roles: ["Planner"],
  key_endings: ["a1b2"],
  may_act: true,
  read_only: false,
  grant_count: 1,
  ...over,
});
const list = (over: Any = {}) =>
  ({
    people: [you, row()],
    not_invited: [],
    agents: [],
    may_give_company_role: true,
    sign_in_sites: [],
    ...over,
  }) as unknown as PeopleAndAgentsView;

describe("a page says who may, and why not now (#1361)", () => {
  for (const [state, over] of Object.entries(states))
    it(`a person, ${state}`, async () => {
      const see = async (shown: PersonDetail, now: Any = {}) =>
        notes(await ready(personPage(shown, now)));
      held(`person says, ${state}`, {
        admin: await see(person(over)),
        read: await see(reader(over)),
        offline: await see(person(over), { online: false }),
        readOffline: await see(reader(over), { online: false }),
      });
    });
  for (const [state, over] of Object.entries(agentStates))
    it(`an agent, ${state}`, async () => {
      const see = async (shown: AgentDetail, now: Any = {}) =>
        notes(await ready(agentPage(shown, now)));
      const read = agent({ ...agentReader, ...over });
      held(`agent says, ${state}`, {
        admin: await see(agent(over)),
        read: await see(read),
        offline: await see(agent(over), { online: false }),
        readOffline: await see(read, { online: false }),
      });
    });

  it("an agent without the company-level role", async () => {
    const html = await ready(
      agentPage(agent({ may_edit_company_role: false })),
    );
    held("agent, without may_edit_company_role", {
      buttons: buttons(html),
      says: says(html),
    });
  });
});

describe("adding an agent (#1361)", () => {
  function adding(
    add: () => unknown = never,
    nodeOf?: (element: Drawn) => unknown,
    over: Any = {},
  ) {
    const calls: unknown[] = [];
    const props = {
      site: HERE,
      sites: [HERE, THERE],
      people: [
        you,
        row(),
        row({ id: "person-2", name: "Guest Row", login: "guest" }),
        row({ id: "person-3", name: "Ended Row", access: "ended" }),
      ],
      mayGiveCompanyRole: true,
      signInSites: [],
      online: true,
      onDone: (outcome: unknown) => calls.push(["done", outcome]),
      onCancel: () => calls.push(["cancel"]),
      ...over,
      api: {
        add: (...args: unknown[]) => {
          calls.push(["add", ...args]);
          return add();
        },
      },
    };
    const page = mount(AddAgent as Drawn["type"], props, nodeOf);
    return { page, calls };
  }
  it("brings the offline note into view when it was not added", async () => {
    // A refusal by the server shows beside the button that was pressed.
    for (const [code, into] of [
      ["no_connection", [".auth-note"]],
      ["server_error", []],
    ] as const) {
      const { seen, nodeOf } = watched();
      const { page } = adding(() => no(code), nodeOf);
      pickKind(page, "agent");
      fill(page, "Name", "Shift Helper");
      pickRole(page, "Planner");
      submit(page);
      draw(page);
      assert.deepEqual(seen, []);
      await settle();
      draw(page);
      assert.deepEqual(seen, into, code);
    }
  });

  it("shows the mark it will carry once it has a kind and a name (#1464)", () => {
    const { page } = adding();
    const mark = () => named(page, "ProgramName").map((e) => e.props);
    fill(page, "Name", "Line Watch");
    assert.deepEqual(mark(), []);
    assert.ok(names(draw(page)).includes("Add and issue key"));
    pickKind(page, "integration");
    assert.deepEqual(mark(), [{ kind: "integration", name: "Line Watch" }]);
    assert.ok(names(draw(page)).includes("Add integration and issue key"));
  });

  it("says it wasn't added, by name, beside the button (#1464)", async () => {
    const { page } = adding(() => no("server_error"));
    pickKind(page, "integration");
    fill(page, "Name", "Line Watch");
    pickRole(page, "Planner");
    submit(page);
    await settle();
    assert.match(
      says(draw(page)),
      /Couldn’t add Line Watch\. Nothing was saved\. .*Add integration and issue key/,
    );
  });

  it("locks every field, list, tick and button while it sends", () => {
    const { page } = adding();
    pickKind(page, "agent");
    fill(page, "Name", "Shift Helper");
    pickRole(page, "Planner");
    assert.ok(free(draw(page)).some((e) => e.includes('type="checkbox"')));
    submit(page);
    assert.deepEqual(free(draw(page)), []);
  });

  it("offers a company-level role only to who may give one", () => {
    const { page } = adding(never, undefined, { mayGiveCompanyRole: false });
    held("add agent, no company-level role", buttons(draw(page)));
  });

  it("offers, sends once and keeps what was typed when it fails", async () => {
    const { page, calls } = adding(() => no("no_connection"));
    const opened = draw(page);
    const people = offered(page, "Acts for");
    submit(page);
    const missing = says(draw(page));
    pickKind(page, "integration");
    fill(page, "Name", " Shift Helper ");
    fill(page, "Acts for", "person-1");
    pickRole(page, "Planner");
    submit(page);
    submit(page);
    const during = names(draw(page));
    await settle();
    held("add agent", {
      opened: buttons(opened),
      people: ["Tomasz Lind", "Imani Okello", "Guest Row", "Ended Row"].filter(
        (name) => people.includes(name),
      ),
      missing,
      during,
      failed: buttons(draw(page)),
      says: says(draw(page)),
      calls,
    });
  });
});

const session = (over: Any = {}): Session => ({
  person: { name: "Tomasz Lind", initials: "TL" },
  sites: [HERE, THERE],
  rolesAt: { QX1: ["Admin"], QX2: ["Viewer"] },
  currentSiteCode: "QX1",
  companyRole: null,
  ...over,
});

describe("the People page (#1361)", () => {
  const people = (view: () => unknown, over: Any = {}) =>
    mount(PeoplePage as Drawn["type"], {
      session: session(),
      organisation: "Quarry Works",
      online: true,
      sites: [HERE],
      layout: "wide",
      notify: noop,
      onPeopleChanged: noop,
      ...over,
      api: { list: view, mailOn: () => Promise.resolve(false) },
    });
  const cases: Record<string, [() => unknown, Any?]> = {
    loading: [never],
    people: [() => ok(list())],
    "people, no connection": [() => ok(list()), { online: false }],
    "only you": [() => ok(list({ people: [you] }))],
    "only you, compact": [
      () => ok(list({ people: [you] })),
      { layout: "compact" },
    ],
    agents: [() => ok(list({ agents: [agentRow()] })), { kind: "agents" }],
    "agents and integrations": [
      () =>
        ok(
          list({
            agents: [
              agentRow({ kind: "agent" }),
              agentRow({
                id: "agent-2",
                name: "Line Watch",
                kind: "integration",
              }),
            ],
          }),
        ),
      { kind: "agents" },
    ],
    "no agents": [() => ok(list()), { kind: "agents" }],
    "failed, no connection": [() => no("no_connection")],
    "failed, server error": [() => no("server_error")],
    "not allowed": [() => no("not_allowed")],
  };
  for (const [name, [view, over]] of Object.entries(cases))
    it(name, async () => {
      const page = people(view, over);
      const html = await ready(page);
      held(`people page, ${name}`, {
        buttons: buttons(html),
        heads: heads(html),
        says: says(html),
      });
    });

  it("narrows the list with the app's own filter chips", async () => {
    const page = people(() =>
      ok(
        list({
          people: [
            you,
            row(),
            row({ id: "person-2", name: "Ended Row", access: "ended" }),
            row({
              id: "person-3",
              name: "Planning Row",
              roles: ["Planner"],
            }),
          ],
        }),
      ),
    );
    await ready(page);
    const tray = () => {
      const [drawn] = named(page, "PeopleTray");
      assert.ok(drawn);
      return elements(mount(drawn.type, drawn.props).tree());
    };
    const pick = (label: string, value: string) => {
      const filter = tray().find(
        (e) => nameOf(e) === "ListFilter" && e.props.label === label,
      );
      assert.ok(filter, `no ${label} filter`);
      filter.props.onChange(value);
    };
    const shown = () =>
      tray()
        .filter((e) => nameOf(e) === "PersonListRow")
        .map((e) => e.props.row.name);
    const chips = () =>
      [
        ...draw(page).matchAll(
          /<button\b[^>]*class="audit-chip"[^>]*>([\s\S]*?)<\/button>/g,
        ),
      ].map(([, inside = ""]) => words(inside));
    assert.deepEqual(chips(), ["Role: All", "Access: All"]);
    pick("Role:", "Planner");
    assert.deepEqual(shown(), ["Planning Row"]);
    assert.deepEqual(chips(), ["Role: Planner", "Access: All"]);
    pick("Role:", "all");
    pick("Access:", "ended");
    assert.deepEqual(shown(), ["Ended Row"]);
  });

  it("filters and clears by a press on the chip's own rows and button", async () => {
    const everyone = {
      people: [
        you,
        row({ id: "person-2", name: "Ended Row", access: "ended" }),
        row({ id: "person-3", name: "Planning Row", roles: ["Planner"] }),
        row({ id: "person-4", name: "Guest Row", roles: [], login: "guest" }),
      ],
      agents: [
        agentRow(),
        agentRow({ id: "agent-2", name: "Store Helper", roles: ["Viewer"] }),
      ],
    };
    const chosen = [
      ["people", "Role:", "Planner", "Planning Row"],
      ["people", "Role:", "Guests", "Guest Row"],
      ["people", "Access:", "Access ended", "Ended Row"],
      ["agents", "Role:", "Viewer", "Store Helper"],
    ] as const;
    for (const [kind, label, option, left] of chosen) {
      const page = people(() => ok(list(everyone)), { kind });
      await ready(page);
      const tray = () => {
        const [drawn] = named(page, "PeopleTray");
        assert.ok(drawn);
        return elements(mount(drawn.type, drawn.props).tree());
      };
      const shown = () =>
        tray()
          .filter((e) => /^(Person|Agent)ListRow$/.test(nameOf(e)))
          .map((e) => e.props.row.name);
      const menu = () => {
        const filter = tray().find(
          (e) => nameOf(e) === "ListFilter" && e.props.label === label,
        );
        assert.ok(filter, `no ${label} filter`);
        return one(mount(filter.type, filter.props).tree(), "ChipMenu");
      };
      const clear = () => {
        const { type, props } = menu();
        return elements(mount(type, props).tree()).find(
          (e) => e.props.className === "audit-chip-clear",
        );
      };
      const all = shown();
      assert.ok(all.length > 1);
      assert.equal(clear(), undefined, "nothing to clear yet");
      const pick = (name: string) => {
        const found = elements(menu()).find(
          (e) => nameOf(e) === "MenuOption" && e.props.label === name,
        );
        assert.ok(found, `no ${name} in ${label}`);
        const item = one(mount(found.type, found.props).tree(), "MenuItem");
        item.props.onAction();
      };
      pick(option);
      assert.deepEqual(shown(), [left], `${kind} ${label} ${option}`);
      clear()?.props.onClick();
      assert.deepEqual(shown(), all, `${label} cleared by its button`);
      pick(option);
      pick("All");
      assert.deepEqual(shown(), all, `${label} back to All`);
    }
  });

  it("lets only who may give a company-level role give one", async () => {
    for (const may of [true, false])
      for (const [kind, add, form] of [
        ["people", "Add person", "AddPerson"],
        ["agents", "Add agent or integration", "AddAgent"],
      ] as const) {
        const page = people(
          () => ok(list({ agents: [agentRow()], may_give_company_role: may })),
          { kind },
        );
        await ready(page);
        press(page, add);
        assert.equal(named(page, form)[0]?.props.mayGiveCompanyRole, may);
      }
  });

  it("keeps an agent's activity off the roles table", async () => {
    const page = people(() => ok(list({ agents: [agentRow()] })), {
      kind: "agents",
    });
    await ready(page);
    named(page, "AgentPage")[0]?.props.onShown(agentRow());
    assert.equal(named(page, "AgentActivity").length, 1);
    named(page, "PeopleTray")[0]?.props.onTab("roles");
    assert.equal(named(page, "AgentActivity").length, 0);
  });

  it("the roles table", async () => {
    const page = people(() => ok(list()));
    await ready(page);
    named(page, "PeopleTray")[0]?.props.onTab("roles");
    const html = draw(page);
    held("people page, roles", {
      buttons: buttons(html),
      heads: heads(html),
      says: says(html),
    });
  });
});

const details = (at: Site, over: Any = {}) =>
  ({
    ...at,
    people: 4,
    created_at: "2025-12-01T12:00:00Z",
    created_by: "Tomasz Lind",
    roles: ["Admin"],
    may_edit: true,
    ...over,
  }) as unknown as SiteDetails;
const choices = {
  timeZones: [
    { zone: "America/Chicago", label: "Chicago" },
    { zone: "America/Denver", label: "Denver" },
  ],
  currencies: [
    { code: "USD", label: "US dollar" },
    { code: "CAD", label: "Canadian dollar" },
  ],
};
const defaults = { timeZone: "America/Chicago", currency: "USD" };

describe("the Sites page (#1361)", () => {
  const sitesPage = (view: () => unknown, over: Any = {}) =>
    mount(SitesPage as Drawn["type"], {
      session: session(),
      organisation: "Quarry Works",
      online: true,
      choices: () => choices,
      locale: "en-US",
      defaults,
      layout: "wide",
      notify: noop,
      onSitesChanged: noop,
      onAssetTypes: noop,
      ...over,
      api: { list: view },
    });
  const two = [
    details(HERE),
    details(THERE, { may_edit: false, roles: ["Viewer"] }),
  ];
  const all = (over: Any = {}) => ok({ sites: two, may_create: true, ...over });
  const company = { session: session({ companyRole: "Admin" }) };
  const cases: Record<string, [() => unknown, Any?]> = {
    "loading, company-level Admin": [never, company],
    "loading, site Admin": [never],
    "may add": [() => all(), company],
    "may add, no connection": [() => all(), { ...company, online: false }],
    "may not add": [() => all({ may_create: false })],
    "may only read": [
      () =>
        all({
          sites: [
            details(HERE, { may_edit: false, roles: ["Viewer"] }),
            two[1],
          ],
          may_create: false,
        }),
      { session: session({ rolesAt: { QX1: ["Viewer"], QX2: ["Viewer"] } }) },
    ],
    "may not add, no connection": [
      () => all({ may_create: false }),
      { online: false },
    ],
    "one site": [() => all({ sites: [two[0]], may_create: false })],
    "failed, no connection": [() => no("no_connection"), company],
    "failed, server error": [() => no("server_error"), company],
  };
  for (const [name, [view, over]] of Object.entries(cases))
    it(name, async () => {
      const page = sitesPage(view, over);
      const html = await ready(page);
      const panel = named(page, "SitePanel")[0];
      const parts = panel
        ? elements(mount(panel.type, panel.props).tree()).map((e) => [
            nameOf(e),
            e.props.mayEdit ?? e.props.editable,
          ])
        : [];
      held(`sites page, ${name}`, {
        buttons: buttons(html),
        heads: heads(html),
        says: says(html),
        parts: parts.filter(([part]) => /^Site[A-Z]/.test(String(part))),
      });
    });
});

describe("a site's form (#1361)", () => {
  function form(mode: Any, over: Any = {}, answer: () => unknown = never) {
    const calls: unknown[] = [];
    const send =
      (name: string) =>
      (...args: unknown[]) => {
        calls.push([name, ...args]);
        return answer();
      };
    const page = mount(SiteForm as Drawn["type"], {
      mode,
      organisation: "Quarry Works",
      online: true,
      choices,
      defaults,
      onDone: (outcome: unknown) => calls.push(["done", outcome]),
      onCancel: noop,
      ...over,
      api: { create: send("create"), edit: send("edit") },
    });
    return { page, calls };
  }
  /** The dialog's own parts; the dialog itself needs a browser. */
  const inside = (page: Mounted) => {
    const { body, note, actions, onSubmit } = one(tree(page), "Modal").props;
    assert.ok(onSubmit);
    return renderToStaticMarkup(
      createElement(Fragment, {}, body, note, actions),
    );
  };

  it("sends a new site whole, once", () => {
    const { page, calls } = form({ kind: "new" });
    const opened = buttons(inside(page));
    fill(page, "Name", " Hill Works ");
    fill(page, "Short code", "qx3");
    fill(page, "Currency", "CAD");
    fill(page, "Time zone", "America/Denver");
    submit(page);
    submit(page);
    held("site form, new", { opened, calls, during: names(inside(page)) });
  });

  it("locks every field, list and button while it sends", () => {
    const { page } = form({ kind: "new" });
    fill(page, "Name", "Hill Works");
    fill(page, "Short code", "QX3");
    submit(page);
    assert.deepEqual(free(inside(page)), []);
  });

  it("sends only what changed", () => {
    const { page, calls } = form({ kind: "edit", site: details(HERE) });
    fill(page, "Name", "Quarry Yard North");
    submit(page);
    held("site form, edit", calls);
  });

  it("says why it can't save", async () => {
    const offline = form({ kind: "new" }, { online: false }).page;
    const { page } = form({ kind: "new" }, {}, () => no("server_error"));
    submit(page);
    const missing = says(inside(page));
    fill(page, "Name", "Hill Works");
    fill(page, "Short code", "QX3");
    submit(page);
    await settle();
    held("site form, problems", {
      offline: {
        buttons: buttons(inside(offline)),
        says: says(inside(offline)),
      },
      missing,
      failed: { buttons: buttons(inside(page)), says: says(inside(page)) },
    });
  });
});

/** The words beside a limit's Save, or `null` when the line isn't there. */
const limitReason = (page: Mounted) =>
  /<p class="site-limit-reason" role="status">([^<]*)<\/p>/.exec(
    draw(page),
  )?.[1] ?? null;

describe("why a limit's Save is off, beside it (#1361)", () => {
  it("a backlog limit", async () => {
    const props = { measure: "count", saved: 40, online: true, save: never };
    const page = mount(LimitField as Drawn["type"], props);
    assert.equal(limitReason(page), "Nothing to save yet.");
    page.update({ ...props, online: false });
    assert.equal(limitReason(page), "Sites need a connection to change.");
    page.update(props);
    elements(tree(page))
      .find((e) => e.type === "input")
      ?.props.onChange({ target: { value: "55" } });
    assert.equal(limitReason(page), "");
    submit(page);
    assert.equal(limitReason(page), "");
  });

  it("the PM tolerance", async (test) => {
    test.mock.method(globalThis, "fetch", async () =>
      Response.json({ pm_tolerance_share: 0.1 }),
    );
    const props = {
      siteId: HERE.id,
      online: true,
      mayEdit: true,
      onSignedOut: noop,
      notify: noop,
    };
    const page = mount(SiteTolerance as Drawn["type"], props);
    tree(page);
    await new Promise((done) => setTimeout(done, 20));
    const type = (value: string) =>
      elements(tree(page))
        .find((e) => e.type === "input")
        ?.props.onChange({ target: { value } });
    assert.equal(limitReason(page), "Nothing to save yet.");
    type("abc");
    assert.equal(limitReason(page), "Enter a percent from 0 to 99.99.");
    type("20");
    assert.equal(limitReason(page), "");
    page.update({ ...props, online: false });
    assert.equal(limitReason(page), "Sites need a connection to change.");
  });
});

describe("who may change a site's limits (#1361)", () => {
  for (const [name, type, answer] of [
    ["PM tolerance", SiteTolerance, { pm_tolerance_share: 0.1 }],
    ["backlog limits", SiteBacklogLimits, { count: 40, hours: null }],
  ] as const)
    it(name, async (test) => {
      test.mock.method(globalThis, "fetch", async () => Response.json(answer));
      const see = async (mayEdit: boolean) => {
        const page = mount(type as Drawn["type"], {
          siteId: HERE.id,
          online: true,
          mayEdit,
          onSignedOut: noop,
          notify: noop,
        });
        tree(page);
        await new Promise((done) => setTimeout(done, 20));
        return draw(page);
      };
      const [change, read] = [await see(true), await see(false)];
      held(`${name}, who may`, {
        may: buttons(change),
        "may not": { buttons: buttons(read), says: says(read) },
      });
      assert.doesNotMatch(read, /<(input|form)\b/);
      assert.doesNotMatch(change, /<dl\b/);
    });
});

describe("a site's backlog limits (#1361)", () => {
  it("saves one limit, keeps what was typed when it fails", async () => {
    const calls: unknown[] = [];
    let answer: Promise<string | null> = Promise.resolve("It wasn't saved.");
    const props = {
      measure: "count",
      saved: 40,
      online: true,
      save: (value: unknown) => {
        calls.push(value);
        return answer;
      },
    };
    const page = mount(LimitField as Drawn["type"], props);
    const type = (value: string) =>
      elements(tree(page))
        .find((e) => e.type === "input")
        ?.props.onChange({ target: { value } });
    const value = () =>
      elements(tree(page)).find((e) => e.type === "input")?.props.value;
    const seen: Any = { opened: buttons(draw(page)) };
    submit(page);
    type("abc");
    submit(page);
    seen.wrong = { buttons: buttons(draw(page)), says: says(draw(page)) };
    type("55");
    submit(page);
    seen.during = names(draw(page));
    await settle();
    seen.failed = {
      value: value(),
      buttons: buttons(draw(page)),
      says: says(draw(page)),
    };
    page.update({ ...props, online: false });
    seen.offline = buttons(draw(page));
    page.update(props);
    answer = Promise.resolve(null);
    type("");
    submit(page);
    await settle();
    held("backlog limit", { ...seen, calls, after: value() });
  });
});
