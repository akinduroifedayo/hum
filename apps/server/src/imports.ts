import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  binKey,
  countImport,
  criticalityOf,
  holdsEmail,
  type ImportAttachments,
  type ImportBatch,
  type ImportBatchOutcome,
  type ImportBinChoice,
  type ImportCounts,
  type ImportError,
  type ImportKept,
  type ImportKind,
  type ImportMissing,
  type ImportPreview,
  type ImportRefreshesUndone,
  type ImportRefusal,
  type ImportReport,
  type ImportSourcesNeeded,
  type ImportUndo,
  importDependencies,
  importFileNames,
  importKinds,
  siteToday,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actingRole,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import type { AiReceiptGateway } from "./ai.ts";
import { assetCreateValues, assetRefusal, writeNewAsset } from "./assets.ts";
import { createImportAsk, type ImportAskService } from "./import-ask.ts";
import { importAssetTypes } from "./import-asset-types.ts";
import { bindAttachments } from "./import-attachment-bind.ts";
import {
  AttachmentFailure,
  attachmentError,
  type MatchedFiles,
  releaseAttachments,
  withAttachments,
} from "./import-attachment-stage.ts";
import { type ImportDecision, readProposalFiles } from "./import-decisions.ts";
import {
  editsSince,
  historyAt,
  lockImported,
  numbersAt,
  readAs,
  type SourcedFile,
  sourcesFor,
} from "./import-history.ts";
import {
  editMatches,
  MatchesChanged,
  MatchesTaken,
  readSaves,
  savedMatches,
  saveMatches,
} from "./import-matches.ts";
import type { PartSite, PlannedPart, SitePart } from "./import-parts.ts";
import { BadMerge, readPeople, refOf } from "./import-people-plan.ts";
import {
  lockImportedPeople,
  lockPeople,
  PeopleRefusedError,
  peopleAt,
  personIds,
  storeReviewedPeople,
} from "./import-person-store.ts";
import {
  binWordsIn,
  type ImportPlan,
  listOf,
  type ManualLocation,
  Numbers,
  originKey,
  type PlannedRecord,
  type PlannedRefresh,
  type PlanSource,
  planImportSet,
  rowsIn,
  type SiteAsset,
  type SiteRecord,
  type SiteRecords,
} from "./import-plan.ts";
import {
  type PmSite,
  plannedId,
  type SiteMeter,
  type SitePm,
} from "./import-pm-plan.ts";
import {
  wasReset,
  writeImportedMeter,
  writeImportedPm,
} from "./import-pm-writes.ts";
import {
  createImportProposals,
  decisionsFor,
  type ImportProposalsService,
  writeDecisions,
} from "./import-proposals.ts";
import { type ReadSet, readRequest, readSources } from "./import-sources.ts";
import {
  columnOf,
  isLink,
  lockStock,
  lockUndo,
  needsAssets,
  newestBatch,
  planUndo,
  RESTORED_BATCH,
  removeUpkeep,
  UndoRefused,
  upkeepOf,
  writeMove,
  writeUndo,
} from "./import-undo.ts";
import type {
  OrderSite,
  PlannedOrder,
  SiteOrder,
} from "./import-work-order-plan.ts";
import {
  ImportPriorityChanged,
  writeImportedWorkOrders,
} from "./import-work-order-store.ts";
import { undoImportedWorkOrders } from "./import-work-order-undo.ts";
import { treeRefusal, writeNewLocation } from "./locations.ts";
import { type Meter, readMeterHistory } from "./meter-history.ts";
import { processNameplateProofs } from "./nameplate.ts";
import {
  bookOpeningRows,
  type OpeningBalanceRowInput,
} from "./opening-balances.ts";
import { refreshImportedPm } from "./pms.ts";
import { lockAssets } from "./sync/shared.ts";
import { readSetting } from "./work-orders.ts";

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface ImportsService {
  read: typeof readSources;
  propose: ImportProposalsService["ask"];
  /** Ask Hum on files not imported yet. */
  ask: ImportAskService["ask"];
  /** Ask Hum's summary of an import that ran. */
  summarise: ImportAskService["summarise"];
  matches(site: string): ReturnType<typeof savedMatches>;
  editMatches(
    actor: string,
    site: string,
    body: unknown,
  ): ReturnType<typeof editMatches>;
  /** What importing the file would do. Saves nothing. */
  preview(
    personId: string,
    siteId: string,
    body: unknown,
  ): Promise<ImportPreview | ImportError>;
  /** Imports the file exactly as the preview its digest names, or saves nothing. */
  run(
    personId: string,
    siteId: string,
    body: unknown,
  ): Promise<ImportReport | ImportError>;
  list(siteId: string): Promise<{ imports: ImportBatch[] }>;
  report(siteId: string, id: string): Promise<ImportReport | null>;
  /** What undoing it now would do. Changes nothing. */
  undoPlan(siteId: string, id: string): Promise<ImportUndo | null>;
  /** Undoes the import exactly as its digest names, or changes nothing. */
  undo(
    personId: string,
    siteId: string,
    id: string,
    body: unknown,
  ): Promise<ImportReport | ImportError>;
}

type Unnumbered<T> = Omit<
  T,
  "source_ids" | "systems" | "lists" | "matched" | "batch" | "edited"
>;

/** The kinds the files hold, and every kind those can name. */
function kindsOf(files: readonly PlanSource[]): Set<ImportKind> {
  const kinds = new Set<ImportKind>();
  const add = (kind: ImportKind) => {
    kinds.add(kind);
    importDependencies[kind].forEach(add);
  };
  for (const { mapping } of files) add(mapping.kind);
  return kinds;
}

/** The site's records as an import of these files finds them, with what an undo hid. */
async function siteRecords(
  db: Db,
  siteId: string,
  files: readonly SourcedFile[],
  numbers: Awaited<ReturnType<typeof numbersAt>>,
  now: Date,
): Promise<SiteRecords> {
  const kinds = kindsOf(files);
  const listsOf = (kind: ImportKind) =>
    new Set(
      files.flatMap((f) => (f.mapping.kind === kind ? listOf(f.from) : [])),
    );
  const locations = await db.query<
    Unnumbered<SiteRecord> & { name_message_key: string | null }
  >(
    `SELECT id, code, name, name_message_key, parent_id, undone_at IS NOT NULL AS undone
     FROM location WHERE site_id = $1 AND deleted_at IS NULL ORDER BY code, id`,
    [siteId],
  );
  const assets = kinds.has("asset")
    ? await db.query<Unnumbered<SiteAsset>>(
        `SELECT id, code, name, parent_id, location_id, state = 'retired' AS retired,
                serial_number, make, model, installed_on::text AS installed_on,
                criticality, undone_at IS NOT NULL AS undone
         FROM asset WHERE site_id = $1 AND deleted_at IS NULL ORDER BY code, id`,
        [siteId],
      )
    : { rows: [] };
  const withEdits = async <T extends { id: string }>(
    kind: ImportKind,
    rows: readonly T[],
  ) => {
    const found = rows.map((row) => ({ ...row, ...numbers(row.id) }));
    const lists = [...listsOf(kind)];
    const edits = await editsSince(
      db,
      kind,
      found.flatMap((r) =>
        lists.some((list) => r.lists?.has(list)) ? [r.id] : [],
      ),
    );
    return found.map((r) => ({ ...r, edited: edits.get(r.id) ?? null }));
  };
  return {
    locations: await withEdits(
      "location",
      locations.rows.map(({ name_message_key, ...row }) => ({
        ...row,
        name: recordText(name_message_key, row.name),
      })),
    ),
    assets: await withEdits(
      "asset",
      assets.rows.map((asset) => ({
        ...asset,
        criticality: criticalityOf(asset.criticality),
      })),
    ),
    ...(files.some(({ mapping }) => mapping.types)
      ? { types: await importAssetTypes(db, siteId) }
      : {}),
    ...(kinds.has("part")
      ? { stock: await partSite(db, siteId, withEdits) }
      : {}),
    ...(kinds.has("meter")
      ? { upkeep: await pmSite(db, siteId, files, now, withEdits) }
      : {}),
    ...(kinds.has("work_order")
      ? { work: await orderSite(db, siteId, withEdits) }
      : {}),
  };
}

/**
 * The site's meters and PMs. A meter's readings are read only when the files
 * name it, by its name or its old number.
 */
async function pmSite(
  db: Db,
  siteId: string,
  files: readonly PlanSource[],
  now: Date,
  withEdits: <T extends { id: string }>(
    kind: ImportKind,
    rows: readonly T[],
  ) => Promise<(T & Pick<SiteRecord, "edited" | "source_ids">)[]>,
): Promise<PmSite> {
  const { rows } = await db.query<{ time_zone: string; share: number }>(
    "SELECT time_zone, pm_tolerance_share::float8 AS share FROM site WHERE id = $1",
    [siteId],
  );
  const site = rows[0];
  if (!site) throw new Error(`site ${siteId} is gone`);
  const found = await db.query<Meter>(
    `SELECT t.id, t.site_id, t.asset_id, t.name, t.unit, t.kind, t.flag_multiple,
            t.created_at
     FROM meter t WHERE t.site_id = $1 AND t.deleted_at IS NULL
     ORDER BY t.name, t.id`,
    [siteId],
  );
  const named = new Set(
    files.flatMap((file) =>
      file.mapping.kind === "pm"
        ? rowsIn(file).map(({ values }) => values.meter)
        : file.mapping.kind === "meter"
          ? rowsIn(file).map(({ source_id }) => source_id)
          : [],
    ),
  );
  const meters: SiteMeter[] = [];
  for (const meter of await withEdits("meter", found.rows)) {
    const { name, site_id, flag_multiple, created_at, ...details } = meter;
    const history = [name, ...details.source_ids].some((n) => named.has(n))
      ? await readMeterHistory(db, meter, now)
      : null;
    meters.push({
      ...details,
      name,
      code: name,
      history: history && {
        last: history.last_confirmed?.value ?? null,
        reset: wasReset(history),
        adjustment: history.rollover_adjustment,
      },
    });
  }
  const pms = await db.query<Unnumbered<SitePm>>(
    `SELECT t.id, t.code, t.title, t.switched_off_by_import, t.asset_id, t.mode, t.interval_days,
            t.start_on::text AS start_on, t.meter_id, t.meter_interval::float8 AS meter_interval,
            t.start_reading::float8 AS start_reading,
            coalesce((
              SELECT jsonb_object_agg(regexp_replace(v.after_value ->> 'file_name', '\\.txt$', ''),
                                      v.after_value ->> 'digest')
              FROM audit_entry d JOIN audit_entry v
                ON v.table_name = 'document_version' AND v.action = 'create' AND v.source = 'import'
                AND v.after_value ->> 'document_id' = d.record_id::text
              WHERE d.table_name = 'document' AND d.action = 'create' AND d.source = 'import'
                AND d.after_value ->> 'pm_id' = t.id::text), '{}'::jsonb) AS safety
     FROM pm t WHERE t.site_id = $1 AND t.deleted_at IS NULL AND t.kind <> 'route'
       AND EXISTS (SELECT 1 FROM import_batch_row r WHERE r.record_id = t.id)
     ORDER BY t.code, t.id`,
    [siteId],
  );
  return {
    ...site,
    today: siteToday(now, site.time_zone),
    meters,
    pms: await withEdits("pm", pms.rows),
  };
}

async function orderSite(
  db: Db,
  siteId: string,
  withEdits: (
    kind: ImportKind,
    rows: Unnumbered<SiteOrder>[],
  ) => Promise<SiteOrder[]>,
): Promise<OrderSite> {
  const { rows } = await db.query<
    Unnumbered<SiteOrder> & { estimated_hours: string | number | null }
  >(
    `SELECT w.id, w.code, w.title, w.description, w.asset_id, w.location_id,
            w.status, w.urgency, w.work_type, w.estimated_hours,
            s.time_zone, w.finish_by::text AS finish_by,
            CASE WHEN w.status = 'closed' THEN i.due
              ELSE (w.finish_by AT TIME ZONE s.time_zone)::date END::text AS due,
            EXISTS (SELECT FROM work_order_approval a WHERE a.work_order_id = w.id) AS has_approval,
            w.undone_at IS NOT NULL AS undone
     FROM work_order_import i JOIN work_order w ON w.id = i.work_order_id
     JOIN site s ON s.id = w.site_id
     WHERE i.site_id = $1 AND w.deleted_at IS NULL
     ORDER BY w.code, w.id`,
    [siteId],
  );
  const { priority_table } = await readSetting(db, siteId);
  return {
    site_id: siteId,
    priority_table,
    orders: await withEdits(
      "work_order",
      rows.map((row) => ({
        ...row,
        estimated_hours:
          row.estimated_hours === null ? null : Number(row.estimated_hours),
      })),
    ),
  };
}

async function partSite(
  db: Db,
  siteId: string,
  withEdits: (
    kind: ImportKind,
    rows: Unnumbered<SitePart>[],
  ) => Promise<SitePart[]>,
): Promise<PartSite> {
  const parts = await db.query<Unnumbered<SitePart>>(
    `SELECT t.id, t.code, t.name, t.description, t.manufacturer,
            t.manufacturer_part_number, t.stock_unit
     FROM part t WHERE t.site_id = $1 AND t.deleted_at IS NULL
     ORDER BY t.code, t.id`,
    [siteId],
  );
  const bins = await db.query<PartSite["bins"][number]>(
    `SELECT b.id, b.name, r.name AS storeroom FROM storeroom_bin b
     JOIN storeroom r ON r.id = b.storeroom_id AND r.deleted_at IS NULL
     WHERE b.site_id = $1 AND b.deleted_at IS NULL
     ORDER BY r.name, b.name, b.id`,
    [siteId],
  );
  const booked = await db.query<
    PartSite["booked"][number] & { batch_id: string }
  >(
    `SELECT o.source_ref AS source_id, p.id, p.code, o.batch_id FROM part_opening_balance o
     JOIN part p ON p.id = o.part_id
     WHERE o.site_id = $1 AND o.source_ref IS NOT NULL AND o.deleted_at IS NULL
     ORDER BY o.source_ref, p.code`,
    [siteId],
  );
  const found = await withEdits("part", parts.rows);
  const batches = new Map(found.map((p) => [p.id, p.batch?.id]));
  return {
    parts: found,
    bins: bins.rows,
    booked: booked.rows.map(({ batch_id, ...row }) => ({
      ...row,
      imported: batches.get(row.id) === batch_id,
    })),
  };
}

/**
 * The Admin's bin for each storeroom and bin a file names, or null when a
 * choice repeats, names no stock in the files or a bin this site never had.
 * One removed since is asked about again.
 */
async function binChoices(
  db: Db,
  siteId: string,
  file: ReadSet,
): Promise<Map<string, ImportBinChoice["target"]> | null> {
  const choices = new Map<string, ImportBinChoice["target"]>();
  for (const { bins = [] } of file.sources ?? [])
    for (const { target, ...words } of bins) {
      const key = binKey(words);
      if (choices.has(key)) return null;
      choices.set(key, target);
    }
  if (choices.size === 0) return choices;
  const named = new Set(
    file.files.flatMap((source) =>
      source.mapping.kind === "part" ? binWordsIn(source).map(binKey) : [],
    ),
  );
  if ([...choices.keys()].some((key) => !named.has(key))) return null;
  const ids = [...choices.values()].flatMap((t) =>
    t === "left_out" ? [] : [t.id.toLowerCase()],
  );
  const known = await db.query<{ id: string }>(
    "SELECT id FROM storeroom_bin WHERE site_id = $1 AND id = ANY ($2::uuid[])",
    [siteId, ids],
  );
  return known.rows.length === new Set(ids).size ? choices : null;
}

interface Planned {
  plan: ImportPlan;
  files: readonly SourcedFile[];
  preview: ImportPreview;
}

const everyday = (records: SiteRecords["locations"]) =>
  records.filter((r) => !r.undone);

// Check eligibility before applying any placement so one answer cannot
// change which other answers are valid.
function resolvePlacements(file: ReadSet, site: SiteRecords, plan: ImportPlan) {
  const answers = new Map<string, ManualLocation>();
  const sources = file.sources?.filter((s) => s.placements?.length);
  if (!sources?.length) return answers;
  const assets = new Map<string, { key: string; missing: boolean }>();
  const locations = new Map<string, ManualLocation>();
  const ids = new Set(everyday(site.locations).map((l) => l.id));
  for (const [i, o] of plan.outcomes.entries()) {
    const first = o.origins?.[0];
    if (!first) continue;
    for (const origin of o.origins ?? []) {
      if (o.kind === "asset")
        assets.set(originKey(origin), {
          key: originKey(first),
          missing: o.reason?.code === "location_missing",
        });
      if (o.kind === "location")
        locations.set(originKey(origin), { id: plan.existing[i] ?? `@${i}` });
    }
  }
  const omitted = new Set(
    file.omitted.flatMap((o) => o.origins?.map(originKey) ?? []),
  );
  for (const source of sources)
    for (const { row, target } of source.placements ?? []) {
      const asset = assets.get(originKey({ source: source.name, row }));
      if (!asset || answers.has(asset.key)) return null;
      let placement: ManualLocation;
      if (target === "left_out") placement = target;
      else if ("id" in target) {
        if (!ids.has(target.id)) continue;
        placement = target;
      } else {
        const where = originKey(target);
        const location = locations.get(where);
        if (!location && !omitted.has(where)) return null;
        placement = location ?? {
          error: {
            code: "parent_error",
            value: "",
            parent: { by: "row", source: target.source, value: target.row },
          },
        };
      }
      if (asset.missing) answers.set(asset.key, placement);
    }
  return answers;
}

/** Why what the Admin said a file continues can't stand, by the old numbers in it. */
function unprovenAnswer(
  siteId: string,
  files: readonly SourcedFile[],
  site: SiteRecords,
  { outcomes }: ImportPlan,
): ImportRefusal | { error: "bad_request" } | null {
  if (files.some((f) => f.idCheck?.context && !f.answer))
    return { error: "bad_request" };
  // By kind, then name, so the first refusal is the same in any order.
  const said = files
    .flatMap(({ answer, ...f }) => (answer ? [{ ...f, answer }] : []))
    .sort(
      (a, b) =>
        importKinds.indexOf(a.mapping.kind) -
          importKinds.indexOf(b.mapping.kind) || (a.name < b.name ? -1 : 1),
    );
  const numbersIn = (kind: ImportKind, names: ReadonlySet<string>) =>
    outcomes.flatMap((o) =>
      o.kind === kind &&
      o.source_id !== null &&
      o.origins?.some(({ source }) => names.has(source))
        ? [{ number: o.source_id, leftOut: o.result === "left_out" }]
        : [],
    );
  const checked = said.map(({ name, mapping, from, answer, ...f }) => {
    const { kind } = mapping;
    const given = new Set(
      (kind === "person"
        ? []
        : kind === "part"
          ? (site.stock?.parts ?? [])
          : kind === "meter" || kind === "pm"
            ? (site.upkeep?.[`${kind}s`] ?? [])
            : kind === "work_order"
              ? (site.work?.orders ?? [])
              : site[`${kind}s`]
      ).flatMap((r) => (r.lists?.has(listOf(from)) ? r.source_ids : [])),
    );
    const known = (names: ReadonlySet<string>) =>
      numbersIn(kind, names).some((n) => given.has(n.number));
    const shared = answer.fits || known(answer.files);
    const unknown = numbersIn(kind, new Set([name])).find(
      (n) => !n.leftOut && !given.has(n.number),
    )?.number;
    const explicit = f.continues_file !== undefined;
    const zero =
      !shared &&
      explicit &&
      answer.renamed &&
      unknown !== undefined &&
      !known(answer.listFiles);
    const previous = answer.previous;
    const different =
      previous.import.id !== f.continues || previous.file !== f.continues_file;
    const bound = explicit && (zero || f.idCheck?.requested || different);
    const context =
      bound && answer.unproven !== null && unknown !== undefined
        ? createHash("sha256")
            .update(
              JSON.stringify([
                siteId,
                f.idCheck?.upload,
                kind,
                listOf(from),
                previous,
                answer.previousColumn,
                answer.unproven,
                unknown,
                zero,
              ]),
            )
            .digest("hex")
        : undefined;
    const tick = f.confirmed_id_column === mapping.identify;
    const sent = f.idCheck?.context;
    // Validate an echoed answer even when a changed request would now
    // match by the old rules, or no longer need a question at all.
    const stale = sent !== undefined && (!tick || sent !== context);
    const confirmed =
      tick && (sent !== undefined || (!zero && !f.idCheck?.requested));
    return {
      ...answer,
      where: { source: name, kind },
      stale,
      proven:
        shared ||
        (zero && (f.confirmed_id_column === undefined || f.idCheck?.requested)),
      unknown: confirmed ? undefined : unknown,
      evidence: context ? { context, previous } : {},
    };
  });
  for (const kind of importKinds) {
    const its = checked.filter((c) => c.where.kind === kind);
    if (its.some((c) => c.stale)) return { error: "bad_request" };
    for (const { batch, proven, where } of its)
      if (!proven) return { error: "no_shared_ids", batch, ...where };
    for (const {
      batch,
      unproven: heading,
      unknown: value,
      where,
      evidence,
    } of its)
      if (heading !== null && value !== undefined)
        return {
          error: "identifier_unconfirmed",
          ...evidence,
          batch,
          heading,
          value,
          ...where,
        };
  }
  return null;
}
const peopleChoice = (file: ReadSet) =>
  file.sources?.find((s) => s.people)?.people;

async function planFor(
  db: Db,
  siteId: string,
  file: ReadSet,
  now: Date,
): Promise<
  Planned | ImportRefusal | ImportSourcesNeeded | { error: "bad_request" }
> {
  const bins = await binChoices(db, siteId, file);
  if (!bins) return { error: "bad_request" };
  const sourced = await sourcesFor(db, siteId, file.files, file.file_name);
  if ("error" in sourced) return sourced;
  const { files, history } = sourced;
  const numbers = await numbersAt(db, siteId, history);
  const site = await siteRecords(db, siteId, files, numbers, now);
  const read = readPeople(files, new Numbers(site.work?.orders ?? []));
  if (read.mentions.length > 0)
    site.people = await peopleAt(db, siteId, read.mentions);
  const people = { read, merges: peopleChoice(file)?.merges };
  let plan: ImportPlan;
  try {
    plan = planImportSet(files, site, undefined, bins, people, now);
  } catch (err) {
    if (err instanceof BadMerge) return { error: "bad_request" };
    throw err;
  }
  const placements = resolvePlacements(file, site, plan);
  if (!placements) return { error: "bad_request" };
  if (placements.size)
    plan = planImportSet(files, site, placements, bins, people, now);
  const unproven = unprovenAnswer(siteId, files, site, plan);
  if (unproven) return unproven;
  for (const o of file.omitted.sort((a, b) =>
    (a.origins?.[0]?.source ?? "").localeCompare(b.origins?.[0]?.source ?? ""),
  )) {
    plan.outcomes.push(o);
    plan.existing.push(null);
  }
  const read_as = file.sources
    ? readAs(
        history,
        files.map(({ from, mapping, ...f }) => ({
          ...f,
          ...from,
          kind: mapping.kind,
        })),
      )
    : undefined;
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        siteId,
        file.file_name,
        file.hashes,
        // A key means nothing by itself: what counts is the files it joins.
        file.sources?.map(({ system, ...source }) => source) ??
          file.files[0]?.mapping,
        files.map(({ name, from: { near, links, ...from } }) => [name, from]),
        read_as,
        ...files.flatMap((f) =>
          f.idCheck?.context ? [f.idCheck.context] : [],
        ),
        plan,
        ...(site.upkeep ? [upkeepFacts(plan, site.upkeep)] : []),
      ]),
    )
    .digest("hex");
  return {
    plan,
    files,
    preview: {
      ...(plan.places.length > 0 || plan.no_unit > 0
        ? {
            parts: {
              places: plan.places,
              bins: [...(site.stock?.bins ?? [])],
              no_unit: plan.no_unit,
            },
          }
        : {}),
      ...(plan.outcomes.some((o) => o.reason?.code === "location_missing")
        ? {
            locations: everyday(site.locations).map(({ id, name, code }) => ({
              id,
              name,
              code,
            })),
          }
        : {}),
      ...(plan.upkeep?.no_kind
        ? { meters: { no_kind: plan.upkeep.no_kind } }
        : {}),
      outcomes: plan.outcomes,
      counts: countImport(plan.outcomes),
      missing: plan.missing,
      ...(read_as && { read_as }),
      digest,
    },
  };
}

/** The plan with what came of its files, or as it is when it has none. */
async function withFiles<T>(
  pool: Pool,
  on: { db: Db; lock: boolean },
  at: { actor: string; site: string },
  file: ReadSet,
  planned: Planned,
  work: (planned: Planned, files: MatchedFiles | null) => Promise<T>,
): Promise<T> {
  const { supply, files } = file;
  if (!supply && !files.some((f) => f.mapping.columns.includes("attachments")))
    return work(planned, null);
  const { plan, preview } = planned;
  return withAttachments(pool, on, at, plan.files, supply, (matched) =>
    work(
      {
        ...planned,
        preview: {
          ...preview,
          attachments: matched.report,
          digest: createHash("sha256")
            .update(preview.digest + matched.digest)
            .digest("hex"),
        },
      },
      matched,
    ),
  );
}

/** A supply Hum can't use is an answer, not a fault. */
async function answering<T>(work: () => Promise<T>): Promise<T | ImportError> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof AttachmentFailure) return attachmentError(err);
    throw loggable(err);
  }
}

/** What else decides how the planned meters and PMs are written, or read later. */
function upkeepFacts(
  { upkeep }: ImportPlan,
  { today, time_zone, share, meters }: PmSite,
) {
  const used = new Set(upkeep?.pms.map(({ draft }) => draft.meter_id));
  return {
    today,
    time_zone,
    share,
    meters: meters.filter((m) => used.has(m.id)),
  };
}

const BATCH_COLUMNS = `b.id, b.number, b.kind, b.sources, b.file_name, b.created_at,
  p.name AS created_by, b.headers, b.digest, b.created_by AS person_id,
  b.undone_at, u.name AS undone_by`;
// i18n-ignore: SQL syntax
const BATCHES = `import_batch b JOIN person p ON p.id::text = b.created_by
  LEFT JOIN person u ON u.id::text = b.undone_by`;

interface DbBatch {
  sources: ReadSet["sources"];
  id: string;
  number: number;
  kind: ImportKind;
  file_name: string;
  created_at: Date;
  created_by: string;
  headers: string[];
  digest: string;
  person_id: string;
  undone_at: Date | null;
  undone_by: string | null;
}

const toBatch = (row: DbBatch, counts: ImportCounts): ImportBatch => ({
  id: row.id,
  ...(row.sources ? { sources: row.sources } : {}),
  number: row.number,
  kind: row.kind,
  file_name: row.file_name,
  created_at: row.created_at.toISOString(),
  created_by: row.created_by,
  counts,
  undone: row.undone_at && {
    at: row.undone_at.toISOString(),
    by: row.undone_by ?? "",
  },
});

/**
 * What an undo did with each record the import had refreshed. One it put back
 * was written by the import a second time; one it left alone, only once.
 */
async function refreshesUndone(
  db: Db,
  batchId: string,
): Promise<ImportRefreshesUndone | null> {
  const { rows } = await db.query<
    ImportRefreshesUndone["edited"][number] & { restored: boolean }
  >(
    `SELECT f.kind, f.record_id AS id, coalesce(a.code, l.code, p.code, w.code, pm.code, mt.name) AS code,
            coalesce(a.name, l.name, p.name, w.title, pm.title, mt.name) AS name,
            (SELECT count(DISTINCT (hum_sync_era(e.sync_seq),e.sync_txid)) > 1 FROM audit_entry e
             WHERE e.table_name = f.kind AND e.record_id = f.record_id
               AND e.source = 'import' AND e.source_id = f.batch_id) AS restored
     FROM import_batch_refresh f
     LEFT JOIN asset a ON a.id = f.record_id
     LEFT JOIN location l ON l.id = f.record_id
     LEFT JOIN part p ON p.id = f.record_id
     LEFT JOIN work_order w ON w.id = f.record_id
     LEFT JOIN meter mt ON mt.id = f.record_id
     LEFT JOIN pm ON pm.id = f.record_id
     WHERE f.batch_id = $1
     ORDER BY f.kind DESC, length(coalesce(a.code, l.code, p.code, w.code, pm.code, mt.name)), code`,
    [batchId],
  );
  if (rows.length === 0) return null;
  return {
    restored: rows.filter((r) => r.restored).length,
    edited: rows.flatMap(({ restored, ...record }) =>
      restored ? [] : [record],
    ),
  };
}

async function readReport(
  db: Db,
  siteId: string,
  id: string,
): Promise<ImportReport | null> {
  const found = await db.query<
    DbBatch & { before_restore: boolean; attachments: ImportAttachments | null }
  >(
    `SELECT ${BATCH_COLUMNS}, b.attachments->'report' AS attachments,
            ${RESTORED_BATCH} AS before_restore
     FROM ${BATCHES} WHERE b.id = $1 AND b.site_id = $2`,
    [id, siteId],
  );
  const batch = found.rows[0];
  if (!batch) return null;
  const outcomes = await db.query<ImportBatchOutcome>(
    `SELECT r.rows,r.origins,r.kind, r.source_id, r.name, r.result, r.reason, r.parent,
            r.location, r.record_id, r.cells, coalesce(a.code, l.code, p.code, w.code, m.code) AS code
     FROM import_batch_row r
     LEFT JOIN asset a ON a.id = r.record_id
     LEFT JOIN location l ON l.id = r.record_id
     LEFT JOIN part p ON p.id = r.record_id
     LEFT JOIN pm m ON m.id = r.record_id
     LEFT JOIN work_order w ON w.id = r.record_id
     WHERE r.batch_id = $1 ORDER BY r.position`,
    [id],
  );
  const kept = await db.query<ImportKept>(
    `SELECT k.record_id AS id, coalesce(a.code,l.code,w.code,part.code) AS code,
            coalesce(a.name,l.name,w.title,part.name,person.name) AS name,
            CASE WHEN a.id IS NOT NULL THEN 'asset' WHEN l.id IS NOT NULL THEN 'location'
                 WHEN w.id IS NOT NULL THEN 'work_order' WHEN part.id IS NOT NULL THEN 'part'
                 ELSE 'person' END AS kind,
            k.reason, place.name AS location FROM import_batch_kept k
     LEFT JOIN asset a ON a.id=k.record_id LEFT JOIN location l ON l.id=k.record_id
     LEFT JOIN work_order w ON w.id=k.record_id LEFT JOIN part ON part.id=k.record_id
     LEFT JOIN person ON person.id=k.record_id AND k.reason IN ('invited','linked')
     LEFT JOIN location place ON place.id=a.location_id AND place.site_id=k.site_id
       AND EXISTS (SELECT 1 FROM import_batch_kept p WHERE p.batch_id=k.batch_id AND p.record_id=place.id)
     WHERE k.batch_id = $1
     ORDER BY k.reason DESC, length(coalesce(a.code,l.code,w.code,part.code)), code, name`,
    [id],
  );
  const missing = await db.query<ImportMissing>(
    `SELECT m.kind, m.record_id AS id, coalesce(a.code, l.code, p.code, w.code, pm.code, mt.name) AS code, m.name,
            m.source_id, m.hidden
     FROM import_batch_missing m
     LEFT JOIN asset a ON a.id = m.record_id
     LEFT JOIN location l ON l.id = m.record_id
     LEFT JOIN part p ON p.id = m.record_id
     LEFT JOIN work_order w ON w.id = m.record_id
     LEFT JOIN meter mt ON mt.id = m.record_id
     LEFT JOIN pm ON pm.id = m.record_id
     WHERE m.batch_id = $1 ORDER BY m.kind DESC, length(coalesce(a.code, l.code, p.code, w.code, pm.code, mt.name)), code`,
    [id],
  );
  const refreshes = batch.undone_at ? await refreshesUndone(db, id) : null;
  const newest =
    batch.undone_at || batch.before_restore
      ? null
      : await newestBatch(db, siteId);
  const read = batch.sources?.flatMap(({ mapping, ...source }) =>
    mapping && source.first_system !== undefined
      ? [
          {
            ...source,
            kind: mapping.kind,
            source: source.first_import ?? "",
            first_system: source.first_system,
          },
        ]
      : [],
  );
  return {
    ...toBatch(batch, countImport(outcomes.rows)),
    headers: batch.headers,
    ...(batch.attachments && { attachments: batch.attachments }),
    outcomes: outcomes.rows,
    missing: missing.rows,
    ...(read?.length && {
      read_as: readAs(await historyAt(db, siteId, batch), read),
    }),
    kept: kept.rows.map(({ location, ...row }) =>
      location ? { ...row, location } : row,
    ),
    ...(refreshes && { refreshes }),
    ...(batch.before_restore && !batch.undone_at && { before_restore: true }),
    undo_first: newest?.id === id ? null : newest,
  };
}

/** Names the batch and the person on every record this transaction writes (rule 17). */
const nameSource = (
  tx: ActorTx,
  role: { role: string; company: boolean },
  id: string,
  name: string,
) =>
  setAuditContext(tx, {
    role,
    source: { kind: "import", id, name, by: { personId: tx.actor, role } },
  });

/**
 * Thrown to put everything back when a planned record can't be written. The
 * server's log shows it, so it names the record by its place, never its values.
 */
class PlanRefusedError extends Error {
  constructor(why: string, outcome?: number) {
    super(
      outcome === undefined
        ? `import refused: ${why}`
        : `import refused at record ${outcome + 1}: ${why}`,
    );
  }
}

/**
 * What names the rule a database error broke. PostgreSQL quotes the row it
 * refused, which can hold an email, wages or safety text, so the rest is dropped.
 */
const ruleOf = ({ code, constraint, table, message }: pg.DatabaseError) => [
  code,
  constraint ?? /^[a-z0-9_]+$/.exec(message)?.[0],
  table,
];

/** An error for the server's log, without the values PostgreSQL quotes. */
const loggable = (err: unknown): unknown =>
  err instanceof pg.DatabaseError
    ? new PlanRefusedError(
        ["database", ...ruleOf(err)].filter(Boolean).join(", "),
      )
    : err;

/** Names the meter or PM whose write the database refused, by its place. */
async function refusing<T>(
  what: string,
  outcome: number,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (!(err instanceof pg.DatabaseError)) throw err;
    const [code, rule] = ruleOf(err);
    throw new PlanRefusedError(
      // i18n-ignore: the server log
      [`${what} not added`, code, rule].filter(Boolean).join(", "),
      outcome,
    );
  }
}

async function writeRecord(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  kind: "location" | "asset",
  record: PlannedRecord,
  parent_id: string | null,
): Promise<string> {
  const { name, location_id, outcome } = record;
  if (kind === "location")
    return (await writeNewLocation(tx, held, site.id, { name, parent_id })).id;
  if (location_id === null) throw new PlanRefusedError("no location", outcome);
  const stored = assetCreateValues(site.id, {
    name,
    parent_id,
    location_id,
    asset_type_id: record.asset_type_id ?? null,
    field_values: {},
    serial_number: record.serial_number,
    make: record.make,
    model: record.model,
    installed_on: record.installed_on,
  });
  if ("error" in stored)
    throw new PlanRefusedError(`asset values, ${stored.error}`, outcome);
  const made = await writeNewAsset(
    tx,
    tx.actor,
    held,
    site.organisation_id,
    stored,
    processNameplateProofs,
  );
  if ("error" in made)
    throw new PlanRefusedError(`asset not added, ${made.error}`, outcome);
  return String(made.id);
}

/** Creates one file's parts and books their opening stock. Gives each part's id by its outcome. */
async function writeParts(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  batchId: string,
  parts: readonly PlannedPart[],
): Promise<Map<number, string>> {
  const ids = new Map<number, string>();
  const stocked: (OpeningBalanceRowInput & { outcome: number })[] = [];
  for (const { outcome, source_id, stock, ...details } of parts) {
    const { id } = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      ...details,
    });
    ids.set(outcome, id);
    if (stock)
      stocked.push({ outcome, source_ref: source_id, part_id: id, ...stock });
  }
  if (stocked.length === 0) return ids;
  const booked = await bookOpeningRows(tx, held, site.id, {
    batchId,
    source: "import",
    sourceRefOptional: true,
    rows: stocked,
  });
  if ("error" in booked)
    throw new PlanRefusedError(`opening stock not booked, ${booked.error}`);
  for (const [i, { outcome, part_id }] of stocked.entries()) {
    const row = booked.rows[i];
    if (row?.status !== "posted" || row.part_id !== part_id)
      throw new PlanRefusedError(
        `opening stock ${row?.status}, ${row?.reason}`,
        outcome,
      );
  }
  return ids;
}

/** Writes only what the newer file changes, and brings the record back if an undo hid it. */
async function refreshRecord(
  tx: ActorTx,
  site: { id: string },
  kind: ImportKind,
  record: PlannedRecord,
  { id, fields, revive }: PlannedRefresh,
  links: { parent: string | null; location: string | null },
  acting: { role: string; company: boolean },
): Promise<string> {
  // One coming back made no move anybody saw, and the place it was at may
  // still be hidden.
  if (kind === "asset" && !revive)
    await writeMove(
      tx,
      site.id,
      id,
      {
        ...(fields.includes("location") && { location_id: links.location }),
        ...(fields.includes("parent") && { parent_id: links.parent }),
      },
      acting,
    );
  await updateRecord(tx, kind, id, {
    ...Object.fromEntries(
      fields.map((field) =>
        isLink(field)
          ? [columnOf[field], links[field]]
          : [field, record[field]],
      ),
    ),
    ...(revive ? { undone_at: null } : {}),
  });
  return id;
}

/** Only mapped detail columns approved by the planner. Opening balances belong exclusively to new parts. */
function detailRefreshes({ outcomes, existing }: ImportPlan) {
  return outcomes.flatMap(({ kind, reason }, outcome) => {
    const id = existing[outcome];
    if (
      (kind !== "part" && kind !== "meter" && kind !== "pm") ||
      reason?.code !== "refreshed" ||
      !id
    )
      return [];
    const values = (side: "hum" | "file") =>
      Object.fromEntries(reason.differences.map((d) => [d.field, d[side]]));
    return [
      { outcome, id, kind, before: values("hum"), changes: values("file") },
    ];
  });
}

/** What each refreshed record was, for undoing the refresh, and what the files didn't hold. */
async function writeRefreshed(
  tx: ActorTx,
  siteId: string,
  batchId: string,
  { records, revived, refreshedOrders, outcomes, missing }: ImportPlan,
  details: ReturnType<typeof detailRefreshes>,
  kind: ImportKind,
): Promise<void> {
  await tx.client.query(
    `INSERT INTO import_batch_refresh (site_id, batch_id, record_id, kind,
       before, undone_at, edited_by, edited_at)
     SELECT $1, $2, r.id, r.kind, r.before, coalesce(a.undone_at, l.undone_at, w.undone_at),
            r.edited_by, r.edited_at
     FROM jsonb_to_recordset($3::jsonb) AS r (id uuid, kind text, before jsonb,
       edited_by text, edited_at timestamptz)
     LEFT JOIN asset a ON r.kind = 'asset' AND a.id = r.id
     LEFT JOIN location l ON r.kind = 'location' AND l.id = r.id
     LEFT JOIN work_order w ON r.kind = 'work_order' AND w.id = r.id`,
    [
      siteId,
      batchId,
      JSON.stringify([
        ...details,
        ...records.flatMap(({ refresh, outcome }) =>
          refresh
            ? {
                id: refresh.id,
                kind: outcomes[outcome]?.kind ?? kind,
                before: refresh.before,
                edited_by: refresh.edited?.by,
                edited_at: refresh.edited?.at,
              }
            : [],
        ),
        ...refreshedOrders.map(({ id, before }) => ({
          id,
          kind: "work_order",
          before,
        })),
        ...revived.map(({ id, edited }) => ({
          id,
          kind: "work_order",
          before: {},
          edited_by: edited?.by,
          edited_at: edited?.at,
        })),
      ]),
    ],
  );
  await tx.client.query(
    `INSERT INTO import_batch_missing (site_id, batch_id, record_id, kind, source_id, name, hidden)
     SELECT $1, $2, m.id, m.kind, m.source_id, m.name, m.hidden
     FROM jsonb_to_recordset($3::jsonb) AS m (id uuid, kind text, source_id text,
       name text, hidden boolean)`,
    [siteId, batchId, JSON.stringify(missing)],
  );
}

/** Puts the ids the import wrote in place of the plan's `@` marks. People go by the row that names them. */
function resolvedOrder(
  { outcome, reviewed }: PlannedOrder,
  ids: readonly (string | null)[],
  personId: ReturnType<typeof personIds>,
): PlannedOrder["reviewed"] {
  const idOf = (id: string) => {
    const written = id.startsWith("@") ? ids[Number(id.slice(1))] : id;
    if (!written) throw new PlanRefusedError("its place not written", outcome);
    return written;
  };
  const { order } = reviewed;
  const people = reviewed.people.map((person) => {
    const { origin, field, index, person_id } = person;
    if (field !== "assigned_to" && field !== "completed_by")
      throw new PlanRefusedError("a person nobody reviewed", outcome);
    const id = personId({
      ...origin,
      field,
      ...(index !== undefined && { index }),
    });
    if (person_id !== null && !person_id.startsWith("@") && person_id !== id)
      throw new PlanRefusedError("another person", outcome);
    return { ...person, person_id: id };
  });
  const named = new Set(
    people.flatMap((p) => (p.field === "assigned_to" ? [p.person_id] : [])),
  );
  if (order.assignee_ids.some((id) => !named.has(id)))
    throw new PlanRefusedError("an assignee no row names", outcome);
  return {
    ...reviewed,
    people,
    order: {
      ...order,
      asset_id: order.asset_id && idOf(order.asset_id),
      location_id: idOf(order.location_id),
    },
  };
}

/** Writes the files' work orders. What the database refuses is a site that changed. */
async function writeOrders(
  tx: ActorTx,
  batch: { id: string; site_id: string },
  orders: readonly PlannedOrder[],
  ids: (string | null)[],
  personId: ReturnType<typeof personIds>,
): Promise<void> {
  try {
    const written = await writeImportedWorkOrders(
      tx,
      batch,
      orders.map((order) => resolvedOrder(order, ids, personId)),
    );
    for (const [i, { outcome }] of orders.entries())
      ids[outcome] = written[i] ?? null;
  } catch (err) {
    if (err instanceof ImportPriorityChanged)
      throw new PlanRefusedError(
        "its priority changed",
        orders[err.outcome]?.outcome,
      );
    if (err instanceof pg.DatabaseError && /^work_order_\w+$/.test(err.message))
      throw new PlanRefusedError(`work order not added, ${err.message}`);
    throw err;
  }
}

async function writeImport(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  id: string,
  file: ReadSet,
  { plan, files, preview }: Planned,
  now: Date,
): Promise<void> {
  const role = actingRole(held, "importRecords");
  if (!role) throw new PlanRefusedError("no role to import");
  // The Admin role is what let them import, whatever else they hold.
  const acting: HeldRoles = role.company
    ? { company: role.role, site: [] }
    : { company: null, site: [role.role] };
  const first = file.files[0];
  if (!first) throw new PlanRefusedError("no file");
  const { kind, columns, identify } = first.mapping;
  const auditAs = (name: string) => nameSource(tx, role, id, name);
  let sourceName = importFileNames(file).join(", ");
  await auditAs(sourceName);
  const last = await tx.client.query<{ number: number }>(
    "SELECT coalesce(max(number), 0) AS number FROM import_batch WHERE site_id = $1",
    [site.id],
  );
  await createRecord(tx, "import_batch", {
    id,
    site_id: site.id,
    number: (last.rows[0]?.number ?? 0) + 1,
    kind,
    file_name: file.file_name,
    headers: JSON.stringify(first.table.headers),
    sources: file.sources
      ? JSON.stringify(
          file.sources.map((source) => {
            const read = files.find(
              (f) =>
                f.name === source.name &&
                f.mapping.kind === source.mapping?.kind,
            );
            return read
              ? {
                  ...source,
                  first_import: read.from.source || null,
                  first_system: read.from.first_system,
                  first_file: read.from.first_file,
                  links_by_number: importDependencies[read.mapping.kind].filter(
                    (to) => plan.numbered.get(to)?.has(read.name),
                  ),
                }
              : source;
          }),
        )
      : null,
    columns: JSON.stringify(columns),
    identify,
    continues: JSON.stringify(
      Object.fromEntries(
        files.map(({ mapping: { kind } }) => [
          kind,
          [
            ...new Set(
              files.flatMap((f) =>
                f.mapping.kind === kind && f.from.source ? f.from.source : [],
              ),
            ),
          ].sort(),
        ]),
      ),
    ),
    digest: preview.digest,
  });
  const details = detailRefreshes(plan);
  await writeRefreshed(tx, site.id, id, plan, details, kind);
  const ids = [...plan.existing];
  // First, so a record that names someone finds them.
  let personId = personIds([]);
  if (plan.people.people.length > 0) {
    personId = personIds(
      await storeReviewedPeople(
        tx,
        site.id,
        id,
        plan.people.people.map(({ match, rate, importable, outcome }) => ({
          match,
          rate,
          error: !importable,
          outcome,
        })),
        plan.people.merges,
      ),
    );
    for (const { match, outcome, importable } of plan.people.people) {
      const [first] = match.mentions;
      if (importable && first) ids[outcome] = personId(refOf(first));
    }
    // Storing people names their own file as the source.
    sourceName = "";
  }
  const sourceOf = (outcome: number) =>
    plan.outcomes[outcome]?.origins?.[0]?.source ?? file.file_name;
  const writeAs = async (source: string) => {
    if (source === sourceName) return;
    await auditAs(source);
    sourceName = source;
  };
  for (const record of plan.records) {
    await writeAs(sourceOf(record.outcome));
    const { parent } = record;
    const parentId =
      parent && ("id" in parent ? parent.id : (ids[parent.outcome] ?? null));
    if (parent && parentId === null)
      throw new PlanRefusedError("parent not written", record.outcome);
    const recordKind = plan.outcomes[record.outcome]?.kind ?? kind;
    if (recordKind !== "location" && recordKind !== "asset")
      throw new PlanRefusedError(
        `a ${recordKind} among the assets`,
        record.outcome,
      );
    const location =
      record.locationOutcome === undefined
        ? record.location_id
        : (ids[record.locationOutcome] ?? null);
    ids[record.outcome] = record.refresh
      ? await refreshRecord(
          tx,
          site,
          recordKind,
          record,
          record.refresh,
          { parent: parentId, location },
          role,
        )
      : await writeRecord(
          tx,
          acting,
          site,
          recordKind,
          { ...record, location_id: location },
          parentId,
        );
  }
  for (const detail of details) {
    await writeAs(sourceOf(detail.outcome));
    if (detail.kind === "pm")
      await refreshImportedPm(tx, site.id, detail.id, detail.changes, now);
    else await updateRecord(tx, detail.kind, detail.id, detail.changes);
  }
  for (const source of new Set(plan.parts.map((p) => sourceOf(p.outcome)))) {
    await writeAs(source);
    const parts = plan.parts.filter((p) => sourceOf(p.outcome) === source);
    const written = await writeParts(tx, acting, site, id, parts);
    for (const [outcome, partId] of written) ids[outcome] = partId;
  }
  // A planned id stands for the record its outcome became, by now written.
  const written = new Map(ids.map((made, i) => [plannedId(i), made]));
  const real = (planned: string, outcome: number) => {
    const made = written.has(planned) ? written.get(planned) : planned;
    if (!made) throw new PlanRefusedError("link not written", outcome);
    return made;
  };
  const settle = async (
    outcome: number,
    what: "meter" | "PM",
    write: () => Promise<{ id: string } | { field: string; code: string }>,
  ) => {
    await writeAs(sourceOf(outcome));
    const made = await refusing(what, outcome, write);
    if (!("id" in made))
      throw new PlanRefusedError(
        `${what} not added, ${made.field} ${made.code}`,
        outcome,
      );
    ids[outcome] = made.id;
    written.set(plannedId(outcome), made.id);
  };
  for (const { outcome, fields, ...meter } of plan.upkeep?.meters ?? []) {
    const asset_id = real(fields.asset_id, outcome);
    const planned = { ...meter, fields: { ...fields, asset_id } };
    await settle(outcome, "meter", () =>
      writeImportedMeter(tx, site.id, planned, now),
    );
  }
  for (const { outcome, draft, safety } of plan.upkeep?.pms ?? []) {
    const planned = {
      safety,
      draft: {
        ...draft,
        asset_id: real(draft.asset_id, outcome),
        ...(draft.meter_id && { meter_id: real(draft.meter_id, outcome) }),
      },
    };
    await settle(outcome, "PM", () =>
      writeImportedPm(tx, site.id, planned, now),
    );
  }
  // Last: each names people, an asset or a location that is in Hum by now.
  for (const source of new Set(plan.orders.map((o) => sourceOf(o.outcome)))) {
    await writeAs(source);
    await writeOrders(
      tx,
      { id, site_id: site.id },
      plan.orders.filter((o) => sourceOf(o.outcome) === source),
      ids,
      personId,
    );
  }
  // After what each is on, which the same import may have brought back.
  for (const { id, outcome, changes } of plan.refreshedOrders) {
    await writeAs(sourceOf(outcome));
    await updateRecord(tx, "work_order", id, changes);
  }
  for (const { id, outcome } of plan.revived) {
    await writeAs(sourceOf(outcome));
    await updateRecord(tx, "work_order", id, { undone_at: null });
  }
  // A refused tree puts everything back here, not at commit.
  await tx.client.query("SET CONSTRAINTS ALL IMMEDIATE");
  const cellsOf = new Map(
    file.files.map((f) => [
      JSON.stringify([f.name, f.mapping.kind]),
      new Map(f.table.rows.map((r) => [r.row, r.cells])),
    ]),
  );
  await tx.client.query(
    `INSERT INTO import_batch_row (site_id, batch_id, position, rows,kind,origins, source_id,
       name, result, reason, parent, location, record_id, cells)
     SELECT $1, $2, r.position, r.rows,r.kind,r.origins, r.source_id, r.name, r.result,
            nullif(r.reason, 'null'::jsonb), r.parent, r.location, r.record_id,
            nullif(r.cells, 'null'::jsonb)
     FROM jsonb_to_recordset($3::jsonb) AS r (position integer, rows jsonb,kind text,origins jsonb,
       source_id text, name text, result text, reason jsonb, parent text,
       location text, record_id uuid, cells jsonb)
     ORDER BY r.position`,
    [
      site.id,
      id,
      JSON.stringify(
        plan.outcomes.map((outcome, position) => ({
          ...outcome,
          ...(outcome.kind === "person" && {
            source_id: null,
            name: holdsEmail(outcome.name) ? "" : outcome.name,
          }),
          position,
          record_id:
            outcome.result === "error" || outcome.result === "left_out"
              ? null
              : ids[position],
          cells:
            outcome.result === "error"
              ? outcome.rows.map(
                  (row, i) =>
                    cellsOf
                      .get(
                        JSON.stringify([
                          outcome.origins?.[i]?.source ?? "",
                          outcome.origins?.[i]?.field
                            ? "work_order"
                            : (outcome.kind ?? kind),
                        ]),
                      )
                      ?.get(row) ?? [],
                )
              : null,
        })),
      ),
    ],
  );
}

/** One import or undo at a time at a site: a second sees all the first did. */
async function importingAt(
  tx: ActorTx,
  siteId: string,
): Promise<
  | { site: { id: string; organisation_id: string }; held: HeldRoles }
  | { error: "not_found" | "role_refused" }
> {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1::text, 0))",
    [siteId],
  );
  const found = await tx.client.query<{ id: string; organisation_id: string }>(
    `SELECT s.id, s.organisation_id FROM site s
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [tx.actor, siteId],
  );
  const site = found.rows[0];
  if (!site) return { error: "not_found" };
  const held = await rolesAt(tx.client, tx.actor, siteId);
  return mayDo(held, "importRecords")
    ? { site, held }
    : { error: "role_refused" };
}

export function createImportsService({
  pool,
  gateway = null,
  limitMs,
  now = Date.now,
}: {
  pool: Pool;
  gateway?: AiReceiptGateway | null;
  /** How long the AI may take to answer. */
  limitMs?: number;
  now?: () => number;
}): ImportsService {
  const asks = createImportAsk({
    pool,
    gateway,
    imports: {
      preview: (...of) => service.preview(...of),
      report: (...of) => service.report(...of),
    },
    ...(limitMs && { limitMs }),
  });
  const service: ImportsService = {
    ask: asks.ask,
    summarise: asks.summarise,
    read: readSources,
    propose: createImportProposals({
      pool,
      gateway,
      ...(limitMs && { limitMs }),
    }).ask,
    matches: (site) => savedMatches(pool, site),
    editMatches: (actor, site, body) => editMatches(pool, actor, site, body),
    async preview(personId, siteId, body) {
      const file = await readRequest(body);
      if ("error" in file) return file;
      return answering(async () => {
        const planned = await planFor(pool, siteId, file, new Date(now()));
        if ("error" in planned) return planned;
        return withFiles(
          pool,
          { db: pool, lock: false },
          { actor: personId, site: siteId },
          file,
          planned,
          async ({ preview }) => preview,
        );
      });
    },

    async run(personId, siteId, body) {
      const file = await readRequest(body, true);
      if ("error" in file) return file;
      const { id, digest, save, proposals, proposal_files } = body as Record<
        string,
        unknown
      >;
      if (
        typeof id !== "string" ||
        !UUID.test(id) ||
        typeof digest !== "string" ||
        (proposals !== undefined &&
          (typeof proposals !== "string" || !UUID.test(proposals)))
      )
        return { error: "bad_request" };
      const places =
        proposal_files === undefined
          ? undefined
          : readProposalFiles(proposal_files, file.hashes.length);
      if (places === null || (places && proposals === undefined))
        return { error: "bad_request" };
      const saves = readSaves(save, file.sources ?? []);
      if (!saves) return { error: "bad_request" };
      const batchId = id.toLowerCase();
      const who = { actor: personId, site: siteId };
      const write = () =>
        withActor(
          pool,
          personId,
          async (tx): Promise<ImportReport | ImportError> => {
            const at = await importingAt(tx, siteId);
            if ("error" in at) return at;
            const { site, held } = at;

            const sent = await tx.client.query<DbBatch & { site_id: string }>(
              "SELECT site_id, created_by AS person_id, digest FROM import_batch WHERE id = $1",
              [batchId],
            );
            const earlier = sent.rows[0];
            if (earlier) {
              const same =
                earlier.site_id === siteId &&
                earlier.person_id === personId &&
                earlier.digest === digest;
              const report = same
                ? await readReport(tx.client, siteId, batchId)
                : null;
              return report ?? { error: "id_taken" };
            }

            let decisions: ImportDecision[] | null = null;
            if (proposals !== undefined) {
              decisions = await decisionsFor(
                tx,
                siteId,
                proposals,
                file,
                places,
              );
              if (!decisions) return { error: "proposals_mismatch" };
            }
            const { mentions } = readPeople(file.files);
            if (mentions.length > 0)
              await lockPeople(tx, site.organisation_id, siteId, mentions);
            const kinds = [...kindsOf(file.files)];
            if (kinds.some((k) => k === "part" || k === "meter" || k === "pm"))
              await lockStock(tx, siteId, kinds.some(needsAssets));
            // An asset's rating and place decide a work order's, so they hold still.
            else if (kinds.includes("work_order")) await lockAssets(tx, siteId);
            await lockImported(
              tx,
              siteId,
              new Set(file.files.map((f) => f.mapping.kind)),
              !!file.supply &&
                file.files.some(
                  (f) =>
                    f.mapping.kind === "asset" &&
                    f.mapping.columns.includes("attachments"),
                ),
            );
            if (kinds.includes("meter"))
              await tx.client.query(
                "SELECT 1 FROM meter WHERE site_id = $1 AND deleted_at IS NULL ORDER BY id FOR NO KEY UPDATE",
                [siteId],
              );
            if (kinds.includes("pm"))
              await tx.client.query(
                "SELECT 1 FROM pm WHERE site_id=$1 AND deleted_at IS NULL ORDER BY id FOR NO KEY UPDATE",
                [siteId],
              );
            const instant = new Date(now());
            const plan = await planFor(tx.client, siteId, file, instant);
            if ("error" in plan) return plan;
            return withFiles(
              pool,
              { db: tx.client, lock: true },
              who,
              file,
              plan,
              async (planned, files) => {
                if (planned.preview.digest !== digest)
                  return { error: "preview_changed", preview: planned.preview };
                const { records, parts, people, upkeep, orders } = planned.plan;
                const arriving = people.people.some(
                  (p) => p.importable && p.match.action === "new",
                );
                const written =
                  records.length +
                  parts.length +
                  orders.length +
                  (upkeep?.meters.length ?? 0) +
                  (upkeep?.pms.length ?? 0);
                if (
                  written === 0 &&
                  !planned.preview.counts.refreshed &&
                  !arriving
                )
                  return { error: "nothing_new" };
                if (arriving && !peopleChoice(file)?.confirmed)
                  return { error: "bad_request" };
                const role = actingRole(held, "importRecords");
                if (!role) return { error: "role_refused" };
                if (saves.length > 0) {
                  await setAuditContext(tx, { role });
                  await saveMatches(tx, site.organisation_id, saves);
                }
                await writeImport(
                  tx,
                  held,
                  site,
                  batchId,
                  file,
                  planned,
                  instant,
                );
                if (files) {
                  const names = importFileNames(file).join(", ");
                  await nameSource(tx, role, batchId, names);
                  await bindAttachments(
                    tx,
                    { site_id: siteId, organisation_id: site.organisation_id },
                    batchId,
                    files,
                  );
                }
                if (proposals && decisions) {
                  // A person decided these, so the trail names them, not the file.
                  await setAuditContext(tx, { role, source: "person" });
                  await writeDecisions(
                    tx,
                    siteId,
                    proposals,
                    batchId,
                    decisions,
                  );
                }
                const report = await readReport(tx.client, siteId, batchId);
                if (!report) throw new Error(`import ${batchId} is gone`);
                return report;
              },
            );
          },
        );
      const replan = async () => {
        const planned = await planFor(pool, siteId, file, new Date(now()));
        if ("error" in planned) return planned;
        return withFiles(
          pool,
          { db: pool, lock: false },
          who,
          file,
          planned,
          async ({ preview }) => preview,
        );
      };
      return answering(async (): Promise<ImportReport | ImportError> => {
        try {
          const result = await write();
          // Only after the commit: a rollback leaves them for another try.
          if (file.supply && !("error" in result))
            releaseAttachments(pool, personId, file.supply.id);
          return result;
        } catch (err) {
          if (err instanceof MatchesTaken)
            return { error: "matches_taken", name: err.message };
          if (err instanceof MatchesChanged) {
            const id = err.message;
            const sets = await savedMatches(pool, siteId);
            return {
              error: "matches_changed",
              id,
              set: sets.find((set) => set.id === id) ?? null,
            };
          }
          if (err instanceof AttachmentFailure) throw err;
          const thrown = loggable(err);
          if (
            !(
              err instanceof PlanRefusedError ||
              err instanceof PeopleRefusedError ||
              assetRefusal(err) ||
              treeRefusal(err)
            )
          )
            throw thrown;
          const preview = await replan();
          if ("error" in preview) return preview;
          if (preview.digest === digest) throw thrown;
          return { error: "preview_changed", preview };
        }
      });
    },

    async list(siteId) {
      const res = await pool.query<DbBatch & ImportCounts>(
        `SELECT ${BATCH_COLUMNS}, n.* FROM ${BATCHES}
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE r.result = 'new')::int AS new,
                  count(*) FILTER (WHERE r.result = 'refreshed')::int AS refreshed,
                  count(*) FILTER (WHERE r.result = 'no_change')::int AS no_change,
                  count(*) FILTER (WHERE r.result = 'skipped')::int AS skipped,
                  count(*) FILTER (WHERE r.result = 'left_out')::int AS left_out,
                  count(*) FILTER (WHERE r.result = 'error')::int AS error
           FROM import_batch_row r WHERE r.batch_id = b.id
         ) n
         WHERE b.site_id = $1 ORDER BY b.number DESC`,
        [siteId],
      );
      return {
        imports: res.rows.map((row) =>
          toBatch(row, {
            new: row.new,
            refreshed: row.refreshed,
            no_change: row.no_change,
            skipped: row.skipped,
            left_out: row.left_out,
            error: row.error,
          }),
        ),
      };
    },

    report: (siteId, id) =>
      UUID.test(id)
        ? readReport(pool, siteId, id.toLowerCase())
        : Promise.resolve(null),

    async undoPlan(siteId, id) {
      if (!UUID.test(id)) return null;
      const batchId = id.toLowerCase();
      const removing = await upkeepOf(pool, batchId);
      return (await planUndo(pool, siteId, batchId, removing))?.undo ?? null;
    },

    async undo(personId, siteId, id, body) {
      if (!UUID.test(id)) return { error: "not_found" };
      const batchId = id.toLowerCase();
      if (
        !isObject(body) ||
        Object.keys(body).some((k) => k !== "digest") ||
        typeof body.digest !== "string"
      )
        return { error: "bad_request" };
      const { digest } = body;
      try {
        return await withActor(pool, personId, async (tx) => {
          const at = await importingAt(tx, siteId);
          if ("error" in at) return at;
          const removing = await upkeepOf(tx.client, batchId);
          await lockImportedPeople(tx, siteId, batchId);
          await lockUndo(tx, siteId, batchId, removing);
          const plan = await planUndo(tx.client, siteId, batchId, removing);
          const before = await readReport(tx.client, siteId, batchId);
          if (!plan || !before) return { error: "not_found" };
          // Sent twice, or undone by someone else meanwhile: it is as asked.
          if (plan.undo.state === "undone") return before;
          if (plan.undo.state !== "ready" || plan.undo.digest !== digest)
            return { error: "undo_changed", undo: plan.undo };
          const role = actingRole(at.held, "importRecords");
          if (!role) return { error: "role_refused" };
          const named = () =>
            nameSource(tx, role, batchId, importFileNames(before).join(", "));
          const { orders } = plan;
          await named();
          await writeUndo(
            tx,
            siteId,
            batchId,
            plan,
            role,
            orders || removing.length
              ? async () => {
                  if (orders) {
                    const done = await undoImportedWorkOrders(tx, {
                      id: batchId,
                      site_id: siteId,
                    });
                    // The locks hold them still, so the database agrees with the plan.
                    if (
                      done.result !== "undone" ||
                      !isDeepStrictEqual(
                        [done.removed, done.kept],
                        [orders.removed, orders.kept],
                      )
                    )
                      throw new PlanRefusedError("work orders not undone");
                    // Undoing them names the import by its first file.
                    await named();
                  }
                  if (removing.length) await removeUpkeep(tx, siteId, batchId);
                }
              : undefined,
            new Date(now()),
          );
          const report = await readReport(tx.client, siteId, batchId);
          if (!report) throw new Error(`import ${batchId} is gone`);
          return report;
        });
      } catch (err) {
        if (!(err instanceof UndoRefused || err instanceof PeopleRefusedError))
          throw loggable(err);
        const undo = await this.undoPlan(siteId, id);
        // The same undo is still on offer, so it failed: nothing has changed.
        if (undo?.state === "ready" && undo.digest === digest)
          throw loggable(err);
        return undo ? { error: "undo_changed", undo } : { error: "not_found" };
      }
    },
  };
  return service;
}
