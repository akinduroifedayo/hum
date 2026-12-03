import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type Client,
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
import { heldAt, heldList, personRoles, siteVisibleTo } from "./access.ts";
import {
  DUMMY_HASH,
  hashPassword,
  newPasswordProblem,
  verifyPassword,
} from "./passwords.ts";

/** Who a request acts as, from its session. */
export interface Identity {
  person_id: string;
  device_id: string;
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
  | { ok: false; error: "signed_out" | "session_ended" };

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
  ): Promise<Authenticated>;
  view(personId: string): Promise<SessionView>;
  /** Ends the token's session, if it is still open. */
  signOut(token: string): Promise<void>;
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
const SETUP_LOCK = 6_400_064;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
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

export function createAuthService({ pool }: { pool: Pool }): AuthService {
  async function view(personId: string): Promise<SessionView> {
    const res = await pool.query<{
      id: string;
      name: string;
      email: string;
      organisation_id: string;
      organisation_name: string;
      organisation_units: Units;
    }>(
      `SELECT p.id, p.name, l.email,
              o.id AS organisation_id, o.name AS organisation_name,
              o.units AS organisation_units
       FROM person p
       JOIN login l ON l.person_id = p.id
       JOIN organisation o ON o.id = p.organisation_id
       WHERE p.id = $1`,
      [personId],
    );
    const person = res.rows[0];
    if (!person) throw new Error(`person ${personId} has no login`);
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

  async function lockedOut(
    db: PoolClient,
    organisationId: string,
    email: string,
  ) {
    const res = await db.query<{ locked: boolean }>(
      `SELECT count(*) = $3 AND max(created_at) - min(created_at) <= $4::interval
              AND max(created_at) > clock_timestamp() - $4::interval AS locked
       FROM (SELECT created_at FROM sign_in_failure
             WHERE organisation_id = $1 AND email = $2 AND reason = 'wrong_details'
             ORDER BY created_at DESC LIMIT $3) recent`,
      [organisationId, email, LOCKOUT_TRIES, LOCKOUT_WINDOW],
    );
    return res.rows[0]?.locked === true;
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
      ended_reason: "signed_out" | "idle" | "access_ended" | null;
      removed: boolean;
      idle: boolean;
      stale: boolean;
    }>(
      `SELECT s.id, s.person_id, s.device_id, s.ended_reason,
              p.deleted_at IS NOT NULL OR p.access_ended_at IS NOT NULL AS removed,
              s.last_seen_at < clock_timestamp() - $2::interval - $3::interval AS idle,
              s.last_seen_at < clock_timestamp() - $3::interval AS stale
       FROM auth_session s JOIN person p ON p.id = s.person_id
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
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::text || ':' || $2, 0))",
        [organisationId, email],
      );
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
      const fail = async (reason: "wrong_details" | "paused") => {
        await client.query(
          `INSERT INTO sign_in_failure (organisation_id, email, person_id, device_id, reason)
           VALUES ($1, $2, $3, $4, $5)`,
          [organisationId, email, login?.person_id ?? null, deviceId, reason],
        );
        return { ok: false, error: reason } as const;
      };

      if (await lockedOut(client, organisationId, email)) return fail("paused");
      const { ok, rehash } = await verifyPassword(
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
    const newHash = rehash ? await hashPassword(password) : null;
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
    return { ok: true, token, view: await view(login.person_id) };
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

      const passwordHash = await hashPassword(request.admin.password);
      const personId = randomUUID();
      const token = await withActor(pool, personId, async (tx) => {
        await tx.client.query("SELECT pg_advisory_xact_lock($1)", [SETUP_LOCK]);
        if (await theOrganisation(tx.client)) return null;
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
      return { ok: true, token, view: await view(personId) };
    },

    async signIn({ email: typed, password, client, device_id }) {
      const email = normaliseEmail(typed);
      const organisation = await theOrganisation(pool);
      if (!organisation || email === "")
        return { ok: false, error: "wrong_details" };
      return tryPassword(organisation.id, email, password, client, device_id);
    },

    async authenticate(token, activity = "active") {
      const session = await findSession(token);
      if (!session) return { ok: false, error: "signed_out" };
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
          person_id: session.person_id,
          device_id: session.device_id,
        },
      };
    },

    async signOut(token) {
      const session = await findSession(token);
      if (!session || session.ended_reason) return;
      if (session.idle) await endSession(SESSIONS_ACTOR, session.id, "idle");
      else await endSession(session.person_id, session.id, "signed_out");
    },
  };
}
