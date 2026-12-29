import type {
  AgentRow,
  PeopleError,
  PersonDetail,
  PersonRow,
  PersonWithLink,
  Role,
  RoleEdit,
  SessionView,
  SiteDetails,
  SiteError,
  SitesView,
  TakenPerson,
} from "@hum/session";
import {
  DEFAULT_SITE_MEDIA,
  DEFAULT_SITE_REQUESTS,
  ROLE_SUMMARIES,
  roles,
} from "@hum/session";
import type { BacklogLimitsApi } from "../src/backlog/api.ts";
import type { PeopleApi, PeopleList } from "../src/people/api.ts";
import { newPeopleMemory } from "../src/people/model.ts";
import type { PmsApi } from "../src/pms/api.ts";
import { previewAs } from "../src/shell/session.ts";
import { tabLayout } from "../src/shell/tabs.ts";
import type { SitesApi } from "../src/sites/api.ts";
import type { Look } from "./draw-part.ts";
import {
  at,
  inFront,
  type MoreIn,
  more,
  type Screen,
  said,
} from "./phone-people-sites-1361-draw.ts";
import { tap as press, typeIn as type } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// Every state the people, sites and More screens can be in, with invented
// people at two invented plants.

const server = "https://hum.northfieldfoods.example";
export const dallas = "3f6c2a8e-4b1d-4e2f-9a7c-1d2e3f4a5b6c";
export const tulsa = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const D02 = { id: dallas, code: "D02", name: "Dallas Plant 02" };
const T01 = { id: tulsa, code: "T01", name: "Tulsa Plant 01" };
export const site = {
  id: dallas,
  name: D02.name,
  time_zone: "America/Chicago",
};

/** The signed-in person: their company role, and what they hold at each site. */
export const session = (
  company: Role | null,
  at: { [site: string]: Role[] } = {},
): SessionView => ({
  person: {
    id: "p-1",
    name: "Lena Okafor",
    email: "lena.okafor@northfieldfoods.example",
  },
  organisation: {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    name: "Northfield Foods",
    units: "us",
  },
  company_role: company,
  sites: [D02, T01].map((one) => ({
    ...one,
    time_zone: "America/Chicago",
    currency: "USD",
    roles: at[one.code] ?? [],
  })),
});
export const companyAdmin = session("Admin", {
  D02: ["Admin"],
  T01: ["Admin"],
});
const siteAdmin = session(null, { D02: ["Admin"], T01: ["Planner"] });

// People --------------------------------------------------------------------

const row = (over: Partial<PersonRow>): PersonRow => ({
  id: "p-1",
  name: "Lena Okafor",
  email: "lena.okafor@northfieldfoods.example",
  initials: "LO",
  roles: ["Admin"],
  company_role: null,
  access: "active",
  link: null,
  locked_until: null,
  you: false,
  may_act: true,
  ...over,
});
const detail = (over: Partial<PersonDetail>): PersonDetail => {
  const { roles: _, ...base } = row({});
  return {
    ...base,
    sites: [{ ...D02, roles: ["Admin"], may_edit: true }],
    ended: null,
    may_end: true,
    may_edit_company_role: true,
    addable_sites: [],
    sign_in_sites: [dallas],
    ...over,
  };
};

const lena = detail({
  you: true,
  may_act: false,
  may_end: false,
  company_role: "Admin",
  sites: [{ ...D02, roles: [], may_edit: true }],
  addable_sites: [T01],
});
export const sam = detail({
  id: "p-2",
  name: "Sam Whitaker",
  email: "sam.whitaker@northfieldfoods.example",
  initials: "SW",
  company_role: "Manager",
  sites: [
    { ...D02, roles: ["Planner"], may_edit: true },
    { ...T01, roles: [], may_edit: true },
  ],
  agents: ["Shift helper"],
});
const invite = {
  kind: "invite" as const,
  expires_at: "2026-12-12T09:00:00.000Z",
  expired: false,
};
export const grace = detail({
  id: "p-3",
  name: "Grace Mensah",
  email: "grace.mensah@northfieldfoods.example",
  initials: "GM",
  access: "invited",
  link: invite,
  sites: [{ ...D02, roles: ["Technician"], may_edit: true }],
  addable_sites: [T01],
});
export const iris = detail({
  id: "p-6",
  name: "Iris Novak",
  email: "iris.novak@northfieldfoods.example",
  initials: "IN",
  access: "invited",
  link: { ...invite, expires_at: "2026-12-07T09:00:00.000Z", expired: true },
  sites: [{ ...D02, roles: ["Requester"], may_edit: true }],
});
export const ruth = detail({
  id: "p-4",
  name: "Ruth Adeyemi",
  email: "ruth.adeyemi@northfieldfoods.example",
  initials: "RA",
  access: "ended",
  ended: { at: "2026-11-14T15:00:00.000Z", by_name: "Lena Okafor" },
  sites: [
    { ...D02, roles: ["Technician", "Storekeeper"], may_edit: false },
    { ...T01, roles: [], may_edit: false },
  ],
  may_end: false,
  may_edit_company_role: false,
});
export const omar = detail({
  id: "p-5",
  name: "Omar Haddad",
  email: "omar.haddad@northfieldfoods.example",
  initials: "OH",
  locked_until: "2026-12-10T15:20:00.000Z",
  sites: [{ ...D02, roles: ["Supervisor"], may_edit: true }],
});
export const nora = detail({
  id: "p-7",
  name: "Nora Lind",
  email: "nora@lindrefrigeration.example",
  initials: "NL",
  login: "guest",
  guest: { site: D02, ends_on: "2026-12-31", ended_reason: null },
  sites: [{ ...D02, roles: ["Technician"], may_edit: false }],
  may_edit_company_role: false,
});
export const endedGuest = (
  reason: "end_date" | "last_work_closed" | "ended_by_person" | null,
): PersonDetail => ({
  ...nora,
  access: "ended",
  ended: reason && { at: "2026-12-01T18:00:00.000Z", by_name: null },
  may_end: false,
  guest: { site: D02, ends_on: "2026-12-01", ended_reason: reason },
});
/** What someone sees of a person whose access is not theirs to change. */
const readOnly = (person: PersonDetail): PersonDetail => ({
  ...person,
  may_act: false,
  may_end: false,
  may_edit_company_role: false,
  addable_sites: [],
  sites: person.sites.map((one) => ({ ...one, may_edit: false })),
});
/** What an Admin of Dallas alone may do for them. */
const atDallas = (person: PersonDetail): PersonDetail => ({
  ...person,
  may_edit_company_role: false,
  addable_sites: [],
  sites: person.sites.map((one) => ({ ...one, may_edit: one.id === dallas })),
});

const everyone = [lena, sam, grace, iris, omar, nora, ruth];
const asRow = (person: PersonDetail): PersonRow =>
  row({
    ...person,
    roles: person.sites.find((one) => one.id === dallas)?.roles ?? [],
  });
const agent = (over: Partial<AgentRow>): AgentRow => ({
  id: "a-1",
  name: "Shift helper",
  acts_for: { id: "p-2", name: "Sam Whitaker" },
  company_role: null,
  roles: ["Planner"],
  key_endings: ["9XQ2"],
  may_act: true,
  ...over,
});
export const listed: PeopleList = {
  not_invited: [],
  people: everyone.map(asRow),
  agents: [agent({}), agent({ id: "a-2", name: "Parts counter" })],
  may_give_company_role: true,
  sign_in_sites: [dallas],
};

/** The list an Admin of Dallas alone gets. */
const listedAtDallas: PeopleList = {
  ...listed,
  people: listed.people.map((one) =>
    one.id === lena.id ? { ...one, company_role: null, roles: ["Admin"] } : one,
  ),
  may_give_company_role: false,
};

export const ok = <T>(value: T) => ({ kind: "ok" as const, value });
export const no = (error: PeopleError) => ({ kind: "refused" as const, error });
export const away = { kind: "unreachable" as const };
/** A failure of its own: a request Hum could not read. */
const failed = {
  kind: "refused" as const,
  error: { error: "bad_request" as const },
};
export const never = () => new Promise<never>(() => {});

export const link = (
  person: PersonDetail,
  emailing: string | null,
  kind: "invite" | "reset" = "invite",
): PersonWithLink => ({
  person,
  link: {
    kind,
    token: "7Q4M-XK2P-91RD-3FZA",
    expires_at: "2026-12-13T09:00:00.000Z",
  },
  emailing: emailing ? { to: emailing } : null,
});

/** Everything the screens sent, in order. */
export type Sent = [name: string, ...what: unknown[]][];
/** Hum's answers for the people screens, each call kept in `sent`. */
const peopleApi = (sent: Sent, over: Partial<PeopleApi> = {}): PeopleApi => {
  const find = (id: string) =>
    everyone.find((one) => one.id === id) as PersonDetail;
  const answers: PeopleApi = {
    list: async () => ok(listed),
    detail: async (id) => ok(find(id)),
    add: async () => ok(link(grace, null)),
    issueLink: async (id) =>
      ok(
        link(
          find(id),
          null,
          find(id).access === "invited" ? "invite" : "reset",
        ),
      ),
    endAccess: async (id) =>
      ok({
        ...find(id),
        access: "ended",
        ended: { at: "2026-12-10T15:00:00.000Z", by_name: "Lena Okafor" },
      }),
    unlock: async (id) => ok({ ...find(id), locked_until: null }),
    restore: async (id) =>
      ok(link({ ...find(id), access: "active", ended: null }, null, "reset")),
    changeRoles: async (id) => ok({ person: find(id) }),
    mailOn: async () => false,
    ...over,
  };
  return Object.fromEntries(
    Object.entries(answers).map(([name, run]) => [
      name,
      (...what: unknown[]) => {
        sent.push([name, ...what]);
        return (run as (...what: unknown[]) => unknown)(...what);
      },
    ]),
  ) as unknown as PeopleApi;
};

/** What the page asked the shell to do, in order. */
const told = (sent: Sent, names: string[]) =>
  Object.fromEntries(
    names.map((name) => [
      name,
      (...what: unknown[]) => sent.push([name, ...what]),
    ]),
  );

type Opened = {
  api?: Partial<PeopleApi>;
  sent?: Sent;
  props?: Record<string, unknown>;
};
export const audit = {
  maySee: true,
  online: true,
  scope: { siteId: dallas },
  siteName: site.name,
  timeZone: site.time_zone,
};

/** The list of people, for the person who is signed in. */
export const list = (
  look: Look,
  { api, sent = [], props = {} }: Opened = {},
): Screen =>
  at(
    "people/PeopleScreen",
    "PeopleScreen",
    {
      view: companyAdmin,
      site,
      server,
      token: "token",
      connection: "online",
      memory: newPeopleMemory(),
      ...told(sent, ["onChanged", "onLost", "onClose"]),
      ...props,
    },
    {
      ...look,
      extra: {
        ...look.extra,
        peopleApi: () => peopleApi(sent, api),
        agentsApi: () => ({}),
      },
    },
  );

/** One person's page. */
export const person = (
  look: Look,
  who: PersonDetail,
  { api, sent = [], props = {} }: Opened = {},
): Screen =>
  at(
    "people/PersonScreen",
    "PersonScreen",
    {
      id: who.id,
      row: asRow(who),
      site,
      server,
      organisation: "Northfield Foods",
      api: peopleApi(sent, { detail: async () => ok(who), ...api }),
      live: true,
      memory: newPeopleMemory(),
      ...told(sent, [
        "onRefused",
        "onUnreachable",
        "onChanged",
        "onPerson",
        "onRestored",
        "onLost",
        "onBack",
      ]),
      ...props,
    },
    look,
  );

/** The sheet for one place's roles. */
const rolesSheet = (
  look: Look,
  who: PersonDetail,
  edit: RoleEdit,
  props: Record<string, unknown> = {},
  sent: Sent = [],
): Screen =>
  at(
    "people/RolesSheet",
    "RolesSheet",
    {
      person: who,
      edit,
      live: true,
      busy: false,
      ...told(sent, ["onEdit", "onSave", "onClose"]),
      ...props,
    },
    look,
  );

/** The form that adds a person. */
export const adding = (
  look: Look,
  { api, sent = [], props = {} }: Opened = {},
): Screen =>
  at(
    "people/AddPersonSheet",
    "AddPersonSheet",
    {
      organisation: "Northfield Foods",
      sites: [D02, T01],
      openSiteId: dallas,
      mayGiveCompanyRole: true,
      signInSites: [dallas],
      api: peopleApi(sent, api),
      live: true,
      ...told(sent, [
        "onUnreachable",
        "onDone",
        "onOpenPerson",
        "onRefused",
        "onLost",
        "onClose",
      ]),
      ...props,
    },
    look,
  );

/** The step that hands a new link over. */
export const added = (
  look: Look,
  props: Record<string, unknown>,
  sent: Sent = [],
): Screen =>
  at(
    "people/PersonAdded",
    "PersonAdded",
    {
      via: "added",
      server,
      organisation: "Northfield Foods",
      ...told(sent, ["onAddAnother", "onDone"]),
      ...props,
    },
    look,
  );

/** People & roles' tab for agents, which may carry how many there are. */
const agentsTab = (front: Drawn) =>
  said(front)
    .find((line) => /^\[Agents & integrations( · \d+)?\]$/.test(line))
    ?.slice(1, -1) ?? "Agents";

/** A button to press, the last of its name, words to type, or a pick to make. */
export type Step =
  | string
  | { last: string }
  | [field: string, text: string]
  | ((front: Drawn) => void);
/** The sheet in front, pressed or typed in, and drawn again. */
export const after = async (
  screen: Screen,
  ...steps: Step[]
): Promise<Drawn> => {
  let drawn = await screen.show();
  for (const step of steps) {
    const front = inFront(drawn);
    if (typeof step === "string")
      press(front, step === "Agents" ? agentsTab(front) : step);
    else if (Array.isArray(step)) type(front, ...step);
    else if (typeof step === "function") step(front);
    else press({ ...front, parts: front.parts.slice().reverse() }, step.last);
    drawn = await screen.show();
  }
  return drawn;
};

// Sites ---------------------------------------------------------------------

const siteDetails = (over: Partial<SiteDetails>): SiteDetails => ({
  ...D02,
  time_zone: "America/Chicago",
  currency: "USD",
  people: 48,
  created_at: "2026-03-02T15:00:00.000Z",
  created_by: "Lena Okafor",
  roles: ["Admin"],
  may_edit: true,
  media: DEFAULT_SITE_MEDIA,
  requests: DEFAULT_SITE_REQUESTS,
  requesters: 3,
  ...over,
});
/** What Hum answers about the sites a person may see. */
const sitesFor = (view: SessionView): SitesView => ({
  sites: view.sites.map((one) =>
    siteDetails({
      id: one.id,
      code: one.code,
      name: one.name,
      people: one.code === "D02" ? 48 : 1,
      roles: one.roles,
      may_edit: view.company_role === "Admin" || one.roles.includes("Admin"),
    }),
  ),
  may_create: view.company_role === "Admin",
});

type OpenedSites = {
  api?: Partial<SitesApi>;
  tolerance?: Partial<PmsApi>;
  limits?: Partial<BacklogLimitsApi>;
  sent?: Sent;
  props?: Record<string, unknown>;
};
const kept = <T extends object>(sent: Sent, answers: T): T =>
  Object.fromEntries(
    Object.entries(answers).map(([name, run]) => [
      name,
      (...what: unknown[]) => {
        sent.push([name, ...what]);
        return (run as (...what: unknown[]) => unknown)(...what);
      },
    ]),
  ) as T;

/** The list of sites, and its form. */
export const sites = (
  look: Look,
  view: SessionView,
  { api, tolerance, limits, sent = [], props = {} }: OpenedSites = {},
): Screen =>
  at(
    "sites/SitesScreen",
    "SitesScreen",
    {
      view,
      audit: null,
      currentCode: "D02",
      server,
      token: "token",
      connection: "online",
      ...told(sent, ["onChanged", "onLost", "onClose"]),
      ...props,
    },
    {
      ...look,
      extra: {
        ...look.extra,
        sitesApi: () =>
          kept(sent, {
            list: async () => ok(sitesFor(view)),
            create: async () => ok(siteDetails({})),
            update: async () => ok(siteDetails({})),
            ...api,
          }),
        pmsApi: () =>
          kept(sent, {
            readTolerance: async () => ok(0.1),
            saveTolerance: async (share: number) => ok(share),
            ...tolerance,
          }),
        backlogLimitsApi: () =>
          kept(sent, {
            read: async () => ok({ count: 40, hours: null }),
            save: async () => ok({ count: 50, hours: null }),
            ...limits,
          }),
      },
    },
  );
const siteNo = (error: SiteError) => ({ kind: "refused" as const, error });

// More ----------------------------------------------------------------------

/** A person on More: what the shell hands it for the roles they hold. */
const morePerson = (
  look: Look,
  role: Role,
  company: Role | null = null,
  given: Partial<MoreIn> = {},
): Screen => {
  const held = previewAs(role);
  const who = { ...held, companyRole: company };
  return more(
    {
      session: who,
      typesCount: 24,
      ...told([], ["onSelectSite", "onOpenScreen", "onMessage", "onSignOut"]),
    },
    {
      layout: tabLayout({ held: [role], guest: false }),
      badge: null,
      mayBuy: false,
      pms: false,
      pressed: [],
      ...given,
    },
    look,
  );
};
/** More for a guest, whose sign-in is for one job. */
const guestAccount = (look: Look): Screen =>
  at(
    "shell/GuestAccount",
    "GuestAccount",
    {
      session: { ...previewAs("Technician"), guest: { ends_on: "2026-12-31" } },
      onSignOut: () => {},
    },
    look,
  );

/** What a role's row says, and is pressed by. */
export const roleLine = (role: Role) => `${role}, ${ROLE_SUMMARIES[role]}`;
/** Everything the form needs before it may go. */
export const filled: Step[] = [
  ["Full name", "Grace Mensah"],
  ["Email", "grace.mensah@northfieldfoods.example"],
  roleLine("Technician"),
];
/** Whose email it already is, as the server tells an Admin. */
export const taken = (who: PersonDetail): TakenPerson => ({
  id: who.id,
  name: who.name,
  access: who.access,
  ended_at: who.ended?.at ?? null,
  company_role: who.company_role,
  sites: who.sites,
});

// Every state ----------------------------------------------------------------

type Scene = (look: Look) => Promise<Drawn>;
const offline = { props: { connection: "offline" } };
/** Someone who opened the list or the page while the phone had a signal. */
const withSaved = () => {
  const memory = newPeopleMemory();
  memory.site(dallas).save({ view: listed, at: Date.now() });
  memory.site(dallas).details.people.set(sam.id, sam);
  return memory;
};

export const shows: Record<string, Scene> = {
  "people: asking": async (look) => list(look, { api: { list: never } }).show(),
  "people: a company Admin": async (look) => list(look).show(),
  "people: an Admin of one site": async (look) =>
    list(look, {
      props: { view: siteAdmin },
      api: { list: async () => ok(listedAtDallas) },
    }).show(),
  "people: someone who may add nobody": async (look) =>
    list(look, {
      props: { view: session(null, { D02: ["Technician"] }) },
    }).show(),
  "people: found": async (look) =>
    after(list(look), ["Filter name or email", "wh"]),
  "people: nobody found": async (look) =>
    after(list(look), ["Filter name or email", "zz"]),
  "people: no signal, the list saved": async (look) =>
    list(look, {
      props: { ...offline.props, memory: withSaved() },
      api: { list: async () => away },
    }).show(),
  "people: no signal, nothing saved": async (look) =>
    list(look, { ...offline, api: { list: async () => away } }).show(),
  "people: failed, the list saved": async (look) =>
    list(look, {
      props: { memory: withSaved() },
      api: { list: async () => failed },
    }).show(),
  "people: failed, nothing saved": async (look) =>
    list(look, { api: { list: async () => failed } }).show(),
  "people: agents": async (look) => after(list(look), "Agents"),
  "people: no agent found": async (look) =>
    after(list(look), "Agents", ["Find agent", "zz"]),
  "people: no agents": async (look) =>
    after(
      list(look, { api: { list: async () => ok({ ...listed, agents: [] }) } }),
      "Agents",
    ),
  "people: what each role may do": async (look) => after(list(look), "Roles"),
  "people: a permission found": async (look) =>
    after(list(look), "Roles", ["Find a permission", "purchase"]),
  "people: no permission found": async (look) =>
    after(list(look), "Roles", ["Find a permission", "zz"]),
  "people: not allowed any more": async (look) =>
    list(look, {
      api: { list: async () => no({ error: "not_allowed" }) },
    }).show(),

  "person: asking": async (look) =>
    person(look, sam, { api: { detail: never } }).show(),
  "person: active, a company Admin": async (look) => person(look, sam).show(),
  "person: active, an Admin of Dallas": async (look) =>
    person(look, atDallas(sam)).show(),
  "person: active, someone who may change nothing": async (look) =>
    person(look, readOnly(sam)).show(),
  "person: yourself": async (look) => person(look, lena).show(),
  "person: no signal": async (look) => {
    const memory = withSaved();
    return person(look, sam, { props: { live: false, memory } }).show();
  },
  "person: invited": async (look) => person(look, grace).show(),
  "person: invited, someone who may change nothing": async (look) =>
    person(look, readOnly(grace)).show(),
  "person: invited, the link ran out": async (look) =>
    person(look, iris).show(),
  "person: the link ran out, someone who may change nothing": async (look) =>
    person(look, readOnly(iris)).show(),
  "person: locked out": async (look) => person(look, omar).show(),
  "person: locked out, someone who may change nothing": async (look) =>
    person(look, readOnly(omar)).show(),
  "person: locked out, no signal": async (look) => {
    const memory = newPeopleMemory();
    memory.site(dallas).details.people.set(omar.id, omar);
    return person(look, omar, { props: { live: false, memory } }).show();
  },
  "person: unlocked": async (look) => after(person(look, omar), "Unlock now"),
  "person: access ended": async (look) => person(look, ruth).show(),
  "person: access ended, mail on": async (look) =>
    person(look, ruth, { api: { mailOn: async () => true } }).show(),
  "person: access ended, someone who may change nothing": async (look) =>
    person(look, readOnly(ruth)).show(),
  "person: a guest": async (look) => person(look, nora).show(),
  "person: a guest whose last day passed": async (look) =>
    person(look, endedGuest("end_date")).show(),
  "person: a guest whose last work closed": async (look) =>
    person(look, endedGuest("last_work_closed")).show(),
  "person: a guest someone ended": async (look) =>
    person(look, endedGuest("ended_by_person")).show(),
  "person: a guest who ended before Hum kept why": async (look) =>
    person(look, endedGuest(null)).show(),
  "person: a guest to restore, no signal": async (look) => {
    const memory = newPeopleMemory();
    const who = endedGuest("end_date");
    memory.site(dallas).details.people.set(who.id, who);
    return person(look, who, { props: { live: false, memory } }).show();
  },
  "person: with what changed": async (look) =>
    person(look, sam, { props: { audit } }).show(),
  "person: reset link shared": async (look) =>
    after(person(look, omar), "Copy password reset link"),
  "person: a new link in the mail": async (look) =>
    after(
      person(look, omar, {
        api: { issueLink: async () => ok(link(omar, omar.email, "reset")) },
      }),
      "Copy password reset link",
    ),
  "person: ending access": async (look) =>
    after(person(look, sam), "End access"),
  "person: ending access, only roles here": async (look) =>
    after(person(look, grace), "End access"),
  "person: access just ended": async (look) =>
    after(person(look, sam), "End access", "End access"),
  "person: roles changed": async (look) =>
    after(
      person(look, omar),
      "Dallas Plant 02, Supervisor",
      roleLine("Planner"),
      "Save",
    ),
  "person: roles somebody else changed first": async (look) =>
    after(
      person(look, omar, {
        api: { changeRoles: async () => no({ error: "roles_changed" }) },
      }),
      "Dallas Plant 02, Supervisor",
      roleLine("Planner"),
      "Save",
    ),
  "person: a role to give at another site": async (look) =>
    after(person(look, grace), "Give a role at Tulsa Plant 01"),
  "person: the last Admin": async (look) =>
    after(
      person(look, sam, {
        api: { endAccess: async () => no({ error: "last_admin" }) },
      }),
      "End access",
      "End access",
    ),

  "roles: a site's": async (look) =>
    rolesSheet(look, omar, {
      scope: "site",
      site_id: dallas,
      adding: false,
      from: ["Supervisor"],
      roles: ["Supervisor"],
    }).show(),
  "roles: a site's, changed": async (look) =>
    rolesSheet(look, omar, {
      scope: "site",
      site_id: dallas,
      adding: false,
      from: ["Supervisor"],
      roles: ["Planner", "Supervisor"],
    }).show(),
  "roles: a site's, for a company Manager": async (look) =>
    rolesSheet(look, sam, {
      scope: "site",
      site_id: dallas,
      adding: false,
      from: ["Planner"],
      roles: ["Planner"],
    }).show(),
  "roles: a site they have none at": async (look) =>
    rolesSheet(look, grace, {
      scope: "site",
      site_id: tulsa,
      adding: true,
      from: [],
      roles: [],
    }).show(),
  "roles: Requester picked over others": async (look) =>
    after(
      person(look, omar),
      "Dallas Plant 02, Supervisor",
      roleLine("Requester"),
    ),
  "roles: a site's, saving": async (look) =>
    rolesSheet(
      look,
      omar,
      {
        scope: "site",
        site_id: dallas,
        adding: false,
        from: ["Supervisor"],
        roles: ["Planner"],
      },
      { busy: true },
    ).show(),
  "roles: a site's, no signal": async (look) =>
    rolesSheet(
      look,
      omar,
      {
        scope: "site",
        site_id: dallas,
        adding: false,
        from: ["Supervisor"],
        roles: ["Planner"],
      },
      { live: false },
    ).show(),
  "roles: the company's": async (look) =>
    rolesSheet(look, sam, {
      scope: "company",
      from: "Manager",
      role: "Manager",
    }).show(),
  "roles: the company's, none yet": async (look) =>
    rolesSheet(look, omar, { scope: "company", from: null, role: null }).show(),
  "roles: the company's, for a Requester": async (look) =>
    rolesSheet(look, iris, {
      scope: "company",
      from: null,
      role: "Manager",
    }).show(),

  "add: first": async (look) => adding(look).show(),
  "add: mail on": async (look) =>
    adding(look, { api: { mailOn: async () => true } }).show(),
  "add: one site, no company role to give": async (look) =>
    adding(look, {
      props: { sites: [D02], mayGiveCompanyRole: false },
    }).show(),
  "add: no signal": async (look) =>
    adding(look, { props: { live: false } }).show(),
  "add: nothing filled in": async (look) => after(adding(look), "Add person"),
  "add: a role, another site and a company role": async (look) =>
    after(
      adding(look),
      roleLine("Technician"),
      "Give a role at another site",
      "Give a company-level role",
      { last: roleLine("Manager") },
    ),
  "add: Requester picked over others": async (look) =>
    after(adding(look), roleLine("Technician"), roleLine("Requester")),
  "add: saving": async (look) =>
    after(adding(look, { api: { add: never } }), ...filled, "Add person"),
  "add: failed": async (look) =>
    after(
      adding(look, { api: { add: async () => failed } }),
      ...filled,
      "Add person",
    ),
  "add: an email Hum doesn't take": async (look) =>
    after(
      adding(look, {
        api: {
          add: async () =>
            no({ error: "invalid", field: "email", problem: "bad_email" }),
        },
      }),
      ...filled,
      "Add person",
    ),
  "add: the email is someone's here": async (look) =>
    after(
      adding(look, {
        api: {
          add: async () => no({ error: "email_taken", person: taken(sam) }),
        },
      }),
      ...filled,
      "Add person",
    ),
  "add: the email is someone's whose access ended": async (look) =>
    after(
      adding(look, {
        api: {
          add: async () => no({ error: "email_taken", person: taken(ruth) }),
        },
      }),
      ...filled,
      "Add person",
    ),
  "add: the email is taken, and Hum may not say by whom": async (look) =>
    after(
      adding(look, { api: { add: async () => no({ error: "email_taken" }) } }),
      ...filled,
      "Add person",
    ),

  "added: a new person": async (look) =>
    added(look, { result: link(grace, null) }).show(),
  "added: a new person, mail on": async (look) =>
    added(look, { result: link(grace, grace.email) }).show(),
  "added: nobody else to add": async (look) =>
    added(look, { result: link(grace, null), onAddAnother: undefined }).show(),
  "added: shared": async (look) =>
    after(added(look, { result: link(grace, null) }), "Copy invite link"),
  "added: restored": async (look) =>
    added(look, {
      via: "restored",
      result: link({ ...ruth, access: "active", ended: null }, null, "reset"),
    }).show(),
  "added: a new link, mail on": async (look) =>
    added(look, {
      via: "link",
      result: link(omar, omar.email, "reset"),
    }).show(),

  "sites: asking": async (look) =>
    sites(look, companyAdmin, { api: { list: never } }).show(),
  "sites: a company Admin": async (look) => sites(look, companyAdmin).show(),
  "sites: an Admin of Dallas": async (look) => sites(look, siteAdmin).show(),
  "sites: someone who may change nothing": async (look) =>
    sites(look, session("Manager", { D02: ["Manager"], T01: [] })).show(),
  "sites: no signal": async (look) =>
    sites(look, companyAdmin, {
      ...offline,
      api: { list: async () => away },
    }).show(),
  "sites: failed": async (look) =>
    sites(look, companyAdmin, {
      api: { list: async () => failed },
    }).show(),
  "sites: one site, with what changed": async (look) => {
    const one = { ...siteAdmin, sites: siteAdmin.sites.slice(0, 1) };
    return sites(look, one, { props: { audit } }).show();
  },
  "site: new": async (look) => after(sites(look, companyAdmin), "New site"),
  "site: open": async (look) =>
    sites(look, companyAdmin, { props: { initialSiteId: dallas } }).show(),
  "site: open, no signal": async (look) => {
    const screen = sites(look, companyAdmin, {
      props: { initialSiteId: dallas },
    });
    await screen.show();
    return screen.show({ connection: "offline" });
  },
  "site: a name missing": async (look) =>
    after(
      sites(look, companyAdmin, { props: { initialSiteId: dallas } }),
      ["Name", ""],
      "Save",
    ),
  "site: not saved": async (look) =>
    after(
      sites(look, companyAdmin, {
        props: { initialSiteId: dallas },
        api: { update: async () => failed },
      }),
      ["Name", "Dallas Plant 2"],
      "Save",
    ),
  "site: partly saved": async (look) =>
    after(
      sites(look, companyAdmin, {
        props: { initialSiteId: dallas },
        api: { update: async () => away },
      }),
      ["Name", "Dallas Plant 2"],
      ["Backlog limit (work orders)", "50"],
      "Save",
    ),
  "site: refused": async (look) =>
    after(
      sites(look, companyAdmin, {
        props: { initialSiteId: dallas },
        api: { update: async () => siteNo({ error: "not_allowed" }) },
      }),
      ["Name", "Dallas Plant 2"],
      "Save",
    ),
  "site: a code another site has": async (look) =>
    after(
      sites(look, companyAdmin, {
        props: { initialSiteId: dallas },
        api: {
          update: async () =>
            siteNo({ error: "code_taken", taken_by: "Tulsa Plant 01" }),
        },
      }),
      ["Short code", "T01"],
      "Save",
    ),
  "site: saving": async (look) =>
    after(
      sites(look, companyAdmin, {
        props: { initialSiteId: dallas },
        api: { update: never },
      }),
      ["Name", "Dallas Plant 2"],
      "Save",
    ),
  "site: the limits not loaded": async (look) =>
    sites(look, companyAdmin, {
      props: { initialSiteId: dallas },
      limits: { read: async () => failed },
    }).show(),
  "site: picking a currency": async (look) =>
    after(
      sites(look, companyAdmin, { props: { initialSiteId: dallas } }),
      "Currency, US dollar (USD)",
    ),

  ...Object.fromEntries(
    roles.map((role) => [
      `more: ${role}`,
      async (look: Look) => morePerson(look, role).show(),
    ]),
  ),
  "more: company Manager": async (look) =>
    morePerson(look, "Manager", "Manager").show(),
  "more: company Admin": async (look) =>
    morePerson(look, "Admin", "Admin").show(),
  "more: everything it can lead with": async (look) =>
    morePerson(look, "Admin", "Admin", {
      mayBuy: true,
      pms: true,
    }).show(),
  "more: an Inbox with news": async (look) =>
    morePerson(look, "Technician", null, {
      badge: { count: 3, tone: "accent" },
    }).show(),
  "more: a guest": async (look) => guestAccount(look).show(),
};
