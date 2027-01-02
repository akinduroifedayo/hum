import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import {
  AGENT_KEY_PREFIX,
  type CloseOutRule,
  DEFAULT_PICK_LISTS,
  type Role,
  type WorkType,
  workTypes,
} from "@hum/session";
import { SYNC_REGISTRY, type SyncedTable } from "@hum/sync";
import {
  DeviceStore,
  httpTransport,
  type MediaTransport,
  type ReadPart,
  SyncEngine,
  type Transport,
} from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import type pg from "pg";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import { createAgentsService } from "../src/agents.ts";
import { type AiConfig, createAiGateway, createAiService } from "../src/ai.ts";
import { createAiAcceptance } from "../src/ai-acceptance.ts";
import { createApp } from "../src/app.ts";
import { createAskService } from "../src/ask.ts";
import { createAssetsService } from "../src/assets.ts";
import { createAuditService } from "../src/audit.ts";
import { createAuthService } from "../src/auth.ts";
import {
  createRuleDraftProofs,
  createRuleDrafts,
} from "../src/automation-draft.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { createBacklogService } from "../src/backlog.ts";
import { createBacklogViewsService } from "../src/backlog-views.ts";
import { createChartInsights } from "../src/chart-insights.ts";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import { createCommentsService } from "../src/comments.ts";
import { createConflictsService } from "../src/conflicts.ts";
import { createDeliveryLogService } from "../src/delivery-log.ts";
import { createDocumentsService } from "../src/documents.ts";
import { createFirstWeekService } from "../src/first-week.ts";
import { createFirstWeekSuggestions } from "../src/first-week-suggestion.ts";
import { createFlagsService } from "../src/flags.ts";
import { createFullExports } from "../src/full-exports.ts";
import { createHomeDefaultsService } from "../src/home-defaults.ts";
import { createHomeFiltersService } from "../src/home-filters.ts";
import { createHomeLayoutsService } from "../src/home-layouts.ts";
import { createHomePinsService } from "../src/home-pins.ts";
import { createHomeReportPinsService } from "../src/home-report-pins.ts";
import { createHomeWidgetsService } from "../src/home-widgets.ts";
import { createImportsService } from "../src/imports.ts";
import { createLabelsService } from "../src/labels.ts";
import { createLabourService } from "../src/labour.ts";
import { createLocationsService } from "../src/locations.ts";
import { createMachineFeeds } from "../src/machine-feeds.ts";
import { createMachineIngest } from "../src/machine-ingest.ts";
import { createMediaService } from "../src/media.ts";
import { createMetersService } from "../src/meters.ts";
import { createNameplateService } from "../src/nameplate.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { createNotificationSettingsService } from "../src/notification-settings.ts";
import { createOpeningBalancesService } from "../src/opening-balances.ts";
import { createOutsideWritePreview } from "../src/outside-write-preview.ts";
import { createPartMovementsService } from "../src/part-movements.ts";
import { createPartTransfersService } from "../src/part-transfers.ts";
import { createPartsService } from "../src/parts.ts";
import { hashPassword, verifyPassword } from "../src/passwords.ts";
import { createPeopleService } from "../src/people.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createPmComplianceViewsService } from "../src/pm-compliance-views.ts";
import { createPmCoverageService } from "../src/pm-coverage.ts";
import { createRoutesService } from "../src/pm-routes.ts";
import { createPmsService } from "../src/pms.ts";
import { createPurchasingService } from "../src/purchasing.ts";
import { createPushService, type RelayClient } from "../src/push.ts";
import type { RelayPacket } from "../src/push-relay.ts";
import { siteHasMail } from "../src/push-rules.ts";
import { createReadyAlternatives } from "../src/ready-alternatives.ts";
import { createRepeatBreakdownsService } from "../src/repeat-breakdowns.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createMaintenanceCostReader } from "../src/report-cost.ts";
import { createReportExports } from "../src/report-exports.ts";
import { createReportFormulasService } from "../src/report-formulas.ts";
import { createReportLibraryService } from "../src/report-library.ts";
import { createReportOverviewViewsService } from "../src/report-overview-views.ts";
import { createReportOwnershipService } from "../src/report-ownership.ts";
import { createReportRelationshipsService } from "../src/report-relationships.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { createReportSharingService } from "../src/report-sharing.ts";
import { createReportSnapshotsService } from "../src/report-snapshots.ts";
import { createReportTrash } from "../src/report-trash.ts";
import { createReportVersionsService } from "../src/report-versions.ts";
import { createRequestsService } from "../src/requests.ts";
import { createSerialSpareInspectionService } from "../src/serial-spare-inspection-store.ts";
import { createSitePerformanceService } from "../src/site-performance.ts";
import { createSitesService } from "../src/sites.ts";
import { createSyncService } from "../src/sync.ts";
import { createVendorsService } from "../src/vendors.ts";
import { createWeekConflictsService } from "../src/week-conflicts.ts";
import { createWeekPmsService } from "../src/week-pms.ts";
import { createWorkMovementService } from "../src/work-movement.ts";
import { createWorkOrdersService } from "../src/work-orders.ts";

export const PASSWORD = "sample password for tests";

/**
 * Real hashing, worked out once per input: each hash takes about a quarter
 * second of CPU, and one test file can sign people in hundreds of times.
 */
function hashedOnce() {
  const hashes = new Map<string, ReturnType<typeof hashPassword>>();
  const checks = new Map<string, ReturnType<typeof verifyPassword>>();
  const once = <T>(made: Map<string, T>, key: string, make: () => T): T => {
    const value = made.get(key) ?? make();
    made.set(key, value);
    return value;
  };
  return {
    hashPassword: (password: string) =>
      once(hashes, password, () => hashPassword(password)),
    verifyPassword: (password: string, stored: string) =>
      once(checks, JSON.stringify([password, stored]), () =>
        verifyPassword(password, stored),
      ),
  };
}

const passwords = hashedOnce();

/**
 * A fixed-offset zone where `now` falls between 12:00 and 13:00, so a site
 * day can't roll over while a test runs. Cost fixtures start rates "today"
 * (they can't be backdated) and add time a few minutes back; in a zone near
 * midnight that time lands on the day before the rate (#608).
 */
export function noonZone(now = new Date()): string {
  const offset = 12 - now.getUTCHours();
  if (offset === 0) return "Etc/GMT";
  // Etc/GMT names flip the sign: Etc/GMT-5 is five hours ahead of UTC.
  return `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

export const WRITABLE_SITES: readonly SyncedTable[] = SYNC_REGISTRY.map(
  (t): SyncedTable =>
    t.table === "site"
      ? {
          table: t.table,
          scope: "self",
          ops: ["update"],
          writable: ["name", "time_zone", "currency"],
          needs: "membership",
        }
      : t,
);

export interface SignedIn {
  person_id: string;
  device_id: string;
  token: string;
}

export interface Device {
  /** The device id its session carries. */
  id: string;
  token: string;
  store: DeviceStore;
  engine: SyncEngine;
  transport: Transport;
  dbPath: string;
  restart(): void;
}

/** Every service the app takes, on one pool. */
/** An AI destination for close-out drafts (#165): the operator's catalog and a fake provider. */
export interface HarnessAi {
  config: AiConfig;
  fetch: typeof fetch;
  /** How long an import waits for its proposals (#1486). */
  limitMs?: number;
}

export function services(
  pool: pg.Pool,
  registry?: readonly SyncedTable[],
  pageSize?: number,
  now?: () => number,
  ai?: HarnessAi,
  purchasing?: ReturnType<typeof createPurchasingService>,
) {
  const auth = createAuthService({ pool, passwords });
  const closeOutDrafts = createCloseOutDrafts({
    pool,
    ...(ai ? { gateway: createAiGateway({ pool, ...ai }) } : {}),
  });
  const media = createMediaService({
    pool,
    drafts: closeOutDrafts,
    purchaseOrderRead: purchasing?.canReadOrder,
  });
  const notifications = createNotificationsService({ pool, now });
  const automationRules = createAutomationRulesService({ pool, now });
  const relay = fakeRelay();
  const push = createPushService({ pool, notifications, relay });
  const backlog = createBacklogService({
    pool,
    now,
    ...(ai ? { gateway: createAiGateway({ pool, ...ai }) } : {}),
  });
  const pmCompliance = createPmComplianceService({ pool, now });
  const reportBuilder = createReportBuilderService({ pool });
  const reportRuns = createReportRuns({ pool, backlog, pmCompliance, now });
  const firstWeek = createFirstWeekService({ pool });
  return {
    access: pool,
    closeOutDrafts,
    auth,
    sync: createSyncService({
      pool,
      registry,
      pageSize,
      now,
      drafting: closeOutDrafts.drafting,
      readablePurchaseCommentOrders: purchasing?.readableCommentOrders,
      purchaseOrderRead: purchasing?.canReadOrder,
    }),
    sites: createSitesService({ pool }),
    locations: createLocationsService({ pool }),
    meters: createMetersService(pool, now),
    pms: createPmsService(pool, now),
    routes: createRoutesService(pool, now),
    assets: createAssetsService({
      pool,
      ...(now && { now: () => new Date(now()) }),
    }),
    firstWeek,
    ...(ai
      ? {
          firstWeekSuggestions: createFirstWeekSuggestions({
            pool,
            firstWeek,
            gateway: createAiGateway({ pool, ...ai }),
          }),
        }
      : {}),
    imports: createImportsService({
      pool,
      now,
      ...(ai && {
        gateway: createAiGateway({ pool, ...ai }),
        limitMs: ai.limitMs,
      }),
    }),
    parts: createPartsService({ pool }),
    partMovements: createPartMovementsService(pool),
    serialSpareInspection: createSerialSpareInspectionService(pool),
    vendors: createVendorsService({
      pool,
      ...(now && { now: () => new Date(now()) }),
    }),
    openingBalances: createOpeningBalancesService({ pool }),
    partTransfers: createPartTransfersService(pool, now),
    comments: createCommentsService(pool, {
      mail: (siteId) => siteHasMail(pool, siteId),
    }),
    conflicts: createConflictsService({
      pool,
      now,
      readablePurchaseCommentOrders: purchasing?.readableCommentOrders,
    }),
    audit: createAuditService({ pool }),
    people: createPeopleService({ pool, auth }),
    agents: createAgentsService({ pool }),
    agentProposals: createAgentProposalsService({ pool, now }),
    outsideWritePreview: createOutsideWritePreview({ pool, now }),
    machineFeeds: createMachineFeeds({
      pool,
      ...(now && { now: () => new Date(now()) }),
    }),
    machineIngest: createMachineIngest({
      pool,
      ...(now && { now: () => new Date(now()) }),
    }),
    labels: createLabelsService({ pool, fonts: nodeLabelFonts }),
    flags: createFlagsService({ pool }),
    workOrders: createWorkOrdersService({
      pool,
      now,
      drafting: closeOutDrafts.drafting,
    }),
    media,
    documents: createDocumentsService({ pool }),
    requests: createRequestsService({
      pool,
      media,
      mail: (siteId) => siteHasMail(pool, siteId),
    }),
    nameplate: createNameplateService({ pool }),
    labour: createLabourService({ pool }),
    weekPms: createWeekPmsService({ pool, now }),
    weekConflicts: createWeekConflictsService({ pool }),
    readyAlternatives: createReadyAlternatives({ pool, now }),
    backlog,
    workMovement: createWorkMovementService({ pool, now }),
    backlogViews: createBacklogViewsService({ pool }),
    homePins: createHomePinsService({ pool, now }),
    homeReportPins: createHomeReportPinsService({ pool }),
    homeFilters: createHomeFiltersService({ pool }),
    homeWidgets: createHomeWidgetsService({ pool }),
    homeLayouts: createHomeLayoutsService({ pool }),
    homeDefaults: createHomeDefaultsService({ pool, now }),
    automationRules,
    ...(ai
      ? {
          ai: createAiService({ pool, ...ai }),
          aiAcceptance: createAiAcceptance(
            pool,
            createAiGateway({ pool, ...ai }),
          ),
          ruleDrafts: createRuleDrafts({
            gateway: createAiGateway({ pool, ...ai }),
            rules: automationRules,
            proofs: createRuleDraftProofs(undefined, now),
          }),
        }
      : {}),
    ask: createAskService({
      pool,
      now,
      ...(ai ? { gateway: createAiGateway({ pool, ...ai }) } : {}),
    }),
    sitePerformance: createSitePerformanceService({
      pool,
      backlog,
      pmCompliance,
      now,
    }),
    reportBuilder,
    reportFormulas: createReportFormulasService({ pool }),
    reportLibrary: createReportLibraryService({ pool }),
    reportOverviewViews: createReportOverviewViewsService({ pool }),
    reportOwnership: createReportOwnershipService({ pool }),
    reportRelationships: createReportRelationshipsService({ pool, now }),
    reportRuns,
    chartInsights: createChartInsights({
      pool,
      runs: reportRuns,
      pmCompliance,
      now,
      ...(ai ? { gateway: createAiGateway({ pool, ...ai }) } : {}),
    }),
    reportExports: createReportExports({ pool, fonts: nodeLabelFonts, now }),
    fullExports: createFullExports({ pool }),
    reportSchedules: createReportSchedules({
      pool,
      live: reportRuns.live,
      mail: null,
      now,
    }),
    reportSharing: createReportSharingService({ pool }),
    reportSnapshots: createReportSnapshotsService({ pool, now }),
    reportTrash: createReportTrash({ pool, now }),
    reportVersions: createReportVersionsService({
      pool,
      reports: reportBuilder,
    }),
    pmCompliance,
    pmComplianceViews: createPmComplianceViewsService({ pool, now }),
    pmCoverage: createPmCoverageService({ pool, now }),
    repeatBreakdowns: createRepeatBreakdownsService({ pool, now }),
    costPage: createMaintenanceCostReader({ pool, now }),
    notifications,
    deliveryLog: createDeliveryLogService({ pool }),
    notificationSettings: createNotificationSettingsService({
      pool,
      ...(now ? { now: () => new Date(now()) } : {}),
      mail: (siteId) => siteHasMail(pool, siteId),
      pushMode: push.modeForPerson,
    }),
    push,
    relay,
  };
}

/** A relay that keeps every packet it is handed; `ok` false makes it refuse. */
export interface FakeRelay extends RelayClient {
  packets: RelayPacket[];
  ok: boolean;
}

function fakeRelay(): FakeRelay {
  const relay: FakeRelay = {
    packets: [],
    ok: true,
    async send(packet) {
      relay.packets.push(packet);
      return relay.ok;
    },
  };
  return relay;
}

/**
 * A migrated database behind the real app, set up through first run. People
 * sign in through the auth service and sync with their session's token.
 */
export async function startSyncHarness(
  options: {
    registry?: readonly SyncedTable[];
    pageSize?: number;
    migrationDirectory?: string;
    /** The server's clock, for the Undo time. */
    now?: () => number;
    reviewOutsideWrites?: (siteId: string) => boolean;
    /** Close-out drafts go to this destination (#165); without it no site drafts. */
    ai?: HarnessAi;
    purchasing?: Omit<Parameters<typeof createPurchasingService>[0], "pool">;
  } = {},
) {
  const db = await freshDatabase(options.migrationDirectory);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hum-sync-server-"));
  const purchasing =
    options.purchasing &&
    createPurchasingService({
      pool: db.appPool,
      ...options.purchasing,
    });
  const { auth, sync, relay, ...rest } = services(
    db.appPool,
    options.registry,
    options.pageSize,
    options.now,
    options.ai,
    purchasing,
  );
  const agentProposals = options.reviewOutsideWrites
    ? createAgentProposalsService({
        pool: db.appPool,
        now: options.now,
        reviewOutsideWrites: options.reviewOutsideWrites,
      })
    : rest.agentProposals;
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      auth,
      sync,
      ...rest,
      agentProposals,
      ...(purchasing && {
        purchasing,
        comments: createCommentsService(db.appPool, {
          mail: (siteId) => siteHasMail(db.appPool, siteId),
          purchaseOrderRead: purchasing.canReadOrder,
        }),
        notifications: createNotificationsService({
          pool: db.appPool,
          now: options.now,
          purchaseNoticeAccess: purchasing.canReadNotice,
          purchaseOrderRead: purchasing.canReadOrder,
        }),
      }),
    },
  });
  // Today's first run writes a first-week list (#1493), which an upgrade test's
  // older schema has no table for. It gets one for first run only.
  const { rows: lists } = await db.pool.query(
    "SELECT to_regclass('first_week_list') IS NOT NULL AS there",
  );
  if (!lists[0].there)
    await db.pool.query(
      `CREATE TABLE first_week_list (organisation_id uuid, site_id uuid, person_id uuid);
       GRANT ALL ON first_week_list TO PUBLIC`,
    );
  const first = await auth.setup({
    organisation: { name: "Example Foods Ltd", units: "metric" },
    admin: { name: "Ada Admin", email: "ada@example.test", password: PASSWORD },
    site: {
      name: "Home Plant",
      code: "HOME",
      time_zone: "Europe/Berlin",
      currency: "EUR",
    },
    client: "phone",
    device_id: randomUUID(),
  });
  if (!first.ok) throw new Error(`first run failed: ${first.error}`);
  if (!lists[0].there) await db.pool.query("DROP TABLE first_week_list");
  const admin = first.view.person.id;
  const organisationId = first.view.organisation.id;
  const emails = new Map([[admin, first.view.person.email]]);
  const stores: DeviceStore[] = [];
  let siteCodes = 0;

  const harness = {
    ...db,
    app,
    auth,
    sync,
    purchasing,
    closeOutDrafts: rest.closeOutDrafts,
    fullExports: rest.fullExports,
    agentProposals,
    push: rest.push,
    /** What the self-hosted push handed the relay (#414). */
    relay,
    /** The organisation's first Admin, who set it up. */
    admin,

    /** Adds a person with a login, and a company role when given; returns their person id. */
    async person(name: string, companyRole?: Role): Promise<string> {
      const email = `${name.toLowerCase().replace(/\W+/g, ".")}@example.test`;
      const passwordHash = await passwords.hashPassword(PASSWORD);
      return withActor(db.pool, admin, async (tx) => {
        const person = await createRecord(tx, "person", {
          organisation_id: organisationId,
          name,
          ...(companyRole ? { company_role: companyRole } : {}),
        });
        await createRecord(tx, "login", {
          organisation_id: organisationId,
          person_id: person.id,
          email,
          password_hash: passwordHash,
        });
        emails.set(person.id, email);
        return person.id;
      });
    },

    async signIn(person: string, deviceId = randomUUID()): Promise<SignedIn> {
      const result = await auth.signIn({
        email: emails.get(person) ?? "",
        password: PASSWORD,
        client: "phone",
        device_id: deviceId,
      });
      if (!result.ok) throw new Error(`sign-in failed: ${result.error}`);
      return { person_id: person, device_id: deviceId, token: result.token };
    },

    bearer: (token: string) => ({ authorization: `Bearer ${token}` }),

    async createSite(
      name: string,
      members: string[],
      memberRoles: readonly Role[] = ["Viewer"],
      timeZone = "Europe/Berlin",
      currency = "EUR",
    ): Promise<Site> {
      return withActor(db.pool, admin, async (tx) => {
        const site = await createRecord<Site>(tx, "site", {
          organisation_id: organisationId,
          name,
          code: `S${++siteCodes}`,
          time_zone: timeZone,
          currency,
        });
        for (const person of members)
          await createRecord(tx, "site_member", {
            site_id: site.id,
            person_id: person,
            roles: memberRoles,
          });
        return site;
      });
    },

    httpTransport(token: string): Transport & MediaTransport {
      return httpTransport({
        baseUrl: "http://hum.test",
        token: () => token,
        fetch: async (url, init) => app.request(url, init),
      });
    },

    /**
     * Signs `person` in on a new device with its own store. With `readPart`
     * its engine also uploads media files, through `wrap`'s transport.
     */
    async device(
      person: string,
      name: string,
      wrap: (t: Transport & MediaTransport) => Transport = (t) => t,
      readPart?: ReadPart,
      isOffline?: () => boolean,
    ): Promise<Device> {
      const session = await harness.signIn(person);
      const dbPath = path.join(tmp, `${name}.sqlite`);
      const transport = wrap(harness.httpTransport(session.token));
      const media = readPart && {
        transport: transport as Transport & MediaTransport,
        readPart,
      };
      const open = () => {
        const store = DeviceStore.open(nodeSqliteDriver(dbPath), isOffline);
        stores.push(store);
        return { store, engine: new SyncEngine(store, transport, 50, media) };
      };
      const device: Device = {
        id: session.device_id,
        token: session.token,
        ...open(),
        transport,
        dbPath,
        restart() {
          device.store.close();
          Object.assign(device, open());
        },
      };
      return device;
    },

    async close() {
      for (const store of stores) store.close();
      fs.rmSync(tmp, { recursive: true, force: true });
      await db.close();
    },
  };
  return harness;
}

/** A caller's headers for a JSON call; one made with an agent's key also carries a new request ID (#1456). */
export function callHeaders(who: Record<string, string>) {
  return {
    "content-type": "application/json",
    ...(who.authorization?.includes(AGENT_KEY_PREFIX)
      ? { "x-hum-request-id": randomUUID() }
      : {}),
    ...who,
  };
}

export type SyncHarness = Awaited<ReturnType<typeof startSyncHarness>>;

/**
 * What a phone holds of the conflicts at its sites. Every phone holds every
 * conflict's Needs review marker; only its author and anyone who settles
 * anyone's conflict there hold the values (Foundation rule 14).
 */
export function conflictsHeld(store: DeviceStore): {
  markers: string;
  detailed: string[];
  late: string[];
} {
  const rows = store.records("sync_conflict");
  const held = (route: string) =>
    rows
      .filter(
        (r) =>
          r.data.detail === true &&
          (r.data.route === "review_queue") === (route === "review_queue"),
      )
      .map((r) => r.id)
      .sort();
  return {
    markers: JSON.stringify(
      rows.map((r) => [r.id, r.data.record_id, r.data.field, r.data.status]),
    ),
    detailed: held("conflict_inbox"),
    late: held("review_queue"),
  };
}

/** The ids of the conflicts `person` made, and so may see the values of. */
export async function conflictsBy(
  pool: pg.Pool,
  person: string,
): Promise<string[]> {
  const res = await pool.query<{ id: string }>(
    "SELECT id FROM sync_conflict WHERE client_person_id = $1 AND route = 'conflict_inbox' ORDER BY id",
    [person],
  );
  return res.rows.map((r) => r.id).sort();
}

export async function count(
  pool: pg.Pool,
  sql: string,
  params: unknown[] = [],
): Promise<number> {
  const res = await pool.query<{ n: string }>(sql, params);
  return Number(res.rows[0]?.n ?? 0);
}

/**
 * Gives a work order a day and shift so it may move to Scheduled (WO rule 7):
 * today on the site's "Every day" shift, made once per site.
 */
export async function readyToSchedule(
  pool: pg.Pool,
  actor: string,
  workOrderId: string,
): Promise<void> {
  await withActor(pool, actor, async (tx) => {
    const found = await tx.client.query<{ site_id: string }>(
      "SELECT site_id FROM work_order WHERE id = $1",
      [workOrderId],
    );
    const site = found.rows[0]?.site_id;
    const existing = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_shift WHERE site_id = $1 AND name = 'Every day'",
      [site],
    );
    const shift =
      existing.rows[0]?.id ??
      (
        await createRecord(tx, "site_shift", {
          site_id: site,
          name: "Every day",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5, 6, 7],
          effective_on: "2000-01-01",
        })
      ).id;
    await updateRecord(tx, "work_order", workOrderId, {
      scheduled_day: new Date().toISOString().slice(0, 10),
      scheduled_shift_id: shift,
    });
  });
}

/**
 * A site whose work types require no close-out (#162), for tests about
 * something else that move work to Complete or Closed. The close-out's own
 * tests use the real rules.
 */
export async function noCloseOutRequired(
  pool: pg.Pool,
  siteId: string,
): Promise<void> {
  await withActor(pool, "system:migration", (tx) =>
    createRecord(tx, "site_closeout_setting", {
      site_id: siteId,
      rules: JSON.stringify(
        Object.fromEntries(
          workTypes.map((t) => [
            t,
            { required: [], close_automatically: false },
          ]),
        ),
      ),
      lists: JSON.stringify(DEFAULT_PICK_LISTS),
    }),
  );
}

/** Sets one work type's close-out rule on a site that already has its setting row. */
export async function closeOutRuleAt(
  pool: pg.Pool,
  siteId: string,
  workType: WorkType,
  rule: CloseOutRule,
): Promise<void> {
  await withActor(pool, "system:migration", async (tx) => {
    const found = await tx.client.query<{ id: string; rules: object }>(
      "SELECT id, rules FROM site_closeout_setting WHERE site_id = $1",
      [siteId],
    );
    const row = found.rows[0];
    if (!row) throw new Error("no close-out setting at this site");
    await updateRecord(tx, "site_closeout_setting", row.id, {
      rules: JSON.stringify({ ...row.rules, [workType]: rule }),
    });
  });
}
