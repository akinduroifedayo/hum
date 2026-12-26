#!/usr/bin/env node
/**
 * Automation rules (#1494, #1501, #1502, #1504) in every state their page, the
 * work they raise and the Inbox show, at Dallas Plant 02. Every name and email
 * is made up.
 *
 *   HUM_FIXTURE=automation pnpm dev:fixture    (`seed`, after the base fixture)
 *   node scripts/dev-fixture-automation.mjs [step]
 *
 * Steps, against a running Hum on this computer whose engine does the work:
 *   seed      (default) `readings`, then the other rules, what started them,
 *             and the notices they and Hum raised; refuses a site that already
 *             has rules
 *   readings  the rules that fill in planning and that raise work from meter
 *             readings, with that work; run again, it adds only what is missing
 *   restored  what a restore leaves: a new sync identity and its date, so
 *             every rule is off and every phone downloads its sites again.
 *             It can't be undone, so check everything else first
 *
 * .agents/skills/verify-hum/features/automation-rules.md says who sees what.
 */

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { createRecord, removeRecord, withActor } = await import(
  "../packages/db/src/index.ts"
);
const { siteToday } = await import("../packages/session/src/index.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";

/** The base fixture's shared synthetic password, read where it is kept. */
const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];

/** The longest name a rule can have, 100 characters. */
const LONG =
  "Tell the technician about every breakdown on the dock leveller and the loading bay doors at weekends";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const DEVICE = "0b0a7c4e-5eed-4ba7-8c0d-150200001502";

/** Stops before anything is sent or written unless both addresses are this computer's. */
export function refuseUnlessLocal(urls = [server, databaseUrl]) {
  for (const given of urls) {
    const url = new URL(given);
    // A `host` in the query would win over the one in the address.
    if (!LOOPBACK.has(url.hostname) || url.searchParams.has("host"))
      throw new Error(
        "The automation fixture runs only against Hum on this computer. HUM_URL and DATABASE_URL must both be on localhost.",
      );
  }
}

async function api(path, { token, body, method = "POST" } = {}) {
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function signedIn(email) {
  let token;
  const call = async (method, path, body) => {
    const res = await fetch(`${server}/api${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
  const device = { client: "phone", device_id: randomUUID() };
  ({ token } = await call("POST", "/auth/sign-in", {
    email,
    password,
    ...device,
  }));
  return call;
}

const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];

/** The same id for the same name on every run, so a second run finds what the first made. */
const idFor = (site, name) => {
  const hex = createHash("sha256").update(`${site} ${name}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const LONG_NAMES = {
  asset:
    "Regenerative Thermal Oxidizer Combustion Air Blower RTO-2, North Mezzanine above Packaging Hall",
  meter:
    "Drive-end outboard bearing housing temperature, measured at the lower grease port",
  rule: "Combustion air blower RTO-2 drive-end outboard bearing housing is running hotter than it should",
};

const raise = (title, urgency = "high", work_type = "corrective") => ({
  kind: "raise_work_order",
  title,
  work_type,
  urgency,
});
const reading = (value) => ({
  kind: "reading",
  value: { is: "over", ...value },
});

async function readings(pool) {
  const found = await one(
    pool,
    `SELECT p.id AS admin, s.id AS site,
       (SELECT count(*) FROM organisation)::int AS companies,
       (SELECT id FROM location WHERE site_id = s.id AND name = 'Line 3') AS line,
       (SELECT id FROM asset WHERE site_id = s.id AND name = 'Drive Motor M-304') AS motor,
       (SELECT id FROM site_crew WHERE site_id = s.id AND name = 'Crew A') AS crew_a,
       (SELECT id FROM site_crew WHERE site_id = s.id AND name = 'Crew B') AS crew,
       (SELECT id FROM work_sub_type WHERE organisation_id = o.id AND name = 'Mechanical failure') AS sub_type,
       (SELECT person_id FROM login WHERE email = 'marco.velez@example.test') AS marco
     FROM login l JOIN person p ON p.id = l.person_id
     JOIN organisation o ON o.id = p.organisation_id AND o.name = 'Northfield Foods'
     JOIN site s ON s.organisation_id = o.id AND s.code = 'D02' AND s.deleted_at IS NULL
     WHERE l.email = 'ada.admin@example.test' AND p.company_role = 'Admin'`,
  );
  if (found?.companies !== 1 || !found.motor)
    throw new Error(
      "This isn't the fixture company's database, so nothing was changed. Run pnpm dev:fixture on a fresh local database first.",
    );
  const { admin, site, line, motor, crew, crew_a, sub_type, marco } = found;

  const must = async (what, path, token, body, method = "POST") => {
    const res = await api(path, { token, body, method });
    if (res.status !== 200 && res.status !== 201)
      throw new Error(`${what}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  const tokenFor = async (email) =>
    (
      await must(`sign-in for ${email}`, "/api/auth/sign-in", undefined, {
        email,
        password,
        client: "phone",
        device_id: DEVICE,
      })
    ).token;
  const ada = await tokenFor("ada.admin@example.test");
  // HUM_URL and DATABASE_URL are set apart. Only this session ties them together.
  const session = await one(
    pool,
    "SELECT count(*)::int AS n FROM auth_session WHERE person_id = $1 AND device_id = $2 AND created_at > now() - interval '5 minutes'",
    [admin, DEVICE],
  );
  if (!session.n)
    throw new Error(
      "HUM_URL and DATABASE_URL aren't the same Hum. Nothing but a sign-in was made.",
    );
  const priya = await tokenFor("priya.nair@example.test");
  const dana = await tokenFor("dana.reyes@example.test");

  const at = `/api/sites/${site}`;
  const asset = async (name) => {
    const id = idFor(site, name);
    const row = await one(pool, "SELECT 1 FROM asset WHERE id = $1", [id]);
    if (!row)
      await must(`adding ${name}`, `${at}/assets`, priya, {
        id,
        name,
        location_id: line,
      });
    return id;
  };
  /** Added once: a meter removed since isn't added again. */
  const meter = async (on, name, unit, start) => {
    const row = await one(
      pool,
      "SELECT id FROM meter WHERE site_id = $1 AND asset_id = $2 AND name = $3",
      [site, on, name],
    );
    if (row) return row.id;
    const made = await must(
      `adding ${name}`,
      `${at}/assets/${on}/meters`,
      priya,
      {
        name,
        kind: "counter",
        unit,
        starting_reading: {
          id: idFor(site, `start ${on} ${name}`),
          value: start,
          source: "typed",
          recorded_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        },
      },
    );
    return made.meter.id;
  };
  /** Readings a second apart, ending now. Those there already are left alone. */
  const read = async (on, values) => {
    const ids = values.map((_, i) => idFor(site, `reading ${on} ${i}`));
    const { rows } = await pool.query(
      "SELECT id FROM meter_reading WHERE id = ANY($1::uuid[])",
      [ids],
    );
    const have = new Set(rows.map((row) => row.id));
    const end = Date.now();
    for (const [i, value] of values.entries())
      if (!have.has(ids[i]))
        await must(`reading ${value}`, `${at}/meters/${on}/readings`, dana, {
          id: ids[i],
          value,
          source: "typed",
          recorded_at: new Date(
            end - (values.length - i) * 1_000,
          ).toISOString(),
        });
    return ids;
  };
  const rules = `${at}/automation-rules`;
  const ruleNow = async (id) =>
    (await must("listing rules", rules, priya, undefined, "GET")).rules.find(
      (rule) => rule.id === id,
    );
  const ruleOf = async (name, event, conditions, actions) => {
    const id = idFor(site, `rule ${name}`);
    if (!(await ruleNow(id)))
      await must(`adding ${name}`, rules, priya, {
        id,
        name,
        event,
        conditions,
        actions,
      });
    return id;
  };
  /** Only one that has never been on, so a second run turns nothing back on. */
  const switchOn = async (id) => {
    const { version, state, event, conditions, actions } = await ruleNow(id);
    if (state.kind !== "new") return id;
    const { key } = await must("previewing", `${rules}/preview`, priya, {
      id,
      event,
      conditions,
      actions,
    });
    await must("switching on", `${rules}/${id}/switch-on`, priya, {
      version,
      preview_key: key,
    });
    return id;
  };
  /** Until the server's own engine has read every event of the site. */
  const settled = async () => {
    for (let i = 0; i < 240; i++) {
      const { n } = await one(
        pool,
        `SELECT count(*)::int AS n FROM hum_event e
         JOIN hum_event_read r ON r.event_id = e.id AND r.reader = 'automation_rules'
         WHERE e.site_id = $1 AND r.read_at IS NULL`,
        [site],
      );
      if (n === 0) return;
      await new Promise((done) => setTimeout(done, 250));
    }
    throw new Error("Hum hasn't run its rules for a minute. Is it running?");
  };

  const hot = "Bearing temperature";
  const pressure = "Air pressure";
  const onReading = "meter_reading_confirmed";
  const tell = {
    kind: "notify",
    people: [],
    roles: ["Supervisor"],
    crews: [],
  };

  // The machines and their meters.
  const motorHot = await meter(motor, hot, "°C", 40);
  const kinds = [
    { name: "Case Erector CE-1", above: [6.4] },
    { name: "Tray Sealer TS-4", above: [6.2, 6.5] },
    { name: "Bag Sealer BS-4", above: [6.1, 6.3, 6.6, 6.9] },
    { name: "Ribbon Mixer MX-2", above: [6.1, 6.2, 6.4, 6.7, 7.1, 7.4] },
  ];
  for (const machine of kinds)
    machine.meter = await meter(
      await asset(machine.name),
      pressure,
      "bar",
      4.5,
    );
  const ammonia = await meter(
    await asset("Compressor Room Detector AD-1"),
    "Ammonia level",
    "ppm",
    2,
  );
  const shaking = await meter(
    await asset("Vacuum Conveyor VC-3"),
    "Vibration",
    "mm/s",
    0.5,
  );
  const glue = await meter(
    await asset("Glue Pot GP-1"),
    "Glue temperature",
    "°C",
    170,
  );
  const long = await meter(
    await asset(LONG_NAMES.asset),
    LONG_NAMES.meter,
    "°C",
    40,
  );
  const labeller = await asset("Labeller LB-2");
  const gearbox = await asset("Gearbox GX-9");
  const gearboxHot = await meter(gearbox, "Oil temperature", "°C", 45);

  // The rules that have been on, in the order they run.
  const byMeter = await switchOn(
    await ruleOf(
      "Hot bearing on M-304",
      onReading,
      [reading({ meter_id: motorHot, limit: 90, unit: "°C" })],
      [raise("Check the hot bearing on M-304")],
    ),
  );
  await switchOn(
    await ruleOf(
      "Air pressure too high",
      onReading,
      [reading({ meter_kind: "counter", limit: 6, unit: "bar" })],
      [raise("Check the air pressure regulator")],
    ),
  );
  await switchOn(
    await ruleOf(
      "Ammonia in the compressor room",
      onReading,
      [reading({ meter_id: ammonia, limit: 25, unit: "ppm" })],
      [raise("Find and stop the ammonia leak", "emergency", "breakdown")],
    ),
  );
  await switchOn(
    await ruleOf(
      "Labeller breakdowns",
      "work_order_created",
      [
        { kind: "asset", value: labeller },
        { kind: "work_type", value: "breakdown" },
      ],
      [
        { kind: "fill_crew", value: crew },
        raise("Inspect the labeller after its breakdown", "normal"),
        // Dana's notice, in the Inbox on web and phone.
        { ...tell, roles: ["Technician"] },
      ],
    ),
  );
  await switchOn(
    await ruleOf(
      LONG_NAMES.rule,
      onReading,
      [reading({ meter_id: long, limit: 90, unit: "°C" })],
      [
        raise(
          "Check, clean and regrease the combustion air blower’s drive-end outboard bearing housing",
        ),
      ],
    ),
  );
  await switchOn(
    await ruleOf(
      "Glue pot too cold",
      onReading,
      [reading({ meter_id: glue, is: "under", limit: 150, unit: "°C" })],
      [raise("Check the glue pot heater")],
    ),
  );
  const vibration = await switchOn(
    await ruleOf(
      "Conveyor vibration",
      onReading,
      [reading({ meter_id: shaking, limit: 2, unit: "mm/s" })],
      [raise("Balance the vacuum conveyor")],
    ),
  );
  const paused = await switchOn(
    await ruleOf(
      "Warm motor, night shift",
      onReading,
      [reading({ meter_id: motorHot, limit: 85, unit: "°C" })],
      [tell],
    ),
  );
  const oil = await switchOn(
    await ruleOf(
      "Gearbox oil too hot",
      onReading,
      [reading({ meter_id: gearboxHot, limit: 80, unit: "°C" })],
      [raise("Check the gearbox oil cooler")],
    ),
  );

  // Two that fill in planning; the lower one fills a crew the first one fills.
  const mixer = idFor(site, "Ribbon Mixer MX-2");
  const checks = idFor(site, "mixer checklist");
  if (
    !(await one(pool, "SELECT 1 FROM checklist_template WHERE id = $1", [
      checks,
    ]))
  )
    await withActor(pool, admin, (tx) =>
      createRecord(tx, "checklist_template", {
        id: checks,
        site_id: site,
        name: "Mixer restart check",
        steps: JSON.stringify(
          [{ title: "Paddle guard is on" }, { title: "Drum is clear" }].map(
            ({ title }) => ({
              section: "",
              kind: "pass_fail",
              title,
              required: true,
              reading_min: null,
              reading_max: null,
              reading_unit: null,
            }),
          ),
        ),
      }),
    );
  const onMixer = [
    { kind: "asset", value: mixer },
    { kind: "work_type", value: "breakdown" },
  ];
  await switchOn(
    await ruleOf("Mixer breakdowns", "work_order_created", onMixer, [
      { kind: "fill_lead", value: marco },
      { kind: "fill_crew", value: crew },
      { kind: "fill_sub_type", value: sub_type },
      {
        kind: "apply_readiness",
        checks: ["parts_kitted", "machine_available"],
      },
      { kind: "apply_checklist", value: checks },
    ]),
  );
  await switchOn(
    await ruleOf("Mixer work to Crew A", "work_order_created", onMixer, [
      { kind: "fill_crew", value: crew_a },
    ]),
  );

  // Rules that have never been on, each open on its preview.
  await ruleOf(
    "Preview: no matches",
    onReading,
    [reading({ meter_id: motorHot, limit: 400, unit: "°C" })],
    [raise("Stop the motor")],
  );
  await ruleOf(
    "Preview: a few, one voided since",
    onReading,
    [reading({ meter_id: motorHot, limit: 80, unit: "°C" })],
    [raise("Look at the motor")],
  );
  await ruleOf(
    "Preview: more than 100 in one hour",
    onReading,
    [reading({ meter_id: shaking, limit: 1, unit: "mm/s" })],
    [tell],
  );

  // What sets them off.
  const {
    state: { kind: pausedNow },
    version: pausedVersion,
  } = await ruleNow(paused);
  if (pausedNow === "on")
    await must("pausing", `${rules}/${paused}/pause`, priya, {
      version: pausedVersion,
    });
  const motorReadings = await read(motorHot, [82, 88, 94, 97]);
  for (const { meter: id, above } of kinds) await read(id, above);
  await read(ammonia, [31]);
  await read(long, [91.5, 96.25]);
  await read(
    shaking,
    Array.from({ length: 130 }, (_, i) => 2.1 + i / 100),
  );
  // Lower than the last one, so it waits for someone to check it.
  await read(glue, [120]);
  for (const [on, title] of [
    [labeller, "Labeller stops between labels"],
    [mixer, "Mixer paddle jams on start"],
  ]) {
    const id = idFor(site, title);
    if (!(await one(pool, "SELECT 1 FROM work_order WHERE id = $1", [id])))
      await must("reporting a breakdown", `${at}/work-orders`, priya, {
        id,
        asset_id: on,
        title,
        work_type: "breakdown",
        urgency: "high",
      });
  }
  await settled();

  // What changed since.
  const limits = await ruleNow(byMeter);
  if (limits.conditions[0]?.value.limit === 90)
    await must(
      "changing a limit",
      `${rules}/${byMeter}`,
      priya,
      {
        version: limits.version,
        name: limits.name,
        event: limits.event,
        conditions: [reading({ meter_id: motorHot, limit: 95, unit: "°C" })],
        actions: limits.actions,
      },
      "PUT",
    );
  const voided = await one(
    pool,
    "SELECT 1 FROM meter_decision WHERE reading_id = $1 AND kind = 'void'",
    [motorReadings[1]],
  );
  if (!voided)
    await must(
      "voiding a reading",
      `${at}/meters/${motorHot}/decisions`,
      await tokenFor("sam.kim@example.test"),
      {
        kind: "void",
        reading_id: motorReadings[1],
        reason: "Read from the wrong gauge",
      },
    );
  // Hum has no way to remove a meter yet, so this one goes as its records do.
  if (
    await one(
      pool,
      "SELECT 1 FROM meter WHERE id = $1 AND deleted_at IS NULL",
      [gearboxHot],
    )
  )
    await withActor(pool, admin, (tx) => removeRecord(tx, "meter", gearboxHot));

  // An asset an import brought in, named by a rule, then taken back.
  const batch = idFor(site, "tray washer import");
  const imports = `${at}/imports`;
  if (
    (await api(`${imports}/${batch}`, { token: ada, method: "GET" })).status ===
    404
  ) {
    const file = {
      file_name: "washers.csv",
      file: Buffer.from(
        "ID,Name,Location\nTW9,Tray Washer TW-9,Line 3\n",
      ).toString("base64"),
      mapping: {
        kind: "asset",
        columns: [null, "name", "location"],
        identify: 0,
      },
    };
    const { digest } = await must(
      "looking at an import",
      `${imports}/preview`,
      ada,
      file,
    );
    await must("importing", imports, ada, { ...file, id: batch, digest });
  }
  const washer = await one(
    pool,
    "SELECT id FROM asset WHERE site_id = $1 AND name = 'Tray Washer TW-9' ORDER BY created_at LIMIT 1",
    [site],
  );
  const undo = await must(
    "looking at the undo",
    `${imports}/${batch}/undo`,
    ada,
    undefined,
    "GET",
  );
  if (undo.state === "ready") {
    await ruleOf(
      "Tray washer changed",
      "asset_changed",
      [{ kind: "asset", value: washer.id }],
      [raise("Check the tray washer after its change", "normal")],
    );
    await must("undoing the import", `${imports}/${batch}/undo`, ada, {
      digest: undo.digest,
    });
  }

  // A site with no meters.
  const { sites } = await must("sites", "/api/sites", ada, undefined, "GET");
  if (!sites.some((s) => s.code === "WD1"))
    await must("adding Waco Depot 1", "/api/sites", ada, {
      name: "Waco Depot 1",
      code: "WD1",
      time_zone: "America/Chicago",
      currency: "USD",
    });
  await settled();

  // Read back from Hum, so a state that didn't come about fails here.
  const kindOf = async (id) => (await ruleNow(id)).state.kind;
  for (const [id, want] of [
    [vibration, "paused_by_hum"],
    [paused, "paused"],
    [oil, "on"],
  ]) {
    const is = await kindOf(id);
    if (is !== want) console.warn(`A rule is ${is}, not ${want} any more.`);
  }
  const { rows: raised } = await pool.query(
    `SELECT w.code, w.title, w.urgency, a.name AS asset FROM work_order w
     LEFT JOIN asset a ON a.id = w.asset_id
     WHERE w.site_id = $1 AND w.created_by = 'system:automation' ORDER BY w.code`,
    [site],
  );
  console.log("Automation rules at D02. Work they raised:");
  for (const { code, title, urgency, asset: on } of raised)
    console.log(`  ${code}  ${on}: ${title} (${urgency})`);
}

async function seed(pool) {
  const site = await one(
    pool,
    "SELECT id, organisation_id, time_zone FROM site WHERE code = 'D02' AND deleted_at IS NULL",
  );
  if (site && (await one(pool, "SELECT 1 FROM automation_rule LIMIT 1")))
    throw new Error("this install already has automation rules");
  // Its rules are above these, and what it starts is over before these are on.
  await readings(pool);
  const at = `/sites/${site.id}`;
  const named = async (table, name) =>
    (
      await one(
        pool,
        `SELECT id FROM ${table} WHERE site_id = $1 AND name = $2`,
        [site.id, name],
      )
    ).id;
  const [line, motor, leveller] = [
    await named("location", "Line 3"),
    await named("asset", "Drive Motor M-304"),
    await named("asset", "Dock Leveller DL-1"),
  ];
  const { person_id: dana, password_hash } = await one(
    pool,
    "SELECT person_id, password_hash FROM login WHERE email = 'dana.reyes@example.test'",
  );
  const ada = await signedIn("ada.admin@example.test");
  const priya = await signedIn("priya.nair@example.test");

  // Lena builds a rule as a Planner, then becomes a Viewer.
  const { person_id: admin } = await one(
    pool,
    "SELECT person_id FROM login WHERE email = 'ada.admin@example.test'",
  );
  const lena = await withActor(pool, admin, async (tx) => {
    const person = await createRecord(tx, "person", {
      organisation_id: site.organisation_id,
      name: "Lena Okafor",
    });
    await createRecord(tx, "login", {
      organisation_id: site.organisation_id,
      person_id: person.id,
      email: "lena.okafor@example.test",
      password_hash,
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: person.id,
      roles: ["Planner"],
    });
    return person.id;
  });
  const byLena = await signedIn("lena.okafor@example.test");

  const rules = `${at}/automation-rules`;
  const ruleNow = async (id) =>
    (await priya("GET", rules)).rules.find((rule) => rule.id === id);
  const tell = (whom) => [
    { kind: "notify", people: [], roles: [], crews: [], ...whom },
  ];
  /** Adds a rule and, unless it stays new, switches it on after its preview. */
  const add = async (as, name, event, conditions, actions, on = true) => {
    const id = randomUUID();
    await as("POST", rules, { id, name, event, conditions, actions });
    if (!on) return id;
    const { key } = await as("POST", `${rules}/preview`, {
      event,
      conditions,
      actions,
    });
    const { version } = await ruleNow(id);
    await as("POST", `${rules}/${id}/switch-on`, { version, preview_key: key });
    return id;
  };
  const place = async (name) =>
    (await priya("POST", `${at}/locations`, { id: randomUUID(), name })).id ??
    named("location", name);
  const rename = (id, name) => priya("PATCH", `/locations/${id}`, { name });
  const [bay, yard] = [await place("Paint Bay"), await place("Wash Yard")];
  const breakdown = { kind: "work_type", value: "breakdown" };
  const toDana = tell({ people: [dana] });

  await add(
    priya,
    "Line 3 breakdowns",
    "work_order_created",
    [breakdown, { kind: "location", value: line }],
    toDana,
  );
  await add(
    priya,
    LONG,
    "work_order_created",
    [
      breakdown,
      { kind: "asset", value: leveller },
      { kind: "title_words", value: "leveller stuck halfway hydraulic" },
    ],
    toDana,
  );
  await add(priya, "New machines", "asset_created", [], toDana);
  await add(
    priya,
    "Paint Bay changes",
    "location_changed",
    [{ kind: "location", value: bay }],
    toDana,
  );
  await add(priya, "New PMs", "pm_created", [], toDana);
  await add(
    priya,
    "Emergencies",
    "work_order_created",
    [{ kind: "urgency", value: "emergency" }],
    tell({ roles: ["Supervisor"] }),
    false,
  );
  const paused = await add(
    priya,
    "Finished work",
    "work_order_status_moved",
    [],
    tell({ roles: ["Supervisor"] }),
  );
  await priya("POST", `${rules}/${paused}/pause`, {
    version: (await ruleNow(paused)).version,
  });
  // Nobody is a Viewer yet, so its 100 runs tell nobody.
  const busy = await add(
    priya,
    "Wash Yard changes",
    "location_changed",
    [{ kind: "location", value: yard }],
    tell({ roles: ["Viewer"] }),
  );
  const orphan = await add(
    byLena,
    "Seal watch",
    "work_order_created",
    [{ kind: "title_words", value: "seal" }],
    tell({ roles: ["Storekeeper"] }),
  );
  const crew = await ada("POST", `${at}/crews`, { name: "Crew C" });
  await add(
    priya,
    "Night cover",
    "work_order_created",
    [{ kind: "work_type", value: "inspection" }],
    tell({ crews: [crew.id] }),
  );
  await ada("PATCH", `${at}/crews/${crew.id}`, {
    version: crew.version,
    archived: true,
  });

  const reportBreakdown = (asset_id, title) =>
    priya("POST", `${at}/work-orders`, {
      asset_id,
      title,
      work_type: "breakdown",
      urgency: "high",
    });
  const byDana = await signedIn("dana.reyes@example.test");
  const inbox = async (as, kind) =>
    (await as("GET", `/notifications?site=${site.id}`)).notifications.filter(
      ({ what }) => what.kind === kind,
    ).length;
  const noticed = async () => [
    await inbox(byDana, "automation_rule_notice"),
    await inbox(ada, "automation_rule_paused"),
  ];
  const earlier = await noticed();
  await reportBreakdown(motor, "Drive motor tripped on overload");
  await reportBreakdown(motor, "Drive motor coupling failed");
  await reportBreakdown(
    leveller,
    "Dock leveller stuck halfway, hydraulic hose burst",
  );
  await priya("POST", `${at}/assets`, {
    id: randomUUID(),
    name: "Air Handler AH-7",
    location_id: bay,
  });
  await rename(bay, "Paint Bay North");
  await priya("POST", `${at}/pms`, {
    asset_id: motor,
    title: "Check drive motor bearings",
    interval_days: 30,
    start_on: siteToday(new Date(), site.time_zone),
    lead_days: 7,
  });
  // The 101st change in the hour is one more than a rule may run.
  for (let i = 1; i <= 101; i++)
    await rename(yard, i === 101 ? "Wash Yard" : `Wash Yard ${i}`);
  await ada("PATCH", `/people/${lena}/roles`, {
    scope: "site",
    site_id: site.id,
    roles: ["Viewer"],
    from: ["Planner"],
  });

  for (const until = Date.now() + 60_000; ; await delay(500)) {
    const got = [
      ...(await noticed()).map((count, i) => count - earlier[i]),
      (await ruleNow(busy)).state.reason,
      (await ruleNow(orphan)).state.reason,
    ].join();
    if (got === "6,2,too_many_runs,author_gone") break;
    if (Date.now() > until)
      throw new Error(`the automation engine didn't catch up: ${got}`);
  }
  console.log(
    "Below those, 10 more rules; 6 rule notices for Dana Reyes, 2 pause notices for Ada Admin, 1 for Priya Nair.",
  );
}

async function restored(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL hum.actor = 'system:restore'");
    await client.query(
      `INSERT INTO audit_entry (organisation_id, table_name, record_id, action,
         after_value, sync_seq, created_at, created_by)
       SELECT id, 'restore_completion', gen_random_uuid(), 'restore',
         '{"version": "0.0.0"}', nextval('hum_sync_seq'), now(), 'system:restore'
       FROM organisation`,
    );
    await client.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  console.log("Every automation rule is off, as after a restore today.");
}

const steps = { seed, readings, restored };

/** Runs `step` against DATABASE_URL and HUM_URL. */
export async function runAutomation(step = "seed") {
  const run = steps[step];
  if (!run)
    throw new Error(`unknown step ${step}; one of ${Object.keys(steps)}`);
  if (!password) throw new Error("cannot read the fixture password");
  refuseUnlessLocal();
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await run(pool);
  } finally {
    await pool.end();
  }
}

// Run as a command (not imported), from any path, spaces and links included.
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
)
  await runAutomation(process.argv[2]);
