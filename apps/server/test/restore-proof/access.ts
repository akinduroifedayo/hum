import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { type Json, mediaDigest, sha256 } from "@hum/sync";
import { httpTransport } from "@hum/sync/device";
import {
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../../src/ai.ts";
import { createApp } from "../../src/app.ts";
import { createApprovalRulesService } from "../../src/approval-rules.ts";
import { createMediaService } from "../../src/media.ts";
import { createPmDraftsService } from "../../src/pm-ai-draft.ts";
import { REVIEW_UNDO_GRACE_MS } from "../../src/undo-time.ts";
import { type Device, type SyncHarness, services } from "../sync-harness.ts";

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
const AI = parseAiConfig(
  {
    install: "cloud",
    managed: profile("ax-managed", "AX managed sample"),
    providers: [profile("ax-provider", "AX sample provider")],
  },
  {
    HUM_AI_MANAGED_KEY: "ax-synthetic-managed-key",
    HUM_AI_SECRET_KEY: Buffer.alloc(32, "ax-synthetic").toString("base64"),
  },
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
 * phone sync, AI settings and AI drafts, at four invented sites named AX.
 */
export async function seedAccess(h: SyncHarness): Promise<void> {
  const hum = await openHum(h);
  await seedAiSettings(hum);
  const staff = await seedPeople(hum);
  await seedSchedule(hum, staff);
  const places = await seedPlaces(hum);
  await seedAgents(hum, staff, places);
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
  const state = { aiDown: false, cutOff: false };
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
      const { feature } = JSON.parse(String(init.body));
      return Response.json(
        feature === "pm_drafts" ? PM_ANSWER : CLOSE_OUT_ANSWER,
      );
    }) satisfies typeof fetch,
  };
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
    pmDrafts: createPmDraftsService({
      pool,
      gateway: createAiGateway({ pool, ...ai }),
      pms: all.pms,
      pagesOf: async () => ({ problem: "busy" }),
    }),
    approvals: createApprovalRulesService({ pool }),
    request: (url: string, init: RequestInit) =>
      (state.cutOff ? stopping : app).request(url, init),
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
  };
}

/** One site for each: own key in use, off, saved but unused, and none. */
async function seedAiSettings({
  admin,
  settings,
  works,
  yard,
  store,
  depot,
}: Hum) {
  const ownKey = async (site: string, ending: string) =>
    done(
      await settings.setProvider(admin, site, true, {
        version: 0,
        mode: "own_key",
        profile_id: "ax-provider",
        secret: `ax-synthetic-key-${ending}`,
      }),
    ).version;
  await ownKey(works, "millrace-Q7MW");
  const off = await ownKey(yard, "kiln-Z4KY");
  done(
    await settings.setProvider(admin, yard, true, {
      version: off,
      mode: "off",
    }),
  );
  const unused = await ownKey(store, "weir-J9WS");
  done(
    await settings.setProvider(admin, store, true, {
      version: unused,
      mode: "on",
    }),
  );
  done(await settings.setFeature(admin, depot, "ask_hum", false));
}

async function seedPeople({ h, admin, auth, people, works }: Hum) {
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
  while ((await guess(emailOf("AX Sil Darrow"))) !== "paused");
  await guess(UNKNOWN_EMAIL);
  done(await people.issueLink(admin, forgetful));

  const guest = async (name: string, days: number) => {
    const invited = done(
      await people.inviteGuest(admin, works, {
        name,
        email: emailOf(name),
        ends_on: dayFromNow(days),
      }),
    );
    await accept(invited.link.token);
    return invited.guest.id;
  };
  await guest("AX Mats Rigger", 30);
  done(await people.endAccess(admin, await guest("AX Ilse Lagger", 20)));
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

async function seedPlaces({ h, admin, works }: Hum) {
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
    scrapped: {
      open: await equipment("AX Old mixer"),
      noted: await equipment("AX Old hoist"),
      rejected: await equipment("AX Old fan"),
    },
  };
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

async function seedAgents(hum: Hum, staff: Staff, places: Places) {
  const { admin, agents, agentProposals, works } = hum;
  const { planner } = staff;
  const sites = [{ site_id: works, roles: ["Planner" as const] }];
  const integration = done(
    await agents.add(admin, {
      kind: "integration",
      name: "AX Stock Courier",
      acts_for_id: planner,
      sites,
      company_role: null,
    }),
  ).agent.id;
  for (const [action, on] of [
    ["editAssetsAndLocations", true],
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
  done(await agents.setReadOnly(admin, integration, { on: true }));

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
    agentProposals.reject(planner, raise, "The basket was swapped today"),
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
  done(await agentProposals.reject(planner, rename, "Nobody calls it that"));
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
  const { scrapped, loft, walk, agitator, hoist, fan } = places;
  const nora = await phoneOf(hum, staff.planner, "ax-nora");
  const idris = await phoneOf(hum, staff.supervisor, "ax-idris");
  const edda = await phoneOf(hum, staff.returned, "ax-edda");

  // Edda's phone holds two edits from before her access ended and came back.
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
  nora.store.update("location", loft, { name: "AX Upper Loft" });
  nora.store.update("location", walk, { name: "AX Boiler Passage" });
  for (const id of Object.values(scrapped))
    nora.store.update("asset", id, { make: "Invented Mixers" });
  await nora.engine.syncUntilDrained();
  await idris.engine.syncUntilDrained();

  const settle = (
    phone: Pick<Device, "store">,
    record: string,
    fields: Record<string, Json>,
  ) => {
    const conflict = phone.store
      .records("sync_conflict")
      .find((c) => c.data.record_id === record);
    assert.ok(conflict);
    phone.store.command("sync_conflict", conflict.id, fields);
  };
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
  const { shifts } = done(await workOrders.setup(planner, works));
  const days = shifts.find((shift) => shift.name === "AX Days");

  /** A work order in progress, with a note Tove recorded on it. */
  const recorded = async (title: string) => {
    const { id } = await addOrder(hum, staff, places, title);
    done(
      await workOrders.update(planner, id, {
        lead_id: technician,
        scheduled_day: dayFromNow(1),
        scheduled_shift_id: days?.id ?? null,
      }),
    );
    for (const [who, kind, from] of [
      [planner, "plan", "approved"],
      [planner, "schedule", "planned"],
      [technician, "start", "scheduled"],
    ] as const)
      done(await workOrders.command(who, id, { kind, from }));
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
      seen: {
        problem: null,
        cause: null,
        remedy: null,
        parts_used: null,
        note: null,
      },
      proposal: closeout_draft.proposal,
      edits: {
        cause: { key: "other", text: "Packed too tight" },
        parts_used: null,
      },
    }),
  );
  state.aiDown = true;
  await recorded("AX Pump tripping");
  state.aiDown = false;
  state.cutOff = true;
  await recorded("AX Pump noisy at start");
  state.cutOff = false;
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
  const paused = await add("AX Shutdown work", { approver_role: "Manager" });
  done(await approvals.setEnabled(admin, works, paused, { enabled: false }));
  const dropped = await add("AX Old rule", { approver_role: "Manager" });
  done(await approvals.remove(admin, works, dropped));
}
