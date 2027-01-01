import { createHash, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  withActor,
} from "@hum/db";
import { defaultPriorityTable } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../../src/import-work-order-store.ts";
import {
  reviewWorkOrders,
  type WorkOrderRow,
} from "../../src/import-work-orders.ts";
import { hashPassword } from "../../src/passwords.ts";
import { plantLife } from "./plant-life.ts";
import type { ProfileName } from "./profiles.ts";
import type { EvaluationSite } from "./site.ts";
import {
  assets,
  COMPANY,
  idOf,
  locations,
  manuals,
  openJobs,
  PASSWORD,
  type PastJob,
  partFacts,
  parts,
  pastJobs,
  people,
  personFacts,
  personKeys,
  purchases,
  type SiteKey,
  siteKeys,
  sites,
  stops,
} from "./world.ts";

const HOUR = 3_600_000;
const IMPORT_ROWS = 500;

/**
 * The id of every planted record, by its key in `world.ts`, taken as each one
 * is made. It has all of them alike, and nothing about who asks for which.
 */
export type Records = Readonly<Record<string, string>>;

export interface SeededJob extends Omit<PastJob, "asset" | "closed_on"> {
  asset_id: string;
  location_id: string;
  /** Left out where the old system never said. */
  closed_on?: string;
  created_on: string;
}

const entries = <T extends object>(of: T) =>
  Object.entries(of) as [keyof T & string, T[keyof T]][];

const siteOfAsset = (key: keyof typeof assets) => locations[assets[key][0]][0];

/**
 * Fills an empty, migrated Hum. Everything goes through first run, the routes
 * or `createRecord`, as Hum's ordinary login with every trigger on, so each
 * record has the audit entry and sync number a real one would.
 */
export async function seedEvaluation(
  site: EvaluationSite,
  profile: ProfileName,
) {
  const { solvarena, quillhaven } = sites;
  const records: Record<string, string> = {};
  const first = await site.auth.setup({
    organisation: { name: COMPANY, units: "metric" },
    admin: {
      name: people.admin.name,
      email: people.admin.email,
      password: PASSWORD,
    },
    site: {
      name: quillhaven.name,
      code: quillhaven.code,
      time_zone: quillhaven.time_zone,
      currency: quillhaven.currency,
    },
    client: "web",
    device_id: randomUUID(),
  });
  if (!first.ok) throw new Error(`first run failed: ${first.error}`);
  const admin = first.view.person.id;
  const organisation = first.view.organisation.id;
  const asAdmin = <T>(fn: (tx: ActorTx) => Promise<T>) =>
    withActor(site.pool, admin, async (tx) => {
      await setAuditContext(tx, { role: { role: "Admin", company: true } });
      return fn(tx);
    });

  await asAdmin((tx) =>
    createRecord(tx, "site", { organisation_id: organisation, ...solvarena }),
  );
  const siteIds = {
    quillhaven: await site.siteId("quillhaven"),
    solvarena: await site.siteId("solvarena"),
  } satisfies Record<SiteKey, string>;

  const password_hash = await hashPassword(PASSWORD);
  await asAdmin(async (tx) => {
    for (const key of personKeys) {
      if (key === "admin") continue;
      const { name, email, at, left } = personFacts(key);
      const id = idOf(key);
      await createRecord(tx, "person", {
        id,
        organisation_id: organisation,
        name,
      });
      await createRecord(tx, "login", {
        organisation_id: organisation,
        person_id: id,
        email,
        password_hash,
      });
      for (const where of siteKeys) {
        const role = at[where] ?? (left === where ? "Technician" : undefined);
        if (role)
          await createRecord(tx, "site_member", {
            id: idOf(`${key}@${where}`),
            site_id: siteIds[where],
            person_id: id,
            roles: [role],
          });
      }
    }
  });
  // Through the People route, as an Admin takes a place at a site away.
  const adminSession = await site.signIn("admin", "web");
  for (const key of personKeys) {
    const { left } = personFacts(key);
    if (!left) continue;
    await must(
      adminSession.send("PATCH", `/people/${idOf(key)}/roles`, {
        scope: "site",
        site_id: siteIds[left],
        roles: [],
        from: ["Technician"],
      }),
    );
  }

  const types = new Map(
    (
      await site.pool.query<{ starter_key: string; id: string }>(
        "SELECT starter_key, id FROM asset_type WHERE starter_key IS NOT NULL",
      )
    ).rows.map((row) => [row.starter_key, row.id]),
  );
  const life = plantLife(profile, types);

  await asAdmin(async (tx) => {
    for (const [key, [where, name]] of entries(locations))
      await createRecord(tx, "location", {
        id: idOf(key),
        site_id: siteIds[where],
        name,
      });
    for (const [key, [place, name]] of entries(assets)) {
      const asset = await createRecord(tx, "asset", {
        id: idOf(key),
        site_id: siteIds[locations[place][0]],
        location_id: idOf(place),
        name,
      });
      records[key] = asset.id;
    }
    for (const { site: where, ...asset } of life.assets)
      await createRecord(tx, "asset", { site_id: siteIds[where], ...asset });
  });

  // Each new work order looks for the highest code at its site, and reads them
  // all to find it. This index is only here while the history goes in.
  await site.owner.query(
    `CREATE INDEX seed_code_lookup ON work_order
       (site_id, (substring(code FROM '^WO-([0-9]+)$')::numeric))`,
  );
  for (const where of siteKeys) {
    const planted = entries(pastJobs)
      .filter(([, job]) => siteOfAsset(job.asset) === where)
      .map(([key, { asset, ...job }]) => ({
        key,
        job: {
          ...job,
          created_on: job.closed_on,
          asset_id: idOf(asset),
          location_id: idOf(assets[asset][0]),
        },
      }));
    const ids = await bringInHistory(asAdmin, admin, siteIds[where], [
      ...planted.map(({ job }) => job),
      ...life.jobs[where],
    ]);
    for (const [at, { key }] of planted.entries())
      records[key] = given(ids[at], key);
  }
  await site.owner.query("DROP INDEX seed_code_lookup");

  await asAdmin(async (tx) => {
    for (const [key, [asset, title, target_from, finish_by]] of entries(
      openJobs,
    )) {
      const job = await createRecord(tx, "work_order", {
        id: idOf(key),
        site_id: siteIds[siteOfAsset(asset)],
        asset_id: idOf(asset),
        location_id: idOf(assets[asset][0]),
        title,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from,
        finish_by,
      });
      records[key] = job.id;
    }
    for (const [key, [asset, from, hours, planned]] of entries(stops)) {
      const stop = await createRecord(tx, "asset_downtime", {
        id: idOf(key),
        site_id: siteIds[siteOfAsset(asset)],
        asset_id: idOf(asset),
        stopped_at: from,
        restarted_at: new Date(Date.parse(from) + hours * HOUR),
        planned,
      });
      records[key] = stop.id;
    }
    for (const { site: where, ...stop } of life.stops)
      await createRecord(tx, "asset_downtime", {
        site_id: siteIds[where],
        ...stop,
      });
  });

  Object.assign(
    records,
    await stockParts(site, asAdmin, organisation, siteIds, life.parts),
    await buyParts(site, asAdmin, organisation, siteIds),
  );

  for (const [key, [asset, title, lines]] of entries(manuals))
    records[key] = await attach(adminSession, key, asset, title, lines);

  return { counts: await countsOf(site), records: records as Records };
}

function given(id: string | undefined, key: string): string {
  if (!id) throw new Error(`Hum gave no id for ${key}`);
  return id;
}

type AsAdmin = <T>(fn: (tx: ActorTx) => Promise<T>) => Promise<T>;

/**
 * Closed work with its own past dates, by the importer a real plant would use.
 * Returns the id Hum gave each job, in the same order.
 */
async function bringInHistory(
  asAdmin: AsAdmin,
  admin: string,
  site_id: string,
  jobs: readonly SeededJob[],
): Promise<string[]> {
  const ids: string[] = [];
  const at = new Map(jobs.map((job) => [job.asset_id, job.location_id]));
  const days = jobs.map(({ created_on }) => created_on);
  const review = {
    site_id,
    priority_table: defaultPriorityTable,
    assets: new Map(
      [...at].map(([id, location_id]) => [
        id,
        [
          {
            id,
            site_id,
            location_id,
            state: "in_service" as const,
            criticality: null,
          },
        ],
      ]),
    ),
    locations: new Map(),
    statuses: new Map([["Closed", "closed"]]),
    urgencies: new Map([["Normal", "normal"]]),
    workTypes: new Map([["Repair", "corrective"]]),
    dates: new Map(days.map((day) => [day, day])),
    person: () => null,
  } satisfies Parameters<typeof reviewWorkOrders>[1];
  for (let from = 0; from < jobs.length; from += IMPORT_ROWS) {
    const rows = jobs
      .slice(from, from + IMPORT_ROWS)
      .map(({ asset_id, location_id: _, ...job }, index): WorkOrderRow => {
        return {
          origin: { source: "work-history.csv", row: index + 2 },
          source_id: `OLD-${from + index + 1}`,
          asset: asset_id,
          status: "Closed",
          priority: "Normal",
          work_type: "Repair",
          ...job,
        };
      });
    const outcomes = reviewWorkOrders(rows, review).map(
      (outcome): ValidWorkOrder => {
        if (outcome.result !== "valid")
          throw new Error(`history refused: ${JSON.stringify(outcome)}`);
        return outcome;
      },
    );
    const number = from / IMPORT_ROWS + 1;
    const id = idOf(`history:${jobs[0]?.asset_id}:${number}`);
    await asAdmin(async (tx) => {
      const name = `work-history-${number}.csv`;
      const role = { role: "Admin", company: true };
      await setAuditContext(tx, {
        source: { kind: "import", id, name, by: { personId: admin, role } },
      });
      await createRecord(tx, "import_batch", {
        id,
        site_id,
        number,
        kind: "work_order",
        file_name: name,
        headers: "[]",
        columns: "[]",
        digest: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
      });
      ids.push(
        ...(await writeImportedWorkOrders(tx, { id, site_id }, outcomes)),
      );
    });
  }
  return ids;
}

export interface SeededPart {
  site: SiteKey;
  id: string;
  name: string;
  number: string | null;
  on_hand: number;
  unit_cost: string;
}

async function stockParts(
  site: EvaluationSite,
  asAdmin: AsAdmin,
  organisation: string,
  siteIds: Record<SiteKey, string>,
  others: readonly SeededPart[],
) {
  const made: Record<string, string> = {};
  const all: (SeededPart & { key?: string })[] = [
    ...entries(parts).map(([key]) => ({
      key,
      id: idOf(key),
      ...partFacts(key),
    })),
    ...others,
  ];
  const session = await site.signIn("admin", "web");
  for (const where of siteKeys) {
    const site_id = siteIds[where];
    const bin_id = idOf(`bin@${where}`);
    const here = all.filter((part) => part.site === where);
    await asAdmin(async (tx) => {
      await createRecord(tx, "storeroom", {
        id: idOf(`store@${where}`),
        site_id,
        name: where === "solvarena" ? "Almacén de repuestos" : "Main Store",
      });
      await createRecord(tx, "storeroom_bin", {
        id: bin_id,
        site_id,
        storeroom_id: idOf(`store@${where}`),
        name: "A-01",
      });
      for (const { key, id, name, number } of here) {
        const part = await createRecord(tx, "part", {
          id,
          organisation_id: organisation,
          site_id,
          name,
          manufacturer_part_number: number,
          stock_unit: "each",
        });
        if (key) made[key] = part.id;
      }
      for (const [key] of entries(parts)) {
        const { fits, site: stocked } = partFacts(key);
        if (fits && stocked === where)
          await createRecord(tx, "asset_part", {
            site_id,
            asset_id: idOf(fits),
            part_id: idOf(key),
          });
      }
    });
    // A hundred rows at a time, the opening balance page's own limit or less.
    for (let from = 0; from < here.length; from += 100) {
      const booked = (await must(
        session.send("POST", `/sites/${site_id}/parts/opening-balances`, {
          rows: here.slice(from, from + 100).map((part) => ({
            source_ref: part.id,
            part_id: part.id,
            bin_id,
            quantity: part.on_hand,
            unit_cost: part.unit_cost,
          })),
        }),
      )) as { rows: { status: string }[] };
      // A row it can't book is answered, not refused.
      if (booked.rows.some(({ status }) => status !== "posted"))
        throw new Error(`stock not booked: ${JSON.stringify(booked)}`);
    }
  }
  return made;
}

/** Asks for each pack as the Storekeeper, and decides as the Manager. */
async function buyParts(
  site: EvaluationSite,
  asAdmin: AsAdmin,
  organisation: string,
  siteIds: Record<SiteKey, string>,
) {
  const buyer = await site.signIn("storekeeper", "web");
  const manager = await site.signIn("manager", "web");
  const made: Record<string, string> = {};
  for (const [key, facts] of entries(purchases)) {
    const { part, vendor, pack_size, pack_price, approved } = facts;
    const site_id = siteIds[partFacts(part).site];
    await asAdmin(async (tx) => {
      await createRecord(tx, "vendor", {
        id: idOf(`vendor:${key}`),
        organisation_id: organisation,
        site_id,
        name: vendor,
      });
      await createRecord(tx, "part_vendor", {
        id: idOf(`offer:${key}`),
        site_id,
        part_id: idOf(part),
        vendor_id: idOf(`vendor:${key}`),
        pack_size,
        whole_pack_only: true,
        last_price: pack_price,
        lead_time_days: 14,
      });
    });
    const { rows } = await site.pool.query<{ id: string }>(
      "SELECT id FROM part_bin WHERE site_id = $1 AND part_id = $2",
      [site_id, idOf(part)],
    );
    const root = `/sites/${site_id}/purchase-requests`;
    const { request } = (await must(
      buyer.send("POST", root, {
        part_bin_id: rows[0]?.id,
        part_vendor_id: idOf(`offer:${key}`),
        units: pack_size,
        jobs: [],
      }),
    )) as { request: { id: string; version: number } };
    made[key] = given(request.id, key);
    if (approved)
      await must(
        manager.send("POST", `${root}/${request.id}/decision`, {
          version: request.version,
          decision: "approve",
        }),
      );
  }
  return made;
}

/** Uploads one PDF page to an asset, as the Documents tab does. */
async function attach(
  session: Awaited<ReturnType<EvaluationSite["signIn"]>>,
  key: string,
  asset: string,
  title: string,
  lines: readonly string[],
): Promise<string> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage();
  for (const [at, line] of lines.entries())
    page.drawText(line, { x: 40, y: 780 - at * 16, size: 10, font });
  const bytes = await pdf.save();
  const hash = sha256(bytes);
  const version_id = idOf(`file:${key}`);
  const upload = await must(
    session.send("POST", "/documents", {
      owner: { kind: "asset", id: idOf(asset) },
      title,
      file: {
        version_id,
        file_name: `${title}.pdf`,
        mime_type: "application/pdf",
        byte_size: bytes.length,
        part_size: 256 * 1024,
        part_count: 1,
        digest: mediaDigest([hash]),
      },
    }),
  );
  await must(
    session.get(`/document-versions/${version_id}/parts/0`, {
      method: "PUT",
      headers: {
        "content-type": "application/octet-stream",
        "x-hum-part-sha256": Buffer.from(hash).toString("hex"),
      },
      body: new Uint8Array(bytes),
    }),
  );
  return given((upload as { document_id?: string }).document_id, key);
}

async function must(answer: Promise<Response>): Promise<unknown> {
  const response = await answer;
  const text = await response.text();
  if (!response.ok)
    throw new Error(`seeding failed, ${response.status}: ${text}`);
  return text === "" ? null : JSON.parse(text);
}

/** What the copy holds, read back from it. */
export async function countsOf({ pool }: EvaluationSite) {
  const { rows } = await pool.query<{
    sites: number;
    people: number;
    assets: number;
    work_orders: number;
    closed_without_cause: number;
    parts: number;
    stops: number;
    documents: number;
    purchase_requests: number;
    audit_entries: number;
    first_closed: string;
    last_closed: string;
    years: number;
  }>(
    `SELECT (SELECT count(*) FROM site)::int AS sites,
       (SELECT count(*) FROM person)::int AS people,
       (SELECT count(*) FROM asset)::int AS assets,
       (SELECT count(*) FROM work_order)::int AS work_orders,
       (SELECT count(*) FROM work_order_import
         WHERE NOT history::text LIKE '%"cause"%')::int AS closed_without_cause,
       (SELECT count(*) FROM part)::int AS parts,
       (SELECT count(*) FROM asset_downtime)::int AS stops,
       (SELECT count(*) FROM document)::int AS documents,
       (SELECT count(*) FROM purchase_request)::int AS purchase_requests,
       (SELECT count(*) FROM audit_entry)::int AS audit_entries,
       (SELECT min(closed_on)::text FROM work_order_import) AS first_closed,
       (SELECT max(closed_on)::text FROM work_order_import) AS last_closed,
       (SELECT round((max(closed_on) - min(closed_on)) / 365.25, 1)::float
         FROM work_order_import) AS years`,
  );
  if (!rows[0]) throw new Error("no counts");
  return rows[0];
}
export type Counts = Awaited<ReturnType<typeof countsOf>>;
