import { randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  restoreRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  choicesAllowed,
  choicesCover,
  duplicateReport,
  REPORT_TRASH_DAYS,
  type ReportDeletion,
  type ReportDependent,
  type ReportDependentAction,
  type ReportDependentChoice,
  type ReportDependentKind,
  type ReportRefusal,
  redirectReportLinks,
  reportLinksFit,
  type SavedReport,
  type TrashedReport,
  type TrashReport,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs } from "./access.ts";
import { pinnedReports } from "./home-report-pins.ts";
import { pmShared } from "./pms.ts";
import { openReport, type ReportRow, reportOf } from "./report-access.ts";
import {
  ACCESS_REFUSED,
  CHANGED,
  type Db,
  lockReport,
  NOT_FOUND,
  refusalOf,
} from "./report-builder.ts";
import { scheduledReports } from "./report-schedules.ts";

const { readablePmSite } = pmShared;

const TRASH_MS = REPORT_TRASH_DAYS * 24 * 60 * 60 * 1000;
const REPLACEMENT_REFUSED: ReportRefusal = { error: "replacement_refused" };

export type ReportTrashService = ReturnType<typeof createReportTrash>;

/** The report its owner is deleting, and where. */
export interface ReportUse {
  readonly person: string;
  readonly site: string;
  readonly report: SavedReport;
}

/** One kind of thing that depends on reports. */
export interface ReportDependentSource {
  readonly kind: ReportDependentKind;
  /** Only what the person may see: nothing may hint at the rest. */
  readonly find: (
    db: Db,
    use: ReportUse,
  ) => Promise<Omit<ReportDependent, "kind">[]>;
  /**
   * Carries out the choices of this kind, each one `find` just offered, but
   * for those left alone. A refusal undoes the whole deletion.
   */
  readonly settle: (
    tx: ActorTx,
    use: ReportUse,
    choices: readonly ReportDependentChoice[],
  ) => Promise<ReportRefusal | null>;
}

/** Thrown to undo what the deletion already wrote. */
class Refused extends Error {
  readonly refusal: ReportRefusal;
  constructor(refusal: ReportRefusal) {
    super(refusal.error);
    this.refusal = refusal;
  }
}

const LINK_ACTIONS: Record<
  SavedReport["access"],
  readonly ReportDependentAction[]
> = {
  viewer: ["leave"],
  editor: ["leave", "replace", "copy", "remove"],
  owner: ["leave", "replace", "copy", "remove"],
};

async function copyReport(
  tx: ActorTx,
  { person, site, report }: ReportUse,
  name: string,
): Promise<string> {
  const id = randomUUID();
  const definition = redirectReportLinks(
    duplicateReport(report.definition, randomUUID),
    report.id,
    id,
  );
  await createRecord(tx, "report", {
    id,
    site_id: site,
    person_id: person,
    name,
    definition: JSON.stringify(definition),
  });
  return id;
}

/** Other published reports with a chart that opens this one. */
export const reportLinks: ReportDependentSource = {
  kind: "link",
  async find(db, { person, site, report }) {
    const { rows } = await db.query<ReportRow>(
      `SELECT r.id, r.version, r.name, r.definition, may.access
       FROM report r, hum_report_access(r.id, $3) AS may(access)
       WHERE r.site_id = $2 AND r.id <> $1 AND may.access IS NOT NULL
         AND r.definition @> $4::jsonb
       ORDER BY lower(r.name), r.id`,
      [
        report.id,
        site,
        person,
        JSON.stringify({ pages: { links: [{ report: report.id }] } }),
      ],
    );
    return rows.map(reportOf).map(({ id, name, access }) => ({
      id,
      name,
      actions: LINK_ACTIONS[access],
    }));
  },
  async settle(tx, use, choices) {
    const { person, site, report } = use;
    const copies = new Map<string, string>();
    for (const choice of choices) {
      const linking = await openReport(tx.client, person, site, choice.id);
      if (!linking) return CHANGED;
      let to: string | null = null;
      if (choice.action === "replace") {
        const next =
          choice.report === report.id
            ? null
            : await openReport(tx.client, person, site, choice.report);
        if (
          !next ||
          !reportLinksFit(linking.definition, report.id, next.definition)
        )
          return REPLACEMENT_REFUSED;
        to = next.id;
      }
      if (choice.action === "copy") {
        to =
          copies.get(choice.name) ?? (await copyReport(tx, use, choice.name));
        copies.set(choice.name, to);
      }
      const definition = redirectReportLinks(linking.definition, report.id, to);
      await updateRecord(tx, "report", linking.id, {
        definition: JSON.stringify(definition),
      });
    }
    return null;
  },
};

/**
 * Holds every report the deletion reads or changes, in one order, so two
 * deletions that touch each other's reports can't deadlock. Then, as
 * `lockReport`, the accounts of their owners and of the person.
 */
async function lockReports(
  client: PoolClient,
  person: string,
  site: string,
  id: string,
  { choices }: TrashReport,
): Promise<void> {
  const reports = [
    id,
    ...choices.flatMap((choice) => [
      ...(choice.kind === "link" ? [choice.id] : []),
      ...(choice.action === "replace" ? [choice.report] : []),
    ]),
  ];
  await client.query(
    `SELECT 1 FROM report WHERE id = ANY($1::uuid[]) AND site_id = $2
     ORDER BY id FOR UPDATE`,
    [reports, site],
  );
  await client.query(
    `SELECT 1 FROM person
     WHERE id = $3 OR id IN (SELECT person_id FROM report
                             WHERE id = ANY($1::uuid[]) AND site_id = $2)
     ORDER BY id FOR SHARE`,
    [reports, site, person],
  );
}

/** A person's deleted reports, which only they can restore, for 30 days. */
export function createReportTrash({
  pool,
  now = Date.now,
  sources = [reportLinks, pinnedReports, scheduledReports],
}: {
  pool: Pool;
  now?: () => number;
  sources?: readonly ReportDependentSource[];
}) {
  async function trashOf(
    db: Db,
    person: string,
    site: string,
    id: string | null = null,
  ): Promise<TrashedReport[]> {
    const { rows } = await db.query<{
      id: string;
      name: string;
      deleted_ms: number;
    }>(
      // Whole milliseconds, so a report ends exactly at the `expires_at` shown.
      `SELECT r.id, r.name, t.deleted_ms
       FROM report r, LATERAL (
         SELECT floor(extract(epoch FROM r.deleted_at) * 1000)::float8
       ) AS t(deleted_ms)
       WHERE r.site_id = $1 AND r.person_id = $2 AND t.deleted_ms > $3::float8
         AND ($4::uuid IS NULL OR r.id = $4)
       ORDER BY r.deleted_at DESC, r.id`,
      [site, person, now() - TRASH_MS, id],
    );
    return rows.map(({ deleted_ms, ...report }) => ({
      ...report,
      deleted_at: new Date(deleted_ms).toISOString(),
      expires_at: new Date(deleted_ms + TRASH_MS).toISOString(),
    }));
  }

  async function dependentsOf(
    db: Db,
    use: ReportUse,
  ): Promise<ReportDependent[]> {
    const found: ReportDependent[] = [];
    for (const { kind, find } of sources)
      found.push(...(await find(db, use)).map((each) => ({ kind, ...each })));
    return found;
  }

  return {
    /** What deleting the report affects, for its owner to choose from first. */
    async preview(
      person: string,
      site: string,
      id: string,
    ): Promise<ReportDeletion | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const report = await openReport(pool, person, site, id);
      if (!report) return NOT_FOUND;
      if (report.access !== "owner") return ACCESS_REFUSED;
      return {
        revision: report.revision,
        dependents: await dependentsOf(pool, { person, site, report }),
      };
    },

    /**
     * Deletes the report and carries out every choice, or does nothing. A
     * dependent the person wasn't shown refuses it as changed; a repeat of a
     * deletion that already landed answers the same.
     */
    async trash(
      person: string,
      site: string,
      id: string,
      input: TrashReport,
    ): Promise<TrashedReport | ReportRefusal> {
      const { revision, choices } = input;
      try {
        return await withActor(pool, person, async (tx) => {
          const { client } = tx;
          await lockReports(client, person, site, id, input);
          const held = await readablePmSite(client, person, site);
          if (!held) return NOT_FOUND;
          const [gone] = await trashOf(client, person, site, id);
          if (gone) return gone;
          const report = await openReport(client, person, site, id);
          if (!report) return NOT_FOUND;
          if (report.access !== "owner") return ACCESS_REFUSED;
          const use = { person, site, report };
          const dependents = await dependentsOf(client, use);
          if (
            report.revision !== revision ||
            !choicesCover(dependents, choices)
          )
            return CHANGED;
          if (!choicesAllowed(dependents, choices)) return ACCESS_REFUSED;
          await actAs(tx, held, "readSiteRecords");
          for (const { kind, settle } of sources) {
            const chosen = choices.filter(
              (choice) => choice.kind === kind && choice.action !== "leave",
            );
            const refusal =
              chosen.length > 0 ? await settle(tx, use, chosen) : null;
            if (refusal) throw new Refused(refusal);
          }
          await removeRecord(tx, "report", id);
          const [trashed] = await trashOf(client, person, site, id);
          return trashed ?? NOT_FOUND;
        });
      } catch (err) {
        return err instanceof Refused ? err.refusal : refusalOf(err, "report");
      }
    },

    async list(
      person: string,
      site: string,
    ): Promise<{ trashed: TrashedReport[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      return { trashed: await trashOf(pool, person, site) };
    },

    /** Brings the report back as it was, open to those its grants still reach. */
    async restore(
      person: string,
      site: string,
      id: string,
    ): Promise<SavedReport | ReportRefusal> {
      try {
        return await withActor(pool, person, async (tx) => {
          const { client } = tx;
          await lockReport(client, id, [person]);
          const held = await readablePmSite(client, person, site);
          if (!held) return NOT_FOUND;
          const [trashed] = await trashOf(client, person, site, id);
          if (trashed) {
            await actAs(tx, held, "readSiteRecords");
            await restoreRecord(tx, "report", id);
          }
          const report = await openReport(client, person, site, id);
          return report?.access === "owner" ? report : NOT_FOUND;
        });
      } catch (err) {
        return refusalOf(err, "report");
      }
    },
  };
}
