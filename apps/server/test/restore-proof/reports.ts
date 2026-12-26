import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createRecord,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "@hum/db";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import {
  backlogViewSettings,
  type Formula,
  filterReportChart,
  groupReportChart,
  type HomeDefaultWidget,
  isReportBacklogChart,
  newReportChart,
  openingBacklogView,
  openingPmComplianceView,
  openingReportOverviewSettings,
  plainHomeDesign,
  REPORT_OVERVIEW_LAYOUT,
  type ReportBacklogChart,
  type ReportDefinition,
  type ReportRunSource,
  type Role,
  reportTemplateOf,
  roles,
  siteToday,
} from "@hum/session";
import { createAuditService } from "../../src/audit.ts";
import { createReportExports } from "../../src/report-exports.ts";
import { createReportHandovers } from "../../src/report-handover.ts";
import { createReportRuns } from "../../src/report-runs.ts";
import { createReportSchedules } from "../../src/report-schedules.ts";
import { createTimeSheetExports } from "../../src/time-sheet-exports.ts";
import { type SyncHarness, services } from "../sync-harness.ts";
import { HUM_MAIL } from "./mail-key.ts";

const DAY = 86_400_000;
/** A worker that never takes the job, so its record stays unfinished. */
const neverRuns = () => {};

function ok<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

type Plant = Awaited<ReturnType<typeof buildPlant>>;

/** The site, its people and the work its reports read. */
async function buildPlant(h: SyncHarness) {
  const owner = await h.person("RP Owen Manager");
  const { id: site } = await h.createSite("RP Bottling", [owner], ["Manager"]);
  const add = (table: string, fields: Record<string, unknown>) =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, table, { site_id: site, ...fields }),
    );
  const join = async (person: string, role: Role) => ({
    person,
    membership: (await add("site_member", { person_id: person, roles: [role] }))
      .id,
  });
  const admin = (await join(await h.person("RP Ada Admin"), "Admin")).person;
  const reader = (
    await join(await h.person("RP Rhea Supervisor"), "Supervisor")
  ).person;
  const technician = (
    await join(await h.person("RP Tom Technician"), "Technician")
  ).person;
  const blocked = (await join(await h.person("RP Ben Viewer"), "Viewer"))
    .person;
  const leaver = await join(await h.person("RP Fay Planner"), "Planner");
  const uninvited = await withActor(h.pool, h.admin, async (tx) => {
    const { organisation_id } = await updateRecord<Site>(tx, "site", site, {
      code: "RP-BOTTLE",
    });
    return (
      await createRecord(tx, "person", {
        organisation_id,
        name: "RP Nia Viewer",
      })
    ).id;
  });
  await join(uninvited, "Viewer");

  const crew = (
    await add("site_crew", {
      name: "RP Days",
      member_ids: JSON.stringify([technician]),
    })
  ).id;
  const line = (await add("location", { name: "RP Line 3" })).id;
  const machine = async (name: string) =>
    (await add("asset", { location_id: line, name })).id;
  const filler = await machine("RP Filler");
  const capper = await machine("RP Capper");
  const order = async (asset_id: string, title: string, hours: number) =>
    (
      await add("work_order", {
        id: randomUUID(),
        asset_id,
        title,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        estimated_hours: hours,
        lead_id: technician,
        target_from: new Date(Date.now() - DAY),
        finish_by: new Date(Date.now() + 7 * DAY),
      })
    ).id;
  const sealJob = await order(filler, "Replace filler seal", 2);
  await order(filler, "Free sticking valve", 1.5);
  await order(filler, "Tighten drip tray", 0.5);
  await order(capper, "Realign capper chuck", 3);

  const all = services(h.appPool);
  ok(
    await all.pms.save(admin, site, null, {
      asset_id: filler,
      title: "Inspect filler seals",
      interval_days: 10,
      start_on: siteToday(new Date(), "Europe/Berlin"),
      lead_days: 4,
    }),
  );
  ok(
    await all.workOrders.logTime(technician, sealJob, {
      kind: "manual",
      started_at: new Date(Date.now() - 45 * 60_000).toISOString(),
      ended_at: new Date(Date.now() - 15 * 60_000).toISOString(),
    }),
  );
  return {
    h,
    all,
    site,
    owner,
    admin,
    reader,
    technician,
    blocked,
    uninvited,
    leaver,
    crew,
    line,
    filler,
  };
}

function backlogBy(group: "asset" | null, title: string): ReportBacklogChart {
  const chart = groupReportChart(
    newReportChart(randomUUID(), "backlog_count"),
    group,
  );
  assert.ok(isReportBacklogChart(chart));
  return { ...chart, title };
}

/** Runs a report to its end and answers with the run's id. */
async function readyRun(
  { all, site }: Plant,
  person: string,
  source: ReportRunSource,
) {
  const id = randomUUID();
  ok(await all.reportRuns.start(person, site, id, source));
  await all.reportRuns.idle();
  assert.equal(ok(await all.reportRuns.read(person, site, id)).state, "ready");
  return id;
}

/** Publishes a report through a draft, edits it as an editor, and shares it. */
async function publishReport(plant: Plant) {
  const { all, site, owner, reader, technician, blocked, crew, filler } = plant;
  const { reportBuilder, reportSharing } = all;
  const formula: Formula = {
    expression: {
      kind: "sum",
      of: { kind: "field", field: "labour_hours" },
      where: null,
    },
    classes: {
      bands: [{ name: "Light", to: { value: "5", inclusive: false } }],
      above: "Heavy",
    },
    formats: [],
  };
  const plannedHours = {
    name: "RP planned repair hours",
    description: "Adds up the hours planned for open jobs.",
    formula,
  };
  ok(
    await all.reportFormulas.save(owner, site, randomUUID(), {
      ...plannedHours,
      revision: 0,
    }),
  );
  const jobs = backlogBy("asset", "Open jobs by machine");
  const definition: ReportDefinition = {
    charts: [
      jobs,
      {
        ...backlogBy("asset", "Planned hours by machine"),
        calculation: { ...plannedHours, comparison: { kind: "none" } },
      },
      newReportChart(randomUUID(), "pm_compliance"),
      newReportChart(randomUUID(), "cost_total"),
    ],
  };
  const report = randomUUID();
  const name = "RP Weekly maintenance";
  const draft = async (
    person: string,
    base: number,
    charts: ReportDefinition["charts"],
  ) => {
    const id = randomUUID();
    ok(
      await reportBuilder.saveDraft(person, site, id, {
        report_id: report,
        base,
        revision: 0,
        name,
        definition: { charts },
      }),
    );
    return id;
  };
  const first = await draft(owner, 0, definition.charts.slice(0, 1));
  ok(await reportBuilder.publish(owner, site, first, 1));

  const audience = (
    who: Parameters<typeof reportSharing.setAudience>[3]["audience"],
    access: "viewer" | "editor",
  ) =>
    reportSharing.setAudience(owner, site, report, { audience: who, access });
  ok(await audience({ kind: "crew", crew_id: crew }, "editor"));
  for (const role of roles.filter((role) => role !== "Requester"))
    ok(await audience({ kind: "role", role }, "viewer"));
  // A Requester can't open reports, so none is shared with that role.
  assert.deepEqual(
    await audience({ kind: "role", role: "Requester" }, "viewer"),
    { error: "audience_not_here" },
  );
  ok(await audience({ kind: "site" }, "viewer"));
  ok(await reportBuilder.grant(owner, site, report, reader, "viewer"));
  ok(await reportBuilder.grant(owner, site, report, blocked, "editor"));
  ok(await reportBuilder.revoke(owner, site, report, blocked));

  const edited = await draft(technician, 1, definition.charts);
  ok(await reportBuilder.publish(technician, site, edited, 1));
  const discarded = await draft(owner, 2, [jobs]);
  ok(await reportBuilder.discardDraft(owner, site, discarded, 1));
  const open = await draft(owner, 2, [jobs]);

  const { id, measure, filters, dates, sort, columns } = jobs;
  const view = randomUUID();
  ok(
    await reportBuilder.saveView(reader, site, report, view, {
      name: "RP Filler only",
      revision: 0,
      definition: {
        charts: [
          {
            id,
            measure,
            filters: { ...filters, asset: filler },
            dates,
            sort,
            columns,
          },
        ],
      },
    }),
  );
  ok(
    await reportBuilder.saveTemplate(owner, site, randomUUID(), {
      name: "RP Machine backlog",
      revision: 0,
      definition: reportTemplateOf(
        { charts: [filterReportChart(jobs, { asset: filler })] },
        randomUUID,
      ),
    }),
  );
  return { report, view, open, jobs: id, definition };
}
type Published = Awaited<ReturnType<typeof publishReport>>;

async function fileReport(plant: Plant, { report }: Published) {
  const { all, site, owner, reader, technician } = plant;
  const { reportLibrary } = all;
  const folder = randomUUID();
  const unused = randomUUID();
  ok(
    await reportLibrary.saveFolder(owner, site, folder, {
      name: "RP Shift meetings",
      revision: 0,
    }),
  );
  ok(
    await reportLibrary.saveFolder(owner, site, unused, {
      name: "RP Old meetings",
      revision: 0,
    }),
  );
  ok(await reportLibrary.removeFolder(owner, site, unused));
  ok(await reportLibrary.share(owner, site, folder, reader));
  ok(await reportLibrary.share(owner, site, folder, technician));
  ok(await reportLibrary.unshare(owner, site, folder, technician));
  ok(
    await reportLibrary.change(owner, site, report, {
      folder_id: folder,
      favorite: true,
      tags: ["weekly", "line 3"],
      opened: true,
    }),
  );
  ok(await reportLibrary.change(reader, site, report, { favorite: true }));
}

/** Finished runs and what people keep from them, then one still going. */
async function runReport(plant: Plant, published: Published) {
  const { all, site, owner, reader, technician } = plant;
  const { report, view, open, definition } = published;
  const run = await readyRun(plant, owner, {
    kind: "report",
    report_id: report,
    view_id: null,
  });
  await readyRun(plant, owner, { kind: "draft", draft_id: open });
  await readyRun(plant, reader, {
    kind: "report",
    report_id: report,
    view_id: view,
  });
  await readyRun(plant, reader, {
    kind: "filtered",
    report_id: report,
    filters: {
      view: { charts: [] },
      dates: {
        period: { kind: "rolling", days: 7 },
        comparison: { kind: "none" },
      },
    },
  });
  ok(
    await all.chartInsights.dismissRun(owner, site, run, published.jobs, null),
  );

  const snapshot = randomUUID();
  ok(
    await all.reportSnapshots.capture(owner, site, snapshot, {
      name: "RP End of week 1",
      run_id: run,
    }),
  );
  ok(await all.reportSnapshots.addReader(owner, site, snapshot, reader));
  ok(await all.reportSnapshots.addReader(owner, site, snapshot, technician));
  ok(await all.reportSnapshots.removeReader(owner, site, snapshot, technician));

  const handover = await writeHandover(plant, report, run);
  const charts = definition.charts.map(({ id }) => id);
  const { reportExports } = all;
  const pdf = randomUUID();
  ok(
    await reportExports.start(owner, site, run, {
      id: pdf,
      format: "pdf",
      handoff: "preview",
      handover,
    }),
  );
  await reportExports.idle();
  ok(await reportExports.file(owner, site, run, pdf));
  for (const format of ["summary_csv", "detail_csv"] as const) {
    ok(
      await reportExports.start(owner, site, run, {
        id: randomUUID(),
        format,
        handoff: "download",
        charts,
      }),
    );
    await reportExports.idle();
  }
  await runInBackground(plant, published);
  const waiting = waitingExports(plant);
  const cancelled = randomUUID();
  for (const id of [cancelled, randomUUID()]) {
    ok(
      await waiting.start(owner, site, run, {
        id,
        format: "summary_csv",
        handoff: "download",
        charts,
      }),
    );
    if (id === cancelled) ok(await waiting.cancel(owner, site, run, id));
  }

  const source = { kind: "report", report_id: report, view_id: null } as const;
  const stopped = randomUUID();
  const going = waitingRuns(plant);
  ok(await going.start(owner, site, stopped, source));
  ok(await going.cancel(owner, site, stopped));
  ok(await going.start(owner, site, randomUUID(), source));
}

/**
 * Reports and files long enough that Hum tells the person when each is done:
 * one of each finishes and one of each fails. The reader sees no labour cost,
 * the owner sees it, and an Admin sees whose rate is missing too.
 */
async function runInBackground(
  plant: Plant,
  { report, definition }: Published,
) {
  const { h, all, site, owner, admin, reader } = plant;
  const pool = h.appPool;
  const source = { kind: "report", report_id: report, view_id: null } as const;
  const { backlog, pmCompliance } = all;
  const runs = (step?: () => Promise<void>) =>
    createReportRuns({
      pool,
      backlog,
      pmCompliance,
      backgroundAbove: 0,
      ...(step && { step }),
    });
  const long = runs();
  ok(await long.start(owner, site, randomUUID(), source));
  await long.idle();
  const file = {
    format: "summary_csv",
    handoff: "download",
    charts: definition.charts.map(({ id }) => id),
  } as const;
  const background = createReportExports({
    pool,
    fonts: nodeLabelFonts,
    backgroundAbove: 0,
  });
  for (const person of [admin, reader]) {
    const run = await readyRun(plant, person, source);
    ok(
      await background.start(person, site, run, {
        id: randomUUID(),
        ...file,
      }),
    );
    await background.idle();
  }

  // A chart that can't be read fails the run.
  const broken = runs(async () => {
    throw new Error("RP invented fault while reading a chart");
  });
  ok(await broken.start(owner, site, randomUUID(), source));
  await broken.idle();

  // The reader may see labour cost by the time Hum writes this file, so it is
  // no longer the file they asked for.
  const latest = await readyRun(plant, reader, source);
  let write = () => {};
  const slow = createReportExports({
    pool,
    fonts: nodeLabelFonts,
    backgroundAbove: 0,
    schedule: (job) => {
      write = job;
    },
  });
  ok(await slow.start(reader, site, latest, { id: randomUUID(), ...file }));
  const showCost = async (labour_cost_open: boolean) => {
    const { setting } = ok(await all.labour.site(admin, site));
    ok(
      await all.labour.saveSetting(admin, site, {
        version: setting.version,
        labour_cost_open,
        categories: setting.categories.map(({ key, name, multiplier }) => ({
          key,
          name,
          multiplier,
          retired: false,
        })),
      }),
    );
  };
  await showCost(true);
  write();
  await slow.idle();
  await showCost(false);
}

const waitingRuns = ({ h, all }: Plant) =>
  createReportRuns({
    pool: h.appPool,
    backlog: all.backlog,
    pmCompliance: all.pmCompliance,
    schedule: neverRuns,
  });

const waitingExports = ({ h }: Plant) =>
  createReportExports({
    pool: h.appPool,
    fonts: nodeLabelFonts,
    schedule: neverRuns,
  });

/** A handover with one line in each state, and one thrown away. */
async function writeHandover(plant: Plant, report: string, run: string) {
  const { h, all, site, owner } = plant;
  const handovers = createReportHandovers({
    pool: h.appPool,
    runs: all.reportRuns,
    gateway: {
      ready: async () => true,
      send: async () => ({
        sent: true,
        status: 200,
        body: { figures: ["f1", "f2", "f3", "f4"] },
      }),
    },
  });
  const write = async (commentary: string) => {
    const id = randomUUID();
    ok(
      await handovers.save(owner, site, id, {
        report_id: report,
        run: null,
        revision: 0,
        commentary,
        decisions: [],
      }),
    );
    const { handover } = ok(await handovers.draft(owner, site, id, run));
    assert.ok(handover);
    return handover;
  };
  ok(await handovers.discard(owner, site, (await write("Wrong shift")).id));
  const kept = await write("Filler seal is on order.");
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM report_handover_line WHERE handover_id = $1 ORDER BY place",
    [kept.id],
  );
  const [confirmed, edited, rejected] = rows.map(({ id }) => id);
  assert.ok(confirmed && edited && rejected && rows.length === 4);
  ok(
    await handovers.save(owner, site, kept.id, {
      report_id: report,
      run,
      revision: kept.revision,
      commentary: "Filler seal is on order. Capper runs slow.",
      decisions: [
        { line: confirmed, decision: "confirmed", note: null },
        { line: edited, decision: "edited", note: "One waits for a part." },
        { line: rejected, decision: "rejected", note: null },
      ],
    }),
  );
  return kept.id;
}

/**
 * Schedules that ran without and with mail set up, are due, running on, paused
 * and removed. Mail is only queued: nothing here sends it.
 */
async function scheduleReport(plant: Plant, { report }: Published) {
  const { h, all, site, owner, reader, blocked, uninvited } = plant;
  // More than a day apart, so a run falls due between them when clocks change.
  const [saved, withoutMail, withMail] = [-3.25, -2.15, -1.05];
  const at = (days: number) =>
    createReportSchedules({
      pool: h.appPool,
      live: all.reportRuns.live,
      mail: HUM_MAIL,
      now: () => Date.now() + days * DAY,
    });
  const daily = {
    revision: 0,
    cadence: { kind: "daily" },
    time: "06:30",
    recipient_ids: [reader, blocked, uninvited],
    ai_summary: false,
  } as const;
  const settings = { ...daily, recipient_ids: [...daily.recipient_ids] };
  ok(await at(saved).save(owner, site, report, randomUUID(), settings));
  ok(await all.reportSharing.block(owner, site, report, blocked));
  ok(await all.reportSharing.block(owner, site, report, uninvited));
  ok(await all.reportSharing.unblock(owner, site, report, uninvited));
  await at(withoutMail).sweep();
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_mail_setting", {
      site_id: site,
      host: "mail.example.test",
      port: 587,
      security: "starttls",
      from_name: "RP Bottling",
      from_address: "hum@example.test",
    }),
  );
  await at(withMail).sweep();

  const monthly = {
    ...settings,
    cadence: { kind: "monthly" as const, day: 1 },
    recipient_ids: [reader],
  };
  ok(await at(0).save(owner, site, report, randomUUID(), monthly));
  const paused = randomUUID();
  ok(
    await at(0).save(owner, site, report, paused, {
      ...monthly,
      cadence: { kind: "weekly", weekday: 1 },
    }),
  );
  ok(await at(0).pause(owner, site, report, paused));
}

/** Trashing a report ends its runs, files and schedules; one leaver's report gets a new owner. */
async function retireReports(plant: Plant) {
  const { h, all, site, owner, admin, reader, leaver } = plant;
  const make = async (person: string, name: string) => {
    const id = randomUUID();
    const chart = backlogBy(null, "Open jobs");
    ok(
      await all.reportBuilder.save(person, site, id, {
        name,
        revision: 0,
        definition: { charts: [chart] },
      }),
    );
    return { id, chart: chart.id };
  };
  const schedule = async (person: string, report: string) => {
    const id = randomUUID();
    ok(
      await all.reportSchedules.save(person, site, report, id, {
        revision: 0,
        cadence: { kind: "weekly", weekday: 5 },
        time: "14:00",
        recipient_ids: [person],
        ai_summary: true,
      }),
    );
    return id;
  };

  const old = await make(owner, "RP Old line review");
  ok(await all.reportBuilder.grant(owner, site, old.id, reader, "viewer"));
  const source = {
    kind: "report",
    report_id: old.id,
    view_id: null,
  } as const;
  const run = await readyRun(plant, owner, source);
  const file = {
    format: "summary_csv",
    handoff: "download",
    charts: [old.chart],
  } as const;
  ok(
    await all.reportExports.start(owner, site, run, {
      id: randomUUID(),
      ...file,
    }),
  );
  await all.reportExports.idle();
  const waiting = waitingExports(plant);
  ok(await waiting.start(owner, site, run, { id: randomUUID(), ...file }));
  ok(await waitingRuns(plant).start(reader, site, randomUUID(), source));
  await schedule(owner, old.id);
  const removed = await schedule(owner, old.id);
  const { revision, dependents } = ok(
    await all.reportTrash.preview(owner, site, old.id),
  );
  ok(
    await all.reportTrash.trash(owner, site, old.id, {
      revision,
      choices: dependents.map(({ id }) => ({
        kind: "schedule",
        id,
        action: id === removed ? "remove" : "leave",
      })),
    }),
  );

  const kept = await make(owner, "RP Trashed by mistake");
  const { revision: latest } = ok(
    await all.reportTrash.preview(owner, site, kept.id),
  );
  ok(
    await all.reportTrash.trash(owner, site, kept.id, {
      revision: latest,
      choices: [],
    }),
  );
  ok(await all.reportTrash.restore(owner, site, kept.id));

  const left = await make(leaver.person, "RP Boiler checks");
  ok(
    await all.reportBuilder.grant(
      leaver.person,
      site,
      left.id,
      owner,
      "viewer",
    ),
  );
  await schedule(leaver.person, left.id);
  await withActor(h.pool, h.admin, (tx) =>
    removeRecord(tx, "site_member", leaver.membership),
  );
  ok(await all.reportOwnership.transfer(admin, site, left.id, owner));
}

/** The owner's arranged Home; the reader starts from a published one. */
async function arrangeHome(plant: Plant, { report, jobs }: Published) {
  const { all, site, owner, admin, reader, crew, line, filler } = plant;
  const backlog = backlogViewSettings(openingBacklogView);
  const views = { backlog: randomUUID(), compliance: randomUUID() };
  ok(
    await all.backlogViews.save(owner, site, views.backlog, {
      name: "RP Filler jobs",
      revision: 0,
      settings: {
        ...backlog,
        filters: { ...backlog.filters, asset: filler },
      },
    }),
  );
  const oldView = randomUUID();
  ok(
    await all.backlogViews.save(owner, site, oldView, {
      name: "RP Old jobs",
      revision: 0,
      settings: backlog,
    }),
  );
  ok(await all.backlogViews.remove(owner, site, oldView));
  ok(
    await all.pmComplianceViews.save(owner, site, views.compliance, {
      name: "RP Filler PMs",
      revision: 0,
      settings: {
        ...openingPmComplianceView,
        filters: { ...openingPmComplianceView.filters, asset: filler },
      },
    }),
  );
  ok(
    await all.reportOverviewViews.save(owner, site, randomUUID(), {
      name: REPORT_OVERVIEW_LAYOUT,
      revision: 0,
      settings: { ...openingReportOverviewSettings, title: "RP this week" },
    }),
  );

  const pin = async (
    kind: "backlog" | "pm_compliance",
    view_id: string,
    link: "linked" | "copy",
  ) => {
    const id = randomUUID();
    ok(await all.homePins.add(owner, site, id, { kind, view_id, link }));
    return id;
  };
  const live = await pin("backlog", views.backlog, "linked");
  ok(
    await all.homePins.setFilters(owner, site, live, {
      priority: { from: "home" },
      location: { from: "own", value: line },
    }),
  );
  const copy = await pin("backlog", views.backlog, "copy");
  const compliance = await pin("pm_compliance", views.compliance, "linked");
  const unpinned = await pin("backlog", views.backlog, "linked");
  ok(await all.homePins.remove(owner, site, unpinned));
  const reported = randomUUID();
  ok(
    await all.homeReportPins.add(owner, site, reported, {
      report_id: report,
      chart_id: jobs,
    }),
  );
  ok(
    await all.homeReportPins.setFilters(owner, site, reported, {
      asset: { from: "own", value: filler },
    }),
  );
  const widget = randomUUID();
  ok(
    await all.homeWidgets.save(owner, site, widget, {
      revision: 0,
      home: ["priority"],
      chart: { ...newReportChart(widget, "backlog_count"), title: "Open jobs" },
    }),
  );
  ok(
    await all.homeFilters.change(owner, site, { priority: "3", asset: filler }),
  );
  await readyRun(plant, owner, { kind: "home", widgets: [widget, reported] });

  const pins = [live, copy, compliance, reported, widget];
  const placements = pins.map((pin_id) => ({
    pin_id,
    size: "medium" as const,
  }));
  const tab = { id: randomUUID(), name: "Today" };
  const section = {
    id: randomUUID(),
    tab_id: tab.id,
    heading: "Line 3",
    fold: "open" as const,
  };
  const design = {
    ...plainHomeDesign,
    spacing: "compact" as const,
    tabs: [tab],
    sections: [section],
    widgets: [
      {
        pin_id: live,
        title: "Filler work",
        color: "teal" as const,
        section_id: section.id,
      },
    ],
  };
  const { homeLayouts } = all;
  ok(
    await homeLayouts.save(owner, site, "web", {
      revision: 0,
      placements,
      design,
    }),
  );
  ok(
    await homeLayouts.save(owner, site, "phone", {
      revision: 0,
      placements: placements.slice(0, 2),
    }),
  );
  const named = async (name: string) => {
    const id = randomUUID();
    ok(await homeLayouts.saveName(owner, site, id, { revision: 0, name }));
    return id;
  };
  const morning = await named("RP Morning meeting");
  const walk = await named("RP Line walk");
  const unused = await named("RP Unused");
  ok(await homeLayouts.removeName(owner, site, unused));
  ok(
    await homeLayouts.save(
      owner,
      site,
      "web",
      { revision: 0, placements },
      morning,
    ),
  );
  ok(
    await homeLayouts.saveDraft(
      owner,
      site,
      "web",
      { revision: 1, placements: placements.toReversed(), design },
      morning,
    ),
  );
  ok(await homeLayouts.start(owner, site, morning));
  ok(await homeLayouts.startPhone(owner, site, { layout_id: walk }));

  const widgets: HomeDefaultWidget[] = [
    {
      kind: "pm_compliance",
      name: "PM compliance",
      size: "large",
      settings: openingPmComplianceView,
    },
    { kind: "backlog", name: "Backlog", size: "small", settings: backlog },
  ];
  const publish = async (
    name: string,
    audience: Parameters<typeof all.homeDefaults.publish>[3]["audience"],
  ) =>
    ok(
      await all.homeDefaults.publish(admin, site, randomUUID(), {
        revision: 0,
        name,
        summary: "PM compliance beside the Backlog",
        audience,
        widgets,
      }),
    );
  const everyone = await publish("RP Plant start", { level: "site" });
  await publish("RP Days start", { level: "team", crew_id: crew });
  await publish("RP Planner start", { level: "role", role: "Planner" });
  const withdrawn = await publish("RP Trial start", { level: "site" });
  ok(await all.homeDefaults.withdraw(admin, site, withdrawn.id, 1));
  ok(
    await all.homeDefaults.choose(reader, site, {
      kind: "default",
      id: everyone.id,
      revision: everyone.revision,
    }),
  );
}

async function settleInsights({ all, site, owner, reader }: Plant) {
  ok(
    await all.backlog.dismiss(owner, site, {
      as_of: new Date().toISOString(),
    }),
  );
  ok(await all.backlog.setInsights(reader, site, { hidden: true }));
  ok(await all.backlog.setInsights(owner, site, { hidden: true }));
  ok(await all.backlog.setInsights(owner, site, { hidden: false }));
}

/** One time sheet export in each state, and a press refused while one runs. */
async function exportTimeSheets(plant: Plant) {
  const { h, site, owner, admin, technician } = plant;
  const day = (days: number) =>
    siteToday(new Date(Date.now() + days * DAY), "Europe/Berlin");
  const press = async (
    exports: ReturnType<typeof createTimeSheetExports>,
    person: string,
    over: { from?: string; to?: string; people?: string[] } = {},
  ) =>
    ok(
      await exports.press(person, site, {
        pressId: randomUUID(),
        from: day(-1),
        to: day(0),
        people: "everyone",
        ...over,
      }),
    ).decision;
  const pool = h.appPool;
  const exports = createTimeSheetExports({ pool });
  const shortLived = createTimeSheetExports({ pool, lifeMs: 0 });
  const waiting = createTimeSheetExports({ pool, schedule: neverRuns });

  await press(shortLived, owner);
  await shortLived.idle();
  await press(waiting, owner);
  // Every unfinished export is stale to this one. It ends the owner's above;
  // a sweep would end other sites' too.
  const impatient = createTimeSheetExports({ pool, staleAfterMs: -1000 });
  ok(await impatient.latest(owner, site));
  await press(exports, owner, { from: day(-40), to: day(-39) });
  await exports.idle();
  await press(exports, owner, { people: [technician] });
  await exports.idle();
  await press(waiting, owner);
  assert.equal(await press(exports, owner), "refused");

  let rendering = () => {};
  const reached = new Promise<void>((resolve) => {
    rendering = resolve;
  });
  await press(
    createTimeSheetExports({
      pool,
      preparingAbove: 0,
      async step(at) {
        if (at !== "render") return;
        rendering();
        await new Promise(() => {});
      },
    }),
    admin,
  );
  await reached;
}

/** One audit export in each state; the expired one has lost its file. */
async function exportAuditTrail({ h, site, owner, admin }: Plant) {
  const pool = h.appPool;
  const exports = createAuditService({ pool, backgroundAbove: 0 });
  const stateOf = async (service: typeof exports, person: string) => {
    const latest = await service.latestExport(person, site);
    return latest && ok(latest).state;
  };
  const finished = async () => {
    const started = ok(await exports.startExport(owner, site, {}));
    assert.ok("job" in started);
    await exports.idle();
    return started.job.id;
  };
  const expired = await finished();
  // A file lasts 7 days, so this one was finished 8 days ago.
  await withActor(pool, owner, (tx) =>
    updateRecord(tx, "audit_export", expired, {
      finished_at: new Date(Date.now() - 8 * DAY),
      expires_at: new Date(Date.now() - DAY),
    }),
  );
  assert.equal(await stateOf(exports, owner), "expired");
  await finished();

  const start = () =>
    withActor(pool, admin, (tx) =>
      createRecord(tx, "audit_export", {
        site_id: site,
        person_id: admin,
        filter: "{}",
        with_emails: true,
        entry_count: 1,
      }),
    );
  await start();
  const impatient = createAuditService({ pool, staleAfterMs: -1000 });
  assert.equal(await stateOf(impatient, admin), "failed");
  await start();
}

/** Services log a failure in the background, so check each state was reached. */
async function assertEveryState({ h, site }: Plant) {
  const expected = {
    "report_run.state": "cancelled,expired,failed,ready,running",
    "report_export.state": "cancelled,expired,failed,preparing,ready",
    "report_export.labour_view": "cost,missing_rates,none",
    "report_handover_line.decision": "confirmed,drafted,edited,rejected",
    "report_schedule.paused": "none,owner_lost,person,report_deleted",
    "report_delivery.skipped": "no_access,no_email,no_mail,none",
    "time_sheet_export.state":
      "counting,empty,expired,failed,none,preparing,ready",
    "audit_export.state": "failed,preparing,ready",
  };
  for (const [field, states] of Object.entries(expected)) {
    const [table, column] = field.split(".");
    const { rows } = await h.pool.query<{ states: string }>(
      `SELECT string_agg(DISTINCT coalesce(${column}, 'none'), ',') AS states
       FROM ${table} WHERE site_id = $1`,
      [site],
    );
    assert.deepEqual(
      rows[0]?.states.split(",").sort(),
      states.split(","),
      field,
    );
  }
}

/**
 * The reports, Homes, insights and exports of one invented bottling site, with
 * the jobs behind them. Everything is found by its site: its code is RP-BOTTLE
 * and its people's names start with RP.
 */
export async function seedReports(h: SyncHarness): Promise<void> {
  const plant = await buildPlant(h);
  const published = await publishReport(plant);
  await fileReport(plant, published);
  await scheduleReport(plant, published);
  await retireReports(plant);
  await arrangeHome(plant, published);
  await settleInsights(plant);
  await exportTimeSheets(plant);
  await exportAuditTrail(plant);
  await runReport(plant, published);
  await assertEveryState(plant);
}
