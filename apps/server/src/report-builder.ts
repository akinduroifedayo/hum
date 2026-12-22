import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  applyReaderFilters,
  applyReportView,
  homeReportPinName,
  MAX_REPORT_NAME,
  parseReportDefinition,
  parseReportReaderFilters,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportTemplate,
  parseSavedReportView,
  type ReportChart,
  type ReportDefinition,
  type ReportGrant,
  type ReportGrantAccess,
  type ReportReaderFilters,
  type ReportRefusal,
  type ReportRunSource,
  reportDefinitionRecords,
  reportRecordFilters,
  resolvedReportDefinition,
  resolveHomeReportPin,
  resolveHomeWidget,
  resolveReportDefinition,
  type SavedReport,
  type SavedReportDraft,
  type SavedReportTemplate,
  type SavedReportView,
  type SaveReport,
  type SaveReportDraft,
  type SaveReportTemplate,
  type SaveReportView,
  sameReportContent,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs, type HeldRoles } from "./access.ts";
import { homeFiltersOf } from "./home-filters.ts";
import { homeReportPinsOf } from "./home-report-pins.ts";
import { homeWidgetsOf } from "./home-widgets.ts";
import { pmShared } from "./pms.ts";
import {
  fieldsOf,
  openReport,
  type ReportRow,
  reportOf,
  type SavedRow,
  shareReports,
} from "./report-access.ts";
import { recordsHere } from "./site-records.ts";

const { readablePmSite } = pmShared;

export type Db = Pool | PoolClient;
type Saved =
  | SavedReport
  | SavedReportDraft
  | SavedReportTemplate
  | SavedReportView;

export const NOT_FOUND: ReportRefusal = { error: "not_found" };
export const CHANGED: ReportRefusal = { error: "changed" };
export const ACCESS_REFUSED: ReportRefusal = { error: "access_refused" };
const CHART_UNRESOLVED: ReportRefusal = { error: "chart_unresolved" };

export type ReportBuilderService = ReturnType<
  typeof createReportBuilderService
>;

interface DraftRow extends SavedRow {
  report_id: string;
  base_revision: number;
}
const draftOf = (row: DraftRow): SavedReportDraft =>
  parseSavedReportDraft({
    ...fieldsOf(row),
    report_id: row.report_id,
    base: row.base_revision,
  });
const publishedDraftRevision = (tombstoneVersion: number): number =>
  tombstoneVersion - 1;

export const brokenConstraint = (err: unknown) =>
  err instanceof pg.DatabaseError && err.code === "23505"
    ? err.constraint
    : undefined;

/** What a save that lost a race or took a name is told; any other error is thrown on. */
export function refusalOf(err: unknown, table: string): ReportRefusal {
  // An editor left the crew or role that let them publish, or the owner left, after it was checked.
  if (err instanceof pg.DatabaseError && err.message === "report_not_owner")
    return ACCESS_REFUSED;
  switch (brokenConstraint(err)) {
    case `${table}_name_once`:
      return { error: "name_taken" };
    case `${table}_pkey`:
    case `${table}_one_open`:
      return CHANGED;
  }
  throw err;
}

export interface RunPlan {
  report_id: string | null;
  /** The published reports a Home run's linked pins follow. */
  home_report_ids?: readonly string[];
  name: string;
  definition: ReportDefinition;
  /** The reader's unsaved changes, already in `definition`. */
  reader_filters?: ReportReaderFilters;
  /** Whether it shows the report as published now, not a draft, a preview or a past version. */
  published: boolean;
  /** What a repeated run keeps of the first, so the same loss of access ends both. */
  repeats?: { from_home: boolean; editors_only: boolean };
}

/**
 * Holds off other publications, transfers and changes of access until this
 * transaction ends, and changes to the account of the owner and of `people`
 * (`lockPerson`). Read the person's access after it: a read in the same
 * statement could miss a revocation it waited for.
 */
export async function lockReport(
  client: PoolClient,
  id: string,
  people: readonly string[] = [],
): Promise<void> {
  await client.query("SELECT 1 FROM report WHERE id = $1 FOR UPDATE", [id]);
  await client.query(
    `SELECT 1 FROM person
     WHERE id = (SELECT person_id FROM report WHERE id = $1)
       OR id = ANY($2::uuid[])
     ORDER BY id FOR SHARE`,
    [id, people],
  );
}

/** The report's revision when its name or content last changed: deleting and restoring it change neither. */
async function contentRevision(db: Db, id: string): Promise<number> {
  const { rows } = await db.query<{ revision: number }>(
    `SELECT greatest(1, (field_versions ->> 'name')::int,
       (field_versions ->> 'definition')::int) AS revision
     FROM report WHERE id = $1`,
    [id],
  );
  return rows[0]?.revision ?? 0;
}

/** The report a draft changes, null when it was never saved, or why the person may not edit it. */
export async function editable(
  db: Db,
  person: string,
  site: string,
  id: string,
): Promise<{ report: SavedReport | null } | ReportRefusal> {
  const report = await openReport(db, person, site, id);
  if (report) return report.access === "viewer" ? ACCESS_REFUSED : { report };
  const taken = await db.query("SELECT 1 FROM report WHERE id = $1", [id]);
  return taken.rowCount ? NOT_FOUND : { report: null };
}

/** The person's widgets and open report pins by id, as Home shows them now. */
async function homeChartsNow(
  db: Db,
  person: string,
  site: string,
): Promise<Map<string, { name: string; chart: ReportChart }>> {
  const home = await homeFiltersOf(db, person, site);
  return new Map([
    ...(await homeWidgetsOf(db, person, site)).map(
      (widget) =>
        [
          widget.id,
          { name: widget.chart.title, chart: resolveHomeWidget(widget, home) },
        ] as const,
    ),
    ...(await homeReportPinsOf(db, person, site)).flatMap((pin) =>
      pin.state === "available"
        ? [
            [
              pin.id,
              {
                name: homeReportPinName(pin),
                chart: resolveHomeReportPin(pin, home),
              },
            ] as const,
          ]
        : [],
    ),
  ]);
}

/** What a run of the person's Home could prepare now. */
export async function currentHomeDefinition(
  db: Db,
  person: string,
  site: string,
): Promise<ReportDefinition> {
  const shown = await homeChartsNow(db, person, site);
  return { charts: [...shown.values()].map(({ chart }) => chart) };
}

/** The widgets and report pins as Home shows them now, named after as many as fit in a run's name. */
async function homePlan(
  db: PoolClient,
  person: string,
  site: string,
  ids: readonly string[],
): Promise<RunPlan | ReportRefusal> {
  const linked = await db.query<{ report_id: string }>(
    `SELECT DISTINCT report_id FROM home_pin
     WHERE id = ANY($1::uuid[]) AND site_id = $2 AND person_id = $3
       AND deleted_at IS NULL AND report_id IS NOT NULL`,
    [ids, site, person],
  );
  const home_report_ids = linked.rows.map(({ report_id }) => report_id);
  await shareReports(db, home_report_ids);
  const shown = await homeChartsNow(db, person, site);
  const asked = ids.flatMap((id) => shown.get(id) ?? []);
  if (asked.length !== ids.length) return NOT_FOUND;
  return {
    report_id: null,
    home_report_ids,
    name: asked
      .map(({ name }) => name)
      .reduce((name, title) => {
        const longer = `${name}, ${title}`;
        return longer.length <= MAX_REPORT_NAME ? longer : name;
      }),
    definition: { charts: asked.map(({ chart }) => chart) },
    published: false,
  };
}

/** The settings an earlier run of the person's was prepared from, while it is open to them. */
async function repeatPlan(
  db: PoolClient,
  person: string,
  site: string,
  id: string,
): Promise<RunPlan | ReportRefusal> {
  const { rows } = await db.query<{
    report_id: string | null;
    home_report_ids: string[];
    name: string;
    definition: unknown;
    from_home: boolean;
    editors_only: boolean;
    reader_filters: unknown;
  }>(
    `SELECT report_id, home_report_ids, name, definition, from_home,
       editors_only, reader_filters
     FROM report_run WHERE id = $1 AND site_id = $2 AND person_id = $3`,
    [id, site, person],
  );
  const row = rows[0];
  if (!row) return NOT_FOUND;
  const { report_id, home_report_ids, name, from_home, editors_only } = row;
  await shareReports(
    db,
    report_id ? [report_id, ...home_report_ids] : home_report_ids,
  );
  const open = await db.query<{ open: boolean }>(
    "SELECT hum_report_run_open($1, $2) AS open",
    [id, person],
  );
  if (!open.rows[0]?.open) return NOT_FOUND;
  return {
    report_id,
    home_report_ids,
    name,
    definition: parseReportDefinition(row.definition),
    ...(row.reader_filters !== null && {
      reader_filters: parseReportReaderFilters(row.reader_filters),
    }),
    published: false,
    repeats: { from_home, editors_only },
  };
}

type PlannedSource = Exclude<ReportRunSource, { kind: "version" }>;

/** The plan, unless it names a record this site doesn't have. */
export async function planHere(
  db: Db,
  site: string,
  plan: RunPlan,
): Promise<RunPlan | ReportRefusal> {
  const records = reportDefinitionRecords(plan.definition);
  return (await recordsHere(db, site, records))
    ? plan
    : { error: "record_not_here" };
}

/** What a run prepares: an unsaved definition, the person's Home charts or draft, an earlier run of theirs, or a report open to them as one of their views or their unsaved filters show it. */
export async function reportToRun(
  db: PoolClient,
  person: string,
  site: string,
  source: PlannedSource,
): Promise<RunPlan | ReportRefusal> {
  const plan = await planOf(db, person, site, source);
  return "error" in plan ? plan : planHere(db, site, plan);
}

async function planOf(
  db: PoolClient,
  person: string,
  site: string,
  source: PlannedSource,
): Promise<RunPlan | ReportRefusal> {
  if (source.kind === "definition")
    return {
      report_id: null,
      name: source.name,
      definition: resolveReportDefinition(source.definition),
      published: false,
    };
  if (source.kind === "home") return homePlan(db, person, site, source.widgets);
  if (source.kind === "run") return repeatPlan(db, person, site, source.run_id);
  if (source.kind === "draft") {
    const { rows } = await db.query<DraftRow>(
      `SELECT id, version, name, definition, report_id, base_revision
       FROM report_draft
       WHERE id = $1 AND site_id = $2 AND person_id = $3
         AND deleted_at IS NULL`,
      [source.draft_id, site, person],
    );
    if (!rows[0]) return NOT_FOUND;
    const draft = draftOf(rows[0]);
    await shareReports(db, [draft.report_id]);
    const target = await editable(db, person, site, draft.report_id);
    if ("error" in target) return target;
    const definition = resolvedReportDefinition(draft.definition);
    if (!definition) return CHART_UNRESOLVED;
    return {
      report_id: target.report?.id ?? null,
      name: draft.name,
      definition: resolveReportDefinition(definition),
      published: false,
    };
  }
  await shareReports(db, [source.report_id]);
  const report = await openReport(db, person, site, source.report_id);
  if (!report) return NOT_FOUND;
  const run = {
    report_id: report.id,
    name: report.name,
    definition: resolveReportDefinition(report.definition),
    published: true,
  };
  if (source.kind === "filtered") {
    const { filters } = source;
    const definition = applyReaderFilters(run.definition, filters);
    return definition
      ? { ...run, definition, reader_filters: filters, published: false }
      : { error: "view_outdated" };
  }
  if (source.view_id === null) return run;
  const { rows } = await db.query<SavedRow>(
    `SELECT id, version, name, definition FROM report_view
     WHERE id = $1 AND report_id = $2 AND person_id = $3 AND deleted_at IS NULL`,
    [source.view_id, report.id, person],
  );
  if (!rows[0]) return NOT_FOUND;
  const view = parseSavedReportView(fieldsOf(rows[0]));
  const definition = applyReportView(run.definition, view.definition);
  return definition ? { ...run, definition } : { error: "view_outdated" };
}

/**
 * What a run of this report could prepare for the person now: the report as
 * published, as each of their views or the run's own `filters` show it, or as
 * their own draft of this revision changes it. None when it isn't open to them.
 */
export async function currentReportDefinitions(
  db: Db,
  person: string,
  site: string,
  id: string,
  filters: ReportReaderFilters | null,
): Promise<ReportDefinition[]> {
  const report = await openReport(db, person, site, id);
  if (!report) return [];
  const published = resolveReportDefinition(report.definition);
  const views = await db.query<SavedRow>(
    `SELECT id, version, name, definition FROM report_view
     WHERE report_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
    [id, person],
  );
  const viewed = views.rows.flatMap((row) => {
    const { definition } = parseSavedReportView(fieldsOf(row));
    return applyReportView(published, definition) ?? [];
  });
  const filtered = filters && applyReaderFilters(published, filters);
  if (filtered) viewed.push(filtered);
  if (report.access === "viewer") return [published, ...viewed];
  const drafts = await db.query<DraftRow>(
    `SELECT id, version, name, definition, report_id, base_revision
     FROM report_draft
     WHERE report_id = $1 AND person_id = $2 AND base_revision >= $3
       AND deleted_at IS NULL`,
    [id, person, await contentRevision(db, id)],
  );
  const drafted = drafts.rows.flatMap((row) => {
    const definition = resolvedReportDefinition(draftOf(row).definition);
    return definition ? resolveReportDefinition(definition) : [];
  });
  return [published, ...viewed, ...drafted];
}

interface Grants {
  grants: ReportGrant[];
}

async function grantsOf(db: Db, report: string): Promise<ReportGrant[]> {
  const { rows } = await db.query<ReportGrant>(
    `SELECT g.person_id, p.name, g.access
     FROM report_grant g JOIN person p ON p.id = g.person_id
     WHERE g.report_id = $1 AND g.deleted_at IS NULL
     ORDER BY lower(p.name), g.person_id`,
    [report],
  );
  return rows;
}

/** Reads or changes who a report is shared with, holding it, for its owner only. */
export function asReportOwner<T extends object>(
  pool: Pool,
  person: string,
  site: string,
  id: string,
  use: (tx: ActorTx, held: HeldRoles) => Promise<T | ReportRefusal>,
): Promise<T | ReportRefusal> {
  return withActor(pool, person, async (tx) => {
    await lockReport(tx.client, id);
    const held = await readablePmSite(tx.client, person, site);
    if (!held) return NOT_FOUND;
    const report = await openReport(tx.client, person, site, id);
    if (!report) return NOT_FOUND;
    return report.access === "owner" ? use(tx, held) : ACCESS_REFUSED;
  });
}

/** Whether `other` is a person besides the owner who can read the site now. */
export async function otherReader(
  client: PoolClient,
  owner: string,
  other: string,
  site: string,
): Promise<boolean> {
  if (other === owner) return false;
  const agent = await client.query("SELECT 1 FROM agent WHERE id = $1", [
    other,
  ]);
  return !agent.rowCount && !!(await readablePmSite(client, other, site));
}

/** Makes, changes or removes one grant; one already as asked stays as it is. */
export async function settleGrant(
  tx: ActorTx,
  held: HeldRoles,
  table: "report_grant" | "report_audience",
  grant: { id: string; access: ReportGrantAccess } | undefined,
  access: ReportGrantAccess | null,
  fixed: Record<string, string | null>,
): Promise<void> {
  if ((grant?.access ?? null) === access) return;
  await actAs(tx, held, "readSiteRecords");
  if (!grant) await createRecord(tx, table, { ...fixed, access });
  else if (access === null) await removeRecord(tx, table, grant.id);
  else await updateRecord(tx, table, grant.id, { access });
}

/** A person's own reports and those shared with them; every call checks they may read the site, and the report, now. */
export function createReportBuilderService({ pool }: { pool: Pool }) {
  async function keep<S extends Saved>(
    person: string,
    site: string,
    id: string,
    input: Omit<Saved, "id">,
    {
      table,
      read,
      scope,
      also = {},
      problem,
    }: {
      table: "report" | "report_draft" | "report_template" | "report_view";
      read: (value: object) => S;
      /** The columns that never change, or why the person can't save there. */
      scope: (
        tx: ActorTx,
      ) => Promise<{ fixed: Record<string, string> } | ReportRefusal>;
      /** Columns saved beside the name and definition. */
      also?: Record<string, number>;
      problem?: (tx: ActorTx) => Promise<ReportRefusal | null>;
    },
  ): Promise<S | ReportRefusal> {
    try {
      return await withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        const within = await scope(tx);
        if ("error" in within) return within;
        const fixed = { ...within.fixed, person_id: person };
        const found = await tx.client.query<
          SavedRow & { mine: boolean; same: boolean }
        >(
          `SELECT id, version, name, definition,
             to_jsonb(r) @> $2::jsonb AND deleted_at IS NULL AS mine,
             to_jsonb(r) @> $3::jsonb AS same
           FROM ${table} r WHERE id = $1 FOR UPDATE`,
          [id, JSON.stringify(fixed), JSON.stringify(also)],
        );
        const row = found.rows[0];
        if (row ? !row.mine : input.revision > 0) return NOT_FOUND;
        const current = row ? read(fieldsOf(row)) : null;
        if (current && row?.same && sameReportContent(current, input))
          return current;
        if ((current?.revision ?? 0) !== input.revision) return CHANGED;
        const refused = await problem?.(tx);
        if (refused) return refused;
        await actAs(tx, held, "readSiteRecords");
        const { name, definition } = input;
        const fields = {
          ...also,
          name,
          definition: JSON.stringify(definition),
        };
        const { version } = current
          ? await updateRecord(tx, table, id, fields)
          : await createRecord(tx, table, { id, ...fixed, ...fields });
        return read({ id, revision: version, name, definition });
      });
    } catch (err) {
      return refusalOf(err, table);
    }
  }

  /** Keeps a person's draft of a report they may edit, if its base passes. */
  const keepDraft = (
    person: string,
    site: string,
    id: string,
    input: SaveReportDraft,
    baseFits: (base: number, published: number) => boolean,
  ) =>
    keep(person, site, id, input, {
      table: "report_draft",
      read: (value) =>
        parseSavedReportDraft({
          ...value,
          report_id: input.report_id,
          base: input.base,
        }),
      scope: async ({ client }) => {
        const target = await editable(client, person, site, input.report_id);
        return "error" in target
          ? target
          : { fixed: { site_id: site, report_id: input.report_id } };
      },
      also: { base_revision: input.base },
      problem: async ({ client }) => {
        const report = await openReport(client, person, site, input.report_id);
        return baseFits(input.base, report?.revision ?? 0) ? null : CHANGED;
      },
    });

  /** Gives one person this access, or takes theirs away with null. */
  const setGrant = (
    person: string,
    site: string,
    report: string,
    grantee: string,
    access: ReportGrantAccess | null,
  ) =>
    asReportOwner<Grants>(pool, person, site, report, async (tx, held) => {
      const { client } = tx;
      if (
        access !== null &&
        !(await otherReader(client, person, grantee, site))
      )
        return { error: "person_not_here" };
      const { rows } = await client.query<{
        id: string;
        access: ReportGrantAccess;
      }>(
        `SELECT id, access FROM report_grant
         WHERE report_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
        [report, grantee],
      );
      await settleGrant(tx, held, "report_grant", rows[0], access, {
        site_id: site,
        report_id: report,
        person_id: grantee,
      });
      return { grants: await grantsOf(client, report) };
    });

  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ reports: SavedReport[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<ReportRow>(
        `SELECT r.id, r.version, r.name, r.definition, may.access
         FROM report r, hum_report_access(r.id, $2) AS may(access)
         WHERE r.site_id = $1 AND may.access IS NOT NULL
         ORDER BY lower(r.name), r.id`,
        [site, person],
      );
      return { reports: rows.map(reportOf) };
    },

    async open(
      person: string,
      site: string,
      id: string,
    ): Promise<SavedReport | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      return (await openReport(pool, person, site, id)) ?? NOT_FOUND;
    },

    /** Saves the person's own report while nobody else can open it. */
    save: (person: string, site: string, id: string, input: SaveReport) =>
      keep(person, site, id, input, {
        table: "report",
        read: (value) => parseSavedReport({ ...value, access: "owner" }),
        scope: async () => ({ fixed: { site_id: site } }),
        problem: async ({ client }) => {
          const shared = await client.query(
            `SELECT 1 FROM report_grant
             WHERE report_id = $1 AND deleted_at IS NULL
             UNION ALL
             SELECT 1 FROM report_audience
             WHERE report_id = $1 AND deleted_at IS NULL`,
            [id],
          );
          if (shared.rowCount) return { error: "publish_draft" };
          return (await recordsHere(
            client,
            site,
            reportDefinitionRecords(input.definition),
          ))
            ? null
            : { error: "record_not_here" };
        },
      }),

    /** The person's unpublished changes to reports they may still edit. */
    async drafts(
      person: string,
      site: string,
    ): Promise<{ drafts: SavedReportDraft[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<DraftRow>(
        `SELECT d.id, d.version, d.name, d.definition, d.report_id,
           d.base_revision
         FROM report_draft d LEFT JOIN report r ON r.id = d.report_id
         WHERE d.site_id = $1 AND d.person_id = $2 AND d.deleted_at IS NULL
           AND (r.id IS NULL
             OR (r.site_id = d.site_id
               AND hum_report_access(r.id, $2) IN ('owner', 'editor')))
         ORDER BY d.updated_at DESC, d.id`,
        [site, person],
      );
      return { drafts: rows.map(draftOf) };
    },

    saveDraft: (
      person: string,
      site: string,
      id: string,
      input: SaveReportDraft,
    ) =>
      keepDraft(
        person,
        site,
        id,
        input,
        (base, published) => base <= published,
      ),

    /** Keeps a past version as a draft of the report as it is published now. */
    restoreDraft: (
      person: string,
      site: string,
      id: string,
      input: SaveReportDraft,
    ) =>
      keepDraft(
        person,
        site,
        id,
        input,
        (base, published) => base === published,
      ),

    /** Removes this revision of the draft, never a newer one. A repeat is safe. */
    discardDraft: (
      person: string,
      site: string,
      id: string,
      revision: number,
    ): Promise<{ removed: true } | ReportRefusal> =>
      withActor(pool, person, async (tx) => {
        const { client } = tx;
        const held = await readablePmSite(client, person, site);
        if (!held) return NOT_FOUND;
        const { rows } = await client.query<{
          report_id: string;
          version: number;
          removed: boolean;
        }>(
          `SELECT report_id, version, deleted_at IS NOT NULL AS removed
           FROM report_draft
           WHERE id = $1 AND site_id = $2 AND person_id = $3 FOR UPDATE`,
          [id, site, person],
        );
        const row = rows[0];
        if (!row) return NOT_FOUND;
        const target = await editable(client, person, site, row.report_id);
        if ("error" in target) return target;
        if (!row.removed) {
          if (row.version !== revision) return CHANGED;
          await actAs(tx, held, "readSiteRecords");
          await removeRecord(tx, "report_draft", id);
        }
        return { removed: true };
      }),

    /**
     * Makes this revision of the person's draft what every reader sees. A
     * repeat of this same revision answers with the report while what it
     * published is still live; any other is refused as `changed`.
     */
    async publish(
      person: string,
      site: string,
      id: string,
      revision: number,
    ): Promise<SavedReport | ReportRefusal> {
      try {
        return await withActor(pool, person, async (tx) => {
          const { client } = tx;
          const held = await readablePmSite(client, person, site);
          if (!held) return NOT_FOUND;
          const { rows } = await client.query<
            DraftRow & { published_revision: number | null; removed: boolean }
          >(
            `SELECT id, version, name, definition, report_id, base_revision,
               published_revision, deleted_at IS NOT NULL AS removed
             FROM report_draft
             WHERE id = $1 AND site_id = $2 AND person_id = $3 FOR UPDATE`,
            [id, site, person],
          );
          const row = rows[0];
          if (!row) return NOT_FOUND;
          await lockReport(client, row.report_id);
          const target = await editable(client, person, site, row.report_id);
          if ("error" in target) return target;
          const { report } = target;
          if (row.published_revision !== null && report) {
            return publishedDraftRevision(row.version) === revision &&
              (await contentRevision(client, report.id)) <=
                row.published_revision
              ? report
              : CHANGED;
          }
          if (row.removed) return NOT_FOUND;
          const draft = draftOf(row);
          if (
            draft.revision !== revision ||
            draft.base < (await contentRevision(client, draft.report_id))
          )
            return CHANGED;
          const { name } = draft;
          const definition = resolvedReportDefinition(draft.definition);
          if (!definition) return CHART_UNRESOLVED;
          if (report?.access === "editor" && name !== report.name)
            return ACCESS_REFUSED;
          const records = reportDefinitionRecords(definition);
          if (!(await recordsHere(client, site, records)))
            return { error: "record_not_here" };
          await actAs(tx, held, "readSiteRecords");
          const fields = { name, definition: JSON.stringify(definition) };
          const { version } = report
            ? await updateRecord(tx, "report", report.id, fields)
            : await createRecord(tx, "report", {
                id: draft.report_id,
                site_id: site,
                person_id: person,
                ...fields,
              });
          await removeRecord(tx, "report_draft", id, {
            published_revision: version,
          });
          return {
            id: draft.report_id,
            revision: version,
            name,
            definition,
            access: report?.access ?? "owner",
          };
        });
      } catch (err) {
        return refusalOf(err, "report");
      }
    },

    grants: (person: string, site: string, report: string) =>
      asReportOwner<Grants>(pool, person, site, report, async ({ client }) => ({
        grants: await grantsOf(client, report),
      })),

    grant: (
      person: string,
      site: string,
      report: string,
      grantee: string,
      access: ReportGrantAccess,
    ) => setGrant(person, site, report, grantee, access),

    revoke: (person: string, site: string, report: string, grantee: string) =>
      setGrant(person, site, report, grantee, null),

    async views(
      person: string,
      site: string,
      report: string,
    ): Promise<{ views: SavedReportView[] } | ReportRefusal> {
      if (
        !(await readablePmSite(pool, person, site)) ||
        !(await openReport(pool, person, site, report))
      )
        return NOT_FOUND;
      const { rows } = await pool.query<SavedRow>(
        `SELECT id, version, name, definition FROM report_view
         WHERE report_id = $1 AND person_id = $2 AND deleted_at IS NULL
         ORDER BY lower(name), id`,
        [report, person],
      );
      return { views: rows.map((row) => parseSavedReportView(fieldsOf(row))) };
    },

    saveView: (
      person: string,
      site: string,
      report: string,
      id: string,
      input: SaveReportView,
    ) =>
      keep(person, site, id, input, {
        table: "report_view",
        read: parseSavedReportView,
        scope: async ({ client }) =>
          (await openReport(client, person, site, report))
            ? { fixed: { site_id: site, report_id: report } }
            : NOT_FOUND,
        problem: async ({ client }) => {
          const original = await openReport(client, person, site, report);
          if (
            !original ||
            !applyReportView(original.definition, input.definition)
          )
            return { error: "view_outdated" };
          return (await recordsHere(
            client,
            site,
            input.definition.charts.flatMap((c) => reportRecordFilters(c)),
          ))
            ? null
            : { error: "record_not_here" };
        },
      }),

    async templates(
      person: string,
      site: string,
    ): Promise<{ templates: SavedReportTemplate[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<SavedRow>(
        `SELECT t.id, t.version, t.name, t.definition FROM report_template t
         JOIN site s ON s.organisation_id = t.organisation_id
         WHERE s.id = $1 AND t.person_id = $2 AND t.deleted_at IS NULL
         ORDER BY lower(t.name), t.id`,
        [site, person],
      );
      return {
        templates: rows.map((row) => parseSavedReportTemplate(fieldsOf(row))),
      };
    },

    saveTemplate: (
      person: string,
      site: string,
      id: string,
      input: SaveReportTemplate,
    ) =>
      keep(person, site, id, input, {
        table: "report_template",
        read: parseSavedReportTemplate,
        scope: async ({ client }) => {
          const { rows } = await client.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM site WHERE id = $1",
            [site],
          );
          return rows[0]
            ? { fixed: { organisation_id: rows[0].organisation_id } }
            : NOT_FOUND;
        },
      }),
  };
}
