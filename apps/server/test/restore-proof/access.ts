import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import {
  type AiSetupMode,
  approvalRoles,
  labelToken,
  type Role,
  roles,
  siteToday,
  workTypes,
} from "@hum/session";
import { type Change, type Json, mediaDigest, sha256 } from "@hum/sync";
import { httpTransport } from "@hum/sync/device";
import {
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../../src/ai.ts";
import { createApp } from "../../src/app.ts";
import { createApprovalRulesService } from "../../src/approval-rules.ts";
import { sweepGuests } from "../../src/auth.ts";
import { createCloseOutDrafts } from "../../src/close-out-draft.ts";
import { createMediaService } from "../../src/media.ts";
import { createPmDraftsService } from "../../src/pm-ai-draft.ts";
import { REVIEW_UNDO_GRACE_MS } from "../../src/undo-time.ts";
import { type Device, type SyncHarness, services } from "../sync-harness.ts";
import { installOf } from "./answer.ts";

const HOUR = 3_600_000;
const PASSWORD = "ax-invented-pass phrase, five grey hens";
const UNKNOWN_EMAIL = "ax.nobody.here@example.test";

const profile = (id: string, label: string) => ({
  id,
  label,
  base_url: `https://${id}.example.test`,
  check_path: "/check",
  request_path: "/run",
  no_training: true,
});
const HUM_AI_SECRET_KEY = Buffer.alloc(32, "ax-synthetic").toString("base64");
const AI = parseAiConfig(
  {
    install: "cloud",
    managed: profile("ax-managed", "AX managed sample"),
    providers: [profile("ax-provider", "AX sample provider")],
    agents: [profile("ax-own-agent", "AX sample agent")],
  },
  { HUM_AI_MANAGED_KEY: "ax-synthetic-managed-key", HUM_AI_SECRET_KEY },
);
/** Only a self-hosted Hum offers an AI server on site. */
const SELF_HOSTED_AI = parseAiConfig(
  {
    install: "self_host",
    local_servers: [
      {
        ...profile("ax-local", "AX on-site server"),
        base_url: "http://127.0.0.1:9",
      },
    ],
  },
  { HUM_AI_SECRET_KEY },
);

const CLOSE_OUT_ANSWER = {
  transcript: "The gland was weeping. I repacked it and wiped down the base.",
  spoken_language: "en",
  problem: { key: "leaking" },
  cause: { key: "wear" },
  remedy: { key: "replaced" },
  parts_used: [{ name: "Gland packing 8 mm", quantity: 1 }],
  follow_up: { title: "AX Check the standby pump gland" },
};
const NOTHING_TYPED = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};
const PM_WORDS = "Grease the agitator bearing every month, about an hour.";
const quoted = (value: unknown, quote: string) => ({
  value,
  page: null,
  quote,
  heading: null,
  why: "You wrote it.",
});
const PM_ANSWER = {
  fields: {
    title: quoted("AX Grease the agitator bearing", "Grease the agitator"),
    interval_days: quoted(30, "every month"),
    estimated_hours: quoted(1, "about an hour"),
  },
  checklist: [],
  parts: [],
};

/** What a service answered, once it is not a refusal. */
function done<T>(answer: T): Exclude<T, { error: unknown }> {
  if (typeof answer === "object" && answer !== null)
    assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

const emailOf = (name: string) =>
  `${name.toLowerCase().replaceAll(" ", ".")}@example.test`;

const dayFromNow = (days: number) =>
  new Date(Date.now() + days * 24 * HOUR).toISOString().slice(0, 10);

/**
 * Adds the Access family (#1507): people and sign-in, agents, approval rules,
 * phone sync, AI settings and AI drafts, at nine invented sites named AX.
 */
export async function seedAccess(h: SyncHarness): Promise<void> {
  const hum = await openHum(h);
  await seedAiSettings(hum);
  const staff = await seedPeople(hum);
  await seedSchedule(hum, staff);
  const places = await seedPlaces(hum);
  await seedMoves(hum, places);
  const agent = await seedAgents(hum, staff, places);
  await seedMoreProposals(hum, staff, places, agent);
  await seedPhones(hum, staff, places);
  await seedCloseOutDrafts(hum, staff, places);
  await seedPmDrafts(hum, staff, places);
  // Last: no work order made above waits for an approval.
  await seedApprovalRules(hum, staff, places);
}

type Hum = Awaited<ReturnType<typeof openHum>>;
type Staff = Awaited<ReturnType<typeof seedPeople>>;
type Places = Awaited<ReturnType<typeof seedPlaces>>;

/**
 * Hum's own services over the harness's database, with a sample AI provider
 * and a clock of their own. Hum makes final every decision whose Undo is over,
 * at any site, whenever a phone syncs or a proposal is read. This clock runs an
 * hour behind, so that ends no other family's Undo; a decision meant to stay
 * inside its Undo is made an hour ahead.
 */
async function openHum(h: SyncHarness) {
  const { admin, appPool: pool } = h;
  const state = { aiDown: false, garbled: false, cutOff: false };
  let clock = Date.now() - HOUR;
  let sweepAt: number | null = null;
  const now = () => {
    const at = sweepAt ?? clock;
    sweepAt = null;
    return at;
  };
  const ai = {
    config: AI,
    fetch: (async (_url, init) => {
      if (!init?.body) return new Response(null, { status: 204 });
      if (state.aiDown) return new Response(null, { status: 503 });
      if (state.garbled) return Response.json({ transcript: 7 });
      const { feature } = JSON.parse(String(init.body));
      return Response.json(
        feature === "pm_drafts" ? PM_ANSWER : CLOSE_OUT_ANSWER,
      );
    }) satisfies typeof fetch,
  };
  const gateway = createAiGateway({ pool, ...ai });
  const { relay: _, ...all } = services(pool, undefined, undefined, now, ai);
  const appWith = (media: typeof all.media) =>
    createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: { ...all, media },
    });
  const app = appWith(all.media);
  // Hum stopping after a recording is saved and before its AI call.
  const stopping = appWith(
    createMediaService({
      pool,
      drafts: { ...all.closeOutDrafts, recordingVerified: async () => {} },
    }),
  );
  const site = async (name: string, code: string) => {
    const { id } = await h.createSite(name, []);
    done(await all.sites.update(admin, id, { code }));
    return id;
  };
  return {
    ...all,
    h,
    admin,
    state,
    settings: createAiService({ pool, ...ai }),
    selfHosted: createAiService({ pool, ...ai, config: SELF_HOSTED_AI }),
    /** Hum an hour on, when a draft that was cut off is due another look. */
    draftsLater: createCloseOutDrafts({
      pool,
      gateway,
      now: () => Date.now() + HOUR,
    }),
    pmDrafts: createPmDraftsService({
      pool,
      gateway,
      pms: all.pms,
      pagesOf: async () => ({ problem: "busy" }),
    }),
    approvals: createApprovalRulesService({ pool }),
    request: (url: string, init: RequestInit) =>
      (state.cutOff ? stopping : app).request(url, init),
    /** One signed-in call to the app; the caller checks its answer. */
    async call(
      token: string,
      path: string,
      body: object,
      method = "POST",
    ): Promise<unknown> {
      const res = await app.request(path, {
        method,
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      assert.ok(res.ok, `${path}: ${res.status} ${text}`);
      return JSON.parse(text);
    },
    /** Makes one decision an hour ahead. `sweeps`: making it first ends the Undos that are over. */
    async insideUndo(decide: () => Promise<unknown>, sweeps = false) {
      const behind = clock;
      clock = Date.now() + HOUR;
      if (sweeps) sweepAt = behind;
      done(await decide());
      clock = behind;
    },
    async endUndo() {
      clock += REVIEW_UNDO_GRACE_MS + 1;
      await all.sync.finalizeDue();
      await all.agentProposals.finalizeDue();
    },
    works: await site("AX Millrace Works", "AX1"),
    yard: await site("AX Kiln Yard", "AX2"),
    store: await site("AX Weir Store", "AX3"),
    depot: await site("AX Lime Depot", "AX4"),
    sluice: await site("AX Sluice Cabin", "AX5"),
    lock: await site("AX Lock Cottage", "AX6"),
    kiosk: await site("AX Quay Kiosk", "AX7"),
    boatyard: await site("AX Boat Shed", "AX8"),
    ropeWalk: await site("AX Rope Walk", "AX9"),
  };
}

/**
 * One site for each: own key in use, off, saved but unused, and none; the
 * site's own agent; and a server on site that takes a password. Four sites
 * turned AI off, each from another way of connecting.
 */
async function seedAiSettings({
  admin,
  settings,
  selfHosted,
  works,
  yard,
  store,
  depot,
  sluice,
  lock,
  kiosk,
  boatyard,
  ropeWalk,
}: Hum) {
  const connect = async (
    site: string,
    ending: string,
    mode: AiSetupMode = "own_key",
    profile_id = "ax-provider",
  ) =>
    done(
      await (mode === "local" ? selfHosted : settings).setProvider(
        admin,
        site,
        true,
        {
          version: 0,
          mode,
          profile_id,
          secret: `ax-synthetic-key-${ending}`,
        },
      ),
    ).version;
  await connect(works, "millrace-Q7MW");
  await connect(sluice, "sluice-T3RB", "own_agent", "ax-own-agent");
  await connect(lock, "lock-V8GN", "local", "ax-local");
  const turnOff = async (site: string, version: number) =>
    done(
      await settings.setProvider(admin, site, true, { version, mode: "off" }),
    );
  await turnOff(yard, await connect(yard, "kiln-Z4KY"));
  await turnOff(kiosk, 0);
  await turnOff(
    boatyard,
    await connect(boatyard, "shed-R2DB", "own_agent", "ax-own-agent"),
  );
  done(
    await selfHosted.setProvider(admin, ropeWalk, true, {
      version: await connect(ropeWalk, "rope-H5XC", "local", "ax-local"),
      mode: "off",
    }),
  );
  const unused = await connect(store, "weir-J9WS");
  done(
    await settings.setProvider(admin, store, true, {
      version: unused,
      mode: "on",
    }),
  );
  done(await settings.setFeature(admin, depot, "ask_hum", false));
}

async function seedPeople({ h, admin, auth, people, sites, works, lock }: Hum) {
  const setRoles = async (person: string, from: Role[], roles: Role[]) =>
    done(
      await people.changeRoles(admin, person, {
        scope: "site",
        site_id: works,
        from,
        roles,
      }),
    );
  // These five sign in on the harness's phones, so the harness adds them.
  const onPhone = async (name: string, ...roles: Role[]) => {
    const id = await h.person(name);
    await setRoles(id, [], roles);
    return id;
  };
  const staff = {
    planner: await onPhone("AX Nora Quill", "Planner"),
    supervisor: await onPhone("AX Idris Vane", "Supervisor"),
    technician: await onPhone("AX Tove Marsh", "Technician"),
    lead: await onPhone("AX Bram Holt", "Team lead", "Technician"),
    returned: await onPhone("AX Edda Vale", "Planner"),
  };

  // No service adds a person without inviting them yet, so this one is written
  // the way every service writes a person.
  await withActor(h.pool, admin, async (tx) => {
    const { rows } = await tx.client.query(
      "SELECT organisation_id FROM person WHERE id = $1",
      [admin],
    );
    await createRecord(tx, "person", { ...rows[0], name: "AX Sunniva Pell" });
  });

  const invite = async (
    name: string,
    roles: Role[],
    company_role: Role | null = null,
  ) => {
    const { person, link } = done(
      await people.add(admin, {
        name,
        email: emailOf(name),
        sites: roles.length > 0 ? [{ site_id: works, roles }] : [],
        company_role,
      }),
    );
    return { id: person.id, token: link.token };
  };
  const accept = async (token: string) => {
    const used = await people.useLink(token, PASSWORD, "web", randomUUID());
    assert.ok(used.ok);
  };
  const join = async (...invited: Parameters<typeof invite>) => {
    const { id, token } = await invite(...invited);
    await accept(token);
    return id;
  };
  await invite("AX Femi Stroud", ["Viewer"]);
  await join("AX Lena Frost", ["Admin"]);
  await join("AX Oona Birch", [], "Manager");
  // Invited to every site at once; none has signed in yet.
  for (const role of roles)
    if (role !== "Requester" && role !== "Manager" && role !== "Admin")
      await invite(`AX Group ${role}`, [], role);
  const left = await join("AX Piers Lund", [], "Admin");
  done(await people.endAccess(admin, left));
  const held: Role[] = ["Viewer", "Technician"];
  await setRoles(await join("AX Rhea Combe", held), held, []);

  // Wrong tries until Hum pauses sign-in, then a reset link.
  const forgetful = await join("AX Sil Darrow", ["Viewer"]);
  const guess = async (email: string) => {
    const tried = await auth.signIn({
      email,
      password: "ax-invented-pass guess",
      client: "web",
      device_id: "ax-front-office",
    });
    assert.ok(!tried.ok);
    return tried.error;
  };
  const lockOut = async (name: string) => {
    while ((await guess(emailOf(name))) !== "paused");
  };
  await lockOut("AX Sil Darrow");
  await guess(UNKNOWN_EMAIL);
  done(await people.issueLink(admin, forgetful));
  // Two more came back: an Admin unlocked one, and one chose a new password.
  const unlocked = await join("AX Una Reddy", ["Viewer"]);
  await lockOut("AX Una Reddy");
  done(await people.unlock(admin, unlocked));
  const renewed = await join("AX Wim Castor", ["Viewer"]);
  await lockOut("AX Wim Castor");
  await accept(done(await people.issueLink(admin, renewed)).link.token);

  const guest = async (name: string, ends_on: string, site = works) => {
    const invited = done(
      await people.inviteGuest(admin, site, {
        name,
        email: emailOf(name),
        ends_on,
      }),
    );
    await accept(invited.link.token);
    return invited.guest.id;
  };
  await guest("AX Mats Rigger", dayFromNow(30));
  done(
    await people.endAccess(
      admin,
      await guest("AX Ilse Lagger", dayFromNow(20)),
    ),
  );
  // Invited for today, while the site was set to the last time zone to end its
  // day. Once an Admin corrects the zone, that day is over, and Hum's own sweep
  // ends the guest's access.
  const keepTime = async (time_zone: string) =>
    done(await sites.update(admin, lock, { time_zone }));
  const [behind, ahead] = ["Pacific/Pago_Pago", "Pacific/Kiritimati"] as const;
  await keepTime(behind);
  await guest("AX Otto Scaffer", siteToday(new Date(), behind), lock);
  await keepTime(ahead);
  assert.equal(await sweepGuests(h.appPool), 1);
  return staff;
}

async function seedSchedule({ admin, workOrders, works }: Hum, staff: Staff) {
  const shift = async (
    name: string,
    turns: { days_of_week: number[] } | { cycle_pattern: boolean[] },
  ) =>
    done(
      await workOrders.createShift(admin, works, {
        name,
        start_time: "06:00",
        end_time: "14:00",
        rotation_kind: "days_of_week" in turns ? "weekly" : "cycle",
        days_of_week: null,
        cycle_pattern: null,
        effective_on: "2026-01-05",
        ...turns,
      }),
    );
  const days = await shift("AX Days", { days_of_week: [1, 2, 3, 4, 5, 6, 7] });
  await shift("AX Four on, two off", {
    cycle_pattern: [true, true, true, true, false, false],
  });
  const weekends = await shift("AX Weekends", { days_of_week: [6, 7] });
  done(
    await workOrders.updateShift(admin, works, weekends.id, {
      version: weekends.version,
      archived: true,
    }),
  );
  done(
    await workOrders.createCrew(admin, works, {
      name: "AX Wet End",
      shift_id: days.id,
      member_ids: [staff.lead, staff.technician],
      lead_ids: [staff.lead],
    }),
  );
  const relief = done(
    await workOrders.createCrew(admin, works, {
      name: "AX Relief",
      shift_id: null,
      member_ids: [staff.technician],
    }),
  );
  done(
    await workOrders.updateCrew(admin, works, relief.id, {
      version: relief.version,
      archived: true,
    }),
  );
}

async function seedPlaces({ h, admin, call, works, store, depot }: Hum) {
  const { token } = await h.signIn(admin);
  for (const [site, recording_keep] of [
    [store, "forever"],
    [depot, "until_confirmed"],
  ] as const)
    await call(token, `/api/sites/${site}`, { recording_keep }, "PATCH");
  const add = (table: "location" | "asset", fields: object) =>
    withActor(h.pool, admin, (tx) =>
      createRecord(tx, table, { site_id: works, ...fields }),
    ).then((made) => made.id);
  const place = (name: string) => add("location", { name });
  const pumpHouse = await place("AX Pump House");
  const equipment = (name: string) =>
    add("asset", { name, location_id: pumpHouse });
  return {
    pumpHouse,
    quay: await place("AX Quay"),
    loft: await place("AX Filter Loft"),
    walk: await place("AX Boiler Walk"),
    pump: await equipment("AX Slurry pump"),
    agitator: await equipment("AX Agitator"),
    hoist: await equipment("AX Chain hoist"),
    fan: await equipment("AX Roof fan"),
    motor: await equipment("AX Spare motor"),
    screen: await equipment("AX Grit screen"),
    sump: await add("asset", {
      name: "AX Sump pump",
      location_id: pumpHouse,
      make: "Invented Pumps",
      model: "S-1",
      serial_number: "AX-0550",
    }),
    scrapped: {
      open: await equipment("AX Old mixer"),
      noted: await equipment("AX Old hoist"),
      rejected: await equipment("AX Old fan"),
    },
  };
}

/** Equipment stored, moved with what is on it, retired each way and brought back. */
async function seedMoves(
  { h, admin, assets, works }: Hum,
  { pumpHouse, quay }: Places,
) {
  const reason = "Yard clearance";
  const pair = (name: string, part: string) =>
    withActor(h.pool, admin, async (tx) => {
      const add = async (name: string, parent_id: string | null) =>
        (
          await createRecord(tx, "asset", {
            site_id: works,
            location_id: pumpHouse,
            name,
            parent_id,
          })
        ).id;
      const parent = await add(name, null);
      return { parent, child: await add(part, parent) };
    });
  const act = async (
    asset: string,
    command: Parameters<typeof assets.command>[2],
  ) => done(await assets.command(admin, asset, command));

  const rig = await pair("AX Mobile rig", "AX Rig winch");
  await act(rig.parent, {
    kind: "move",
    from: { location_id: pumpHouse, parent_id: null },
    to: { location_id: quay, parent_id: null },
  });
  for (const [from, to] of [
    ["in_service", "out_of_service"],
    ["out_of_service", "in_storage"],
    ["in_storage", "in_service"],
  ] as const)
    await act(rig.parent, { kind: "state", from, to, reason });
  await act(rig.parent, {
    kind: "retire",
    reason,
    children: "retire",
    child_ids: [rig.child],
  });
  await act(rig.parent, { kind: "restore", reason });

  const stand = await pair("AX Test stand", "AX Stand lamp");
  await act(stand.parent, {
    kind: "retire",
    reason,
    children: "move_up",
    child_ids: [stand.child],
  });
}

const newOrder = (asset_id: string, title: string) => ({
  asset_id,
  location_id: null,
  title,
  work_type: "breakdown" as const,
  sub_type_id: null,
  description: null,
  estimated_hours: 2,
  urgency: "normal" as const,
});

async function addOrder(
  { workOrders, works }: Hum,
  { planner }: Staff,
  { pump }: Places,
  title: string,
) {
  const { detail } = done(
    await workOrders.create(planner, works, newOrder(pump, title)),
  );
  return detail.work_order;
}

/** Plans an order for Tove's next day shift, and starts it. */
async function startOrder(
  { workOrders, works }: Hum,
  { planner, technician }: Staff,
  id: string,
) {
  const { shifts } = done(await workOrders.setup(planner, works));
  done(
    await workOrders.update(planner, id, {
      lead_id: technician,
      scheduled_day: dayFromNow(1),
      scheduled_shift_id: shifts.find(({ name }) => name === "AX Days")?.id,
    }),
  );
  for (const [who, kind, from] of [
    [planner, "plan", "approved"],
    [planner, "schedule", "planned"],
    [technician, "start", "scheduled"],
  ] as const)
    done(await workOrders.command(who, id, { kind, from }));
}

/** Tove logs time and closes an order out, and Idris completes it, then may close it. */
async function finishOrder(
  hum: Hum,
  staff: Staff,
  id: string,
  until: "complete" | "closed" = "closed",
) {
  done(
    await hum.workOrders.logTime(staff.technician, id, {
      kind: "manual",
      started_at: new Date(Date.now() - 3 * HOUR).toISOString(),
      ended_at: new Date(Date.now() - 2.5 * HOUR).toISOString(),
    }),
  );
  const { closeout } = done(
    await hum.workOrders.editCloseOut(staff.technician, id, {
      problem: { key: "other", text: "Guard loose" },
      cause: { key: "wear", text: "Wear" },
      remedy: { key: "replaced", text: "Replaced part" },
      parts_used: [],
      note: "New bolts all round.",
    }),
  );
  const { problem, cause, remedy, parts_used, note } = closeout;
  done(
    await hum.workOrders.confirmCloseOut(staff.technician, id, {
      kind: "confirm",
      seen: { problem, cause, remedy, parts_used, note },
    }),
  );
  for (const [kind, from] of [
    ["complete", "in_progress"],
    ["close", "complete"],
  ] as const)
    if (from === "in_progress" || until === "closed")
      done(await hum.workOrders.command(staff.supervisor, id, { kind, from }));
}

async function seedAgents(hum: Hum, staff: Staff, places: Places) {
  const { admin, agents, agentProposals, works } = hum;
  const { planner } = staff;
  const sites = [{ site_id: works, roles: ["Planner" as const] }];
  const { agent: courier, key: courierKey } = done(
    await agents.add(admin, {
      kind: "integration",
      name: "AX Stock Courier",
      acts_for_id: planner,
      sites,
      company_role: null,
    }),
  );
  const integration = courier.id;
  for (const [action, on] of [
    ["editAssetsAndLocations", true],
    ["editWorkOrders", true],
    ["overridePriority", true],
    ["triageRequests", true],
    ["planWorkOrders", true],
    ["planWorkOrders", false],
  ] as const)
    done(
      await agents.setGrant(admin, integration, {
        site_id: works,
        action,
        on,
      }),
    );
  // Its grant lets it change equipment itself, until an Admin stops it.
  const courierCaller = await agents.authenticate(courierKey.key);
  assert.ok(courierCaller && "agentId" in courierCaller);
  const direct = done(
    await agentProposals.propose(courierCaller, {
      kind: "asset_change",
      assetId: places.fan,
      changes: { make: "Invented Fans" },
      reason: "The supplier's record names the maker",
      sources: [],
    }),
  );
  assert.ok("written" in direct, JSON.stringify(direct));
  for (const on of [true, false, true])
    done(await agents.setReadOnly(admin, integration, { on }));

  // This one holds no grant, so what it asks for waits for a person.
  const { agent, key } = done(
    await agents.add(admin, {
      name: "AX Rota Helper",
      acts_for_id: null,
      sites,
      company_role: null,
    }),
  );
  const { key: live } = done(await agents.issueKey(admin, agent.id));
  done(await agents.revokeKey(admin, agent.id, key.id));
  const caller = await agents.authenticate(live.key);
  assert.ok(caller && "agentId" in caller);

  const propose = async (
    call: Parameters<typeof agentProposals.propose>[1],
  ) => {
    const made = done(await agentProposals.propose(caller, call));
    assert.ok("proposal" in made);
    return made.proposal.id;
  };
  const longer = async (title: string) =>
    propose({
      kind: "change",
      workOrderId: (await addOrder(hum, staff, places, title)).id,
      changes: { estimated_hours: 3 },
      reason: "The last three took longer",
      sources: [{ kind: "asset", id: places.pump }],
    });
  const seen = async (id: string) =>
    done(await agentProposals.detail(planner, id)).proposal.seen;

  await longer("AX Reseat the pump gland");

  const confirming = await longer("AX Realign the pump drive");
  const shown = await seen(confirming);
  await hum.insideUndo(() =>
    agentProposals.confirm(planner, confirming, { seen: shown }),
  );

  const basket = await addOrder(
    hum,
    staff,
    places,
    "AX Swap the strainer basket",
  );
  const raise = await propose({
    kind: "priority",
    workOrderId: basket.id,
    change: {
      kind: "priority",
      from: basket.priority,
      to: 1,
      reason: "Flow is falling",
    },
    reason: "Flow is falling",
    sources: [],
  });
  await hum.insideUndo(() =>
    agentProposals.reject(planner, raise, {
      reason: "The basket was swapped today",
    }),
  );

  const paint = await addOrder(hum, staff, places, "AX Paint the pump plinth");
  const tooLate = await propose({
    kind: "change",
    workOrderId: paint.id,
    changes: { title: "AX Paint the plinth and rail" },
    reason: "The rail is worn too",
    sources: [],
  });
  done(
    await hum.workOrders.command(planner, paint.id, {
      kind: "cancel",
      from: "approved",
      reason: "Not this year",
    }),
  );
  // Hum answers that it is too late, and closes the proposal.
  await agentProposals.confirm(planner, tooLate, { seen: await seen(tooLate) });

  const coupling = await propose({
    kind: "create",
    siteId: works,
    input: newOrder(places.pump, "AX Check the pump coupling"),
    reason: "Vibration is up",
    sources: [],
  });
  done(
    await agentProposals.confirm(planner, coupling, {
      seen: await seen(coupling),
      urgency: basket.urgency,
      priority: basket.priority,
    }),
  );
  const make = await propose({
    kind: "asset_change",
    assetId: places.pump,
    changes: { make: "Invented Pumps" },
    reason: "Read from the nameplate",
    sources: [],
  });
  done(await agentProposals.confirm(planner, make, { seen: await seen(make) }));
  const rename = await propose({
    kind: "location_change",
    locationId: places.quay,
    changes: { name: "AX North Quay" },
    reason: "The drawing calls it that",
    sources: [],
  });
  done(
    await agentProposals.reject(planner, rename, {
      reason: "Nobody calls it that",
    }),
  );
  return { propose, seen };
}

async function seedMoreProposals(
  hum: Hum,
  staff: Staff,
  places: Places,
  { propose, seen }: Awaited<ReturnType<typeof seedAgents>>,
) {
  const { admin, agents, agentProposals, works } = hum;
  const { planner } = staff;
  await propose({
    kind: "location_create",
    siteId: works,
    input: { name: "AX Chemical store", parent_id: places.pumpHouse },
    reason: "Two work orders name it",
    sources: [],
  });
  // One agent for each other role that may add a place.
  for (const role of [
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ] as const) {
    const { key } = done(
      await agents.add(admin, {
        name: `AX ${role} Helper`,
        acts_for_id: null,
        sites: [{ site_id: works, roles: [role] }],
        company_role: null,
      }),
    );
    const caller = await agents.authenticate(key.key);
    assert.ok(caller && "agentId" in caller);
    done(
      await agentProposals.propose(caller, {
        kind: "location_create",
        siteId: works,
        input: { name: `AX ${role} bay`, parent_id: places.quay },
        reason: "The site plan shows it",
        sources: [],
      }),
    );
  }
  const gearbox = await propose({
    kind: "asset_create",
    siteId: works,
    input: {
      name: "AX Pump gearbox",
      location_id: places.pumpHouse,
      parent_id: places.pump,
      asset_type_id: null,
      make: "Invented Gears",
      model: null,
      serial_number: null,
      installed_on: null,
      field_values: {},
    },
    reason: "The drawing shows it",
    sources: [],
  });
  done(
    await agentProposals.confirm(planner, gearbox, {
      seen: await seen(gearbox),
    }),
  );

  // Three whose record moves on before anyone decides, so Hum closes them.
  const guard = await addOrder(hum, staff, places, "AX Refit the pump guard");
  const finished = await propose({
    kind: "change",
    workOrderId: guard.id,
    changes: { estimated_hours: 1 },
    reason: "It is a short job",
    sources: [],
  });
  await startOrder(hum, staff, guard.id);
  await finishOrder(hum, staff, guard.id);
  await agentProposals.confirm(planner, finished, {
    seen: await seen(finished),
  });

  const motor = await propose({
    kind: "asset_change",
    assetId: places.motor,
    changes: { model: "SM-4" },
    reason: "Read from the nameplate",
    sources: [],
  });
  done(
    await hum.assets.command(admin, places.motor, {
      kind: "retire",
      reason: "Sold",
      children: "move_up",
      child_ids: [],
    }),
  );
  await agentProposals.confirm(planner, motor, { seen: await seen(motor) });

  const request = randomUUID();
  done(
    await hum.requests.sendApp(staff.technician, "ax-front-office", {
      id: request,
      label: labelToken({ kind: "asset", id: places.pump }),
      description: "AX The pump hums at night",
      photos: [],
    }),
  );
  await propose({
    kind: "triage",
    requestId: request,
    triage: {
      decision: "approve",
      title: "AX Look into the pump noise",
      work_type: "inspection",
      urgency: null,
    },
    reason: "Nobody is on it yet",
    sources: [],
  });
  done(
    await hum.requests.decide(planner, request, {
      kind: "reject",
      reason: "The pump is meant to sound like that",
    }),
  );
  // Closes the triage proposal, and makes the earlier decisions final.
  await hum.endUndo();
}

/** Signs `person` in on a phone that talks to this family's Hum. */
async function phoneOf(
  { h, request }: Hum,
  person: string,
  name: string,
  files = new Map<string, Uint8Array>(),
) {
  let token: string | null = null;
  const phone = await h.device(
    person,
    name,
    () =>
      httpTransport({
        baseUrl: "http://hum.test",
        token: () => token,
        fetch: async (url, init) => request(url, init),
      }),
    async (path, offset, length) => {
      const file = files.get(path);
      assert.ok(file);
      return file.subarray(offset, offset + length);
    },
  );
  const signedInAs = (session: string) => {
    token = session;
  };
  signedInAs(phone.token);
  await phone.engine.syncUntilDrained();
  return { ...phone, signedInAs };
}

async function seedPhones(hum: Hum, staff: Staff, places: Places) {
  const { admin, works } = hum;
  const { scrapped, loft, walk, agitator, hoist, fan, sump, screen } = places;
  const nora = await phoneOf(hum, staff.planner, "ax-nora");
  const idris = await phoneOf(hum, staff.supervisor, "ax-idris");
  const edda = await phoneOf(hum, staff.returned, "ax-edda");

  const settle = (
    phone: Pick<Device, "store">,
    record: string,
    fields: Record<string, Json>,
    field?: string,
  ) => {
    const conflict = phone.store
      .records("sync_conflict")
      .find(
        ({ data }) =>
          data.record_id === record && (!field || data.field === field),
      );
    assert.ok(conflict);
    phone.store.command("sync_conflict", conflict.id, fields);
  };
  /** Keeps the phone's make, Hum's model and a corrected serial number. */
  const chooseEach = (
    phone: Pick<Device, "store">,
    asset: string,
    serial: string,
  ) => {
    for (const [field, choice] of [
      ["make", { keep: "device" }],
      ["model", { keep: "server" }],
      ["serial_number", { keep: "corrected", value: serial }],
    ] as const)
      settle(
        phone,
        asset,
        {
          kind: "settle",
          ...choice,
          seen: phone.store.record("asset", asset)?.field_versions[field] ?? 0,
        },
        field,
      );
  };

  // Edda's phone holds two edits, and three choices between her entries and
  // Hum's, from before her access ended and came back.
  const labelled = (make: string, model: string, serial_number: string) => ({
    make,
    model,
    serial_number,
  });
  done(
    await hum.assets.update(
      admin,
      screen,
      labelled("Invented Screens", "GS-1", "AX-0601"),
    ),
  );
  edda.store.update(
    "asset",
    screen,
    labelled("Invented Sieves", "GS-7", "AX-0610"),
  );
  await edda.engine.syncUntilDrained();
  chooseEach(edda, screen, "AX-0616");
  edda.store.update("asset", hoist, { model: "H-2" });
  edda.store.update("asset", fan, { model: "RF-9" });
  done(await hum.people.endAccess(admin, staff.returned));
  const { link } = done(await hum.people.restore(admin, staff.returned));
  const back = await hum.people.useLink(link.token, PASSWORD, "phone", edda.id);
  assert.ok(back.ok);
  edda.signedInAs(back.token);
  await edda.engine.syncUntilDrained();

  // Meanwhile Nora works offline, over what changes in Hum.
  for (const [id, name] of [
    [loft, "AX Filter Loft North"],
    [walk, "AX Boiler Walk East"],
  ] as const)
    done(await hum.locations.update(admin, id, { name }));
  done(await hum.assets.update(admin, agitator, { make: "Invented Drives" }));
  done(
    await hum.assets.update(admin, sump, {
      make: "Invented Drives",
      model: null,
      serial_number: "AX-0551",
    }),
  );
  for (const id of Object.values(scrapped))
    done(
      await hum.assets.command(admin, id, {
        kind: "retire",
        reason: "Scrapped",
        children: "move_up",
        child_ids: [],
      }),
    );
  nora.store.create("location", works, { name: "AX Valve Bay" });
  nora.store.update("asset", hoist, { serial_number: "AX-0417" });
  nora.store.update("asset", agitator, {
    make: "Invented Mixers",
    model: "M-3",
  });
  nora.store.update("asset", sump, {
    make: null,
    model: "S-2",
    serial_number: "AX-0515",
  });
  nora.store.update("location", loft, { name: "AX Upper Loft" });
  nora.store.update("location", walk, { name: "AX Boiler Passage" });
  for (const id of Object.values(scrapped))
    nora.store.update("asset", id, { make: "Invented Mixers" });
  await nora.engine.syncUntilDrained();
  await idris.engine.syncUntilDrained();

  const accept = (asset: string) =>
    settle(idris, asset, {
      kind: "accept",
      seen: idris.store.record("asset", asset)?.version ?? 0,
    });
  const choose = (phone: Pick<Device, "store">, keep: "device" | "server") =>
    settle(phone, walk, {
      kind: "settle",
      keep,
      seen: phone.store.record("location", walk)?.field_versions.name ?? 0,
    });
  choose(nora, "device");
  // One field cleared on the phone, one cleared in Hum, and one wrong in both.
  chooseEach(nora, sump, "AX-0555");
  await nora.engine.syncUntilDrained();
  // Hum refuses this one: Nora chose first.
  choose(idris, "server");
  accept(scrapped.noted);
  accept(hoist);
  settle(idris, scrapped.rejected, {
    kind: "reject",
    reason: "That fan went to scrap",
  });
  await idris.engine.syncUntilDrained();
  await hum.endUndo();
  accept(fan);
  await hum.insideUndo(async () => assert.ok(await idris.engine.push()), true);
}

async function seedCloseOutDrafts(hum: Hum, staff: Staff, places: Places) {
  const { state, workOrders, works } = hum;
  const { planner, technician } = staff;
  const files = new Map<string, Uint8Array>();
  const tove = await phoneOf(hum, technician, "ax-tove", files);
  await seedLateEntries(hum, staff, places, tove.token);

  /** A work order in progress, with a note Tove recorded on it. */
  const recorded = async (title: string) => {
    const { id } = await addOrder(hum, staff, places, title);
    await startOrder(hum, staff, id);
    const note = randomBytes(2000);
    files.set(id, note);
    tove.store.attachMedia({
      siteId: works,
      recordTable: "work_order",
      recordId: id,
      path: id,
      fields: {
        kind: "recording",
        mime_type: "audio/mp4",
        byte_size: note.length,
        part_size: 64 * 1024,
        part_count: 1,
        duration_ms: 12_000,
        digest: mediaDigest([sha256(note)]),
      },
    });
    await tove.engine.syncUntilDrained();
    await hum.closeOutDrafts.idle();
    return id;
  };

  await recorded("AX Pump gland weeping");
  const dismissed = await recorded("AX Pump base wet");
  done(
    await workOrders.confirmCloseOut(technician, dismissed, {
      kind: "dismiss_draft",
    }),
  );
  const confirmed = await recorded("AX Pump gland smoking");
  const { closeout_draft } = done(
    await workOrders.detail(technician, confirmed),
  );
  assert.ok(closeout_draft?.proposal);
  done(
    await workOrders.confirmCloseOut(technician, confirmed, {
      kind: "confirm_draft",
      seen: NOTHING_TYPED,
      proposal: closeout_draft.proposal,
      edits: {
        cause: { key: "other", text: "Packed too tight" },
        parts_used: null,
      },
    }),
  );
  for (const [reason, title, note] of [
    ["has_left", "AX Pump seal dripping", null],
    ["access_ended", "AX Pump casing damp", null],
    ["other", "AX Pump gauge fogged", "Tove is on leave"],
  ] as const) {
    const id = await recorded(title);
    const { closeout_draft: draft } = done(
      await workOrders.detail(planner, id),
    );
    assert.ok(draft?.proposal);
    done(
      await workOrders.confirmCloseOut(planner, id, {
        kind: "confirm_draft_for",
        for: technician,
        reason,
        note,
        seen: NOTHING_TYPED,
        proposal: draft.proposal,
        edits: {},
      }),
    );
  }
  state.aiDown = true;
  await recorded("AX Pump tripping");
  state.aiDown = false;
  state.garbled = true;
  await recorded("AX Pump running hot");
  state.garbled = false;

  // Hum stopped before the AI call. When it looks again, AI drafts are off.
  state.cutOff = true;
  await recorded("AX Pump slow to prime");
  const drafts = async (on: boolean) =>
    done(
      await hum.settings.setFeature(
        hum.admin,
        works,
        "structured_close_out",
        on,
      ),
    );
  await drafts(false);
  assert.equal(await hum.draftsLater.sweep(), 1);
  await hum.draftsLater.idle();
  await drafts(true);
  // An Admin deletes this recording just before Hum reads it for the AI.
  const erased = await recorded("AX Pump rattling");
  const { rows } = await hum.h.pool.query<{ id: string }>(
    "SELECT id FROM media WHERE work_order_id = $1",
    [erased],
  );
  assert.ok(rows[0]);
  done(await hum.media.remove(hum.admin, rows[0].id));
  await hum.closeOutDrafts.recordingVerified(rows[0].id);
  // Hum hasn't looked at the last one again.
  await recorded("AX Pump noisy at start");
  state.cutOff = false;
}

/** What Tove's phone sends after the work was closed, completed or signed off by someone else. */
async function seedLateEntries(
  hum: Hum,
  staff: Staff,
  places: Places,
  token: string,
) {
  const { h, works } = hum;
  const { planner, technician } = staff;
  const started = async (title: string) => {
    const { id } = await addOrder(hum, staff, places, title);
    await startOrder(hum, staff, id);
    return id;
  };
  const late = async (
    change: Pick<Change, "table" | "fields"> & Partial<Change>,
  ) => {
    const answer = await hum.call(token, "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          record_id: randomUUID(),
          site_id: works,
          op: "create",
          base: {},
          made_at: new Date(Date.now() - HOUR / 2).toISOString(),
          made_offline: true,
          queued_install: await installOf(h.pool),
          ...change,
        },
      ],
    });
    assert.match(JSON.stringify(answer), /"outcome":"late"/);
  };

  const timeOn = (work_order_id: string) => ({
    table: "work_order_time",
    fields: {
      work_order_id,
      person_id: technician,
      kind: "manual",
      started_at: new Date(Date.now() - 2 * HOUR).toISOString(),
      ended_at: new Date(Date.now() - 1.5 * HOUR).toISOString(),
    },
  });
  const closed = await started("AX Swap the pump filter");
  await finishOrder(hum, staff, closed);
  await late(timeOn(closed));

  const completed = await started("AX Bleed the pump");
  const { rows: seen } = await h.pool.query<{ status: number }>(
    "SELECT (field_versions ->> 'status')::int AS status FROM work_order WHERE id = $1",
    [completed],
  );
  await finishOrder(hum, staff, completed, "complete");
  await late({ ...timeOn(completed), seen_status: seen[0]?.status });

  const signed = await started("AX Check the pump alignment");
  const { token: desk } = await h.signIn(planner);
  const checklist = `/api/work-orders/${signed}/checklist`;
  await hum.call(desk, `${checklist}/steps`, {
    kind: "pass_fail",
    required: true,
    title: "Coupling runs true",
  });
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM checklist_step WHERE work_order_id = $1",
    [signed],
  );
  const step_id = rows[0]?.id;
  assert.ok(step_id);
  await hum.call(token, `${checklist}/results`, {
    id: randomUUID(),
    step_id,
    outcome: "pass",
  });
  await hum.call(token, `${checklist}/sign-off`, { id: randomUUID() });
  await late({
    table: "checklist_result",
    fields: { work_order_id: signed, step_id, outcome: "fail" },
  });
}

async function seedPmDrafts(
  { pmDrafts, works }: Hum,
  { planner }: Staff,
  { agitator }: Places,
) {
  const drafted = async () => {
    const { draft } = done(
      await pmDrafts.create(planner, works, {
        asset_id: agitator,
        description: PM_WORDS,
        start_on: dayFromNow(14),
      }),
    );
    assert.ok(draft);
    return draft;
  };
  const review = async (id: string, decisions: object[]) => {
    for (const [revision, decision] of decisions.entries())
      done(
        await pmDrafts.decide(planner, works, id, { revision, ...decision }),
      );
    return decisions.length;
  };
  await review((await drafted()).id, [
    { field: "title", decision: "edit", value: "AX Grease both bearings" },
    { field: "interval_days", decision: "confirm" },
    { field: "estimated_hours", decision: "clear" },
    { field: "estimated_hours", decision: "undo" },
  ]);
  const approved = await drafted();
  done(
    await pmDrafts.approve(planner, works, approved.id, {
      revision: await review(approved.id, [
        { field: "estimated_hours", decision: "edit", value: 1.5 },
        { field: "lead_days", decision: "edit", value: 7 },
      ]),
      procedure_id: null,
    }),
  );
  done(
    await pmDrafts.reject(planner, works, (await drafted()).id, {
      revision: 0,
      reason: "The bearing is sealed for life",
    }),
  );
}

async function seedApprovalRules(
  { admin, approvals, works }: Hum,
  { supervisor }: Staff,
  { pumpHouse, pump }: Places,
) {
  done(await approvals.setOn(admin, works, { on: true }));
  const add = async (name: string, rule: object) => {
    const id = randomUUID();
    done(
      await approvals.add(admin, works, {
        id,
        name,
        work_type: null,
        cost_over: null,
        location_id: null,
        asset_id: null,
        approver_person_id: null,
        approver_role: null,
        backup_person_id: admin,
        forbid_own_request: false,
        ...rule,
      }),
    );
    return id;
  };
  await add("AX Costly work", {
    cost_over: 500,
    approver_role: "Manager",
    backup_person_id: supervisor,
    forbid_own_request: true,
  });
  await add("AX Pump House breakdowns", {
    work_type: "breakdown",
    location_id: pumpHouse,
    approver_person_id: supervisor,
  });
  await add("AX Slurry pump", {
    asset_id: pump,
    approver_role: "Supervisor",
  });
  for (const work_type of workTypes)
    await add(`AX Any ${work_type}`, { work_type, approver_role: "Manager" });
  for (const approver_role of approvalRoles)
    await add(`AX ${approver_role} decides`, { approver_role });
  const paused = await add("AX Shutdown work", { approver_role: "Manager" });
  done(await approvals.setEnabled(admin, works, paused, { enabled: false }));
  const dropped = await add("AX Old rule", { approver_role: "Manager" });
  done(await approvals.remove(admin, works, dropped));
}
