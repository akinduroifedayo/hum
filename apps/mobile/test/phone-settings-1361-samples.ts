import { mock } from "node:test";
import {
  type AgentDetail,
  type AgentRow,
  type AiSettingsView,
  aiFeatures,
  DEFAULT_SITE_MEDIA,
  DEFAULT_SITE_REQUESTS,
  type OtherCostCategories,
  type SiteDetails,
} from "@hum/session";
import type { SiteLabour } from "../src/labour/api.ts";
import type { Look } from "./draw-part.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import {
  answer,
  answers,
  at,
  chooseDay,
  opened,
  type Reply,
  type Routes,
  SERVER,
  SITE,
  sent,
} from "./phone-settings-1361-draw.ts";

// An invented agent, AI provider and labour rates at an invented plant, and
// every screen of them in each state a person can meet.

type Show = (look: Look) => Promise<string[]>;
const noSignal = { connection: "offline" };
const ok = (body: unknown): Reply => ({ body });
const failed: Reply = { status: 500, body: {} };
const refusal = (error: string, status = 403): Reply => ({
  status,
  body: { error },
});

// ---------------------------------------------------------------- agents

const DP02 = { id: SITE.id, code: "DP02", name: SITE.name };
const FW1 = { id: "s-2", code: "FW1", name: "Fort Worth 1" };
const NAME = "Plant Copilot";

const agent = (over: Partial<AgentDetail> = {}): AgentDetail => ({
  id: "a-1",
  name: NAME,
  acts_for: null,
  added_by: "Priya Natarajan",
  added_at: "2026-12-02T16:00:00Z",
  company_role: "Viewer",
  sites: [
    { ...DP02, roles: ["Planner", "Storekeeper"], may_edit: true },
    { ...FW1, roles: [], may_edit: true },
  ],
  keys: [
    {
      id: "k-1",
      last_four: "7Q2m",
      issued_at: "2026-12-02T16:00:00Z",
      issued_by_name: "Priya Natarajan",
      last_used_at: "2026-12-09T14:12:00Z",
    },
  ],
  revoked: null,
  may_act: true,
  may_edit_company_role: true,
  addable_sites: [],
  sign_in_sites: [DP02.id],
  admins: { sites: [DP02], hidden_sites: 0, company: false, yours: [DP02] },
  read_only: null,
  grants: [],
  activity: {
    last_change: {
      kind: "proposed",
      id: "p-1",
      work_order_id: "wo-1",
      code: "WO-1042",
      fields: ["scheduled_day", "estimated_hours"],
      at: "2026-12-09T14:12:00Z",
      outcome: null,
    },
    recent: [
      {
        kind: "wrote",
        id: "e-9",
        work_order_id: "wo-2",
        code: "WO-1051",
        fields: ["scheduled_day"],
        at: "2026-12-09T14:12:00Z",
        outcome: null,
      },
      {
        kind: "proposed",
        id: "p-1",
        work_order_id: "wo-1",
        code: "WO-1042",
        fields: ["scheduled_day", "estimated_hours"],
        at: "2026-12-08T14:12:00Z",
        outcome: { state: "confirmed", by_name: "Priya Natarajan" },
      },
    ],
  },
  ...over,
});
const [key] = agent().keys;
if (!key) throw new Error("the sample agent has a key");
const secondKey = {
  ...key,
  id: "k-2",
  last_four: "x4Tz",
  last_used_at: null,
};
/** An Admin at another site: the server says who may act. */
const elsewhere = {
  may_act: false,
  admins: { sites: [DP02], hidden_sites: 1, company: false, yours: [FW1] },
};
const reads = { at: "2026-12-09T14:05:00Z", by_name: "Priya Natarajan" };
const endedPerson = {
  id: "p-9",
  name: "Lena Ortiz",
  access_ended_at: "2026-12-07T16:00:00Z",
};

const row = (over: Partial<AgentRow> = {}): AgentRow => ({
  id: "a-1",
  name: NAME,
  acts_for: null,
  company_role: "Viewer",
  roles: ["Planner"],
  key_endings: ["7Q2m"],
  may_act: true,
  read_only: false,
  grant_count: 2,
  ...over,
});

type Answered = "never" | "unreachable" | AgentDetail | { error: string };
const outcome = (value: Answered) =>
  value === "never"
    ? new Promise(() => {})
    : Promise.resolve(
        value === "unreachable"
          ? { kind: "unreachable" }
          : "error" in value
            ? { kind: "refused", error: value }
            : { kind: "ok", value },
      );
const showAgent = async (
  look: Look,
  detail: Answered,
  {
    live = true,
    saved = [],
    revoked = agent({
      keys: [],
      revoked: { at: "2026-12-09T15:00:00Z", by_name: "Sam Whitaker" },
    }),
    switched = agent({ read_only: reads }),
    trail = true,
  }: {
    live?: boolean;
    saved?: AgentDetail[];
    revoked?: Answered;
    switched?: Answered;
    trail?: boolean;
  } = {},
) => {
  answers({});
  const tell =
    (name: string) =>
    (...said: unknown[]) =>
      void sent.push({ call: name, body: said });
  const answered = (value: Answered) =>
    outcome(
      value === "never" || value === "unreachable" || "error" in value
        ? value
        : ({ agent: value } as never),
    );
  const screen = opened("agents/AgentScreen.tsx", "AgentScreen", look, {
    id: "a-1",
    row: row(),
    site: SITE,
    live,
    saved: new Map(saved.map((each) => [each.id, each])),
    api: {
      detail: () => outcome(detail),
      revoke: (...args: unknown[]) => {
        tell("revoke")(...args);
        return answered(revoked);
      },
      readOnly: (...args: unknown[]) => {
        tell("readOnly")(...args);
        return answered(switched);
      },
    },
    onRefused: tell("onRefused"),
    onUnreachable: tell("onUnreachable"),
    onChanged: tell("onChanged"),
    onLost: tell("onLost"),
    onBack: tell("onBack"),
    onOpenTrail: trail ? tell("onOpenTrail") : null,
  });
  await screen.with({});
  mock.timers.tick(400);
  return screen.with({});
};
const agentShown =
  (detail: Answered, setup?: Parameters<typeof showAgent>[2]): Show =>
  async (look) =>
    (await showAgent(look, detail, setup)).says();
const revoking =
  (choice: string, revoked?: Answered): Show =>
  async (look) => {
    const screen = await showAgent(look, agent(), revoked ? { revoked } : {});
    await screen.tap("Revoke key");
    answer(choice);
    return (await screen.with({})).says();
  };
const rows =
  (name: string, props: Record<string, unknown>): Show =>
  async (look) =>
    heard(at("agents/ui.tsx", name, look)(props));

export const agentShows: Record<string, Show> = {
  Agent: agentShown(agent({ keys: [key, secondKey] })),
  "Agent, an Admin who may not act": agentShown(agent(elsewhere)),
  "Agent, read-only on": agentShown(agent({ read_only: reads })),
  "Agent, read-only on, may not act": agentShown(
    agent({ ...elsewhere, read_only: reads }),
  ),
  "Agent, acts for someone": agentShown(
    agent({ acts_for: { ...endedPerson, access_ended_at: null } }),
  ),
  "Agent, its person's access ended": agentShown(
    agent({ acts_for: endedPerson }),
  ),
  "Agent, key revoked": agentShown(
    agent({
      keys: [],
      revoked: { at: "2026-12-09T14:52:00Z", by_name: "Priya Natarajan" },
    }),
  ),
  "Agent, no roles and nothing done yet": agentShown(
    agent({
      company_role: null,
      sites: [],
      keys: [secondKey],
      activity: { last_change: null, recent: [] },
    }),
  ),
  "Agent, from an older server": agentShown(
    agent({ read_only: undefined, grants: undefined, activity: undefined }),
  ),
  "Agent, for a reader without the trail": agentShown(agent(), {
    trail: false,
  }),
  "Agent, loading": agentShown("never"),
  "Agent, not loaded": agentShown({ error: "server_error" }),
  "Agent, no signal": agentShown("unreachable", {
    live: false,
    saved: [agent()],
  }),
  "Agent, no signal, nothing saved": agentShown("unreachable", { live: false }),
  "Agent, access lost": agentShown({ error: "session_ended" }),
  "Agent, revoke asked and kept": revoking("Keep key"),
  "Agent, revoked now": revoking("Revoke key"),
  "Agent, being revoked": revoking("Revoke key", "never"),
  "Agent, revoke refused": revoking("Revoke key", { error: "not_allowed" }),
  "Agent, revoke with no answer": revoking("Revoke key", "unreachable"),
  "Agent, read-only switched on": async (look) =>
    (await (await showAgent(look, agent())).tap("Read-only")).says(),
  "Agent, read-only not saved": async (look) =>
    (
      await (
        await showAgent(look, agent(), { switched: { error: "server_error" } })
      ).tap("Read-only")
    ).says(),
  "Agents in People, one": rows("AgentRowView", { row: row(), onPress() {} }),
  "Agents in People, an integration": rows("AgentRowView", {
    row: row({ name: "Line Watch", kind: "integration" }),
    onPress() {},
  }),
  "Agents in People, read-only": rows("AgentRowView", {
    row: row({ read_only: true }),
    onPress() {},
  }),
  "Agents in People, key off": rows("AgentRowView", {
    row: row({ acts_for: endedPerson }),
    onPress() {},
  }),
  "Agents in People, key revoked": rows("AgentRowView", {
    row: row({ key_endings: [], grant_count: null as never }),
    onPress() {},
  }),
  "Agents in People, can't be opened": rows("AgentRowView", { row: row() }),
  "Agents in People, none": rows("AgentsEmpty", {}),
};

// ---------------------------------------------------------------- AI

export const AI = `/api/sites/${SITE.id}/ai`;
const SAMPLE = { id: "sample-ai", label: "Sample AI" };
export const ai = (over: Partial<AiSettingsView> = {}): AiSettingsView => ({
  site_id: SITE.id,
  install: "self_host",
  version: 3,
  mode: "own_key",
  resume_mode: null,
  status: { kind: "ready", provider: SAMPLE },
  features: Object.fromEntries(
    aiFeatures.map((f) => [f, f !== "week_drafts"]),
  ) as AiSettingsView["features"],
  saved: { mode: "own_key", profile: SAMPLE, secret: { last4: "3F9a" } },
  catalog: {
    managed: null,
    providers: [SAMPLE],
    agents: [],
    local_servers: [],
  },
  import_disclosure: null,
  ...over,
});
const aiOff = ai({
  mode: "off",
  resume_mode: "own_key",
  status: { kind: "off" },
});
const site = (over: Partial<SiteDetails> = {}): SiteDetails => ({
  id: SITE.id,
  code: "DP02",
  name: SITE.name,
  time_zone: SITE.time_zone,
  currency: "USD",
  people: 12,
  created_at: "2026-12-01T00:00:00Z",
  created_by: null,
  roles: ["Admin"],
  may_edit: true,
  media: DEFAULT_SITE_MEDIA,
  requests: DEFAULT_SITE_REQUESTS,
  requesters: 0,
  ...over,
});
const KEPT = {
  features: aiFeatures.map((feature, i) => ({
    feature,
    on: true,
    kept:
      i === 0
        ? { days: 28, drafted: 40, confirmed: 31, edited: 6, cleared: 3 }
        : null,
    proposals:
      feature === "pm_interval_proposals"
        ? { days: 28, approved: 4, dismissed: 2 }
        : undefined,
  })),
};
export const aiRoutes = (routes: Routes = {}): Routes => ({
  [`GET ${AI}`]: ok(ai()),
  [`GET /api/sites/${SITE.id}/ai-acceptance?features=import_matching,rule_drafts,first_week_suggestions`]:
    ok(KEPT),
  "GET /api/sites": ok({ sites: [site()], may_create: true }),
  ...routes,
});
export const showAi = async (
  look: Look,
  routes: Routes = {},
  props: Record<string, unknown> = {},
  name = "AiSettingsScreen",
) => {
  answers(aiRoutes(routes));
  const screen = opened(`ai/${name}.tsx`, name, look, {
    site: { id: SITE.id, name: SITE.name },
    server: SERVER,
    token: "fixture-token",
    connection: "online",
    onRead: () => {},
    onChanged: () => {},
    onLost: () => {},
    onClose: () => {},
    ...props,
  });
  return screen.with({});
};
/** Each set of settings the screen reports, with one feature then switched. */
export async function aiSaid(look: Look): Promise<AiSettingsView[]> {
  const said: AiSettingsView[] = [];
  const off = ai({ features: { ...ai().features, ask_hum: false } });
  const screen = await showAi(
    look,
    { [`PATCH ${AI}/features`]: ok(off) },
    { onRead: (view: AiSettingsView) => said.push(view) },
  );
  await screen.tap("Ask Hum");
  return said;
}
const aiShown =
  (routes?: Routes, props?: Record<string, unknown>): Show =>
  async (look) =>
    (await showAi(look, routes, props)).says();
const aiTapped =
  (routes: Routes, ...taps: string[]): Show =>
  async (look) =>
    (await (await showAi(look, routes)).tap(...taps)).says();
const aiRead =
  (routes?: Routes, props?: Record<string, unknown>): Show =>
  async (look) =>
    (await showAi(look, routes, props, "AiFeaturesScreen")).says();

export const aiShows: Record<string, Show> = {
  "AI settings": aiShown(),
  "AI settings, off": aiShown({ [`GET ${AI}`]: ok(aiOff) }),
  "AI settings, import matching off": aiShown({
    [`GET ${AI}`]: ok(
      ai({ features: { ...ai().features, import_matching: false } }),
    ),
  }),
  "AI settings, provider not reached": aiShown({
    [`GET ${AI}`]: ok(
      ai({
        status: {
          kind: "unavailable",
          reason: "unreachable",
          provider: SAMPLE,
        },
      }),
    ),
  }),
  "AI settings, loading": aiShown({ [`GET ${AI}`]: "waits" }),
  "AI settings, not loaded": aiShown({ [`GET ${AI}`]: failed }),
  "AI settings, no signal": aiShown({}, noSignal),
  "AI settings, signal lost": async (look) =>
    (await (await showAi(look)).with(noSignal)).says(),
  "AI settings, role changed": aiShown({
    [`GET ${AI}`]: refusal("not_allowed"),
  }),
  "AI settings, recordings not loaded": aiShown({ "GET /api/sites": failed }),
  "AI settings, recordings kept until confirmed": aiShown({
    "GET /api/sites": ok({
      sites: [
        site({
          media: {
            ...DEFAULT_SITE_MEDIA,
            recording_keep: "confirmed" as never,
            recording_keep_days: null,
          },
        }),
      ],
      may_create: true,
    }),
  }),
  "AI settings, a site they may not edit": aiShown({
    "GET /api/sites": ok({
      sites: [site({ may_edit: false })],
      may_create: false,
    }),
  }),
  "AI settings, a feature turned off": aiTapped(
    {
      [`PATCH ${AI}/features`]: ok(
        ai({ features: { ...ai().features, ask_hum: false } }),
      ),
    },
    "Ask Hum",
  ),
  "AI settings, a feature not saved": aiTapped(
    { [`PATCH ${AI}/features`]: failed },
    "Ask Hum",
  ),
  "AI settings, turned off": aiTapped(
    { [`POST ${AI}/provider`]: ok(aiOff) },
    "AI at this site",
  ),
  "AI settings, changed by someone else": aiTapped(
    { [`POST ${AI}/provider`]: refusal("version_conflict", 409) },
    "AI at this site",
  ),
  "AI settings, new days": async (look) =>
    (await (await showAi(look)).type("Days kept", "30")).says(),
  "AI settings, wrong days": async (look) => {
    const screen = await showAi(look);
    await screen.type("Days kept", "0");
    return (await screen.tap("Save")).says();
  },
  "AI settings, days saved": async (look) => {
    const media = { ...DEFAULT_SITE_MEDIA, recording_keep_days: 30 };
    const screen = await showAi(look, {
      [`PATCH /api/sites/${SITE.id}`]: ok(site({ media })),
    });
    await screen.type("Days kept", "30");
    return (await screen.tap("Save")).says();
  },
  "AI settings, days not saved": async (look) => {
    const screen = await showAi(look, {
      [`PATCH /api/sites/${SITE.id}`]: failed,
    });
    await screen.type("Days kept", "30");
    return (await screen.tap("Save")).says();
  },
  "AI settings, site language": async (look) => {
    const screen = await showAi(look);
    await screen.tap("Site language, English");
    return screen.sheet();
  },
  "AI features, for a Manager": aiRead(),
  "AI features, for a Manager, off": aiRead({ [`GET ${AI}`]: ok(aiOff) }),
  "AI features, for a Manager, loading": aiRead({ [`GET ${AI}`]: "waits" }),
  "AI features, for a Manager, not loaded": aiRead({ [`GET ${AI}`]: failed }),
  "AI features, for a Manager, no signal": aiRead({}, noSignal),
};

// ---------------------------------------------------------------- labour

const LUIS = "00000000-0000-4000-8000-000000000002";
export const LABOUR = `/api/sites/${SITE.id}/labour`;
const OTHER = `/api/sites/${SITE.id}/other-cost-categories`;
export const labour = (over: Partial<SiteLabour> = {}): SiteLabour => ({
  currency: "USD",
  time_zone: SITE.time_zone,
  setting: {
    version: 2,
    labour_cost_open: false,
    categories: [
      {
        key: "normal",
        name: "Normal",
        multiplier: "1",
        retired_at: null,
        retired_by: null,
      },
      {
        key: "overtime",
        name: "Overtime",
        multiplier: "1.5",
        retired_at: null,
        retired_by: null,
      },
      {
        key: "callout",
        name: "Call-out",
        multiplier: "2",
        retired_at: "2026-12-01T15:00:00Z",
        retired_by: "Ana Torres",
      },
    ],
  },
  people: [
    {
      person_id: LUIS,
      name: "Luis Ortega",
      guest: false,
      rate: "48.50",
      source: "person",
    },
    {
      person_id: "p-3",
      name: "Priya Natarajan",
      guest: false,
      rate: "42.00",
      source: "site_default",
    },
    {
      person_id: "p-4",
      name: "Riverside Electrical",
      guest: true,
      rate: "0.00",
      source: "none",
    },
  ],
  rates: [
    {
      kind: "site_default",
      person_id: null,
      rate: "42.00",
      from: "2026-12-01",
    },
    { kind: "person", person_id: LUIS, rate: "48.50", from: "2026-12-01" },
    { kind: "person", person_id: LUIS, rate: "52.00", from: "2027-01-04" },
  ],
  may_edit: true,
  ...over,
});
const otherCosts: OtherCostCategories = {
  version: 1,
  categories: [
    {
      key: "equipment_hire",
      name: "Equipment hire",
      retired_at: null,
      retired_by: null,
    },
    {
      key: "permit",
      name: "Permits",
      retired_at: "2026-12-01T15:00:00Z",
      retired_by: "Ana Torres",
    },
  ],
};
export const labourRoutes = (routes: Routes = {}): Routes => ({
  [`GET ${LABOUR}`]: ok(labour()),
  [`GET ${OTHER}`]: ok(otherCosts),
  ...routes,
});
const showLabour = async (
  look: Look,
  routes: Routes = {},
  props: Record<string, unknown> = {},
) => {
  answers(labourRoutes(routes));
  const screen = opened(
    "labour/LabourSettingsScreen.tsx",
    "LabourSettingsScreen",
    look,
    {
      site: { id: SITE.id, name: SITE.name },
      server: SERVER,
      token: "fixture-token",
      connection: "online",
      onChanged: () => {},
      onLost: () => {},
      onClose: () => {},
      ...props,
    },
  );
  return screen.with({});
};
type LabourScreen = Awaited<ReturnType<typeof showLabour>>;
export const labourShown =
  (
    routes: Routes = {},
    props: Record<string, unknown> = {},
    then: (screen: LabourScreen) => Promise<unknown> = async () => {},
  ): Show =>
  async (look) => {
    const screen = await showLabour(look, routes, props);
    await then(screen);
    return screen.says();
  };
const sentTo = (path: string, reply: Reply): Routes => ({ [path]: reply });
const RATE = `POST /api/sites/${SITE.id}/labour-rates`;
const SETTING = `PUT ${LABOUR}`;
export const reader: Routes = {
  [`GET ${LABOUR}`]: ok(labour({ may_edit: false })),
};

export const luis = "Luis Ortega, 52.00 USD from Mon 4 Jan 2027";
const rated = (routes: Routes, rate: string, name = luis): Show =>
  labourShown(routes, {}, async (screen) => {
    await screen.tap(name);
    await screen.type("Rate per hour", rate);
    await screen.tap("Save rate");
  });
const time = (
  routes: Routes = {},
  then?: (s: LabourScreen) => Promise<unknown>,
) =>
  labourShown(routes, {}, async (screen) => {
    await screen.tap("Overtime, × 1.5");
    await then?.(screen);
  });
const nameSaved = async (screen: LabourScreen) => {
  await screen.type("Category name", "Sunday");
  await screen.tap("Save");
};
const timeSheet = (query: string) =>
  `GET /api/sites/${SITE.id}/time-sheet?${query}`;
const month = "from=2026-12-01&to=2026-12-09";
const exported = (
  routes: Routes = {},
  then?: (s: LabourScreen) => Promise<unknown>,
  props: Record<string, unknown> = {},
) =>
  labourShown(routes, props, async (screen) => {
    await screen.tap("Export time sheets");
    await then?.(screen);
  });

const listShows: Record<string, Show> = {
  "Labour and cost": labourShown(),
  "Labour and cost, reader": labourShown(reader),
  "Labour and cost, reader, nothing opens": labourShown(
    reader,
    {},
    async (screen) => {
      for (const name of [
        luis,
        "Site default rate, 42.00 USD",
        "Overtime, × 1.5",
      ])
        await screen.tap(name).catch(() => {});
    },
  ),
  "Labour and cost, everyone sees it": labourShown({
    [`GET ${LABOUR}`]: ok(
      labour({ setting: { ...labour().setting, labour_cost_open: true } }),
    ),
  }),
  "Labour and cost, nobody yet": labourShown({
    [`GET ${LABOUR}`]: ok(labour({ people: [], rates: [] })),
  }),
  "Labour and cost, one found": labourShown({}, {}, (screen) =>
    screen.type("Find a person", "luis"),
  ),
  "Labour and cost, nobody found": labourShown({}, {}, (screen) =>
    screen.type("Find a person", "zz"),
  ),
  "Labour and cost, loading": labourShown({ [`GET ${LABOUR}`]: "waits" }),
  "Labour and cost, not loaded": labourShown({
    [`GET ${LABOUR}`]: refusal("bad_request", 400),
  }),
  "Labour and cost, no answer": labourShown({ [`GET ${LABOUR}`]: failed }),
  "Labour and cost, no signal": labourShown({}, noSignal),
  "Labour and cost, signal lost": labourShown({}, {}, (screen) =>
    screen.with(noSignal),
  ),
  "Labour and cost, role changed": labourShown({
    [`GET ${LABOUR}`]: refusal("role_refused"),
  }),
  "Labour and cost, other costs loading": labourShown({
    [`GET ${OTHER}`]: "waits",
  }),
  "Labour and cost, other costs not loaded": labourShown({
    [`GET ${OTHER}`]: refusal("bad_request", 400),
  }),
  "Labour and cost, other costs with no answer": labourShown({
    [`GET ${OTHER}`]: failed,
  }),
};
const rateShows: Record<string, Show> = {
  "A person's rate": labourShown({}, {}, (screen) => screen.tap(luis)),
  "The site's default rate": labourShown({}, {}, (screen) =>
    screen.tap("Site default rate, 42.00 USD"),
  ),
  "The guests' default rate": labourShown({}, {}, (screen) =>
    screen.tap("Default guest rate, Not set"),
  ),
  "A person's rate, its day": labourShown({}, {}, (screen) =>
    screen.tap(luis, "Applies from, Wed 9 Dec 2026"),
  ),
  "A person's rate, a wrong one": rated({}, "lots"),
  "A person's rate, saved": rated(sentTo(RATE, ok(labour())), "50"),
  "A person's rate, back to the default": rated(sentTo(RATE, ok(labour())), ""),
  "A person's rate, being saved": rated(sentTo(RATE, "waits"), "50"),
  "A person's rate, refused": rated(
    sentTo(RATE, refusal("labour_rate_backdated", 409)),
    "50",
  ),
  "A person's rate, no answer": rated(sentTo(RATE, "unreachable"), "50"),
  "A person's rate, role changed": rated(
    sentTo(RATE, refusal("labour_rate_role_refused")),
    "50",
  ),
  "A person's rate, no signal": labourShown({}, {}, async (screen) => {
    await screen.tap(luis);
    await screen.with(noSignal);
  }),
  "A person's rate, cancelled": labourShown({}, {}, (screen) =>
    screen.tap(luis, "Cancel"),
  ),
};
const settingShows: Record<string, Show> = {
  "A time category": time(),
  "A time category, saved": time(sentTo(SETTING, ok(labour())), nameSaved),
  "A time category, retired": time(sentTo(SETTING, ok(labour())), (screen) =>
    screen.tap(
      "Retired, Not offered for new entries. Entries that already use it keep it.",
      "Save",
    ),
  ),
  "A time category, no name": time({}, async (screen) => {
    await screen.type("Category name", " ");
    await screen.tap("Save");
  }),
  "A time category, same name": time(
    sentTo(SETTING, refusal("time_category_name_taken", 409)),
    nameSaved,
  ),
  "A time category, no answer": time(sentTo(SETTING, "unreachable"), nameSaved),
  "A time category, changed by someone else": time(
    sentTo(SETTING, refusal("labour_changed", 409)),
    nameSaved,
  ),
  "A time category, reloaded": time(
    sentTo(SETTING, refusal("labour_changed", 409)),
    async (screen) => {
      await nameSaved(screen);
      await screen.tap("Reload settings");
    },
  ),
  "A time category, role changed": time(
    sentTo(SETTING, refusal("role_refused")),
    nameSaved,
  ),
  "A time category, no signal": time({}, (screen) => screen.with(noSignal)),
  "The time category that stays": labourShown({}, {}, (screen) =>
    screen.tap("Normal, × 1 · Default"),
  ),
  "A new time category": labourShown({}, {}, (screen) =>
    screen.tap("Add category"),
  ),
  "Another cost": labourShown({}, {}, (screen) => screen.tap("Equipment hire")),
  "Another cost, saved": labourShown(
    sentTo(`PUT ${OTHER}`, ok(otherCosts)),
    {},
    async (screen) => {
      await screen.tap("Equipment hire");
      await screen.type("Category name", "Hired machines");
      await screen.tap("Save");
    },
  ),
  "A new other cost": labourShown({}, {}, (screen) =>
    screen.last("Add category"),
  ),
  "Who sees labour money": labourShown({}, {}, (screen) =>
    screen.tap("Managers and Admins only"),
  ),
  "Who sees labour money, saved": labourShown(
    sentTo(SETTING, ok(labour())),
    {},
    (screen) =>
      screen.tap(
        "Managers and Admins only",
        "Everyone who can read this site",
        "Save",
      ),
  ),
};
const exportShows: Record<string, Show> = {
  "Time sheets": exported(),
  "Time sheets, for a reader": exported(reader),
  "Time sheets, one person's, shared": exported(
    { [timeSheet(`${month}&person=${LUIS}`)]: { csv: "day\r\n9 Dec\r\n" } },
    (screen) => screen.tap("Luis Ortega", "Share CSV"),
  ),
  "Time sheets, being made": exported(
    { [timeSheet(month)]: "waits" },
    (screen) => screen.tap("Share CSV"),
  ),
  "Time sheets, nothing in them": exported(
    { [timeSheet(month)]: { csv: "day\r\n" } },
    (screen) => screen.tap("Share CSV"),
  ),
  "Time sheets, a wrong period": exported({}, async (screen) => {
    await screen.tap("From, Tue 1 Dec 2026");
    chooseDay("2026-12-20");
    await screen.tap("Share CSV");
  }),
  "Time sheets, no answer": exported(
    { [timeSheet(month)]: "unreachable" },
    (screen) => screen.tap("Share CSV"),
  ),
  "Time sheets, no signal": exported({}, (screen) => screen.with(noSignal)),
  "Time sheets, role changed": exported(
    { [timeSheet(month)]: refusal("role_refused") },
    (screen) => screen.tap("Share CSV"),
  ),
};

export const labourShows: Record<string, Show> = {
  ...listShows,
  ...rateShows,
  ...settingShows,
  ...exportShows,
};
