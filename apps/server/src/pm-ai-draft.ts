import { randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type DraftPartCandidate,
  type DraftPartMatch,
  isDay,
  isLinkedPlannedPart,
  isPmCarriesRefusal,
  isPmDraftKey,
  MAX_PARTS,
  MAX_PM_DESCRIPTION,
  MAX_TEMPLATE_STEPS,
  matchDraftPart,
  moveReasonProblem,
  type PlannedPart,
  type PmDraftDecided,
  type PmDraftEvidence,
  type PmDraftKey,
  type PmDraftPage,
  type PmDraftPlanKey,
  type PmDraftProposal,
  parsePmDraftAnswer,
  pmDraftCounts,
  pmDraftDecision,
  pmDraftFields,
  pmDraftInput,
  pmDraftPlanKeys,
  pmDraftValue,
  readPlannedPartInputs,
  sameDraftPartChoice,
  unlinkedDraftPartKeys,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { type AiGateway, holdAiSettings, isAiOff, stillUsable } from "./ai.ts";
import type { PagesOf, PagesProblem } from "./document-pages.ts";
import { manualPages, pagesToRead, siteHistory } from "./pm-ai-context.ts";
import type { createPmsService, PmError } from "./pms.ts";

const feature = "pm_drafts";
const SYSTEM_AI = "system:ai";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Db = Pool | PoolClient;

export type PmDraftError =
  | PmError
  | {
      error:
        | "pm_draft_changed"
        | "pm_draft_decided"
        | "pm_procedure_unapproved";
    }
  | {
      error: "pm_draft_part_unlinked";
      fields: PmDraftKey[];
    }
  | {
      error: "pm_draft_part_changed";
      field: PmDraftKey;
    };

class Refused extends Error {
  answer: PmDraftError;
  constructor(answer: PmDraftError) {
    super(answer.error);
    this.answer = answer;
  }
}

interface DraftRow {
  id: string;
  site_id: string;
  asset_id: string;
  source_version_id: string | null;
  description: string | null;
  start_on: string | null;
  language: string;
  proposal: PmDraftProposal;
  cited_pages: PmDraftPage[];
  pages_read: number | null;
  pages_total: number | null;
  procedure_id: string | null;
  requested_by: string;
  requested_by_name: string;
  state: "ready" | "approved" | "rejected";
  pm_id: string | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  reject_reason: string | null;
  created_at: Date;
  asset_name: string;
  asset_code: string;
  document_id: string | null;
  document_title: string | null;
  document_number: number | null;
  file_name: string | null;
  decisions: PmDraftDecided[];
}

const DRAFT_SELECT = `SELECT d.*, d.start_on::text, a.name AS asset_name, a.code AS asset_code,
    doc.id AS document_id, doc.title AS document_title, v.number AS document_number, v.file_name,
    coalesce((SELECT jsonb_agg(jsonb_build_object('field', f.field, 'decision', f.decision,
        'saved_value', f.saved_value, 'decided_by_name', f.decided_by_name,
        'decided_at', f.created_at) ORDER BY f.seq)
      FROM pm_ai_field f WHERE f.draft_id = d.id), '[]'::jsonb) AS decisions
  FROM pm_ai_draft d
  JOIN asset a ON a.id = d.asset_id
  LEFT JOIN document_version v ON v.id = d.source_version_id
  LEFT JOIN document doc ON doc.id = v.document_id`;

async function readDraft(db: Db, site: string, id: string) {
  const result = await db.query<DraftRow>(
    `${DRAFT_SELECT} WHERE d.site_id = $1 AND d.id = $2`,
    [site, id],
  );
  return result.rows[0] ?? null;
}

const sourceOf = (row: DraftRow) =>
  row.source_version_id
    ? {
        kind: "document" as const,
        document_id: row.document_id,
        version_id: row.source_version_id,
        title: row.document_title,
        number: row.document_number,
        file_name: row.file_name,
        pages_read: row.pages_read,
        pages_total: row.pages_total,
      }
    : { kind: "description" as const, text: row.description };

const fieldsOf = (row: DraftRow) => pmDraftFields(row.proposal, row.decisions);

/** Active catalogue parts visible to this site (shared org + site local) (#1115). */
async function siteCatalogueParts(
  db: Db,
  site: string,
  lockIds?: readonly string[],
): Promise<DraftPartCandidate[]> {
  const result = await db.query<DraftPartCandidate>(
    `SELECT p.id, p.code, p.name, p.stock_unit, p.manufacturer_part_number
     FROM part p
     JOIN site s ON s.id = $1
     WHERE p.deleted_at IS NULL
       AND p.organisation_id = s.organisation_id
       AND (p.site_id IS NULL OR p.site_id = s.id)
     ${lockIds ? "AND p.id = ANY($2::uuid[]) ORDER BY p.id FOR SHARE OF p" : "ORDER BY lower(p.name), p.id"}`,
    lockIds ? [site, lockIds] : [site],
  );
  return result.rows.map((row) => ({
    ...row,
    id: row.id.toLowerCase(),
  }));
}

function resolveDraftPartInput(
  rawValue: unknown,
  catalogue: readonly DraftPartCandidate[],
): PlannedPart | null | "part_not_found" {
  const inputs = readPlannedPartInputs([rawValue]);
  if (isPmCarriesRefusal(inputs) || !inputs[0]) return null;
  const entry = inputs[0];
  if ("part_id" in entry) {
    const found = catalogue.find((c) => c.id === entry.part_id);
    if (!found) return "part_not_found";
    return {
      part_id: found.id,
      part_code: found.code,
      name: found.name,
      stock_unit: found.stock_unit,
      quantity: entry.quantity,
    };
  }
  return { name: entry.name, quantity: entry.quantity };
}

/** The approved safety procedures a PM on this asset can link, its own first. */
async function proceduresFor(db: Db, site: string, assetId: string) {
  const result = await db.query<{
    document_id: string;
    title: string;
    asset_id: string;
    asset_name: string;
    pm_id: string;
    pm_title: string;
    version_id: string;
    number: number;
    file_name: string;
    approved_at: Date;
    approved_by_name: string;
  }>(
    `SELECT d.id AS document_id, d.title, a.id AS asset_id, a.name AS asset_name,
        p.id AS pm_id, p.title AS pm_title, v.id AS version_id, v.number, v.file_name,
        v.approved_at, v.approved_by_name
      FROM document d
      JOIN pm p ON p.id = d.pm_id AND p.deleted_at IS NULL
      JOIN asset a ON a.id = p.asset_id
      CROSS JOIN LATERAL (
        SELECT x.* FROM document_version x
        WHERE x.document_id = d.id AND x.approved_at IS NOT NULL
        ORDER BY x.number DESC LIMIT 1) v
      WHERE d.site_id = $1 AND d.safety AND d.archived_at IS NULL AND d.deleted_at IS NULL
      ORDER BY (a.id = $2) DESC, lower(d.title), d.id`,
    [site, assetId],
  );
  return result.rows;
}

const object = (raw: unknown): raw is Record<string, unknown> =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw);
const uuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);
const bad = (field: string): PmDraftError => ({ error: "bad_request", field });
const partChanged = (field: PmDraftKey): PmDraftError => ({
  error: "pm_draft_part_changed",
  field,
});

/** A value the planner typed on New PM before asking Hum. */
interface Typed {
  key: PmDraftKey;
  value: unknown;
}

interface NewDraft {
  asset_id: string;
  document_id: string | null;
  description: string | null;
  start_on: string | null;
  typed: Typed[];
}

function readTyped(raw: unknown): Typed[] | PmDraftError {
  if (!object(raw)) return bad("typed");
  const { checklist = [], parts = [], ...plan } = raw;
  if (!Array.isArray(checklist) || checklist.length > MAX_TEMPLATE_STEPS)
    return bad("typed.checklist");
  if (!Array.isArray(parts) || parts.length > MAX_PARTS)
    return bad("typed.parts");
  const typed: Typed[] = [];
  for (const [key, value] of Object.entries(plan)) {
    if (!(pmDraftPlanKeys as readonly string[]).includes(key))
      return bad("typed");
    if (value === null) continue;
    const kept = pmDraftValue(key as PmDraftPlanKey, value);
    if (kept === undefined) return bad(`typed.${key}`);
    typed.push({ key: key as PmDraftPlanKey, value: kept });
  }
  for (const [at, item] of checklist.entries()) {
    const key: PmDraftKey = `checklist.${at + 1}`;
    const kept = pmDraftValue(key, item);
    if (kept === undefined) return bad("typed.checklist");
    typed.push({ key, value: kept });
  }
  const partInputs = readPlannedPartInputs(parts);
  if (isPmCarriesRefusal(partInputs)) return bad("typed.parts");
  for (const [at, item] of partInputs.entries()) {
    typed.push({ key: `parts.${at + 1}`, value: item });
  }
  return typed;
}

function readNewDraft(raw: unknown): NewDraft | PmDraftError {
  if (!object(raw)) return bad("draft");
  const { asset_id, document_id, description, start_on = null } = raw;
  if (!uuid(asset_id)) return bad("asset_id");
  if (start_on !== null && !isDay(start_on)) return bad("start_on");
  const typed = raw.typed === undefined ? [] : readTyped(raw.typed);
  if ("error" in typed) return typed;
  if ((document_id === undefined) === (description === undefined))
    return bad("source");
  if (document_id !== undefined)
    return uuid(document_id)
      ? { asset_id, document_id, description: null, start_on, typed }
      : bad("document_id");
  const text = typeof description === "string" ? description.trim() : "";
  return text === "" || [...text].length > MAX_PM_DESCRIPTION
    ? bad("description")
    : { asset_id, document_id: null, description: text, start_on, typed };
}

/**
 * Hum's proposal around what the planner typed first: their plan values stand
 * in place of Hum's, and Hum's steps and parts follow theirs, within the
 * limits. A lead Hum drafted that the typed interval can't hold is dropped,
 * and the other way round.
 */
function afterTyped(
  proposal: PmDraftProposal,
  typed: readonly Typed[],
): PmDraftProposal {
  const own = new Set(typed.map((t) => t.key));
  const most = { checklist: MAX_TEMPLATE_STEPS, parts: MAX_PARTS };
  const empty = (key: PmDraftKey) => ({
    key,
    value: null,
    why: null,
    source: null,
  });
  const fields = proposal.fields.flatMap((field) => {
    const [group, place] = field.key.split(".") as [
      keyof typeof most,
      string | undefined,
    ];
    if (place === undefined)
      return [own.has(field.key) ? empty(field.key) : field];
    const moved =
      Number(place) + typed.filter((t) => t.key.startsWith(`${group}.`)).length;
    return moved > most[group]
      ? []
      : [{ ...field, key: `${group}.${moved}` as PmDraftKey }];
  });
  const value = (key: PmDraftPlanKey) =>
    typed.find((t) => t.key === key)?.value ??
    fields.find((f) => f.key === key)?.value;
  const [interval, lead] = [value("interval_days"), value("lead_days")];
  if (
    typeof interval === "number" &&
    typeof lead === "number" &&
    lead >= interval
  )
    for (const key of ["interval_days", "lead_days"] as const)
      if (!own.has(key)) {
        const at = fields.findIndex((f) => f.key === key);
        if (at >= 0) fields[at] = empty(key);
      }
  return { ...proposal, fields };
}

export type PmDraftsService = ReturnType<typeof createPmDraftsService>;

/**
 * PMs drafted by Hum's AI (#525; PM rule 14, AI rules 1 to 6, 8, 10, 11). A
 * draft is never a PM: a person with the build row decides its fields and
 * approves it, and the PM is made by the same save as one built by hand.
 */
export function createPmDraftsService({
  pool,
  gateway,
  pms,
  pagesOf,
}: {
  pool: Pool;
  gateway: AiGateway;
  pms: ReturnType<typeof createPmsService>;
  pagesOf: PagesOf;
}) {
  async function reader(db: Db, person: string, site: string) {
    const visible = await db.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    if (!visible.rowCount) return null;
    const held = await rolesAt(db, person, site);
    return mayDo(held, "readSiteRecords") ? held : null;
  }

  async function builder(
    db: Db,
    person: string,
    site: string,
  ): Promise<{ held: HeldRoles } | PmDraftError> {
    const held = await reader(db, person, site);
    if (!held) return { error: "not_found" };
    return mayDo(held, "buildPms") ? { held } : { error: "role_refused" };
  }

  async function view(db: Db, row: DraftRow, held: HeldRoles) {
    const fields = fieldsOf(row);
    const [procedures, catalogue] = await Promise.all([
      proceduresFor(db, row.site_id, row.asset_id),
      siteCatalogueParts(db, row.site_id),
    ]);
    const part_matches: Record<string, DraftPartMatch> = {};
    for (const field of fields) {
      const value = field.value;
      if (!field.key.startsWith("parts.") || value === null) continue;
      if (isLinkedPlannedPart(value)) {
        const active = catalogue.find((c) => c.id === value.part_id);
        part_matches[field.key] = active
          ? {
              status: "matched",
              matched_by: "linked",
              part_id: active.id,
              part_code: active.code,
              name: active.name,
              stock_unit: active.stock_unit,
            }
          : matchDraftPart(value.name, catalogue);
      } else if (object(value) && typeof value.name === "string") {
        part_matches[field.key] = matchDraftPart(value.name, catalogue);
      }
    }
    return {
      id: row.id,
      state: row.state,
      pm_id: row.pm_id,
      asset: { id: row.asset_id, name: row.asset_name, code: row.asset_code },
      start_on: row.start_on,
      source: sourceOf(row),
      language: row.language,
      requested_by: row.requested_by,
      requested_by_name: row.requested_by_name,
      created_at: row.created_at,
      decided_by_name: row.decided_by_name,
      decided_at: row.decided_at,
      reject_reason: row.reject_reason,
      /** How many decisions it has: an answer on an older one is refused. */
      revision: row.decisions.length,
      fields,
      counts: pmDraftCounts(fields),
      cited_pages: row.cited_pages,
      safety_left_out: row.proposal.safety_left_out,
      procedure_id: procedures.some((p) => p.document_id === row.procedure_id)
        ? row.procedure_id
        : null,
      procedures,
      may_decide: row.state === "ready" && mayDo(held, "buildPms"),
      part_matches,
      unlinked_parts: unlinkedDraftPartKeys(fields),
    };
  }

  /**
   * Whether a draft waits unseen: nobody decided it, and AI or PM drafting is
   * off at its site (#1800). It is kept as it is, for when AI is back on.
   */
  const hidden = async (db: Db, row: DraftRow) =>
    row.state === "ready" && !(await gateway.ready(row.site_id, feature, db));

  /** `decide` with the site's AI settings held from before any other lock. */
  const deciding = <T>(
    person: string,
    site: string,
    decide: (tx: ActorTx) => Promise<T>,
  ) =>
    withActor(pool, person, async (tx) => {
      await holdAiSettings(tx.client, site);
      return decide(tx);
    });

  /** Locks a draft as its decider last saw it, or says why it moved on. */
  async function lockDraft(
    client: PoolClient,
    site: string,
    id: string,
    revision: unknown,
  ): Promise<{ row: DraftRow } | PmDraftError> {
    await client.query("SELECT 1 FROM pm_ai_draft WHERE id = $1 FOR UPDATE", [
      id,
    ]);
    const row = await readDraft(client, site, id);
    if (!row) return { error: "not_found" };
    if (row.state !== "ready") return { error: "pm_draft_decided" };
    if (await hidden(client, row)) return { error: "not_found" };
    return row.decisions.length === revision
      ? { row }
      : { error: "pm_draft_changed" };
  }

  return {
    /** The drafts waiting for review, none while AI is off, and whether this person can ask for one. */
    async list(person: string, site: string) {
      const held = await reader(pool, person, site);
      if (!held) return { error: "not_found" as const };
      const on = await gateway.ready(site, feature);
      const result = on
        ? await pool.query<DraftRow>(
            `${DRAFT_SELECT} WHERE d.site_id = $1 AND d.state = 'ready' ORDER BY d.created_at DESC`,
            [site],
          )
        : { rows: [] };
      return {
        from_documents: true,
        available: mayDo(held, "buildPms") && on,
        drafts: result.rows.map((row) => {
          const fields = fieldsOf(row);
          return {
            id: row.id,
            asset: {
              id: row.asset_id,
              name: row.asset_name,
              code: row.asset_code,
            },
            title: fields.find((f) => f.key === "title")?.value ?? null,
            source: sourceOf(row),
            requested_by_name: row.requested_by_name,
            created_at: row.created_at,
            counts: pmDraftCounts(fields),
          };
        }),
      };
    },

    async detail(person: string, site: string, id: string) {
      const held = await reader(pool, person, site);
      const row = held && (await readDraft(pool, site, id));
      return row && !(await hidden(pool, row))
        ? { draft: await view(pool, row, held) }
        : { error: "not_found" as const };
    },

    /**
     * Asks the site's AI for one draft. `stopped` says the person stopped
     * waiting: then nothing is kept.
     */
    async create(
      person: string,
      site: string,
      raw: unknown,
      stopped: () => boolean = () => false,
    ) {
      const who = await builder(pool, person, site);
      if ("error" in who) return who;
      const input = readNewDraft(raw);
      if ("error" in input) return input;
      const found = await pool.query<{
        id: string;
        state: string;
        asset_type_id: string | null;
        about: string;
        language: string;
      }>(
        `SELECT a.id, a.state, a.asset_type_id, s.language,
            concat_ws(' · ', t.name, a.make, a.model) AS about
          FROM asset a JOIN site s ON s.id = a.site_id
          LEFT JOIN asset_type t ON t.id = a.asset_type_id
          WHERE a.id = $1 AND a.site_id = $2 AND a.deleted_at IS NULL
            AND a.undone_at IS NULL`,
        [input.asset_id, site],
      );
      const asset = found.rows[0];
      if (!asset) return { error: "not_found" as const };
      if (asset.state === "retired")
        return { error: "pm_asset_retired" as const };
      const none = (
        reason:
          | "ai_off"
          | "unavailable"
          | `document_${Exclude<PagesProblem, "busy">}`,
      ) => ({
        draft: null,
        reason,
      });
      if (!(await gateway.ready(site, feature))) return none("ai_off");

      let version: string | null = null;
      let evidence: PmDraftEvidence;
      let total: number | null = null;
      if (input.document_id) {
        const latest = await pool.query<{ id: string }>(
          `SELECT v.id FROM document d JOIN document_version v ON v.document_id = d.id
            WHERE d.id = $1 AND d.kind = 'technical' AND v.verified_at IS NOT NULL
              AND d.archived_at IS NULL AND d.deleted_at IS NULL
              AND (d.asset_id = $2 OR d.asset_type_id = $3)
            ORDER BY v.number DESC LIMIT 1`,
          [input.document_id, asset.id, asset.asset_type_id],
        );
        version = latest.rows[0]?.id ?? null;
        if (!version) return { error: "not_found" as const };
        const read = await pagesOf(version);
        if ("problem" in read)
          return none(
            read.problem === "busy"
              ? "unavailable"
              : `document_${read.problem}`,
          );
        total = read.pages.length;
        evidence = { kind: "pages", pages: pagesToRead(read.pages) };
      } else evidence = { kind: "description", text: input.description ?? "" };

      const answer = await gateway.send(site, feature, {
        asset_type: asset.about,
        language: asset.language,
        site_history: await siteHistory(pool, site, asset),
        ...(evidence.kind === "pages"
          ? { manual_pages: manualPages(evidence.pages) }
          : { description: evidence.text }),
      });
      if (!answer.sent) return none(isAiOff(answer) ? "ai_off" : "unavailable");
      const parsed =
        answer.status >= 200 && answer.status < 300
          ? parsePmDraftAnswer(answer.body, evidence)
          : null;
      if (!parsed || stopped()) return none("unavailable");
      const catalogue = await siteCatalogueParts(pool, site);
      const resolvedTyped: Typed[] = [];
      for (const item of input.typed) {
        if (item.key.startsWith("parts.")) {
          const resolved = resolveDraftPartInput(item.value, catalogue);
          if (resolved === "part_not_found")
            return {
              error: "bad_request" as const,
              field: "typed.parts",
              problem: "part_not_found",
            };
          if (!resolved) return bad("typed.parts");
          resolvedTyped.push({ key: item.key, value: resolved });
        } else {
          resolvedTyped.push(item);
        }
      }
      const proposal = afterTyped(parsed, resolvedTyped);

      const cited = new Set(
        proposal.fields.flatMap(({ source }) =>
          source?.kind === "page" ? [source.page] : [],
        ),
      );
      // Only where the manual calls for safety work, and only when the asset
      // has one procedure: choosing between two is the planner's.
      const own =
        proposal.safety_left_out.length > 0
          ? (await proceduresFor(pool, site, asset.id)).filter(
              (p) => p.asset_id === asset.id,
            )
          : [];
      try {
        const kept = await withActor(pool, SYSTEM_AI, async (tx) => {
          const usable = await stillUsable(answer, tx.client);
          if (!usable.sent)
            return none(isAiOff(usable) ? "ai_off" : "unavailable");
          const now = await builder(tx.client, person, site);
          if ("error" in now) return now;
          const made = await createRecord(tx, "pm_ai_draft", {
            site_id: site,
            asset_id: asset.id,
            source_version_id: version,
            description: input.description,
            start_on: input.start_on,
            language: asset.language,
            proposal: JSON.stringify(proposal),
            cited_pages: JSON.stringify(
              evidence.kind === "pages"
                ? evidence.pages.filter((p) => cited.has(p.page))
                : [],
            ),
            pages_read:
              evidence.kind === "pages" ? evidence.pages.length : null,
            pages_total: total,
            procedure_id: own.length === 1 ? own[0]?.document_id : null,
            requested_by: person,
          });
          if (resolvedTyped.length > 0) {
            // What the planner typed is their own decision, never Hum's: it
            // carries no AI mark and stays out of the confirmed rate.
            const own = { actor: person, client: tx.client };
            await tx.client.query("SELECT set_config('hum.actor', $1, true)", [
              person,
            ]);
            await actAs(own, now.held, "buildPms");
            for (const { key, value } of resolvedTyped)
              await createRecord(own, "pm_ai_field", {
                site_id: site,
                draft_id: made.id,
                field: key,
                decision: "edited",
                saved_value: JSON.stringify(value),
              });
          }
          return { id: made.id };
        });
        if (!("id" in kept)) return kept;
        const shown = await this.detail(person, site, kept.id);
        return "draft" in shown || (await gateway.ready(site, feature))
          ? shown
          : none("ai_off");
      } catch (err) {
        if (
          err instanceof pg.DatabaseError &&
          err.message === "pm_draft_invalid"
        )
          return { error: "not_found" as const };
        throw err;
      }
    },

    /** One person's `confirm`, `edit`, `clear` or `undo` on one field. */
    async decide(person: string, site: string, id: string, raw: unknown) {
      return deciding(person, site, async (tx) => {
        const who = await builder(tx.client, person, site);
        if ("error" in who) return who;
        if (!object(raw)) return bad("decision");
        const { field, decision, value } = raw;
        if (!isPmDraftKey(field)) return bad("field");
        if (
          decision !== "confirm" &&
          decision !== "edit" &&
          decision !== "clear" &&
          decision !== "undo"
        )
          return bad("decision");
        const locked = await lockDraft(tx.client, site, id, raw.revision);
        if ("error" in locked) return locked;
        const fields = fieldsOf(locked.row);
        const part = field.startsWith("parts.");
        if (part && decision === "confirm") return bad("value");
        let nextValue = value;
        if (part && decision === "edit") {
          const catalogue = await siteCatalogueParts(tx.client, site);
          const resolved = resolveDraftPartInput(value, catalogue);
          if (resolved === "part_not_found")
            return {
              error: "bad_request" as const,
              field: "value",
              problem: "part_not_found",
            };
          if (!resolved) return bad("value");
          if (isLinkedPlannedPart(resolved)) {
            const previous = fields.find((f) => f.key === field)?.value;
            const staleLink =
              isLinkedPlannedPart(previous) &&
              previous.part_id === resolved.part_id &&
              !sameDraftPartChoice(previous, resolved);
            if (isLinkedPlannedPart(value)) {
              if (!sameDraftPartChoice(value, resolved))
                return partChanged(field);
            } else if (staleLink || (object(value) && "stock_unit" in value)) {
              return partChanged(field);
            }
          }
          nextValue = resolved;
        }
        const made = pmDraftDecision(fields, field, decision, nextValue);
        if (!made) return bad("value");
        await actAs(tx, who.held, "buildPms");
        await createRecord(tx, "pm_ai_field", {
          site_id: site,
          draft_id: id,
          field,
          decision: made.decision,
          saved_value:
            made.saved_value === null ? null : JSON.stringify(made.saved_value),
        });
        const row = await readDraft(tx.client, site, id);
        if (!row) throw new Error("pm_draft_missing");
        return { draft: await view(tx.client, row, who.held) };
      });
    },

    /**
     * Saves the PM as it stands, through the PM save path, with the fields
     * still marked AI confirmed in this person's name. All of it or nothing.
     */
    async approve(person: string, site: string, id: string, raw: unknown) {
      const pmId = randomUUID();
      try {
        await deciding(person, site, async (tx) => {
          const who = await builder(tx.client, person, site);
          if ("error" in who) throw new Refused(who);
          if (!object(raw)) throw new Refused(bad("draft"));
          const {
            revision,
            procedure_id,
            sub_type_id,
            default_crew_id,
            tolerance_share,
          } = raw;
          if (procedure_id !== null && !uuid(procedure_id))
            throw new Refused(bad("procedure_id"));
          const locked = await lockDraft(tx.client, site, id, revision);
          if ("error" in locked) throw new Refused(locked);
          const { row } = locked;
          const fields = fieldsOf(row);
          const unlinked = unlinkedDraftPartKeys(fields);
          if (unlinked.length > 0)
            throw new Refused({
              error: "pm_draft_part_unlinked",
              fields: unlinked,
            });
          const linked = fields.flatMap(({ key, value }) =>
            key.startsWith("parts.") && isLinkedPlannedPart(value)
              ? [{ key, value }]
              : [],
          );
          if (linked.length > 0) {
            const catalogue = await siteCatalogueParts(
              tx.client,
              site,
              linked.map(({ value }) => value.part_id),
            );
            for (const { key, value } of linked) {
              const current = resolveDraftPartInput(value, catalogue);
              if (current === "part_not_found")
                throw new Refused({
                  error: "bad_request",
                  field: key,
                  problem: "part_not_found",
                });
              if (
                !isLinkedPlannedPart(current) ||
                !sameDraftPartChoice(value, current)
              )
                throw new Refused(partChanged(key));
            }
          }
          await actAs(tx, who.held, "buildPms");
          if (procedure_id)
            await createRecord(tx, "pm_procedure", {
              site_id: site,
              pm_id: pmId,
              document_id: procedure_id,
            });
          const saved = await pms.save(
            person,
            site,
            null,
            {
              ...pmDraftInput(fields),
              asset_id: row.asset_id,
              start_on: raw.start_on ?? row.start_on,
              ...(sub_type_id !== undefined && { sub_type_id }),
              ...(default_crew_id !== undefined && { default_crew_id }),
              ...(tolerance_share !== undefined && { tolerance_share }),
            },
            { tx, id: pmId },
          );
          if ("error" in saved) throw new Refused(saved as PmDraftError);
          for (const field of fields)
            if (field.state === "ai")
              await createRecord(tx, "pm_ai_field", {
                site_id: site,
                draft_id: id,
                field: field.key,
                decision: "confirmed",
                saved_value: JSON.stringify(field.ai_value),
              });
          await updateRecord(tx, "pm_ai_draft", id, {
            state: "approved",
            pm_id: pmId,
          });
        });
      } catch (err) {
        if (err instanceof Refused) return err.answer;
        if (
          err instanceof pg.DatabaseError &&
          err.message === "pm_procedure_unapproved"
        )
          return { error: "pm_procedure_unapproved" as const };
        throw err;
      }
      return pms.detail(person, site, pmId);
    },

    /** Ends the draft with no PM, and why. */
    async reject(person: string, site: string, id: string, raw: unknown) {
      return deciding(person, site, async (tx) => {
        const who = await builder(tx.client, person, site);
        if ("error" in who) return who;
        if (
          !object(raw) ||
          typeof raw.reason !== "string" ||
          moveReasonProblem(raw.reason)
        )
          return bad("reason");
        const locked = await lockDraft(tx.client, site, id, raw.revision);
        if ("error" in locked) return locked;
        await actAs(tx, who.held, "buildPms");
        await updateRecord(tx, "pm_ai_draft", id, {
          state: "rejected",
          reject_reason: raw.reason.trim(),
        });
        const row = await readDraft(tx.client, site, id);
        if (!row) throw new Error("pm_draft_missing");
        return { draft: await view(tx.client, row, who.held) };
      });
    },

    /** Takes a linked procedure off a saved PM. The procedure itself stays. */
    async unlink(
      person: string,
      site: string,
      pmId: string,
      documentId: string,
    ) {
      const done = await withActor(pool, person, async (tx) => {
        const who = await builder(tx.client, person, site);
        if ("error" in who) return who;
        if (!uuid(documentId)) return { error: "not_found" as const };
        const link = await tx.client.query<{ id: string }>(
          `SELECT id FROM pm_procedure
            WHERE site_id = $1 AND pm_id = $2 AND document_id = $3 AND deleted_at IS NULL
            FOR UPDATE`,
          [site, pmId, documentId],
        );
        const found = link.rows[0];
        if (!found) return { error: "not_found" as const };
        await actAs(tx, who.held, "buildPms");
        await removeRecord(tx, "pm_procedure", found.id);
        return null;
      });
      return done ?? pms.detail(person, site, pmId);
    },
  };
}
