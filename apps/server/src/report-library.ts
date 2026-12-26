import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import type {
  ReportFolder,
  ReportLibrary,
  ReportLibraryChange,
  ReportLibraryItem,
  ReportPerson,
  ReportRefusal,
  ReportRights,
  ReportRightsPerson,
  SaveReportFolder,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles, heldAt, mayDo, rolesOf } from "./access.ts";
import { noteReportOpened } from "./first-week.ts";
import { pmShared } from "./pms.ts";
import { openReport } from "./report-access.ts";
import { brokenConstraint, otherReader } from "./report-builder.ts";

const { readablePmSite } = pmShared;

type Db = Pool | PoolClient;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const CHANGED: ReportRefusal = { error: "changed" };
const ACCESS_REFUSED: ReportRefusal = { error: "access_refused" };
const NOT_HERE: ReportRefusal = { error: "person_not_here" };

export type ReportLibraryService = ReturnType<
  typeof createReportLibraryService
>;

type ItemRow = Omit<ReportLibraryItem, "opened_at"> & {
  opened_at: Date | null;
};

/**
 * The reports open to the person now, or just one of them. A shared folder
 * holds a report for them only while its owner can still open the report too.
 */
async function itemsOf(
  db: Db,
  person: string,
  site: string,
  report: string | null = null,
): Promise<ReportLibraryItem[]> {
  const { rows } = await db.query<ItemRow>(
    `SELECT r.id AS report_id, r.name, may.access,
       json_build_object('person_id', o.id, 'name', o.name) AS owner,
       coalesce(e.favorite, false) AS favorite,
       coalesce(e.tags, '{}') AS tags,
       e.opened_at,
       ARRAY(SELECT f.id::text
             FROM report_library_entry placed
             JOIN report_folder f ON f.id = placed.folder_id
             WHERE placed.report_id = r.id
               AND hum_report_folder_access(f.id, $2) IS NOT NULL
               AND hum_report_access(r.id, f.person_id) IS NOT NULL
             ORDER BY lower(f.name), f.id) AS folder_ids
     FROM report r
     CROSS JOIN LATERAL hum_report_access(r.id, $2) AS may(access)
     JOIN person o ON o.id = r.person_id
     LEFT JOIN report_library_entry e
       ON e.report_id = r.id AND e.person_id = $2
     WHERE r.site_id = $1 AND may.access IS NOT NULL
       AND ($3::uuid IS NULL OR r.id = $3::uuid)
     ORDER BY lower(r.name), r.id`,
    [site, person, report],
  );
  return rows.map((row) => ({
    ...row,
    opened_at: row.opened_at?.toISOString() ?? null,
  }));
}

/** The person's own folders and those shared with them, or just one of them. */
async function foldersOf(
  db: Db,
  person: string,
  site: string,
  folder: string | null = null,
): Promise<ReportFolder[]> {
  const { rows } = await db.query<ReportFolder>(
    `SELECT f.id, f.version AS revision, f.name, may.access,
       json_build_object('person_id', o.id, 'name', o.name) AS owner,
       EXISTS (SELECT 1 FROM report_folder_share s
               WHERE s.folder_id = f.id AND s.deleted_at IS NULL) AS shared
     FROM report_folder f
     CROSS JOIN LATERAL hum_report_folder_access(f.id, $2) AS may(access)
     JOIN person o ON o.id = f.person_id
     WHERE f.site_id = $1 AND may.access IS NOT NULL
       AND ($3::uuid IS NULL OR f.id = $3::uuid)
     ORDER BY lower(f.name), f.id`,
    [site, person, folder],
  );
  return rows;
}

/** Holds the person's own folder, or says why they may not change it. */
async function ownFolder(
  client: PoolClient,
  person: string,
  site: string,
  id: string,
): Promise<{ name: string; version: number } | ReportRefusal> {
  const { rows } = await client.query<{
    name: string;
    version: number;
    access: ReportFolder["access"] | null;
  }>(
    `SELECT name, version, hum_report_folder_access(id, $3) AS access
     FROM report_folder
     WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL FOR UPDATE`,
    [id, site, person],
  );
  const row = rows[0];
  if (!row?.access) return NOT_FOUND;
  return row.access === "owner" ? row : ACCESS_REFUSED;
}

async function peopleIn(db: Db, folder: string): Promise<ReportPerson[]> {
  const { rows } = await db.query<ReportPerson>(
    `SELECT s.person_id, p.name
     FROM report_folder_share s JOIN person p ON p.id = s.person_id
     WHERE s.folder_id = $1 AND s.deleted_at IS NULL
     ORDER BY lower(p.name), s.person_id`,
    [folder],
  );
  return rows;
}

/** How each person finds and organizes the reports open to them. Nothing here changes who can open a report. */
export function createReportLibraryService({ pool }: { pool: Pool }) {
  function asFolderOwner<T extends object>(
    person: string,
    site: string,
    folder: string,
    use: (tx: ActorTx, held: HeldRoles) => Promise<T | ReportRefusal>,
  ): Promise<T | ReportRefusal> {
    return withActor(pool, person, async (tx) => {
      const held = await readablePmSite(tx.client, person, site);
      if (!held) return NOT_FOUND;
      const own = await ownFolder(tx.client, person, site, folder);
      return "error" in own ? own : use(tx, held);
    });
  }

  const setShare = (
    person: string,
    site: string,
    folder: string,
    reader: string,
    shared: boolean,
  ) =>
    asFolderOwner<{ people: ReportPerson[] }>(
      person,
      site,
      folder,
      async (tx, held) => {
        const { client } = tx;
        if (shared && !(await otherReader(client, person, reader, site)))
          return NOT_HERE;
        const { rows } = await client.query<{ id: string }>(
          `SELECT id FROM report_folder_share
           WHERE folder_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
          [folder, reader],
        );
        const share = rows[0];
        if (shared !== (share !== undefined)) {
          await actAs(tx, held, "readSiteRecords");
          if (share) await removeRecord(tx, "report_folder_share", share.id);
          else
            await createRecord(tx, "report_folder_share", {
              site_id: site,
              folder_id: folder,
              person_id: reader,
            });
        }
        return { people: await peopleIn(client, folder) };
      },
    );

  const changeEntry = (
    person: string,
    site: string,
    report: string,
    { opened, ...kept }: ReportLibraryChange,
  ): Promise<ReportLibraryItem | ReportRefusal> =>
    withActor(pool, person, async (tx) => {
      const { client } = tx;
      const held = await readablePmSite(client, person, site);
      if (!held || !(await openReport(client, person, site, report)))
        return NOT_FOUND;
      if (kept.folder_id) {
        const own = await ownFolder(client, person, site, kept.folder_id);
        if ("error" in own) return own;
      }
      const { rows } = await client.query<{
        id: string;
        favorite: boolean;
        tags: string[];
        folder_id: string | null;
      }>(
        `SELECT id, favorite, tags, folder_id FROM report_library_entry
         WHERE report_id = $1 AND person_id = $2 FOR UPDATE`,
        [report, person],
      );
      const entry = rows[0];
      const same =
        entry !== undefined &&
        !opened &&
        JSON.stringify({ ...entry, ...kept }) === JSON.stringify(entry);
      if (!same) {
        await actAs(tx, held, "readSiteRecords");
        const fields = { ...kept, ...(opened && { opened_at: new Date() }) };
        if (entry)
          await updateRecord(tx, "report_library_entry", entry.id, fields);
        else
          await createRecord(tx, "report_library_entry", {
            site_id: site,
            person_id: person,
            report_id: report,
            ...fields,
          });
      }
      if (opened) await noteReportOpened(tx, person, site, report);
      const [item] = await itemsOf(client, person, site, report);
      return item ?? NOT_FOUND;
    });

  const keepFolder = (
    person: string,
    site: string,
    id: string,
    { name, revision }: SaveReportFolder,
  ): Promise<ReportFolder | ReportRefusal> =>
    withActor(pool, person, async (tx) => {
      const { client } = tx;
      const held = await readablePmSite(client, person, site);
      if (!held) return NOT_FOUND;
      const found = await ownFolder(client, person, site, id);
      const making = "error" in found;
      if (making && (found.error !== "not_found" || revision > 0)) return found;
      if (making || found.name !== name) {
        if (!making && found.version !== revision) return CHANGED;
        await actAs(tx, held, "readSiteRecords");
        if (making)
          await createRecord(tx, "report_folder", {
            id,
            site_id: site,
            person_id: person,
            name,
          });
        else await updateRecord(tx, "report_folder", id, { name });
      }
      const [folder] = await foldersOf(client, person, site, id);
      return folder ?? NOT_FOUND;
    });

  return {
    async library(
      person: string,
      site: string,
    ): Promise<ReportLibrary | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      return {
        reports: await itemsOf(pool, person, site),
        folders: await foldersOf(pool, person, site),
      };
    },

    /** Tags, favorites, files or marks as opened one report, for this person alone. */
    async change(
      person: string,
      site: string,
      report: string,
      input: ReportLibraryChange,
    ): Promise<ReportLibraryItem | ReportRefusal> {
      try {
        return await changeEntry(person, site, report, input);
      } catch (err) {
        // Another device made this person's first entry meanwhile: change that one.
        if (brokenConstraint(err) !== "report_library_entry_once") throw err;
        return changeEntry(person, site, report, input);
      }
    },

    /**
     * A repeat of a save that already landed answers with the folder as it is.
     * An id in use by a folder closed to the person answers as not found.
     */
    async saveFolder(
      person: string,
      site: string,
      id: string,
      input: SaveReportFolder,
    ): Promise<ReportFolder | ReportRefusal> {
      const save = async (): Promise<ReportFolder | ReportRefusal | null> => {
        try {
          return await keepFolder(person, site, id, input);
        } catch (err) {
          switch (brokenConstraint(err)) {
            case "report_folder_name_once":
              return { error: "name_taken" };
            case "report_folder_pkey":
              return null;
          }
          throw err;
        }
      };
      return (await save()) ?? (await save()) ?? NOT_FOUND;
    },

    /** Its reports stay where they are for everyone who can open them. */
    async removeFolder(
      person: string,
      site: string,
      id: string,
    ): Promise<{ removed: true } | ReportRefusal> {
      const result = await asFolderOwner<{ removed: true }>(
        person,
        site,
        id,
        async (tx, held) => {
          await actAs(tx, held, "readSiteRecords");
          await removeRecord(tx, "report_folder", id);
          return { removed: true };
        },
      );
      if (!("error" in result) || result.error !== "not_found") return result;
      const gone = await pool.query(
        `SELECT 1 FROM report_folder
         WHERE id = $1 AND site_id = $2 AND person_id = $3
           AND deleted_at IS NOT NULL`,
        [id, site, person],
      );
      return gone.rowCount ? { removed: true } : result;
    },

    people: (person: string, site: string, folder: string) =>
      asFolderOwner<{ people: ReportPerson[] }>(
        person,
        site,
        folder,
        async ({ client }) => ({ people: await peopleIn(client, folder) }),
      ),

    share: (person: string, site: string, folder: string, reader: string) =>
      setShare(person, site, folder, reader, true),

    unshare: (person: string, site: string, folder: string, reader: string) =>
      setShare(person, site, folder, reader, false),

    /** Who the folder or the report is shared with, and what each may do with the report now. */
    rights: (person: string, site: string, folder: string, report: string) =>
      asFolderOwner<{ people: ReportRights }>(
        person,
        site,
        folder,
        async ({ client }) => {
          const open = await openReport(client, person, site, report);
          if (!open) return NOT_FOUND;
          if (open.access !== "owner") return { people: null };
          const { rows } = await client.query<ReportRightsPerson>(
            `SELECT p.id AS person_id, p.name,
               hum_report_access($1, p.id) AS access,
               reach.group_access,
               EXISTS (SELECT 1 FROM report_block b
                       WHERE b.report_id = $1 AND b.person_id = p.id
                         AND b.deleted_at IS NULL) AS blocked,
               s.id IS NOT NULL AS in_folder
             FROM person p
             LEFT JOIN report_folder_share s ON s.folder_id = $2
               AND s.person_id = p.id AND s.deleted_at IS NULL
             LEFT JOIN (
               SELECT g.person_id,
                 CASE max(CASE g.access WHEN 'editor' THEN 2 ELSE 1 END)
                        FILTER (WHERE g.audience <> 'person')
                   WHEN 2 THEN 'editor' WHEN 1 THEN 'viewer' END AS group_access
               FROM hum_report_reach($1) g GROUP BY g.person_id
             ) reach ON reach.person_id = p.id
             WHERE p.id <> $3
               AND (s.id IS NOT NULL OR reach.person_id IS NOT NULL)
             ORDER BY lower(p.name), p.id`,
            [report, folder, person],
          );
          const roles = await rolesOf(
            client,
            rows.map((each) => each.person_id),
          );
          return {
            people: rows.filter(({ person_id }) => {
              const each = roles.get(person_id);
              return each && mayDo(heldAt(each, site), "readSiteRecords");
            }),
          };
        },
      ),
  };
}
