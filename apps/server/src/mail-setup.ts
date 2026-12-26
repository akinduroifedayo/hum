import {
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayEditSite,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import {
  countWaitingMail,
  dropWaitingMail,
  lockSiteMail,
} from "./mail-delivery.ts";
import {
  type MailSettings,
  type MailSetupInputError,
  parseMailSetup,
} from "./mail-setup-input.ts";
import { openMailPassword, sealMailPassword } from "./mail-setup-secret.ts";
import { settleOff } from "./restore-off.ts";

const TABLE = "site_mail_setting";

type MailRow = RecordFields &
  MailSettings & {
    password_ciphertext: string | null;
    password_generation: number | null;
  };

export type MailSetupView =
  | { status: "off"; recipient: string | null }
  | {
      status: "on";
      /** Where a test goes: the reader's own sign-in email, null for an agent. */
      recipient: string | null;
      settings: MailSettings;
      password_saved: boolean;
      delivery: MailDeliveryStatus;
    };

/** What this setup last did, so the screen can say `On · last email sent 09:41`. */
export interface MailDeliveryStatus {
  last_sent_at: string | null;
  last_failure: {
    at: string;
    reason: MailSendFailure["reason"];
    code: number | null;
    server: string | null;
  } | null;
}

export type MailSetupError =
  | MailSetupInputError
  | { error: "not_found" | "not_allowed" | "mail_secret_unavailable" };

export type MailSendFailure =
  | { reason: "connect" | "timeout" | "starttls" | "tls" | "certificate" }
  | { reason: "sign_in" | "sender" | "send"; code: number | null };

/**
 * A failed send, and whether the message may have reached the server: true
 * once the server answered DATA, so it could hold the message before the
 * failure, whatever the failure was.
 */
/** `mayHaveLeft`: the server may have queued the message despite the failure. */
export type MailAttemptFailure = MailSendFailure & { mayHaveLeft: boolean };

type MailTestResult =
  | { outcome: "sent"; recipient: string; sent_at: string }
  | {
      outcome: "failed";
      failure: { reason: MailSendFailure["reason"]; code: number | null };
    };

export type MailTestSender = (message: {
  settings: MailSettings;
  password: string | null;
  recipient: string;
}) => Promise<MailSendFailure | null>;

async function view(
  db: Pool | PoolClient,
  row: MailRow | null,
  recipient: string | null,
): Promise<MailSetupView> {
  if (!row) return { status: "off", recipient };
  const { host, port, security, username, from_name, from_address } = row;
  return {
    status: "on",
    recipient,
    settings: { host, port, security, username, from_name, from_address },
    password_saved: row.password_ciphertext !== null,
    delivery: await deliveryStatus(db, row.id),
  };
}

// Only this setup's sends count, so turning off and setting up again starts clean.
async function deliveryStatus(
  db: Pool | PoolClient,
  settingId: string,
): Promise<MailDeliveryStatus> {
  const result = await db.query<{
    last_sent_at: Date | null;
    outcome: string | null;
    at: Date | null;
    failure_reason: MailSendFailure["reason"] | null;
    failure_code: number | null;
    failure_host: string | null;
    failure_port: number | null;
  }>(
    `SELECT
       (SELECT max(d.last_attempt_at) FROM mail_delivery d
          JOIN mail_queue q ON q.delivery_id = d.id
         WHERE q.setting_id = $1 AND d.outcome = 'delivered') AS last_sent_at,
       latest.outcome, latest.last_attempt_at AS at, latest.failure_reason,
       latest.failure_code, latest.failure_host, latest.failure_port
     FROM (SELECT 1) one
     LEFT JOIN LATERAL (
       SELECT d.outcome, d.last_attempt_at, d.failure_reason, d.failure_code,
              d.failure_host, d.failure_port
       FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id
       WHERE q.setting_id = $1 AND d.outcome IN ('delivered', 'failed')
       ORDER BY d.last_attempt_at DESC, d.id DESC LIMIT 1
     ) latest ON true`,
    [settingId],
  );
  const found = result.rows[0];
  const host = found?.failure_host ?? null;
  const port = found?.failure_port ?? null;
  return {
    last_sent_at: found?.last_sent_at?.toISOString() ?? null,
    last_failure:
      found?.outcome === "failed" && found.at && found.failure_reason
        ? {
            at: found.at.toISOString(),
            reason: found.failure_reason,
            code: found.failure_code,
            server:
              host && port !== null
                ? `${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}`
                : null,
          }
        : null,
  };
}

type Refused = { error: "not_found" | "not_allowed" };

/** Who may read the setup. An agent has no login, so no `recipient`. */
async function readAccess(
  db: Pool | PoolClient,
  personId: string,
  siteId: string,
): Promise<{ recipient: string | null; held: HeldRoles } | Refused> {
  const site = await db.query<{ email: string | null }>(
    `SELECT l.email FROM site s
     LEFT JOIN login l ON l.person_id = $1 AND l.organisation_id = s.organisation_id
       AND l.deleted_at IS NULL
     WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  const [found] = site.rows;
  if (!found) return { error: "not_found" };
  const held = await rolesAt(db, personId, siteId);
  if (!mayEditSite(held)) return { error: "not_allowed" };
  return { recipient: found.email, held };
}

/** Who may change, test or turn off the setup: someone with a login. */
async function access(
  db: Pool | PoolClient,
  personId: string,
  siteId: string,
): Promise<{ recipient: string; held: HeldRoles } | Refused> {
  const allowed = await readAccess(db, personId, siteId);
  if ("error" in allowed) return allowed;
  const { recipient, held } = allowed;
  return recipient ? { recipient, held } : { error: "not_found" };
}

async function readSetup(db: Pool | PoolClient, siteId: string) {
  const result = await db.query<MailRow>(
    "SELECT * FROM site_mail_setting WHERE site_id = $1 AND deleted_at IS NULL",
    [siteId],
  );
  return result.rows[0] ?? null;
}

export function createMailSetup({
  pool,
  secretKey,
  sendTest,
  now = () => new Date(),
}: {
  pool: Pool;
  secretKey: Buffer | null;
  sendTest: MailTestSender;
  now?: () => Date;
}) {
  return {
    async read(
      personId: string,
      siteId: string,
    ): Promise<MailSetupView | MailSetupError> {
      const allowed = await readAccess(pool, personId, siteId);
      if ("error" in allowed) return { error: allowed.error };
      return view(pool, await readSetup(pool, siteId), allowed.recipient);
    },

    async save(
      personId: string,
      siteId: string,
      body: unknown,
    ): Promise<MailSetupView | MailSetupError> {
      return withActor(
        pool,
        personId,
        async (tx): Promise<MailSetupView | MailSetupError> => {
          await lockSiteMail(tx.client, siteId);
          const allowed = await access(tx.client, personId, siteId);
          if ("error" in allowed) return { error: allowed.error };
          const saved = await readSetup(tx.client, siteId);
          const input = parseMailSetup(body, !!saved?.password_ciphertext);
          if ("error" in input) return input;

          const { settings, signIn } = input;
          let ciphertext: string | null = null;
          let generation: number | null = null;
          if (signIn.kind === "keep") {
            ciphertext = saved?.password_ciphertext ?? null;
            generation = saved?.password_generation ?? null;
          } else if (signIn.kind === "replace") {
            if (!secretKey) return { error: "mail_secret_unavailable" };
            ciphertext = sealMailPassword(secretKey, siteId, signIn.password);
            generation = (saved?.password_generation ?? 0) + 1;
          }

          const values = {
            ...settings,
            password_ciphertext: ciphertext,
            password_generation: generation,
          };
          if (saved) {
            const fields = Object.keys(values) as Array<keyof typeof values>;
            if (fields.every((field) => values[field] === saved[field]))
              return view(tx.client, saved, allowed.recipient);
          }
          await actAs(tx, allowed.held, "editSites");
          const row = saved
            ? await updateRecord<MailRow>(tx, TABLE, saved.id, values)
            : await createRecord<MailRow>(tx, TABLE, {
                site_id: siteId,
                ...values,
              });
          await settleOff(tx.client, "mail", siteId);
          return view(tx.client, row, allowed.recipient);
        },
      );
    },

    async test(
      personId: string,
      siteId: string,
      body: unknown,
    ): Promise<MailTestResult | MailSetupError> {
      const allowed = await access(pool, personId, siteId);
      if ("error" in allowed) return { error: allowed.error };
      const saved = await readSetup(pool, siteId);
      const input = parseMailSetup(body, !!saved?.password_ciphertext);
      if ("error" in input) return input;

      let password: string | null = null;
      if (input.signIn.kind === "replace") password = input.signIn.password;
      if (input.signIn.kind === "keep" && saved?.password_ciphertext) {
        if (!secretKey) return { error: "mail_secret_unavailable" };
        try {
          password = openMailPassword(
            secretKey,
            siteId,
            saved.password_ciphertext,
          );
        } catch {
          return { error: "mail_secret_unavailable" };
        }
      }
      const recipient = allowed.recipient;
      // Never pass the sender's raw error to the API or the request logger.
      const failure = await sendTest({
        settings: input.settings,
        password,
        recipient,
      }).catch((): MailSendFailure => ({ reason: "send", code: null }));
      if (failure) {
        const { reason } = failure;
        const code = "code" in failure ? failure.code : null;
        return {
          outcome: "failed",
          failure: {
            reason,
            code:
              code !== null &&
              Number.isInteger(code) &&
              code >= 400 &&
              code <= 599
                ? code
                : null,
          },
        };
      }
      return {
        outcome: "sent",
        recipient,
        sent_at: now().toISOString(),
      };
    },

    async waiting(
      personId: string,
      siteId: string,
    ): Promise<{ count: number } | MailSetupError> {
      const allowed = await readAccess(pool, personId, siteId);
      if ("error" in allowed) return { error: allowed.error };
      return { count: await countWaitingMail(pool, siteId) };
    },

    async turnOff(
      personId: string,
      siteId: string,
    ): Promise<
      { status: "off"; recipient: string; dropped: number } | MailSetupError
    > {
      return withActor(pool, personId, async (tx) => {
        await lockSiteMail(tx.client, siteId);
        const allowed = await access(tx.client, personId, siteId);
        if ("error" in allowed) return { error: allowed.error };
        const row = await readSetup(tx.client, siteId);
        if (row) {
          await actAs(tx, allowed.held, "editSites");
          await removeRecord(tx, TABLE, row.id, {
            host: null,
            port: null,
            security: null,
            username: null,
            from_name: null,
            from_address: null,
            password_ciphertext: null,
            password_generation: null,
          });
        }
        const dropped = await dropWaitingMail(tx.client, siteId);
        return {
          status: "off" as const,
          recipient: allowed.recipient,
          dropped,
        };
      });
    },
  };
}

export type MailSetup = ReturnType<typeof createMailSetup>;
