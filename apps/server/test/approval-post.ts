import assert from "node:assert/strict";
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import { beforeEach } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type NotificationChoices,
  type NotificationView,
  parseNotification,
  parseNotificationPage,
  parseWaitingCounts,
  type WaitingRow,
} from "@hum/session";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import {
  composeSummary,
  createNotificationMailer,
  mayEmail,
} from "../src/notification-mail.ts";
import { dispatchEvents } from "../src/notifications.ts";
import {
  createPushService,
  type PushFailure,
  type RelayClient,
} from "../src/push.ts";
import type { RelayPacket } from "../src/push-relay.ts";
import { sealedInfo } from "../src/push-sealed.ts";
import { fieldIn, fieldsIn, read } from "./approval-answers.ts";
import { ask, type Caller, good } from "./approval-calls.ts";
import { as, h, site, tokens, writeAs } from "./approval-harness.ts";

/**
 * What approvals send (#1488), with nothing sent: a fake relay and a fake mail
 * service that keep what they are handed. Invented people and fake secrets.
 */

type Answer = boolean | { failure: PushFailure };
/** What the relay and the mail service do with what they are given, and the sender's clock. */
export const world: {
  /** One answer to every packet, or what this packet gets. */
  relay:
    | Answer
    | ((...sent: Parameters<RelayClient["send"]>) => Promise<Answer>);
  mail: "sent" | "refused";
  now: () => Date;
} = { relay: true, mail: "sent", now: () => new Date() };

export const packets: RelayPacket[] = [];
const relay: RelayClient = {
  async send(packet, queued) {
    packets.push(packet);
    const { relay: answer } = world;
    return typeof answer === "function" ? answer(packet, queued) : answer;
  },
};

type Push = ReturnType<typeof createPushService>;
export const newPush = (): Push =>
  createPushService({
    pool: h.appPool,
    notifications: createNotificationsService({ pool: h.appPool }),
    relay,
    now: () => world.now(),
  });
let made: Push | undefined;
const service = () => (made ??= newPush());

interface Phone {
  name: string;
  caller: Caller;
  key: ReturnType<typeof createECDH> | null;
}
const phones = new Map<string, Phone>();

/** Registers this caller's phone for pushes, with a key of its own for sealed text. */
export async function phoneOf(name: string, caller: Caller, sealed = false) {
  const token = `apns-token-${name.toLowerCase().replaceAll(/[^a-z]/g, "")}-0123456789`;
  const key = sealed ? createECDH("prime256v1") : null;
  await good(
    ask(caller, "POST", "/api/push/device", {
      platform: "ios",
      token,
      ...(key && { sealed_key: key.generateKeys("base64url") }),
    }),
  );
  phones.set(token, { name, caller, key });
}

export const dispatch = () =>
  dispatchEvents(h.appPool, {
    mailer,
    enqueuePush: (db, candidates) => service().enqueue(db, candidates),
    now: () => world.now(),
  });
/** Sends every push that is due. */
export async function sendPushes(push: Push = service()) {
  for (;;) {
    const { sent, failed } = await push.dispatchReady();
    if (sent + failed === 0) return;
  }
}

/** All that Hum answers a phone that fetches a packet's text; null when it has none for it. */
export async function fetched(packet: RelayPacket) {
  const phone = phones.get(packet.token) ?? assert.fail("no such phone");
  const { what, status, body } = await ask(
    phone.caller,
    "GET",
    `/api/push/wakes/${packet.wake_id}`,
  );
  return status === 404 ? null : { phone: phone.name, what, body };
}
/** What the phone then shows: `Manager: Waiting for your approval…`. */
export async function textOf(packet: RelayPacket): Promise<string | null> {
  const got = await fetched(packet);
  if (!got) return null;
  const text = fieldsIn(got.what, fieldIn(got.what, got.body, "text"));
  return `${got.phone}: ${text.body}`;
}

/** Whose phone a packet went to, whether or not Hum still has text for it. */
export const phoneFor = (packet: RelayPacket) => phones.get(packet.token)?.name;

/** Dispatches, sends and fetches; what the phone shows for each push that went out. */
export async function pushes(): Promise<string[]> {
  const from = packets.length;
  await dispatch();
  await sendPushes();
  const texts = await Promise.all(packets.slice(from).map(textOf));
  return texts.map((text) => text ?? "nothing").sort();
}

/** What travelled inside a sealed push, as the phone opens it. */
export function opened(packet: RelayPacket): Record<string, unknown> {
  const phone = phones.get(packet.token);
  const { envelope } = packet;
  if (!phone?.key || envelope.mode !== "sealed")
    return assert.fail("not a sealed push to a phone with a key");
  const raw = Buffer.from(envelope.ciphertext, "base64url");
  const theirs = raw.subarray(0, 65);
  const secret = phone.key.computeSecret(theirs);
  const key = hkdfSync(
    "sha256",
    secret,
    theirs,
    sealedInfo(packet.wake_id),
    32,
  );
  const open = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(key),
    raw.subarray(65, 77),
  );
  open.setAuthTag(raw.subarray(-16));
  const text = Buffer.concat([
    open.update(raw.subarray(77, -16)),
    open.final(),
  ]);
  return fieldsIn("sealed text", JSON.parse(text.toString("utf8")));
}

const SECRET = Buffer.alloc(32, 41);
const mailer = createNotificationMailer({
  secretKey: SECRET,
  publicUrl: "https://hum.example.test",
});
export const mails: {
  to: string;
  subject: string;
  text: string;
  html: string;
}[] = [];
export async function setUpMail(at = site) {
  const saved = await createMailSetup({
    pool: h.appPool,
    secretKey: SECRET,
    sendTest: async () => null,
  }).save(h.admin, at, {
    host: "smtp.example.test",
    port: 587,
    security: "starttls",
    from_name: "Example Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: "fake-smtp-password",
  });
  assert.ok("status" in saved, JSON.stringify(saved));
}
/** Sends every email that is due; the names it went to. */
export async function sendMails(): Promise<string[]> {
  const from = mails.length;
  await createMailDispatcher({
    pool: h.appPool,
    secretKey: SECRET,
    maySend: mayEmail,
    compose: async (mail) => composeSummary(mail, "https://hum.example.test"),
    async send({ recipient, subject, text, html = "" }) {
      if (world.mail === "refused")
        return { reason: "connect", mayHaveLeft: false };
      mails.push({ to: recipient, subject, text, html });
      return null;
    },
  }).dispatch();
  const { rows } = await h.pool.query<{ email: string; name: string }>(
    "SELECT l.email, p.name FROM login l JOIN person p ON p.id = l.person_id",
  );
  const names = new Map(rows.map(({ email, name }) => [email, name]));
  return mails
    .slice(from)
    .map(({ to }) => names.get(to) ?? to)
    .sort();
}

/** Makes every push and email that failed due for its next try. */
export async function retryNow() {
  await h.pool.query(
    "UPDATE push_wake SET next_attempt_at = now() WHERE next_attempt_at IS NOT NULL",
  );
  await h.pool.query(
    "UPDATE mail_queue SET next_attempt_at = now() WHERE next_attempt_at IS NOT NULL",
  );
}

/** What a person chose in Settings. */
export const choose = (
  person: string,
  choices: NotificationChoices,
  quiet: object = {},
) =>
  writeAs(person, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM person_notification_setting WHERE person_id = $1",
      [person],
    );
    const fields = {
      choices: JSON.stringify(choices),
      quiet_from: null,
      quiet_to: null,
      quiet_time_zone: null,
      any_hour_urgent: false,
      ...quiet,
    };
    if (rows[0])
      await updateRecord(tx, "person_notification_setting", rows[0].id, fields);
    else {
      const { rows: at } = await tx.client.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM person WHERE id = $1",
        [person],
      );
      await createRecord(tx, "person_notification_setting", {
        organisation_id: at[0]?.organisation_id,
        person_id: person,
        ...fields,
      });
    }
  });

/** Moves what was told back in time, so the next event is past the 2 minutes. */
export const later = (by = "10 minutes") =>
  withActor(h.pool, h.admin, (tx) =>
    tx.client.query(
      `UPDATE notification SET first_event_at = first_event_at - $1::interval,
         last_event_at = last_event_at - $1::interval, pushed_at = pushed_at - $1::interval`,
      [by],
    ),
  );

/** Leaves nothing waiting to be sent from what a test set up. */
export async function settle() {
  await dispatch();
  await sendPushes();
  await sendMails();
  await later();
  packets.length = 0;
  mails.length = 0;
}

export async function feed(
  who: Caller,
  query: Record<string, string> = {},
  headers: Record<string, string> = {},
): Promise<NotificationView[]> {
  const caller = typeof who === "string" ? as(who) : who;
  const path = `/api/notifications?${new URLSearchParams({ site, ...query })}`;
  const { what, body } = await good(
    ask({ ...caller, ...headers }, "GET", path),
  );
  return read(what, body, parseNotificationPage).notifications;
}
export async function one(who: Caller, notification: string) {
  const { what, body } = await good(
    ask(who, "GET", `/api/notifications/${notification}`),
  );
  return read(what, body, parseNotification);
}
/** The approvals row of Waiting for you. */
export async function waiting(
  who: Caller,
  at: string | null = site,
): Promise<WaitingRow | null> {
  const { what, body } = await good(
    ask(who, "GET", `/api/notifications/waiting${at ? `?site=${at}` : ""}`),
  );
  fieldIn(what, body, "approvals");
  return read(what, body, parseWaitingCounts).approvals ?? null;
}

export interface ApprovalEvent {
  id: string;
  kind: string;
  actor_person_id: string | null;
  made_offline: boolean;
  made_at: Date | null;
  created_at: Date;
  payload: Record<string, unknown>;
  changes: {
    table: string;
    record_id: string;
    fields: Record<string, { before: unknown; after: unknown }>;
  }[];
}
/** The approval events of a work order, or of all, oldest first. */
export const approvalEvents = async (order: string | null = null) =>
  (
    await h.pool.query<ApprovalEvent>(
      `SELECT id, kind, actor_person_id, made_offline, made_at, created_at, payload, changes
       FROM hum_event WHERE kind LIKE 'approval%' AND ($1::uuid IS NULL OR record_id = $1)
       ORDER BY created_at, id`,
      [order],
    )
  ).rows;
export const kindsOn = async (order: string) =>
  (await approvalEvents(order)).map(({ kind }) => kind);

/** Each notification about a work order, hidden ones too: `Manager approval_waiting`. */
export const toldOn = async (order: string) =>
  (
    await h.pool.query<{ told: string }>(
      `SELECT p.name || ' ' || n.kind AS told FROM notification n JOIN person p ON p.id = n.person_id
       WHERE n.record_id = $1 AND n.kind LIKE 'approval%' ORDER BY 1`,
      [order],
    )
  ).rows.map(({ told }) => told);

// Each test starts with a phone for everyone the harness signed in, and
// nothing left to send.
let phonesReady = false;
beforeEach(async () => {
  if (!phonesReady) for (const who of tokens.keys()) await phoneOf(who, who);
  phonesReady = true;
  await settle();
});
