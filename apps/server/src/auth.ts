import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type Client,
  type GuestEndReason,
  isSyncIdentity,
  normaliseEmail,
  normaliseSite,
  type SessionView,
  type SetupField,
  type SetupProblem,
  type SetupRequest,
  type SignInRequest,
  setupProblem,
  type Units,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  GUEST_ACCESS_ACTOR,
  heldAt,
  heldList,
  mayDo,
  personRoles,
  siteVisibleTo,
} from "./access.ts";
import {
  DUMMY_HASH,
  hashPassword,
  newPasswordProblem,
  verifyPassword,
} from "./passwords.ts";

/** Who a request acts as, from its session. */
export interface Identity {
  session_id?: string;
  person_id: string;
  device_id: string;
  client: Client;
}

export type SetupResult =
  | { ok: true; token: string; view: SessionView }
  | { ok: false; error: "already_set_up" }
  | { ok: false; error: "invalid"; field: SetupField; problem: SetupProblem };

export type SignInResult =
  | { ok: true; token: string; view: SessionView }
  | { ok: false; error: "wrong_details" | "paused" };

export type Authenticated =
  | { ok: true; identity: Identity }
  | { ok: false; error: "signed_out" | "session_ended"; restored?: true }
  | { ok: false; error: "guest_access_ended"; reason: GuestEndReason };

export interface AuthService {
  /** "new" until an organisation exists. */
  setupState(): Promise<"new" | "ready">;
  /** First run: the organisation, its first Admin and site, and a session. */
  setup(request: SetupRequest): Promise<SetupResult>;
  signIn(request: SignInRequest): Promise<SignInResult>;
  /** Finds the token's session, ending it when idle, and records active use. */
  authenticate(
    token: string,
    activity?: "active" | "passive",
    syncIdentity?: string,
  ): Promise<Authenticated>;
  view(personId: string, client?: Client): Promise<SessionView>;
  /** Ends the token's session, if it is still open. */
  signOut(token: string): Promise<void>;
  /**
   * The guest a token names when the end of their access now in force (the
   * end date, their last Close or an Admin's) closed this very session
   * (#177). Null for any other token: a live one, one from an earlier end a
   * restore undid, a staff session. It gives no session and no read: only
   * the ended guest intake takes it, and checks it again as it writes.
   */
  endedGuest(token: string): Promise<(Identity & { site_id: string }) | null>;
}

/** Actors for server-side events with no person behind them. */
export const SIGN_IN_ACTOR = "system:sign-in";
export const SESSIONS_ACTOR = "system:sessions";

const LOCKOUT_TRIES = 10;
const LOCKOUT_WINDOW = "15 minutes";
const IDLE_LIMIT = "30 days";
// last_seen_at can lag the last contact by up to this, so idle allows for it.
const TOUCH_EVERY = "1 minute";
// Any fixed number; serialises concurrent first runs.
export const SETUP_LOCK = 6_400_064;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * SQL for when an email's sign-in unlocks by itself, or null while it isn't
 * locked: its last ten wrong tries since `cleared` fall within 15 minutes and
 * the newest is under 15 minutes old. `pending` counts a try not yet stored.
 * Every argument is SQL.
 */
export function lockedUntil(
  organisation: string,
  email: string,
  cleared: string,
  pending?: string,
): string {
  return `(SELECT max(recent.created_at) + interval '${LOCKOUT_WINDOW}'
     FROM (SELECT created_at FROM sign_in_failure
           WHERE organisation_id = ${organisation} AND email = ${email}
             AND reason = 'wrong_details'
             AND created_at > coalesce(${cleared}, '-infinity'::timestamptz)
           ${pending ? `UNION ALL SELECT ${pending}` : ""}
           ORDER BY created_at DESC LIMIT ${LOCKOUT_TRIES}) recent
     HAVING count(*) = ${LOCKOUT_TRIES}
       AND max(recent.created_at) - min(recent.created_at) <= interval '${LOCKOUT_WINDOW}'
       AND max(recent.created_at) > clock_timestamp() - interval '${LOCKOUT_WINDOW}')`;
}

export async function lockEmail(
  client: PoolClient,
  organisationId: string,
  email: string,
) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::text || ':' || $2, 0))",
    [organisationId, email],
  );
}

/** One organisation-wide address, including ended accounts and uninvited people. */
export async function lockEmailOwner(
  client: PoolClient,
  organisationId: string,
  email: string,
) {
  await lockEmail(client, organisationId, email);
  const owner = await client.query<{ person_id: string }>(
    `SELECT person_id FROM login WHERE organisation_id = $1 AND email = $2
     UNION ALL
     SELECT id FROM import_person WHERE organisation_id = $1 AND email = $2 AND deleted_at IS NULL`,
    [organisationId, email],
  );
  return owner.rows[0]?.person_id;
}

export async function lockEmailAndGetClearFields(
  client: PoolClient,
  loginId: string,
  reason: "unlock" | "new_password",
): Promise<Record<string, unknown> | null> {
  const login = await client.query<{ organisation_id: string; email: string }>(
    "SELECT organisation_id, email FROM login WHERE id = $1",
    [loginId],
  );
  const row = login.rows[0];
  if (!row) throw new Error(`login ${loginId} not found`);
  await lockEmail(client, row.organisation_id, row.email);
  // As text, so the watermark keeps the database's microseconds.
  const locked = await client.query<{ now: string }>(
    `SELECT clock_timestamp()::text AS now FROM login l
     WHERE l.id = $1
       AND ${lockedUntil("l.organisation_id", "l.email", "l.failures_cleared_at")} IS NOT NULL`,
    [loginId],
  );
  const now = locked.rows[0]?.now;
  return now
    ? { failures_cleared_at: now, failures_cleared_reason: reason }
    : null;
}

function newToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

async function theOrganisation(
  db: Pool | PoolClient,
): Promise<{ id: string } | undefined> {
  const res = await db.query<{ id: string }>(
    "SELECT id FROM organisation WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1",
  );
  return res.rows[0];
}

export async function openSession(
  tx: ActorTx,
  organisationId: string,
  personId: string,
  client: Client,
  deviceId: string,
): Promise<string> {
  const { token, tokenHash } = newToken();
  await createRecord(tx, "auth_session", {
    organisation_id: organisationId,
    person_id: personId,
    device_id: deviceId,
    client,
    token_hash: tokenHash,
  });
  return token;
}

/**
 * Ends a guest's access for `reason` when it holds, as Hum (#176). The
 * database checks the reason again under the person's lock, so a repeat, a
 * race with a close or a restore changes nothing.
 */
export async function endGuestAccess(
  pool: Pool,
  personId: string,
  reason: "end_date" | "last_work_closed",
): Promise<boolean> {
  return withActor(pool, GUEST_ACCESS_ACTOR, async (tx) => {
    const res = await tx.client.query<{ ended: boolean }>(
      "SELECT hum_end_guest_access($1, $2) AS ended",
      [personId, reason],
    );
    return res.rows[0]?.ended ?? false;
  });
}

/** Ends the access of every guest past their end date; the count ended. */
export async function sweepGuests(pool: Pool): Promise<number> {
  const due = await pool.query<{ person_id: string }>(
    `SELECT g.person_id FROM site_guest g JOIN person p ON p.id = g.person_id
     WHERE p.access_ended_at IS NULL AND p.deleted_at IS NULL
       AND clock_timestamp() >= hum_guest_ends_at(g)
     ORDER BY g.person_id`,
  );
  let ended = 0;
  for (const { person_id } of due.rows)
    if (await endGuestAccess(pool, person_id, "end_date")) ended++;
  return ended;
}

export function createAuthService({
  pool,
  passwords = { hashPassword, verifyPassword },
}: {
  pool: Pool;
  /** Tests pass a version that hashes each password once. */
  passwords?: {
    hashPassword: typeof hashPassword;
    verifyPassword: typeof verifyPassword;
  };
}): AuthService {
  // Full exports omit sessions. Even without the old token row we can
  // compare the phone's version without looking up any supplied person.
  // One statement, so a restore can't commit between the two reads.
  async function install(scope: string) {
    const { rows } = await pool.query<{ id: string; set_up: boolean }>(
      `SELECT id, EXISTS (SELECT FROM organisation WHERE deleted_at IS NULL) AS set_up
       FROM sync_epoch`,
    );
    const epoch = rows[0];
    if (!epoch) throw new Error("sync_epoch is empty");
    return {
      phoneVersion: `${scope}.${hashToken(`${epoch.id}:${scope}`)}`,
      setUp: epoch.set_up,
    };
  }

  async function view(personId: string, client?: Client): Promise<SessionView> {
    const res = await pool.query<{
      id: string;
      name: string;
      email: string;
      organisation_id: string;
      organisation_name: string;
      organisation_units: Units;
      guest_site_id: string | null;
      guest_ends_on: string | null;
    }>(
      `SELECT p.id, p.name, l.email,
              o.id AS organisation_id, o.name AS organisation_name,
              o.units AS organisation_units,
              g.site_id AS guest_site_id, g.ends_on::text AS guest_ends_on
       FROM person p
       JOIN login l ON l.person_id = p.id
       JOIN organisation o ON o.id = p.organisation_id
       LEFT JOIN site_guest g ON g.person_id = p.id AND l.kind = 'guest'
       WHERE p.id = $1`,
      [personId],
    );
    const person = res.rows[0];
    if (!person) throw new Error(`person ${personId} has no login`);
    const phone =
      client === "phone"
        ? { sync_identity: (await install(hashToken(person.id))).phoneVersion }
        : {};
    if (person.guest_site_id && person.guest_ends_on) {
      // A guest's one site, with no roles (#176).
      const site = await pool.query<{
        id: string;
        code: string;
        name: string;
        time_zone: string;
        currency: string;
      }>(
        "SELECT id, code, name, time_zone, currency FROM site WHERE id = $1 AND deleted_at IS NULL",
        [person.guest_site_id],
      );
      return {
        ...phone,
        person: { id: person.id, name: person.name, email: person.email },
        organisation: {
          id: person.organisation_id,
          name: person.organisation_name,
          units: person.organisation_units,
        },
        company_role: null,
        sites: site.rows.map((s) => ({ ...s, roles: [] })),
        guest: { site_id: person.guest_site_id, ends_on: person.guest_ends_on },
      };
    }
    const sites = await pool.query<{
      id: string;
      code: string;
      name: string;
      time_zone: string;
      currency: string;
    }>(
      `SELECT s.id, s.code, s.name, s.time_zone, s.currency FROM site s
       WHERE ${siteVisibleTo("$1")}
       ORDER BY s.code`,
      [personId],
    );
    const held = await personRoles(pool, personId);
    return {
      ...phone,
      person: { id: person.id, name: person.name, email: person.email },
      organisation: {
        id: person.organisation_id,
        name: person.organisation_name,
        units: person.organisation_units,
      },
      company_role: held.company,
      sites: sites.rows.map((s) => ({
        ...s,
        roles: heldList(heldAt(held, s.id)),
        ...(mayDo(heldAt(held, s.id), "recordStopWithoutWorkOrder") && {
          may_record_stops: true,
        }),
      })),
    };
  }

  async function serverSetupProblem(
    request: SetupRequest,
  ): Promise<{ field: SetupField; problem: SetupProblem } | null> {
    const shared = setupProblem(request);
    if (shared) return shared;
    const password = newPasswordProblem(request.admin.password);
    if (password) return { field: "admin.password", problem: password };
    const zone = await pool.query<{ ok: boolean }>(
      "SELECT hum_is_time_zone($1) AS ok",
      [request.site.time_zone.trim()],
    );
    if (!zone.rows[0]?.ok)
      return { field: "site.time_zone", problem: "bad_time_zone" };
    return null;
  }

  async function endSession(
    actor: string,
    sessionId: string,
    reason: "signed_out" | "idle",
  ) {
    await withActor(pool, actor, async (tx) => {
      const open = await tx.client.query(
        "SELECT 1 FROM auth_session WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
        [sessionId],
      );
      if (open.rowCount)
        await removeRecord(tx, "auth_session", sessionId, {
          ended_reason: reason,
        });
    });
  }

  async function findSession(token: string) {
    if (!TOKEN.test(token)) return undefined;
    const res = await pool.query<{
      id: string;
      person_id: string;
      device_id: string;
      client: Client;
      ended_reason: "signed_out" | "idle" | "access_ended" | null;
      removed: boolean;
      idle: boolean;
      stale: boolean;
      guest: boolean;
      guest_expired: boolean;
      guest_ended_reason: GuestEndReason | null;
    }>(
      `SELECT s.id, s.person_id, s.device_id, s.client, s.ended_reason,
              p.deleted_at IS NOT NULL OR p.access_ended_at IS NOT NULL AS removed,
              s.last_seen_at < clock_timestamp() - $2::interval - $3::interval AS idle,
              s.last_seen_at < clock_timestamp() - $3::interval AS stale,
              g.id IS NOT NULL AS guest,
              coalesce(clock_timestamp() >= hum_guest_ends_at(g), false) AS guest_expired,
              CASE WHEN p.access_ended_at IS NOT NULL
                THEN coalesce(g.ended_reason, 'ended_by_person') END AS guest_ended_reason
       FROM auth_session s JOIN person p ON p.id = s.person_id
       JOIN login l ON l.person_id = p.id
       LEFT JOIN site_guest g ON g.person_id = p.id AND l.kind = 'guest'
       WHERE s.token_hash = $1`,
      [hashToken(token), IDLE_LIMIT, TOUCH_EVERY],
    );
    return res.rows[0];
  }

  /**
   * Checks the pause, verifies the password and records a failed try under
   * one advisory lock on the organisation and email, so one email's tries
   * are judged one at a time across every server process.
   */
  function judge(
    organisationId: string,
    email: string,
    password: string,
    deviceId: string,
  ): Promise<
    | { ok: true; login: { id: string; person_id: string }; rehash: boolean }
    | { ok: false; error: "wrong_details" | "paused" }
  > {
    return withActor(pool, SIGN_IN_ACTOR, async ({ client }) => {
      await lockEmail(client, organisationId, email);
      const found = await client.query<{
        id: string;
        person_id: string;
        password_hash: string | null;
      }>(
        `SELECT l.id, l.person_id, l.password_hash FROM login l
         JOIN person p ON p.id = l.person_id
         WHERE l.organisation_id = $1 AND l.email = $2
           AND l.deleted_at IS NULL AND p.deleted_at IS NULL
           AND p.access_ended_at IS NULL`,
        [organisationId, email],
      );
      const login = found.rows[0];
      const until = (pending?: string) =>
        lockedUntil(
          "$1::uuid",
          "$2::text",
          `(SELECT failures_cleared_at FROM login
            WHERE organisation_id = $1::uuid AND email = $2::text)`,
          pending,
        );
      const fail = async (reason: "wrong_details" | "paused") => {
        await client.query(
          `INSERT INTO sign_in_failure
             (organisation_id, email, person_id, device_id, reason, created_at, starts_lock)
           SELECT $1::uuid, $2::text, $3::uuid, $4::text, $5::text, attempt.at,
                  $5::text = 'wrong_details' AND ${until("attempt.at")} IS NOT NULL
           FROM (SELECT clock_timestamp() AS at) attempt`,
          [organisationId, email, login?.person_id ?? null, deviceId, reason],
        );
        return { ok: false, error: reason } as const;
      };

      const paused = await client.query<{ locked: boolean }>(
        `SELECT ${until()} IS NOT NULL AS locked`,
        [organisationId, email],
      );
      if (paused.rows[0]?.locked) return fail("paused");
      const { ok, rehash } = await passwords.verifyPassword(
        password,
        login?.password_hash ?? DUMMY_HASH,
      );
      if (!login?.password_hash || !ok) return fail("wrong_details");
      return { ok: true, login, rehash };
    });
  }

  async function tryPassword(
    organisationId: string,
    email: string,
    password: string,
    client: Client,
    device_id: string,
  ): Promise<SignInResult> {
    const judged = await judge(organisationId, email, password, device_id);
    if (!judged.ok) return judged;
    const { login, rehash } = judged;
    const newHash = rehash ? await passwords.hashPassword(password) : null;
    const token = await withActor(pool, login.person_id, async (tx) => {
      if (newHash)
        await updateRecord(tx, "login", login.id, { password_hash: newHash });
      return openSession(
        tx,
        organisationId,
        login.person_id,
        client,
        device_id,
      );
    });
    return { ok: true, token, view: await view(login.person_id, client) };
  }

  return {
    view,

    async setupState() {
      return (await theOrganisation(pool)) ? "ready" : "new";
    },

    async setup(request) {
      if (await theOrganisation(pool))
        return { ok: false, error: "already_set_up" };
      const problem = await serverSetupProblem(request);
      if (problem) return { ok: false, error: "invalid", ...problem };

      const passwordHash = await passwords.hashPassword(request.admin.password);
      const personId = randomUUID();
      const token = await withActor(pool, personId, async (tx) => {
        await tx.client.query("SELECT pg_advisory_xact_lock($1)", [SETUP_LOCK]);
        if (await theOrganisation(tx.client)) return null;
        // First run makes its maker the company-level Admin.
        await setAuditContext(tx, { role: { role: "Admin", company: true } });
        const organisation = await createRecord<RecordFields>(
          tx,
          "organisation",
          {
            name: request.organisation.name.trim(),
            units: request.organisation.units,
          },
        );
        await createRecord(tx, "person", {
          id: personId,
          organisation_id: organisation.id,
          name: request.admin.name.trim(),
          company_role: "Admin",
        });
        await createRecord(tx, "login", {
          organisation_id: organisation.id,
          person_id: personId,
          email: normaliseEmail(request.admin.email),
          password_hash: passwordHash,
        });
        const site = await createRecord<RecordFields>(tx, "site", {
          organisation_id: organisation.id,
          ...normaliseSite(request.site),
        });
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: personId,
          roles: ["Admin"],
        });
        await createRecord(tx, "first_week_list", {
          organisation_id: organisation.id,
          site_id: site.id,
          person_id: personId,
        });
        // The 34 starter asset types, in the units just picked (Foundation rule 12).
        await tx.client.query("SELECT hum_provision_starter_asset_types($1)", [
          organisation.id,
        ]);
        return openSession(
          tx,
          organisation.id,
          personId,
          request.client,
          request.device_id,
        );
      });
      if (!token) return { ok: false, error: "already_set_up" };
      return { ok: true, token, view: await view(personId, request.client) };
    },

    async signIn({ email: typed, password, client, device_id }) {
      const email = normaliseEmail(typed);
      const organisation = await theOrganisation(pool);
      if (!organisation || email === "")
        return { ok: false, error: "wrong_details" };
      const guest = await pool.query<{ person_id: string }>(
        `SELECT l.person_id FROM login l JOIN site_guest g ON g.person_id = l.person_id
         WHERE l.organisation_id = $1 AND l.email = $2 AND l.kind = 'guest'
           AND clock_timestamp() >= hum_guest_ends_at(g)`,
        [organisation.id, email],
      );
      if (guest.rows[0])
        await endGuestAccess(pool, guest.rows[0].person_id, "end_date");
      return tryPassword(organisation.id, email, password, client, device_id);
    },

    async authenticate(token, activity = "active", syncIdentity) {
      if (syncIdentity !== undefined && !isSyncIdentity(syncIdentity))
        return { ok: false, error: "signed_out" };
      const scope = syncIdentity?.slice(0, 64);
      const session = await findSession(token);
      // Another person's identity learns nothing about this copy of Hum.
      if (scope && session && scope !== hashToken(session.person_id))
        return { ok: false, error: "signed_out" };
      if (scope) {
        const { phoneVersion, setUp } = await install(scope);
        // An empty Hum may be waiting for its restore, so nothing is back yet.
        if (syncIdentity !== phoneVersion)
          return setUp
            ? { ok: false, error: "session_ended", restored: true }
            : { ok: false, error: "signed_out" };
      }
      if (!session) return { ok: false, error: "signed_out" };
      // A guest past their end date is ended here, before the sweep gets
      // to them, so every route sees the gate at once (#176).
      if (session.guest && session.guest_expired && !session.removed) {
        await endGuestAccess(pool, session.person_id, "end_date");
        return { ok: false, error: "guest_access_ended", reason: "end_date" };
      }
      if (session.guest && session.guest_ended_reason)
        return {
          ok: false,
          error: "guest_access_ended",
          reason: session.guest_ended_reason,
        };
      if (session.ended_reason)
        return {
          ok: false,
          error:
            session.ended_reason === "idle" ? "session_ended" : "signed_out",
        };
      if (session.removed) return { ok: false, error: "signed_out" };
      if (session.idle) {
        await endSession(SESSIONS_ACTOR, session.id, "idle");
        return { ok: false, error: "session_ended" };
      }
      if (activity === "active" && session.stale)
        await withActor(pool, session.person_id, (tx) =>
          tx.client.query(
            "UPDATE auth_session SET last_seen_at = clock_timestamp() WHERE id = $1",
            [session.id],
          ),
        );
      return {
        ok: true,
        identity: {
          session_id: session.id,
          person_id: session.person_id,
          device_id: session.device_id,
          client: session.client,
        },
      };
    },

    async signOut(token) {
      const session = await findSession(token);
      if (!session || session.ended_reason) return;
      if (session.idle) await endSession(SESSIONS_ACTOR, session.id, "idle");
      else await endSession(session.person_id, session.id, "signed_out");
    },

    async endedGuest(token) {
      const session = await findSession(token);
      if (!session?.guest) return null;
      // Past the end date and not yet swept: end it now, as every route does.
      if (session.guest_expired && !session.removed)
        await endGuestAccess(pool, session.person_id, "end_date");
      // Any end of their access counts, an Admin's too, but only the
      // session that end closed (`hum_ended_guest_site`, 0053).
      const found = await pool.query<{
        id: string;
        person_id: string;
        device_id: string;
        client: Client;
        site_id: string;
      }>(
        `SELECT s.id, s.person_id, s.device_id, s.client,
                hum_ended_guest_site(s.id) AS site_id
         FROM auth_session s
         WHERE s.token_hash = $1 AND hum_ended_guest_site(s.id) IS NOT NULL`,
        [hashToken(token)],
      );
      const ended = found.rows[0];
      return ended
        ? {
            session_id: ended.id,
            person_id: ended.person_id,
            device_id: ended.device_id,
            client: ended.client,
            site_id: ended.site_id,
          }
        : null;
    },
  };
}
