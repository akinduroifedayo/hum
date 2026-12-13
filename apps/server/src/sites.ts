import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import {
  normaliseSite,
  type SetupProblem,
  SITE_FIELDS,
  type SiteDetails,
  type SiteError,
  type SiteField,
  type SiteInput,
  type SiteMediaSettings,
  type SiteRequestSettings,
  type SitesView,
  siteMediaOf,
  siteProblem,
  siteRequestsOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  heldList,
  mayCreateSite,
  mayEditSite,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { endRequesterRoles } from "./people.ts";

export interface SitesService {
  list(personId: string): Promise<SitesView>;
  create(personId: string, input: SiteInput): Promise<SiteDetails | SiteError>;
  update(
    personId: string,
    siteId: string,
    changes: Partial<SiteInput>,
    media?: Partial<SiteMediaSettings>,
    requests?: Partial<SiteRequestSettings>,
    confirmRequesterShutdown?: boolean,
  ): Promise<SiteDetails | SiteError>;
}

type Db = Pool | PoolClient;

const REQUESTER_MEMBERS = `FROM site_member m
  JOIN person p ON p.id::text = m.person_id
  WHERE m.deleted_at IS NULL AND 'Requester' = ANY(m.roles)
    AND p.deleted_at IS NULL`;

async function readSites(
  db: Db,
  personId: string,
  siteId: string | null = null,
): Promise<SiteDetails[]> {
  const res = await db.query<
    {
      id: string;
      code: string;
      name: string;
      time_zone: string;
      currency: string;
      people: number;
      requesters: number;
      created_at: Date;
      creator: string | null;
      max_file_bytes: string;
      recording_keep: string;
      recording_keep_days: number | null;
      language: string;
    } & SiteRequestSettings
  >(
    `SELECT s.id, s.code, s.name, s.time_zone, s.currency, s.created_at,
            s.max_file_bytes, s.recording_keep, s.recording_keep_days, s.language,
            s.request_sign_in_required, s.request_limit_per_code,
            s.request_limit_per_device, s.request_photo_limit,
            creator.name AS creator,
            (SELECT count(*)::int FROM site_member m
             WHERE m.site_id = s.id AND m.deleted_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id::text = m.person_id)) AS people,
            (SELECT count(*)::int ${REQUESTER_MEMBERS}
             AND m.site_id = s.id AND p.access_ended_at IS NULL)
              AS requesters
     FROM site s
     LEFT JOIN person creator ON creator.id::text = s.created_by
     WHERE ${siteVisibleTo("$1")} AND ($2::uuid IS NULL OR s.id = $2::uuid)
     ORDER BY s.code`,
    [personId, siteId],
  );
  const sites: SiteDetails[] = [];
  for (const {
    creator,
    created_at,
    max_file_bytes,
    recording_keep,
    recording_keep_days,
    language,
    request_sign_in_required,
    request_limit_per_code,
    request_limit_per_device,
    request_photo_limit,
    ...site
  } of res.rows) {
    const held = await rolesAt(db, personId, site.id);
    sites.push({
      ...site,
      media: siteMediaOf({
        max_file_bytes,
        recording_keep,
        recording_keep_days,
        language,
      }),
      requests: siteRequestsOf({
        request_sign_in_required,
        request_limit_per_code,
        request_limit_per_device,
        request_photo_limit,
      }),
      created_at: created_at.toISOString(),
      created_by: creator,
      roles: heldList(held),
      may_edit: mayEditSite(held),
    });
  }
  return sites;
}

async function readSite(
  db: Db,
  personId: string,
  siteId: string,
): Promise<SiteDetails> {
  const [site] = await readSites(db, personId, siteId);
  if (!site) throw new Error(`site ${siteId} is not one of ${personId}'s`);
  return site;
}

async function problemWith(
  db: Db,
  input: Partial<SiteInput>,
): Promise<{ field: SiteField; problem: SetupProblem } | null> {
  const shared = siteProblem(input);
  if (shared || input.time_zone === undefined) return shared;
  const zone = await db.query<{ ok: boolean }>(
    "SELECT hum_is_time_zone($1) AS ok",
    [input.time_zone.trim()],
  );
  return zone.rows[0]?.ok
    ? null
    : { field: "time_zone", problem: "bad_time_zone" };
}

function isCodeTaken(err: unknown): boolean {
  return (
    err instanceof Error &&
    "constraint" in err &&
    err.constraint === "site_code_once"
  );
}

async function codeTaken(
  db: Db,
  personId: string,
  code: string,
): Promise<SiteError> {
  const holder = await db.query<{ name: string }>(
    `SELECT s.name FROM site s WHERE s.code = $2 AND ${siteVisibleTo("$1")}`,
    [personId, code],
  );
  return { error: "code_taken", taken_by: holder.rows[0]?.name ?? null };
}

export function createSitesService({ pool }: { pool: Pool }): SitesService {
  return {
    async list(personId) {
      const sites = await readSites(pool, personId);
      const held = await rolesAt(pool, personId, null);
      return { sites, may_create: mayCreateSite(held) };
    },

    async create(personId, input) {
      const held = await rolesAt(pool, personId, null);
      if (!mayCreateSite(held)) return { error: "not_allowed" };
      const problem = await problemWith(pool, input);
      if (problem) return { error: "invalid", ...problem };
      const site = normaliseSite(input);
      try {
        const id = await withActor(pool, personId, async (tx) => {
          await actAs(tx, held, "editSites");
          const person = await tx.client.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM person WHERE id = $1",
            [personId],
          );
          const created = await createRecord<Site>(tx, "site", {
            organisation_id: person.rows[0]?.organisation_id,
            ...site,
          });
          // Whoever creates a site is its Admin (Foundation rule 7).
          await createRecord(tx, "site_member", {
            site_id: created.id,
            person_id: personId,
            roles: ["Admin"],
          });
          return created.id;
        });
        return await readSite(pool, personId, id);
      } catch (err) {
        if (isCodeTaken(err)) return codeTaken(pool, personId, site.code);
        throw err;
      }
    },

    async update(
      personId,
      siteId,
      changes,
      media = {},
      requests = {},
      confirmRequesterShutdown = false,
    ) {
      const normal = normaliseSite(changes);
      try {
        return await withActor(
          pool,
          personId,
          async (tx): Promise<SiteDetails | SiteError> => {
            const found = await tx.client.query<Site & SiteRequestSettings>(
              `SELECT s.* FROM site s
               WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}
               FOR UPDATE OF s`,
              [personId, siteId],
            );
            const current = found.rows[0];
            if (!current) return { error: "not_found" };
            const held = await rolesAt(tx.client, personId, current.id);
            if (!mayEditSite(held)) return { error: "not_allowed" };
            await actAs(tx, held, "editSites");
            const problem = await problemWith(tx.client, changes);
            if (problem) return { error: "invalid", ...problem };
            const now = siteMediaOf(current);
            const next = { ...now, ...media };
            if (
              next.recording_keep === "days" &&
              next.recording_keep_days === null
            )
              return {
                error: "invalid_setting",
                field: "recording_keep_days",
                problem: "bad_days",
              };
            const changed: Record<string, unknown> = {};
            for (const field of SITE_FIELDS)
              if (
                normal[field] !== undefined &&
                normal[field] !== current[field]
              )
                changed[field] = normal[field];
            for (const [field, value] of Object.entries(media))
              if (value !== now[field as keyof SiteMediaSettings])
                changed[field] = value;
            for (const [field, value] of Object.entries(requests))
              if (value !== current[field as keyof SiteRequestSettings])
                changed[field] = value;
            const turningOff = changed.request_sign_in_required === false;
            if (turningOff && confirmRequesterShutdown !== true) {
              // The site lock blocks grants. Person locks also keep a restore
              // from reactivating a Requester between the count and shutdown.
              await tx.client.query(
                `SELECT p.id ${REQUESTER_MEMBERS}
                 AND m.site_id = $1 ORDER BY m.person_id FOR NO KEY UPDATE OF p`,
                [current.id],
              );
              const { requesters } = await readSite(
                tx.client,
                personId,
                current.id,
              );
              if (requesters > 0)
                return { error: "requester_confirmation_required", requesters };
            }
            if (Object.keys(changed).length > 0)
              await updateRecord(tx, "site", current.id, changed);
            // Sign-in going off ends the Requester roles here (#287); the
            // count is the one at this moment, not what the dialog showed.
            if (turningOff) {
              const ended = await endRequesterRoles(tx, personId, current.id);
              const site = await readSite(tx.client, personId, current.id);
              return { ...site, requester_roles_ended: ended };
            }
            return readSite(tx.client, personId, current.id);
          },
        );
      } catch (err) {
        if (isCodeTaken(err) && normal.code)
          return codeTaken(pool, personId, normal.code);
        throw err;
      }
    },
  };
}
