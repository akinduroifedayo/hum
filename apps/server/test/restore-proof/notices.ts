import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import {
  addDays,
  labelToken,
  NOTIFICATION_SETTING_KINDS,
  type NotificationChoices,
  type Role,
  siteToday,
  type WorkType,
} from "@hum/session";
import { sweepDueWork } from "../../src/due-work.ts";
import { createFullExports } from "../../src/full-exports.ts";
import { createMailDispatcher } from "../../src/mail-dispatch.ts";
import {
  createMailSetup,
  type MailAttemptFailure,
} from "../../src/mail-setup.ts";
import {
  createNotificationMailer,
  mayEmail,
} from "../../src/notification-mail.ts";
import { createNotificationSettingsService } from "../../src/notification-settings.ts";
import { dispatchEvents } from "../../src/notifications.ts";
import { createPeopleService } from "../../src/people.ts";
import { sweepPmSummaries } from "../../src/pm-summary.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../../src/purchasing.ts";
import { createReportSchedules } from "../../src/report-schedules.ts";
import type { MailSmtpSender } from "../../src/smtp-test.ts";
import {
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
  services,
} from "../sync-harness.ts";
import { installOf } from "./answer.ts";
import { HUM_MAIL } from "./mail-key.ts";

const HOUR = 3_600_000;

function done<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

const setupOf = (h: SyncHarness) =>
  createMailSetup({
    pool: h.appPool,
    secretKey: HUM_MAIL.secretKey,
    sendTest: () => assert.fail("the plant sends no email"),
  });

/** One of the three ways a mail server is reached, by `turn`. */
function serverAt(turn: number, name: string) {
  const address = {
    host: "smtp.example.test",
    from_name: name,
    from_address: "hum@example.test",
  };
  const signIn = { username: "nt-hum", password: `nt-synthetic-mail-${turn}` };
  return (
    [
      { ...address, ...signIn, port: 465, security: "tls" },
      { ...address, ...signIn, port: 587, security: "starttls" },
      { ...address, port: 25, security: "none" },
    ] as const
  )[turn % 3];
}

export type Mill = Awaited<ReturnType<typeof openMill>>;

/**
 * The mill where notices and email are proved (#1507), with its mail server.
 * Its Admin makes a full export while the install is still small, and asks for
 * the email that says it is ready.
 */
export async function openMill(h: SyncHarness) {
  const zone = noonZone();
  const site = await h.createSite("NT Quarry Mill", [], [], zone);
  const old = await h.createSite("NT Old Quarry", [], [], zone);
  await noCloseOutRequired(h.pool, site.id);
  const { people, sites } = services(h.appPool);
  // People here sign in to send a request, which is what lets one be a Requester.
  done(
    await sites.update(
      h.admin,
      site.id,
      {},
      {},
      { request_sign_in_required: true },
    ),
  );
  const join = async (name: string, role: Role) => {
    const id = await h.person(name);
    done(
      await people.changeRoles(h.admin, id, {
        scope: "site",
        site_id: site.id,
        from: [],
        roles: [role],
      }),
    );
    return id;
  };
  const staff = {
    ada: await join("NT Ada Planner", "Planner"),
    ben: await join("NT Ben Planner", "Planner"),
    cleo: await join("NT Cleo Supervisor", "Supervisor"),
    dov: await join("NT Dov Technician", "Technician"),
    keeper: await join("NT Edie Storekeeper", "Storekeeper"),
    guide: await join("NT Finn Viewer", "Viewer"),
    visitor: await join("NT Greta Requester", "Requester"),
  };
  done(await setupOf(h).save(h.admin, site.id, serverAt(0, "NT Quarry Mill")));

  const exports = createFullExports({ pool: h.appPool, mail: HUM_MAIL });
  assert.ok(
    await exports.start(
      h.admin,
      { site: [], company: "Admin" },
      { siteId: site.id, after: null },
    ),
  );
  await exports.idle();
  return { site: site.id, old: old.id, zone, staff };
}

/**
 * Tells people about everything the plant did, in their inbox and by email.
 * It goes last: Hum dispatches events and sends mail for every site at once.
 * The sender is made up here and never opens a connection.
 */
export async function seedNotices(h: SyncHarness, mill: Mill): Promise<void> {
  await turnMailOn(h);
  await chooseChannels(h, mill);
  await moveWork(h, mill);
  await askFromTheApp(h, mill);
  await tellPeople(h);
  await sendMail(h, mill);
}

/** Every site gets a mail server, reached in one of the three ways Hum offers. */
async function turnMailOn(h: SyncHarness) {
  const { rows } = await h.pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM site s WHERE deleted_at IS NULL AND NOT EXISTS (
       SELECT FROM site_mail_setting m WHERE m.site_id = s.id AND m.deleted_at IS NULL)
     ORDER BY name`,
  );
  for (const [turn, { id, name }] of rows.entries())
    done(await setupOf(h).save(h.admin, id, serverAt(turn + 1, name)));
}

/** Each site emails every notice it can; people add choices of their own. */
async function chooseChannels(h: SyncHarness, { site, zone, staff }: Mill) {
  const settings = createNotificationSettingsService({
    pool: h.appPool,
    mail: async () => true,
  });
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site WHERE deleted_at IS NULL ORDER BY name",
  );
  const defaults = Object.fromEntries(
    NOTIFICATION_SETTING_KINDS.filter((kind) => kind !== "work_due").map(
      (kind) => [kind, { push: false, email: true }],
    ),
  );
  for (const { id } of rows)
    done(
      await settings.saveSiteDefaults(h.admin, id, { version: 0, defaults }),
    );
  const choose = async (
    person: string,
    choices: NotificationChoices,
    quiet: { from: string; to: string; time_zone: string } | null,
    any_hour_urgent: boolean,
  ) =>
    done(
      await settings.saveMine(person, site, {
        version: 0,
        choices,
        quiet,
        any_hour_urgent,
      }),
    );
  await choose(
    staff.dov,
    { work_due: { push: true, email: true } },
    null,
    false,
  );
  await choose(
    staff.cleo,
    { mentioned: { push: true } },
    { from: "00:00", to: "23:59", time_zone: zone },
    true,
  );
}

/** One work order for each change, so that no notice joins another. */
async function moveWork(h: SyncHarness, { site, zone, staff }: Mill) {
  const { ada, ben, cleo, dov, keeper } = staff;
  const { comments, parts, workOrders, locations } = services(h.appPool);
  const { location } = done(
    await locations.create(h.admin, site, {
      name: "Crusher house",
      parent_id: null,
    }),
  );
  const asset = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: site,
      location_id: location.id,
      name: "Jaw crusher",
    }),
  );
  const today = siteToday(new Date(), zone);
  const shift = done(
    await workOrders.createShift(h.admin, site, {
      name: "NT Day shift",
      start_time: "06:00",
      end_time: "18:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      cycle_pattern: null,
      effective_on: "2026-01-05",
    }),
  );
  const command = async (
    person: string,
    id: string,
    input: Parameters<typeof workOrders.command>[2],
  ) => done(await workOrders.command(person, id, input));
  const order = async (title: string, lead_id: string) => {
    const { detail } = done(
      await workOrders.create(ada, site, {
        asset_id: null,
        location_id: location.id,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "normal",
      }),
    );
    const { id } = detail.work_order;
    done(await workOrders.update(ada, id, { lead_id }));
    return id;
  };

  // Ada leads these herself, so the first she hears is what someone else did.
  const held = await order("NT Reline the chute", ada);
  await command(ben, held, {
    kind: "hold",
    from: "approved",
    hold_id: randomUUID(),
    reason_key: "parts",
    note: null,
  });
  const back = await order("NT Swap the screen cloth", ada);
  await command(ada, back, { kind: "plan", from: "approved" });
  await command(ben, back, {
    kind: "back",
    from: "planned",
    reason: "Cloth is the wrong size",
  });
  await command(ben, await order("NT Paint the hopper", ada), {
    kind: "cancel",
    from: "approved",
    reason: "Hopper is being replaced",
  });
  const moved = await order("NT Grease the feeder", ada);
  const day = { scheduled_day: today, scheduled_shift_id: shift.id };
  done(await workOrders.update(ada, moved, day));
  done(
    await workOrders.update(ben, moved, {
      ...day,
      scheduled_day: addDays(today, 1),
    }),
  );
  const again = await order("NT Tighten the belt", ada);
  await command(ada, again, { kind: "plan", from: "approved" });
  await readyToSchedule(h.pool, ada, again);
  await command(ada, again, { kind: "schedule", from: "planned" });
  await command(ada, again, { kind: "start", from: "scheduled" });
  await command(ada, again, { kind: "complete", from: "in_progress" });
  await command(cleo, again, { kind: "close", from: "complete" });
  await command(cleo, again, {
    kind: "reopen",
    from: "closed",
    reason: "Belt slips again",
  });

  const { part } = done(
    await parts.createPart(keeper, site, {
      scope: "local",
      name: "NT Jaw plate",
      stock_unit: "each",
    }),
  );
  const { storeroom } = done(
    await parts.createStoreroom(keeper, site, { name: "NT Crusher store" }),
  );
  const { bin } = done(
    await parts.createBin(keeper, site, storeroom.id, { name: "Rack 1" }),
  );
  const { placement } = done(
    await parts.placePartInBin(keeper, site, part.id, bin.id),
  );
  done(
    await workOrders.changePartReservations(
      ben,
      await order("NT Fit new jaw plates", ada),
      {
        kind: "reserve_part",
        reservation_id: randomUUID(),
        part_bin_id: placement.id,
        quantity: 2,
      },
    ),
  );
  const say = async (title: string, body: string, mentions: object[]) =>
    done(
      await comments.post(
        cleo,
        { table: "work_order", id: await order(title, ada) },
        randomUUID(),
        { body, mentions: JSON.stringify(mentions) },
        [],
      ),
    );
  await say("NT Clean the magnet", "The magnet is ready to clean.", []);
  const name = "NT Ada Planner";
  await say("NT Check the spray bar", `@${name} which nozzle size?`, [
    { kind: "person", id: ada, label: name, at: 0 },
  ]);

  const due = await order("NT Empty the dust bags", dov);
  done(await workOrders.update(ada, due, day));

  const { token } = await h.signIn(dov);
  for (const [work_type, title] of [
    ["breakdown", "NT Crusher jammed"],
    ["safety", "NT Guard rail loose"],
  ] as const satisfies [WorkType, string][]) {
    const {
      receipts: [receipt],
    } = await h.httpTransport(token).push({
      changes: [
        {
          change_id: randomUUID(),
          record_id: randomUUID(),
          site_id: site,
          table: "work_order",
          op: "create",
          base: {},
          made_at: new Date().toISOString(),
          made_offline: false,
          queued_install: await installOf(h.pool),
          fields: {
            asset_id: asset.id,
            location_id: location.id,
            title,
            work_type,
            urgency: "normal",
          },
          on_the_spot: {
            person_id: dov,
            machine_stopped: false,
            timer_snapshot: [],
          },
        },
      ],
    });
    assert.equal(receipt?.outcome, "applied", JSON.stringify(receipt));
  }
}

/** What a Requester and a Viewer may write. */
async function askFromTheApp(h: SyncHarness, { site, staff }: Mill) {
  const { homeFilters, requests } = services(h.appPool);
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM location WHERE site_id = $1",
    [site],
  );
  const [place] = rows;
  assert.ok(place);
  done(
    await requests.sendApp(staff.visitor, "192.0.2.7", {
      id: randomUUID(),
      label: labelToken({ kind: "location", id: place.id }),
      description: "Dust is thick on the stairs",
      photos: [],
    }),
  );
  done(await homeFilters.change(staff.guide, site, { priority: "3" }));
}

/** Hum's sweeps and its dispatcher, until no event waits. */
async function tellPeople(h: SyncHarness) {
  await sweepDueWork(h.appPool, new Date());
  // The next morning's summary of the PM work orders Hum made today. A site
  // where it is before 6 now is past that by the second sweep.
  for (const hours of [24, 32])
    await sweepPmSummaries(h.appPool, new Date(Date.now() + hours * HOUR));
  const purchasing = createPurchasingService({
    pool: h.appPool,
    policy: signedInPurchasing,
  });
  const waiting = async () =>
    (
      await h.pool.query(
        "SELECT FROM hum_event WHERE dispatched_at IS NULL LIMIT 1",
      )
    ).rowCount;
  while (await waiting())
    await dispatchEvents(h.appPool, {
      batch: 200,
      mailer: createNotificationMailer(HUM_MAIL),
      purchaseNoticeAccess: purchasing.canReadNotice,
      purchaseOrderRead: purchasing.canReadOrder,
    });
}

type Attempt = Parameters<MailSmtpSender>[0];
const encrypted = ({ settings }: Attempt) => settings.security !== "none";
const connection = (
  reason: "connect" | "timeout" | "starttls" | "tls" | "certificate",
): MailAttemptFailure => ({ reason, mayHaveLeft: false });
/** Every way a mail server can fail a send, and which servers can. */
const FAILURES: [(attempt: Attempt) => boolean, MailAttemptFailure][] = [
  [() => true, connection("connect")],
  [() => true, connection("timeout")],
  [({ settings }) => settings.security === "starttls", connection("starttls")],
  [encrypted, connection("tls")],
  [encrypted, connection("certificate")],
  [
    ({ password }) => password !== null,
    { reason: "sign_in", code: 535, mayHaveLeft: false },
  ],
  [() => true, { reason: "sender", code: 550, mayHaveLeft: false }],
  [() => true, { reason: "send", code: 451, mayHaveLeft: true }],
];

async function sendMail(h: SyncHarness, { site, old, staff }: Mill) {
  const pool = h.appPool;
  const { auth, reportRuns, workOrders } = services(pool);
  const { compose } = createReportSchedules({
    pool,
    live: reportRuns.live,
    mail: HUM_MAIL,
  });
  const dispatcher = (send: MailSmtpSender) =>
    createMailDispatcher({
      pool,
      secretKey: HUM_MAIL.secretKey,
      maySend: mayEmail,
      compose,
      send,
    });
  const people = createPeopleService({ pool, auth, accountMail: HUM_MAIL });
  const invite = async (name: string, site_id: string) =>
    done(
      await people.add(h.admin, {
        name,
        email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
        sites: [{ site_id, roles: ["Viewer"] }],
        company_role: null,
      }),
    );

  await invite("NT Eli Viewer", site);
  done(await people.issueLink(h.admin, staff.ben));
  const failures = [...FAILURES];
  const { dispatch } = dispatcher(async (attempt) => {
    const next = failures.findIndex(([can]) => can(attempt));
    return next < 0 ? null : (failures.splice(next, 1)[0]?.[1] ?? null);
  });
  const waiting = async () =>
    (
      await h.pool.query(
        `SELECT FROM mail_queue q JOIN mail_delivery d ON d.id = q.delivery_id
         WHERE d.outcome IS NULL AND q.next_attempt_at IS NOT NULL LIMIT 1`,
      )
    ).rowCount;
  while (await waiting()) await dispatch();
  assert.deepEqual(failures, []);

  /** Hum stops while the server still hasn't answered this send. */
  const cutOff = () =>
    new Promise<void>((resolve) => {
      void dispatcher(() => {
        resolve();
        return new Promise(() => {});
      }).dispatch();
    });
  // Old Quarry turns its mail off with one send cut off and one still waiting.
  await invite("NT Fay Viewer", old);
  await cutOff();
  await invite("NT Gus Viewer", old);
  done(await setupOf(h).turnOff(h.admin, old));
  // Hum gives a send 10 minutes by the database's clock, so its start moves back.
  const { rowCount } = await h.pool.query(
    `UPDATE mail_delivery SET last_attempt_at = last_attempt_at - interval '11 minutes'
     WHERE site_id = $1 AND outcome = 'sent'`,
    [old],
  );
  assert.equal(rowCount, 1);
  await dispatch();
  // And as the plant is exported: a send under way, an email that waits, and
  // a change nobody has been told of.
  await invite("NT Hal Viewer", site);
  await cutOff();
  await invite("NT Ivy Viewer", site);
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order WHERE site_id = $1 AND title = 'NT Empty the dust bags'",
    [site],
  );
  assert.ok(rows[0]);
  done(await workOrders.update(staff.ada, rows[0].id, { lead_id: staff.ben }));
}
