import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  type AgentDetail,
  type AgentRow,
  aiFeatures,
  type PersonDetail,
  type PersonRow,
  type Session,
  type Site,
} from "@hum/session";
import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PeoplePageView } from "../src/people-api.ts";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// People & roles after a restore (#1487): what each list and page says is
// off, and that settling one keeps its page and its once-only key or link.
// Invented people, agents, keys and links.

const { AgentPage } = await import("../src/people/AgentPage.tsx");
const { PeoplePage } = await import("../src/people/PeoplePage.tsx");
const { PersonPage } = await import("../src/people/PersonPage.tsx");
const { FullExportPage } = await import(
  "../src/full-export/FullExportPage.tsx"
);
const { AiSettingsPage } = await import("../src/ai/AiSettingsPage.tsx");

const HERE: Site = {
  id: "site-1",
  code: "QX1",
  name: "Quarry Yard",
  time_zone: "Europe/Berlin",
  currency: "EUR",
};
const AT = "2026-12-24T10:00:00.500Z";
const win = {
  location: { origin: "https://hum.example" },
  addEventListener: () => {},
  removeEventListener: () => {},
};
const noop = () => {};

const inWindow = async <T>(run: () => T | Promise<T>) => {
  Object.assign(globalThis, { window: win });
  try {
    return await run();
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
};
function tree(page: Mounted): unknown {
  Object.assign(globalThis, { window: win });
  try {
    return page.tree();
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
}
const plain = (node: unknown): unknown =>
  Array.isArray(node)
    ? node.map(plain)
    : !isValidElement<Props>(node)
      ? node
      : /^(Agent)?Activity(Panel)?$/.test(nameOf(node as Drawn))
        ? null
        : cloneElement(
            node,
            {},
            ...([node.props.children].flat().map(plain) as ReactNode[]),
          );
const draw = (page: Mounted) => {
  const html = renderToStaticMarkup(plain(tree(page)) as never);
  return html
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
};
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const ready = async (page: Mounted) => {
  tree(page);
  await settle();
  return draw(page);
};
const find = (page: Mounted, name: string, props: Props = {}) =>
  elements(tree(page)).find(
    (e) =>
      nameOf(e) === name &&
      Object.entries(props).every(([key, value]) => e.props[key] === value),
  );
const pressed = (page: Mounted, words: string) => {
  const button = elements(tree(page)).find(
    (e) => e.type === "button" && [e.props.children].flat(9).includes(words),
  );
  assert.ok(button, `no ${words} button`);
  button.props.onClick();
};

afterEach(unmountAll);

const agent = (over: Props = {}): AgentDetail =>
  ({
    id: "agent-1",
    name: "Gauge",
    kind: "agent",
    acts_for: null,
    added_by: "Ada Admin",
    added_at: "2026-11-02T09:00:00.000Z",
    company_role: null,
    sites: [
      {
        id: HERE.id,
        code: HERE.code,
        name: HERE.name,
        roles: ["Planner"],
        may_edit: true,
      },
    ],
    keys: [],
    revoked: { at: AT, by_name: "Ada Admin" },
    read_only: { at: AT, by_name: "Ada Admin" },
    may_act: true,
    may_edit_company_role: true,
    addable_sites: [],
    sign_in_sites: [],
    admins: { sites: [], hidden_sites: 0, company: false, yours: [] },
    grants: [{ site_id: HERE.id, code: HERE.code, grants: [] }],
    activity: null,
    revoked_keys: false,
    waiting_proposals: 0,
    ...over,
  }) as unknown as AgentDetail;
const KEY = {
  id: "key-2",
  last_four: "Zz90",
  issued_at: AT,
  issued_by_name: "Ada Admin",
  last_used_at: null,
};

function agentPage(shown: AgentDetail, over: Props = {}) {
  const props = {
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
    offSince: "24 Dec",
    onKeyIssued: noop,
    api: {
      detail: async () => ({ ok: true, value: shown }),
      issueKey: async () => ({
        ok: true,
        value: {
          agent: agent({ keys: [KEY], revoked: null, read_only: null }),
          key: { ...KEY, key: "synthetic-once-only" },
        },
      }),
    },
    ...over,
  };
  const page = mount(AgentPage as Drawn["type"], props);
  return { ...page, again: (now: Props) => page.update({ ...props, ...now }) };
}

describe("an agent the restore switched off", () => {
  it("says so, and offers to switch it on with a new key", async () => {
    const words = await ready(agentPage(agent()));
    assert.match(words, /Off since the restore on 24 Dec/);
    assert.match(words, /Switch on and issue new key/);
    assert.doesNotMatch(words, /Issue new key/);
  });

  it("doesn't read as switched read-only by someone", async () => {
    const page = agentPage(agent());
    const words = await ready(page);
    assert.equal(find(page, "AgentReadOnly"), undefined);
    assert.doesNotMatch(words, /Read-only|Paused/);
  });

  it("keeps restored grants editable and confirms saves without promising direct writes", async () => {
    const saved = agent({
      grants: [
        {
          site_id: HERE.id,
          code: HERE.code,
          grants: [
            {
              action: "triageRequests",
              given_at: AT,
              given_by_name: "Ada Admin",
              given_by_you: true,
            },
          ],
        },
      ],
    });
    const messages: string[] = [];
    const page = agentPage(agent(), {
      notify: (words: string) => messages.push(words),
      api: {
        detail: async () => ({ ok: true, value: agent() }),
        setGrant: async () => ({ ok: true, value: { agent: saved } }),
      },
    });
    const before = await ready(page);
    assert.match(before, /Grants for Gauge/);
    assert.match(before, /cannot write while its keys are off/);
    const section = find(page, "AgentGrants");
    assert.ok(section);
    const grants = mount(section.type, section.props);
    const grant = find(grants, "AiSwitch", {
      label: "Triage requests and pick their urgency",
    });
    assert.ok(grant);
    assert.equal(grant.props.disabled, false);
    grant.props.onChange(true);
    await settle();
    const after = draw(page);
    assert.match(
      after,
      /Grant saved\. The agent cannot write while its keys are off/,
    );
    assert.doesNotMatch(
      after,
      /Merges and rejects directly|What Gauge may do directly/,
    );
    assert.match(messages.join(" "), /Grant saved.*cannot write/);
    assert.doesNotMatch(messages.join(" "), /now merges and rejects/);
  });

  it("keeps a read-only choice made before the restore", async () => {
    const before = { at: "2026-12-01T08:00:00.000Z", by_name: "Ada Admin" };
    const page = agentPage(agent({ read_only: before }));
    await ready(page);
    assert.ok(find(page, "AgentReadOnly"));
  });

  it("shows the key once, and keeps it after it is settled", async () => {
    const issued: string[] = [];
    const page = agentPage(agent(), { onKeyIssued: () => issued.push("yes") });
    await ready(page);
    pressed(page, "Switch on and issue new key");
    await settle();
    page.again({ offSince: null });
    const words = draw(page);
    assert.deepEqual(issued, ["yes"]);
    assert.match(words, /synthetic-once-only/);
    assert.match(words, /Issue new key/);
    assert.doesNotMatch(words, /Off since the restore/);
  });

  it("is read again once someone else switches it on", async () => {
    let now = agent();
    const page = agentPage(now, {
      api: { detail: async () => ({ ok: true, value: now }) },
    });
    await ready(page);
    now = agent({ keys: [KEY], revoked: null, read_only: null });
    page.again({ offSince: null });
    tree(page);
    await settle();
    assert.doesNotMatch(draw(page), /Key revoked|Off since/);
  });

  it("reads as today without an answer about the restore", async () => {
    const page = agentPage(agent(), { offSince: null });
    const words = await ready(page);
    assert.match(words, /Key revoked/);
    assert.match(words, /Issue new key/);
    assert.ok(find(page, "AgentReadOnly"));
  });
});

const person = (over: Props = {}): PersonDetail =>
  ({
    id: "person-1",
    name: "Ines Mbeki",
    email: "ines@example.test",
    initials: "IM",
    login: "staff",
    company_role: null,
    access: "invited",
    link: null,
    locked_until: null,
    you: false,
    may_act: true,
    may_end: true,
    may_edit_company_role: true,
    ended: null,
    sites: [],
    addable_sites: [],
    sign_in_sites: [],
    ...over,
  }) as unknown as PersonDetail;

function personPage(over: Props = {}, kind = "invite") {
  const props = {
    id: "person-1",
    issued: null,
    site: HERE,
    online: true,
    compact: false,
    notify: noop,
    onFailure: noop,
    onChanged: noop,
    onRolesChanged: noop,
    off: "link",
    offDay: "24 Dec",
    onSettled: noop,
    api: {
      detail: async () => ({ ok: true, value: person() }),
      mailOn: async () => false,
      issueLink: async () => ({
        ok: true,
        value: {
          person: person({
            link: { expired: false, expires_at: "2027-01-02T10:00:00Z" },
          }),
          link: {
            kind,
            token: "synthetic",
            expires_at: "2027-01-02T10:00:00Z",
          },
          emailing: null,
        },
      }),
    },
    ...over,
  };
  const page = mount(PersonPage as Drawn["type"], props);
  return { ...page, again: (now: Props) => page.update({ ...props, ...now }) };
}

/** Presses a copy button, and waits for the page to have taken the link. */
const copy = (page: Mounted, label: string) => {
  const button = find(page, "CopyButton", { label });
  assert.ok(button, `no ${label} button`);
  return inWindow(async () => {
    await button.props.onCopy();
    page.tree();
    await settle();
  });
};

describe("a person whose link or password the restore dropped", () => {
  it("reads Invited, then that the link is off, with a new one to make", async () => {
    const words = await ready(personPage());
    assert.match(
      words,
      /Invited .*Link off since the restore on 24 Dec.*Make new link/,
    );
  });

  it("keeps the new link on screen once it is settled", async () => {
    const settled: string[] = [];
    const page = personPage({ onSettled: () => settled.push("yes") });
    await ready(page);
    await copy(page, "Make new link");
    page.again({ off: null });
    assert.deepEqual(settled, ["yes"]);
    assert.ok(find(page, "LinkCard"));
    assert.equal(
      find(page, "CopyButton", { label: "Make new link" }),
      undefined,
    );
  });

  it("reads that there is no password, with the reset link as it was", async () => {
    const words = await ready(personPage({ off: "password" }));
    assert.match(words, /No password since the restore/);
    assert.match(words, /Copy password reset link/);
    assert.doesNotMatch(words, /Invited|Make new link/);
  });

  it("isn't settled by a reset link", async () => {
    const settled: string[] = [];
    const page = personPage(
      { off: "password", onSettled: () => settled.push("yes") },
      "reset",
    );
    await ready(page);
    await copy(page, "Copy password reset link");
    const words = draw(page);
    assert.deepEqual(settled, []);
    assert.match(words, /No password since the restore/);
    assert.doesNotMatch(words, /invite link/);
  });

  it("is read again once they set a password somewhere else", async () => {
    let now = person({
      link: { expired: false, expires_at: "2026-12-27T10:00:00Z" },
    });
    const page = personPage({
      off: "password",
      api: {
        detail: async () => ({ ok: true, value: now }),
        mailOn: async () => false,
      },
    });
    await ready(page);
    now = person({ access: "active" });
    page.again({ off: null });
    const between = draw(page);
    await settle();
    for (const words of [between, draw(page)])
      assert.doesNotMatch(words, /Invited|invite link|No password/);
    assert.match(draw(page), /Copy password reset link/);
  });

  it("reads as today without an answer about the restore", async () => {
    const words = await ready(personPage({ off: null, offDay: null }));
    assert.match(words, /Invited/);
    assert.doesNotMatch(words, /restore|Make new link/);
  });
});

const row = (id: string, name: string, over: Props = {}): PersonRow =>
  ({ ...person({ id, name }), roles: ["Technician"], ...over }) as never;
const agentRow = (id: string, name: string, over: Props = {}): AgentRow =>
  ({
    id,
    name,
    kind: "agent",
    acts_for: null,
    company_role: null,
    roles: ["Planner"],
    key_endings: [],
    read_only: true,
    grant_count: 0,
    may_act: true,
    ...over,
  }) as never;
const view = {
  people: [
    row("ada", "Ada Admin", { access: "active", you: true }),
    row("ines", "Ines Mbeki"),
    row("rex", "Rex Lund"),
  ],
  agents: [
    agentRow("new", "Newer", { key_endings: ["1a2b"] }),
    agentRow("gauge", "Gauge"),
  ],
  not_invited: [],
  may_give_company_role: true,
  sign_in_sites: [],
} as unknown as PeoplePageView;
const session = {
  currentSiteCode: HERE.code,
  sites: [HERE],
  rolesAt: { [HERE.code]: ["Admin"] },
  companyRole: "Admin",
} as unknown as Session;
const LEFT = {
  since: "2026-12-24T10:00:01Z",
  agents: ["gauge"],
  invitations: ["ines"],
  passwords: ["rex"],
  mail: null,
  ai: null,
};

function peoplePage(over: Props = {}) {
  const props = {
    session,
    organisation: "Northfield Foods",
    online: true,
    sites: [HERE],
    layout: "wide",
    notify: noop,
    onPeopleChanged: noop,
    restore: { off: LEFT, checking: false, settled: noop },
    api: { list: async () => ({ ok: true, value: view }) },
    agentsApi: {},
    ...over,
  };
  const page = mount(PeoplePage as Drawn["type"], props);
  return { ...page, again: (now: Props) => page.update({ ...props, ...now }) };
}
const tray = (page: Mounted) => {
  const drawn = find(page, "PeopleTray");
  assert.ok(drawn);
  return drawn.props;
};
const rows = (page: Mounted) => {
  const { type, props } = find(page, "PeopleTray") as Drawn;
  const list = mount(type, props);
  return elements(list.tree()).filter((e) => /ListRow$/.test(nameOf(e)));
};

describe("opening People & roles from the list after a restore", () => {
  for (const [landing, kind, id, access] of [
    ["agents", "agents", "gauge", "agent_off"],
    ["invitations", "people", "ines", "link_off"],
    ["passwords", "people", "rex", "no_password"],
  ] as const)
    it(`lands on ${landing}, filtered, with the first one open`, async () => {
      const page = peoplePage({ kind, landing });
      await ready(page);
      assert.equal(tray(page).filter.access, access);
      assert.equal(tray(page).selectedId, id);
      assert.deepEqual(
        rows(page).map((r) => r.props.row.id),
        [id],
      );
    });

  it("waits for the answer about this site, then filters", async () => {
    const page = peoplePage({
      kind: "agents",
      landing: "agents",
      restore: { off: null, checking: true, settled: noop },
    });
    await ready(page);
    assert.equal(tray(page).filter.access, "all");
    page.again({ restore: { off: LEFT, checking: false, settled: noop } });
    assert.equal(tray(page).selectedId, "gauge");
  });

  it("shows the ordinary list where this site has none", async () => {
    const page = peoplePage({
      kind: "agents",
      landing: "agents",
      restore: { off: { ...LEFT, agents: [] }, checking: false, settled: noop },
    });
    await ready(page);
    assert.equal(tray(page).filter.access, "all");
    assert.equal(rows(page).length, 2);
  });

  it("leaves someone who has started to look around where they are", async () => {
    const waiting = { off: null, checking: true, settled: noop };
    const at = { kind: "people", landing: "passwords" };
    const page = peoplePage({ ...at, restore: waiting });
    await ready(page);
    tray(page).onPick("ines");
    page.again({ restore: { off: LEFT, checking: false, settled: noop } });
    assert.equal(tray(page).selectedId, "ines");
    assert.equal(tray(page).filter.access, "all");
  });

  it("takes a settled one out of the list, and leaves it open", async () => {
    const at = { kind: "agents", landing: "agents" };
    const page = peoplePage(at);
    await ready(page);
    page.again({
      ...at,
      restore: { off: { ...LEFT, agents: [] }, checking: false, settled: noop },
    });
    assert.equal(tray(page).selectedId, "gauge");
    assert.deepEqual(rows(page), []);
  });

  it("reads the list again when one was settled somewhere else", async () => {
    let reads = 0;
    const api = {
      list: async () => {
        reads++;
        return { ok: true, value: view };
      },
    };
    const page = peoplePage({ api });
    await ready(page);
    page.again({
      restore: {
        off: { ...LEFT, passwords: [] },
        checking: false,
        settled: noop,
      },
    });
    tree(page);
    await settle();
    assert.equal(reads, 2);
  });

  it("drops the filter with every marker once Hum says no", async () => {
    const at = { kind: "agents", landing: "agents" };
    const page = peoplePage(at);
    await ready(page);
    page.again({
      ...at,
      restore: { off: null, checking: false, settled: noop },
    });
    assert.equal(rows(page).length, 2);
    assert.equal(tray(page).marks, null);
  });

  it("marks each row with what it lost", async () => {
    const page = peoplePage();
    await ready(page);
    const said = rows(page).map((r) => {
      const drawn = mount(r.type, r.props);
      return draw(drawn);
    });
    assert.doesNotMatch(said[0] ?? "", /restore/);
    assert.match(
      said[1] ?? "",
      /Link off since the restore on 24 Dec.*Invited|Invited.*Link off since the restore on 24 Dec/,
    );
    assert.match(said[2] ?? "", /No password since the restore/);
    assert.doesNotMatch(said[2] ?? "", /Invited/);
  });
});

describe("a first check of the restore that fails (A)", () => {
  const exportsNow = {
    page: {
      organisation: "Northfield Foods",
      emails: false,
      latest: null,
      earlier: [],
      last_minutes: null,
    },
    counted: null,
    settled: true,
    failed: false,
    start: "idle",
    enter: noop,
    reload: noop,
    begin: async () => true,
  };
  const page = (restored: Props) =>
    mount(FullExportPage as Drawn["type"], {
      exports: exportsNow,
      restored: {
        list: null,
        known: false,
        failed: true,
        closing: false,
        closeFailed: false,
        reload: noop,
        close: noop,
        ...restored,
      },
      openRestored: {},
      organisation: "Northfield Foods",
      siteName: HERE.name,
      timeZone: HERE.time_zone,
      online: true,
      layout: "wide",
      nav: {},
    });

  it("leaves the export page to use, and says what wasn't checked", () => {
    let asked = 0;
    const shown = page({ reload: () => asked++ });
    assert.ok(find(shown, "ExportPanel"));
    const note = find(shown, "SheetNote");
    assert.match(note?.props.body, /couldn’t check what a restore left/);
    note?.props.action.props.onClick();
    assert.equal(asked, 1);
  });

  it("says nothing once Hum has answered", () => {
    const shown = page({ known: true, failed: false });
    assert.ok(find(shown, "ExportPanel"));
    assert.equal(find(shown, "SheetNote"), undefined);
  });
});

describe("opening AI from the list after a restore", () => {
  const ai = { mode: "own_key", provider: { id: "sample", label: "Sample" } };
  const settings = { site_id: HERE.id, mode: "off", saved: null };
  const page = (over: Props) =>
    mount(AiSettingsPage as Drawn["type"], {
      session,
      organisation: "Northfield Foods",
      online: true,
      layout: "wide",
      notify: noop,
      clearNotice: noop,
      nav: { onAssetTypes: noop },
      onDirty: noop,
      onSignedOut: noop,
      onRefused: noop,
      api: { settings: async () => ({ ok: true, value: settings }) },
      sitesApi: { list: () => new Promise(() => {}) },
      acceptanceApi: { acceptance: () => new Promise(() => {}) },
      landing: true,
      restore: { off: { ...LEFT, ai }, checking: false, settled: noop },
      ...over,
    });
  const opened = async (over: Props) => {
    const shown = page(over);
    return inWindow(async () => {
      shown.tree();
      await settle();
      return elements(shown.tree()).find((e) => nameOf(e) === "ProviderSetup");
    });
  };

  it("opens provider setup with what the restore kept", async () => {
    assert.deepEqual((await opened({}))?.props.kept, ai);
  });

  it("opens the settings as they are where this site has none", async () => {
    const none = { off: { ...LEFT, ai: null }, checking: false, settled: noop };
    assert.equal(await opened({ restore: none }), undefined);
    assert.equal(await opened({ landing: false }), undefined);
  });

  const local = { mode: "local", provider: { id: "shed", label: "Shed" } };
  const features = Object.fromEntries(aiFeatures.map((f) => [f, true]));
  const on = {
    site_id: HERE.id,
    features,
    install: "self_host",
    version: 3,
    mode: "local",
    resume_mode: null,
    saved: { mode: "local", profile: local.provider, secret: null },
    catalog: {
      managed: null,
      providers: [],
      agents: [],
      local_servers: [local.provider],
    },
  };
  // What the server answers until an Admin sets the local model up again.
  const waiting = {
    ...on,
    saved: null,
    status: {
      kind: "unavailable",
      reason: "unreachable",
      provider: local.provider,
    },
  };
  const left = (ai: unknown, settled: (kind: string) => void = noop) => ({
    off: { ...LEFT, ai },
    checking: false,
    settled,
  });
  const api = (over: Props = {}) => ({
    settings: async () => ({ ok: true, value: waiting }),
    ...over,
  });

  it("opens provider setup for a local model that is on without its token", async () => {
    const setup = await opened({ api: api(), restore: left(local) });
    assert.deepEqual(setup?.props.kept, local);
  });

  it("opens it with nothing filled in when Hum can't say what was there", async () => {
    const setup = await opened({ api: api(), restore: left(null) });
    assert.equal(setup?.props.kept, null);
  });

  it("opens the settings as they are where another provider is on by now", async () => {
    const done = api({ settings: async () => ({ ok: true, value: on }) });
    for (const kept of [ai, local])
      assert.equal(await opened({ api: done, restore: left(kept) }), undefined);
  });

  const REACH = "AI provider couldn’t be reached";
  const AGAIN = "AI provider must be set up again";
  const { status: lost } = waiting;
  const now = (over: Props) => ({ ...on, version: 5, ...over });
  const serving = { kind: "ready", provider: local.provider };
  const token = { ...on.saved, secret: { last4: "7Q2m" } };
  const saves: Record<string, [Props, Props, string]> = {
    "a lost token, set up elsewhere": [
      { saved: null, status: lost },
      { status: serving },
      "AI is on",
    ],
    "an outage, its token replaced elsewhere": [
      { saved: token, status: lost },
      { saved: { ...token, secret: { last4: "9kLp" } }, status: serving },
      "AI is on",
    ],
    "an outage, AI turned off elsewhere": [
      { saved: token, status: lost },
      { saved: token, mode: "off", status: { kind: "off" } },
      "AI is off for this site",
    ],
    "an outage and nothing else": [
      { saved: token, status: lost },
      { saved: token, status: serving },
      REACH,
    ],
    "a lost token, still lost": [
      { saved: null, status: lost },
      { saved: null, status: lost },
      AGAIN,
    ],
  };
  for (const [name, [was, next, title]] of Object.entries(saves))
    it(`shows one status everywhere after a feature save: ${name}`, async () => {
      const shown = page({
        landing: false,
        restore: null,
        api: api({
          settings: async () => ({ ok: true, value: now(was) }),
          setFeature: async () => ({ ok: true, value: now(next) }),
        }),
      });
      await ready(shown);
      const part = (prop: string) =>
        elements(tree(shown)).find((e) => e.props[prop])?.props;
      part("onSiteToggle")?.onToggle("ask_hum", true, "Ask Hum");
      await settle();
      const overview = draw(shown);
      for (const each of [REACH, AGAIN, "AI is on", "AI is off for this site"])
        assert.equal(overview.includes(each), each === title, each);
      const down = title === REACH || title === AGAIN;
      assert.equal(overview.includes("Try again"), title === REACH);
      assert.equal(overview.includes("while the provider is"), down);
      part("onSiteToggle")?.onFeature("ask_hum", { id: "x" });
      const detail = draw(shown);
      assert.equal(detail.includes("Data sent to Shed"), title === "AI is on");
      assert.equal(detail.includes("while the provider is"), down);
    });

  it("settles nothing when AI goes off or a feature changes, only when it is set up", async () => {
    const settled: string[] = [];
    const sent: unknown[] = [];
    const featureSaves: unknown[][] = [];
    const before = {
      ...waiting,
      version: 2,
      features: { ...features, ask_hum: false },
    };
    const shown = page({
      landing: false,
      restore: left(local, (kind) => settled.push(kind)),
      api: api({
        settings: async () => ({ ok: true, value: before }),
        setProvider: async (_: string, request: unknown) => {
          sent.push(request);
          const off = { ...waiting, version: 4, mode: "off" };
          return { ok: true, value: { ...off, resume_mode: "local" } };
        },
        setFeature: async (...args: unknown[]) => {
          featureSaves.push(args);
          return { ok: true, value: waiting };
        },
      }),
    });
    await inWindow(async () => {
      shown.tree();
      await settle();
      const part = (prop: string) => {
        const drawn = elements(shown.tree());
        const found = drawn.find((e) => e.props[prop]);
        assert.ok(found, `the page has ${prop}`);
        return found.props;
      };
      await part("onSiteToggle").onToggle("ask_hum", true, "Ask Hum");
      assert.deepEqual(featureSaves, [[HERE.id, "ask_hum", true]]);
      await settle();
      part("onSiteToggle").onSiteToggle(false, { id: "x" });
      await settle();
      assert.deepEqual(sent, [{ version: 3, mode: "off" }]);
      // On again asks for setup, and sends nothing.
      part("onSiteToggle").onSiteToggle(true, { id: "x" });
      await settle();
      assert.equal(sent.length, 1);
      assert.deepEqual(settled, []);
      const setup = part("onSaved");
      assert.deepEqual(setup.kept, local);
      setup.onSaved(on);
      assert.deepEqual(settled, ["ai"]);
    });
  });
});

describe("an export being started when the list arrives", () => {
  const none = { list: null, known: true, failed: false };
  const list = {
    id: "restore-1",
    organisation: "Northfield Foods",
    made_at: AT,
    finished_at: AT,
    records: 1,
    files: 0,
    remaining: { agents: 1 },
    sites: { mail: [], ai: [], webhooks: [], automations: [] },
  };
  const at = (start: string, restored: Props) => ({
    exports: {
      page: {
        organisation: "Northfield Foods",
        emails: false,
        latest: null,
        earlier: [],
        last_minutes: null,
      },
      counted: null,
      settled: true,
      failed: false,
      start,
      enter: noop,
      reload: noop,
      begin: async () => true,
    },
    restored: {
      closing: false,
      closeFailed: false,
      reload: noop,
      close: noop,
      ...restored,
    },
    openRestored: {},
    organisation: "Northfield Foods",
    siteName: HERE.name,
    timeZone: HERE.time_zone,
    online: true,
    layout: "wide",
    nav: {},
  });

  for (const start of ["sending", "checking", "failed"])
    it(`stays on the page while it is ${start}`, () => {
      Object.assign(globalThis, { document: { activeElement: null } });
      try {
        const shown = mount(FullExportPage as Drawn["type"], at(start, none));
        shown.tree();
        shown.update(at(start, { ...none, list }));
        assert.ok(find(shown, "RestoredPanels"));
        assert.ok(find(shown, "ExportPanel"));
        shown.update(at("idle", { ...none, list }));
        assert.equal(find(shown, "ExportPanel"), undefined);
      } finally {
        Reflect.deleteProperty(globalThis, "document");
      }
    });
});
