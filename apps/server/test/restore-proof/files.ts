import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  addDays,
  labelToken,
  nameplateUploadTarget,
  type Role,
  siteToday,
  type TemporaryFixCommand,
} from "@hum/session";
import type { Change } from "@hum/sync";
import { createCommentsService } from "../../src/comments.ts";
import { createMailSetup } from "../../src/mail-setup.ts";
import { createMediaService, RETENTION_ACTOR } from "../../src/media.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../../src/purchasing.ts";
import { createRequestSuggestions } from "../../src/request-suggestions.ts";
import { applyTemporaryFix } from "../../src/temporary-fixes.ts";
import {
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
} from "../sync-harness.ts";
import { Answer, installOf } from "./answer.ts";
import {
  csv,
  hex,
  type MadeFile,
  pdf,
  photo,
  recording,
} from "./files-made.ts";
import { HUM_MAIL } from "./mail-key.ts";

// The files and words of an invented plant (#1507): FL Harrow Biscuit Works,
// with its photos, recordings, documents, checklists, comments and requests in
// every state Hum can store. People do it all through the app and its
// services; only master data and the retention sweep's purge are written here.

const STAFF = {
  planner: ["FL Nora Whitlow", "Planner"],
  supervisor: ["FL Tomas Reed", "Supervisor"],
  fitter: ["FL Isla Danso", "Technician"],
  lead: ["FL Bruno Hale", "Team lead"],
  manager: ["FL Greta Lomax", "Manager"],
  admin: ["FL Owen Sayer", "Admin"],
  storekeeper: ["FL Pia Corran", "Storekeeper"],
  operator: ["FL Remy Tolland", "Requester"],
} as const satisfies Record<string, readonly [string, Role]>;
type Who = keyof typeof STAFF | "company";

export async function seedFiles(h: SyncHarness): Promise<void> {
  const zone = noonZone();
  const today = siteToday(new Date(), zone);
  const site = await h.createSite("FL Harrow Biscuit Works", [], [], zone);
  await noCloseOutRequired(h.pool, site.id);
  const people = {
    company: { id: h.admin, token: (await h.signIn(h.admin)).token },
  } as Record<Who, { id: string; token: string }>;
  for (const [who, [name, role]] of Object.entries(STAFF)) {
    const id = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles: [role],
      }),
    );
    people[who as Who] = { id, token: (await h.signIn(id)).token };
  }

  const { ovenHall, ovenType, oven, conveyor, motor, part, placement, offer } =
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "site", site.id, { code: "FL-HARROW" });
      const make = async (table: string, fields: object) =>
        (await createRecord(tx, table, { site_id: site.id, ...fields })).id;
      const ovenHall = await make("location", { name: "Oven hall" });
      const ovenType = (
        await createRecord(tx, "asset_type", {
          organisation_id: site.organisation_id,
          name: "FL Tunnel oven",
        })
      ).id;
      const asset = (name: string, fields = {}) =>
        make("asset", { name, location_id: ovenHall, ...fields });
      const conveyor = await asset("Cooling conveyor");
      const part = await make("part", {
        organisation_id: site.organisation_id,
        name: "Conveyor belt lace",
        stock_unit: "each",
      });
      const storeroom_id = await make("storeroom", {
        name: "Engineering store",
      });
      const vendor_id = await make("vendor", {
        organisation_id: site.organisation_id,
        name: "FL Brindle Belting",
      });
      return {
        ovenHall,
        ovenType,
        oven: await asset("Tunnel oven", { asset_type_id: ovenType }),
        conveyor,
        motor: await asset("Conveyor drive motor", { parent_id: conveyor }),
        part,
        placement: await make("part_bin", {
          storeroom_id,
          bin_id: await make("storeroom_bin", { storeroom_id, name: "Rack 2" }),
          part_id: part,
        }),
        offer: await make("part_vendor", {
          part_id: part,
          vendor_id,
          pack_size: 1,
          whole_pack_only: true,
          last_price: "14.50",
          lead_time_days: 2,
        }),
      };
    });

  /** What each verified file held when it was sent, by media or version id. */
  const sentFiles = new Map<string, MadeFile>();

  let addresses = 0;
  async function api(
    who: Who | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Answer> {
    const raw = body instanceof Uint8Array;
    const res = await h.app.request(
      path,
      {
        method,
        headers: {
          ...(who ? h.bearer(people[who].token) : {}),
          "content-type": raw ? "application/octet-stream" : "application/json",
          ...headers,
        },
        ...(body === undefined
          ? {}
          : { body: raw ? body : JSON.stringify(body) }),
      },
      {
        incoming: { socket: { remoteAddress: `192.0.2.${++addresses % 250}` } },
      },
    );
    const text = await res.text();
    assert.ok(res.ok, `${who} ${method} ${path}: ${res.status} ${text}`);
    return new Answer(JSON.parse(text), `${method} ${path}`);
  }
  const at = (path: string) => `/api/sites/${site.id}/${path}`;
  const on = (order: string, path = "") =>
    `/api/work-orders/${order}${path && `/${path}`}`;

  async function push(
    who: Who,
    change: Pick<Change, "table" | "fields"> & Partial<Change>,
  ): Promise<string> {
    const record_id = change.record_id ?? randomUUID();
    const answer = await api(who, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          record_id,
          site_id: site.id,
          op: "create",
          base: {},
          made_at: new Date().toISOString(),
          queued_install: await installOf(h.pool),
          ...change,
        },
      ],
    });
    const receipts = answer.get("receipts");
    assert.equal(
      receipts.get(0).get("outcome").text(),
      "applied",
      JSON.stringify(receipts.value),
    );
    return record_id;
  }

  const create = async (fields: object, who: Who = "planner") =>
    (
      await api(who, "POST", at("work-orders"), {
        asset_id: null,
        location_id: null,
        urgency: "normal",
        ...fields,
      })
    )
      .get("work_order")
      .get("id")
      .text();
  const move = (who: Who, order: string, kind: string, from: string) =>
    api(who, "POST", on(order, kind), { from });
  const start = async (order: string) => {
    await api("planner", "PATCH", on(order), {
      lead_id: people.fitter.id,
      assignee_ids: [people.lead.id],
    });
    await move("planner", order, "plan", "approved");
    await readyToSchedule(h.pool, people.planner.id, order);
    await move("planner", order, "schedule", "planned");
    await move("fitter", order, "start", "scheduled");
  };

  /** Sends a file's parts, all of them unless `parts` says fewer. */
  async function upload(
    who: Who | null,
    path: string,
    id: string,
    file: MadeFile,
    parts = file.parts.length,
  ) {
    let last: Answer | undefined;
    for (const [index, bytes] of file.parts.slice(0, parts).entries())
      last = await api(who, "PUT", `${path}/${id}/parts/${index}`, bytes, {
        "x-hum-part-sha256": hex(bytes),
      });
    if (parts < file.parts.length)
      return assert.equal(last?.get("verified_at").value, null);
    assert.ok(last?.get("verified_at").value);
    sentFiles.set(id, file);
  }

  const belt = await create({
    asset_id: conveyor,
    title: "Replace the conveyor belt lace",
    work_type: "corrective",
    description: "Lace is lifting at the transfer end.",
  });
  const burner = await create({
    asset_id: oven,
    title: "Inspect the oven burners",
    work_type: "inspection",
  });
  await writeDocuments();
  const { beltSteps } = await buildChecklists();
  await start(belt);
  await start(burner);
  await walkChecklists();
  await attachMedia();
  await create({
    asset_id: conveyor,
    title: "Refit the transfer guard",
    work_type: "corrective",
    follow_up_of: belt,
    follow_up_step_id: beltSteps.clips,
  });
  await fixForNow();
  await move("fitter", burner, "complete", "in_progress");
  await move("supervisor", burner, "close", "complete");
  await discuss();
  await commentOnPurchase();
  await takeRequests();
  await assertStates(h, site.id);
  await assertFiles(h, site.id, sentFiles);

  /** Picks the photo that stands for a piece of equipment. */
  async function showPhoto(asset: string, kind: string, id: string) {
    await api("planner", "PATCH", `/api/assets/${asset}`, {
      main_photo: { kind, id },
    });
  }

  /** Technical documents, instructions and safety procedures, on each kind of owner. */
  async function writeDocuments() {
    const add = async (
      who: Who,
      owner: { kind: string; id: string },
      title: string,
      file: MadeFile,
      file_name: string,
      { mime_type = "application/pdf", ...extra }: Record<string, unknown> = {},
    ) => {
      const made = await api(who, "POST", "/api/documents", {
        owner,
        title,
        file: {
          version_id: randomUUID(),
          file_name,
          mime_type,
          ...file.meta,
        },
        ...extra,
      });
      const version = made.get("version_id").text();
      await upload(who, "/api/document-versions", version, file);
      return { id: made.get("document_id").text(), version };
    };
    const revise = async (
      document: string,
      file_name: string,
      file: MadeFile,
      parts?: number,
    ) => {
      const made = await api(
        "planner",
        "POST",
        `/api/documents/${document}/versions`,
        {
          version_id: randomUUID(),
          file_name,
          mime_type: "application/pdf",
          ...file.meta,
        },
      );
      const version = made.get("version_id").text();
      await upload("planner", "/api/document-versions", version, file, parts);
      return version;
    };
    const approve = (version: string) =>
      api("supervisor", "POST", `/api/document-versions/${version}/approve`, {
        digest: sentFiles.get(version)?.meta.digest,
      });

    // A manual on its second version, which settled one note and has one
    // open, and a third whose upload never finished.
    const manual = await add(
      "planner",
      { kind: "asset", id: conveyor },
      "Conveyor manual",
      await pdf(["Cooling conveyor\nBelt tension 40 N"], 70_000),
      "conveyor-manual.pdf",
    );
    const note = (version_id: string, text: string) =>
      api("fitter", "POST", `/api/documents/${manual.id}/notes`, {
        version_id,
        note: text,
      });
    await note(manual.version, "Belt tension should read 45 N.");
    const second = await revise(
      manual.id,
      "conveyor-manual-v2.pdf",
      await pdf(["Cooling conveyor\nBelt tension 45 N"]),
    );
    await note(second, "Page 1 leaves out the lace size.");
    await api("planner", "PUT", `/api/documents/${manual.id}/keep-on-phones`, {
      keep: true,
    });
    await revise(
      manual.id,
      "conveyor-manual-v3.pdf",
      await pdf(["Cooling conveyor\nLace size 25 mm"], 70_000),
      1,
    );

    const plate = nameplateUploadTarget(motor);
    const nameplate = await add(
      "planner",
      plate.owner,
      plate.title,
      await photo(),
      "nameplate.jpg",
      { title_preset: plate.title_preset, mime_type: "image/jpeg" },
    );
    await showPhoto(motor, "document_version", nameplate.version);
    const layout = await add(
      "planner",
      { kind: "location", id: ovenHall },
      "Old hall layout",
      await pdf(["Oven hall before the second line"]),
      "hall-layout.pdf",
    );
    await api("planner", "POST", `/api/documents/${layout.id}/archive`, {});
    await add(
      "company",
      { kind: "asset_type", id: ovenType },
      "Burner grease points",
      csv(["point,grease", "Fan bearing,EP2"]),
      "grease-points.csv",
      { mime_type: "text/csv" },
    );
    await add(
      "storekeeper",
      { kind: "part", id: part },
      "Belt lace data sheet",
      await pdf(["Belt lace 25 mm"]),
      "belt-lace.pdf",
    );

    // The work uses the approved second version; a third waits for approval.
    const isolate = await add(
      "planner",
      { kind: "work_order", id: belt },
      "Isolate the conveyor",
      await pdf(["1. Stop the line\n2. Lock the isolator"]),
      "isolate.pdf",
      { safety: true },
    );
    await approve(isolate.version);
    const newer = await revise(
      isolate.id,
      "isolate-v2.pdf",
      await pdf(["1. Stop the line\n2. Lock and tag the isolator"]),
    );
    await approve(newer);
    await api("planner", "POST", on(belt, `documents/${isolate.id}/use`), {
      version_id: newer,
      seen: isolate.version,
    });
    await revise(
      isolate.id,
      "isolate-v3.pdf",
      await pdf(["1. Tell the oven operator\n2. Stop the line"]),
    );
    await add(
      "planner",
      { kind: "work_order", id: belt },
      "Fit a belt lace",
      await pdf(["Cut the belt square, then clamp the lace."]),
      "fit-lace.pdf",
    );
    await add(
      "planner",
      { kind: "work_order", id: burner },
      "Relight the burners",
      await pdf(["Purge for five minutes before relighting."]),
      "relight.pdf",
      { safety: true },
    );

    // A PM's instruction, copied to its work order without copying bytes.
    const plan = await api("planner", "POST", at("pms"), {
      asset_id: motor,
      title: "Grease the drive motor",
      interval_days: 30,
      // Due in two days, so its first work order opens now.
      start_on: addDays(today, -28),
      lead_days: 3,
    });
    const pm = plan.get("pm").get("id").text();
    const grease = await add(
      "planner",
      { kind: "pm", id: pm },
      "Grease the bearings",
      await pdf(["Two strokes of EP2 for each bearing."]),
      "grease.pdf",
    );
    const planned = await api("planner", "GET", at(`pms/${pm}`));
    await api("planner", "POST", at(`pms/${pm}/apply`), {
      pm_version: planned.get("version").get("number").number(),
      work_order_id: planned.get("open_work_order").get("id").text(),
    });
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM document_version WHERE copied_from_id = $1",
      [grease.version],
    );
    assert.equal(rows.length, 1);
  }

  /** Two checklists: one edited and with a step removed, one from a template since changed. */
  async function buildChecklists() {
    const addStep = async (order: string, step: object) =>
      (
        await api("planner", "POST", on(order, "checklist/steps"), {
          kind: "pass_fail",
          required: true,
          ...step,
        })
      )
        .get("steps")
        .get(-1)
        .get("id")
        .text();
    const guard = await addStep(belt, {
      section: "Before start",
      title: "Transfer guard in place",
    });
    const tension = await addStep(belt, {
      section: "After",
      kind: "reading",
      title: "Belt tension",
      reading_min: 30,
      reading_max: 45,
      reading_unit: "N",
    });
    const remark = await addStep(belt, {
      kind: "note",
      title: "Anything else",
      required: false,
    });
    const clips = await addStep(belt, { title: "Guard clips tight" });
    const extra = await addStep(belt, { title: "Paint the frame" });
    await api("planner", "PATCH", on(belt, `checklist/steps/${tension}`), {
      reading_max: 50,
    });
    await api("planner", "POST", on(belt, `checklist/steps/${extra}/remove`));
    await api("planner", "PUT", on(belt, "checklist/order"), {
      order: [guard, remark, tension, clips],
    });

    const save = async (name: string) =>
      (await api("planner", "POST", on(belt, "checklist/template"), { name }))
        .get("template")
        .get("id")
        .text();
    const template = await save("Belt and burner check");
    await api("planner", "POST", on(burner, "checklist/apply-template"), {
      template_id: template,
    });
    await api("planner", "PATCH", `/api/checklist-templates/${template}`, {
      name: "Running check",
    });
    const retired = await save("Frame check");
    await api("planner", "PATCH", `/api/checklist-templates/${retired}`, {
      retired: true,
    });
    return { beltSteps: { guard, tension, remark, clips } };
  }

  async function walkChecklists() {
    const record = async (
      who: Who,
      order: string,
      step_id: string,
      value: object,
    ) => {
      const id = randomUUID();
      await api(who, "POST", on(order, "checklist/results"), {
        id,
        step_id,
        ...value,
      });
      return id;
    };
    // Still open: a failed step answered twice, and a reading outside its
    // limits that a phone kept while it had no signal.
    const failed = await record("fitter", belt, beltSteps.guard, {
      outcome: "fail",
    });
    await record("lead", belt, beltSteps.guard, { outcome: "pass" });
    const high = await push("fitter", {
      table: "checklist_result",
      fields: {
        work_order_id: belt,
        step_id: beltSteps.tension,
        reading: 52.5,
      },
      made_offline: true,
    });
    // Its own follow-up answers this one.
    await record("fitter", belt, beltSteps.clips, { outcome: "fail" });
    // Both other findings answered: a reason, and work linked with no signal.
    await api(
      "planner",
      "POST",
      on(belt, `checklist/findings/${failed}/responses`),
      {
        id: randomUUID(),
        kind: "no_action",
        reason: "Guard was off for cleaning.",
      },
    );
    await push("fitter", {
      table: "checklist_finding_response",
      fields: {
        work_order_id: belt,
        result_id: high,
        kind: "link",
        linked_work_order_id: burner,
      },
      made_offline: true,
    });
    // Read again with no signal, still outside, then waived (#1703).
    await push("fitter", {
      table: "checklist_finding_recheck",
      fields: {
        work_order_id: belt,
        result_id: high,
        kind: "reading",
        reading: 51.5,
      },
      made_offline: true,
    });
    await api(
      "supervisor",
      "POST",
      on(belt, `checklist/findings/${high}/rechecks`),
      {
        id: randomUUID(),
        kind: "waiver",
        reason: "The belt is being replaced.",
      },
    );

    const checklist = await api("fitter", "GET", on(burner, "checklist"));
    for (const step of checklist.get("steps").list()) {
      const kind = step.get("kind").text();
      await record(
        "fitter",
        burner,
        step.get("id").text(),
        kind === "pass_fail"
          ? { outcome: "pass" }
          : kind === "reading"
            ? { reading: 41 }
            : { note: "Second burner lights slowly." },
      );
    }
    await api("fitter", "POST", on(burner, "checklist/sign-off"), {
      id: randomUUID(),
    });
  }

  /** The lace is clamped for now: linked, asked about three times, and settled elsewhere. */
  async function fixForNow() {
    const say = async (who: Who, said: object) => {
      const id = randomUUID();
      const sent = await withActor(h.appPool, people[who].id, (tx) =>
        applyTemporaryFix(tx, site.id, {
          id,
          at: new Date().toISOString(),
          fix: { work_order_id: belt, round: 0 },
          ...said,
        } as TemporaryFixCommand),
      );
      assert.ok("record" in sent, JSON.stringify(sent));
      return id;
    };
    await say("fitter", { kind: "mark" });
    await say("planner", { kind: "link", repair_id: burner });
    let replaces: string[] = [];
    for (const answer of ["unsure", "no", "yes"])
      replaces = [
        await say("fitter", {
          kind: "answer",
          repair_id: burner,
          repair_round: 0,
          answer,
          replaces,
        }),
      ];
    await say("supervisor", {
      kind: "resolve",
      reason: "New lace fitted at the weekend.",
    });
  }

  /** Photos and recordings on work: whole, part sent, missing, deleted and past their keep time. */
  async function attachMedia() {
    const attach = async (
      work_order_id: string,
      file: MadeFile,
      parts?: number,
      sound?: { duration_ms: number; peaks?: number[] },
    ) => {
      const id = await push("fitter", {
        table: "media",
        fields: {
          work_order_id,
          kind: sound ? "recording" : "photo",
          mime_type: sound ? "audio/mp4" : "image/jpeg",
          ...file.meta,
          ...sound,
        },
      });
      if (parts !== 0) await upload("fitter", "/api/media", id, file, parts);
      return id;
    };
    await showPhoto(
      conveyor,
      "media",
      await attach(belt, await photo("large")),
    );
    await attach(belt, await photo("large"), 1);
    for (const who of ["supervisor", "manager", "admin"] as const) {
      const lost = await attach(burner, await photo(), 0);
      await api(who, "POST", `/api/media/${lost}/missing`, {
        reason: "The phone was dropped in the wash bay",
      });
    }
    await attach(burner, await photo());

    const peaks = Array.from({ length: 48 }, (_, i) => (i % 8) / 8);
    const record = (order: string, duration_ms: number) =>
      attach(order, recording(duration_ms), undefined, { duration_ms, peaks });
    await record(belt, 2400);
    const deleted = await record(burner, 1800);
    await api("admin", "POST", `/api/media/${deleted}/delete`, {});
    sentFiles.delete(deleted);

    // The sweep's own writes for one recording: the sweep itself reads every
    // site, so it could purge a recording that isn't this plant's.
    const expired = await record(burner, 1200);
    await withActor(h.pool, RETENTION_ACTOR, async (tx) => {
      await tx.client.query(
        "UPDATE media_part SET data = NULL WHERE media_id = $1",
        [expired],
      );
      await updateRecord(tx, "media", expired, {
        purged_at: new Date(),
        purge_reason: "retention",
      });
    });
    sentFiles.delete(expired);
  }

  async function post(who: Who, table: string, record: string, fields: object) {
    const id = randomUUID();
    await api(who, "POST", "/api/comments", { id, table, record, ...fields });
    return id;
  }
  function change(who: Who, comment: string, kind: string, body?: string) {
    return api(who, "POST", `/api/comments/${comment}/versions`, {
      id: randomUUID(),
      kind,
      body,
    });
  }

  async function discuss() {
    const file = await photo();
    const photoId = randomUUID();
    const name = STAFF.supervisor[0];
    const asked = await post("fitter", "work_order", belt, {
      body: `@${name} the lace is in, please check`,
      mentions: [
        { kind: "person", id: people.supervisor.id, label: name, at: 0 },
      ],
      photos: [{ id: photoId, mime_type: "image/jpeg", ...file.meta }],
    });
    await upload("fitter", "/api/media", photoId, file);
    await change("fitter", asked, "edit", "The lace is in and holding.");
    const mistaken = await post("lead", "work_order", burner, {
      body: "Wrong job, sorry",
    });
    await change("lead", mistaken, "withdraw");
    await push("lead", {
      table: "comment",
      fields: { asset_id: oven, body: "Runs hot on the left side." },
      made_offline: true,
    });
  }

  /** A purchase order's comment, the one kind that takes a recording. */
  async function commentOnPurchase() {
    const pool = h.appPool;
    const purchasing = createPurchasingService({
      pool,
      policy: signedInPurchasing,
    });
    const buyer = people.storekeeper.id;
    const asked = await purchasing.submit(buyer, site.id, {
      part_bin_id: placement,
      part_vendor_id: offer,
      units: 4,
      jobs: [],
    });
    assert.ok("request" in asked, JSON.stringify(asked));
    const approved = await purchasing.decideRequest(
      people.manager.id,
      site.id,
      asked.request.id,
      asked.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in approved, JSON.stringify(approved));
    const ordered = await purchasing.createOrder(
      buyer,
      site.id,
      approved.request.id,
      approved.request.version,
    );
    assert.ok("request" in ordered, JSON.stringify(ordered));
    const order = ordered.request.order;
    assert.ok(order);

    // The harness app is made without purchasing, so its services do this.
    const access = { purchaseOrderRead: purchasing.canReadOrder };
    const box = { id: randomUUID(), file: await photo() };
    const call = { id: randomUUID(), file: recording(1500) };
    const posted = await createCommentsService(pool, access).post(
      buyer,
      { table: "purchase_order", id: order.id },
      randomUUID(),
      { body: "One box came open; the driver explains." },
      [
        {
          id: box.id,
          mime_type: "image/jpeg",
          duration_ms: null,
          ...box.file.meta,
        },
        {
          id: call.id,
          mime_type: "audio/mp4",
          duration_ms: 1500,
          ...call.file.meta,
        },
      ],
    );
    assert.ok("comments" in posted, JSON.stringify(posted));
    const media = createMediaService({ pool, ...access });
    for (const { id, file } of [box, call]) {
      const [bytes] = file.parts;
      assert.ok(bytes && file.parts.length === 1);
      const done = await media.putPart(buyer, id, 0, bytes, hex(bytes));
      assert.ok("verified_at" in done && done.verified_at);
      sentFiles.set(id, file);
    }
  }

  /** Requests from the label and from staff, waiting and decided each way. */
  async function takeRequests() {
    // Requests keep an email only at a site with mail; nothing here sends any.
    const mail = await createMailSetup({
      pool: h.appPool,
      secretKey: HUM_MAIL.secretKey,
      sendTest: () => assert.fail("the plant sends no email"),
    }).save(people.admin.id, site.id, {
      host: "smtp.example.test",
      port: 587,
      security: "starttls",
      from_name: "FL Harrow Maintenance",
      from_address: "maintenance@example.test",
    });
    assert.ok("status" in mail && mail.status === "on", JSON.stringify(mail));

    const send = async (
      description: string,
      extra: object = {},
      who: Who | null = null,
    ) => {
      const id = randomUUID();
      const sent = await api(who, "POST", "/api/public/requests", {
        id,
        label: labelToken({ kind: "asset", id: motor }),
        description,
        photos: [],
        ...extra,
      });
      return { id, token: sent.get("token").text() };
    };
    let urgency: object | null = null;
    const suggestions = createRequestSuggestions({
      pool: h.appPool,
      gateway: {
        ready: async () => true,
        send: async () => ({ sent: true, status: 200, body: urgency }),
      },
    });
    const suggest = async (request: string, answer: object | null) => {
      urgency = answer;
      const read = await suggestions.read(people.planner.id, site.id, request);
      assert.ok("suggestion" in read && read.suggestion, JSON.stringify(read));
      return read.suggestion;
    };
    const high = { value: "high", reason: "A hot motor can stop the line." };
    const decide = (request: string, decision: object) =>
      api("planner", "POST", `/api/requests/${request}/decision`, decision);
    const approve = (request: string, title: string, fields: object) =>
      decide(request, {
        kind: "approve",
        work_order_id: randomUUID(),
        title,
        work_type: "corrective",
        ...fields,
      });

    const bearing = await create({
      asset_id: motor,
      title: "Drive motor bearing squeals",
      work_type: "corrective",
    });

    // Merged on Hum's suggestion, together with a second report of it.
    const heard = await send("Drive motor bearing squeals at start");
    const again = await send("Drive motor bearing squeals again");
    const same = await suggest(again.id, high);
    assert.equal(same.duplicate?.work_order_id, bearing);
    assert.equal(same.related_request_id, heard.id);
    await decide(again.id, {
      kind: "merge",
      work_order_id: bearing,
      suggestion_id: same.id,
      related_request_id: heard.id,
    });

    // Approved as suggested, though it looked like the bearing's work.
    const hot = await send("Drive motor bearing housing is hot", {
      email: "fl.jo.marsh@example.test",
    });
    const fresh = await suggest(hot.id, high);
    assert.equal(fresh.duplicate?.work_order_id, bearing);
    await approve(hot.id, "Cool the motor housing", {
      urgency: "high",
      suggestion_id: fresh.id,
    });
    await api(
      null,
      "POST",
      `/api/public/requests/${hot.token}/stop-emails`,
      {},
    );

    // Approved too, and this person still wants its emails.
    const smoke = await send("Drive motor bearing is smoking", {
      email: "fl.ned.orr@example.test",
    });
    const urgent = await suggest(smoke.id, {
      value: "emergency",
      reason: "Smoke near the oven can start a fire.",
    });
    await approve(smoke.id, "Stop and check the drive motor", {
      urgency: "emergency",
      suggestion_id: urgent.id,
    });

    // About a place rather than equipment, and still waiting.
    await create({
      location_id: ovenHall,
      title: "Repaint the walkway lines",
      work_type: "improvement",
    });
    const lines = await send("Walkway lines are worn, please repaint", {
      label: labelToken({ kind: "location", id: ovenHall }),
    });
    await suggest(lines.id, {
      value: "low",
      reason: "The lines can still be seen.",
    });

    // Merged into other work than Hum suggested, with no urgency suggested.
    const mounts = await create({
      asset_id: motor,
      title: "Tighten the mounts",
      work_type: "corrective",
    });
    const shake = await send("Drive motor bearing end shakes");
    const wrong = await suggest(shake.id, null);
    assert.equal(wrong.duplicate?.work_order_id, bearing);
    await decide(shake.id, {
      kind: "merge",
      work_order_id: mounts,
      suggestion_id: wrong.id,
    });

    // Sent from a technician's phone with no signal, approved at another urgency.
    const cover = await push("fitter", {
      table: "request",
      fields: {
        label_token: labelToken({ kind: "asset", id: motor }),
        description: "Terminal box lid is loose",
      },
      made_offline: true,
    });
    const lid = await suggest(cover, high);
    await approve(cover, "Refit the terminal box lid", {
      urgency: "low",
      suggestion_id: lid.id,
    });

    // Sent signed in, reworded by its sender, then rejected.
    const light = await send("Light is out", {}, "operator");
    await push("operator", {
      table: "request",
      op: "update",
      record_id: light.id,
      fields: { description: "Light is out above the conveyor" },
      base: { description: 1 },
    });
    await decide(light.id, {
      kind: "reject",
      reason: "The electrician replaced it this morning",
    });

    // Waiting: one photo arrived, one stopped halfway, and people talk on it.
    const [arrived, halfway] = [await photo(), await photo("large")];
    const photoIds = [randomUUID(), randomUUID()] as const;
    const oil = await send("Oil under the gearbox", {
      email: "fl.kim.ash@example.test",
      photos: [arrived, halfway].map(({ meta }, i) => ({
        id: photoIds[i],
        byte_size: meta.byte_size,
        part_size: meta.part_size,
        digest: meta.digest,
      })),
    });
    const photos = `/api/public/requests/${oil.token}/photos`;
    await upload(null, photos, photoIds[0], arrived);
    await upload(null, photos, photoIds[1], halfway, 1);
    await suggest(oil.id, {
      value: "normal",
      reason: "A slow leak near a walkway.",
    });
    const reply = await post("planner", "request", oil.id, {
      body: "Thank you. We look today.",
      to_requester: true,
    });
    await change("planner", reply, "edit", "Thank you. We look tomorrow.");
    await post("supervisor", "request", oil.id, {
      body: "Drip tray is in the store.",
    });
  }
}

/** Fails when the plant no longer holds one of the states it is here for. */
async function assertStates(h: SyncHarness, site: string) {
  const some = ["false", "true"];
  const states: Record<string, (string | null)[]> = {
    "media.kind || CASE WHEN comment_id IS NOT NULL THEN ' on a comment' WHEN request_id IS NOT NULL THEN ' on a request' ELSE '' END":
      [
        "photo",
        "photo on a comment",
        "photo on a request",
        "recording",
        "recording on a comment",
      ],
    "media.purge_reason": ["deleted", "retention", null],
    "media.deleted_at IS NOT NULL": some,
    "media.verified_at IS NOT NULL": some,
    "media.missing_by_role": ["Admin", "Manager", "Supervisor", null],
    "media.peaks IS NOT NULL": some,
    "media_part.data IS NOT NULL": some,
    "document.(hum_document_owner(id)).kind": [
      "asset",
      "location",
      "part",
      "pm",
      "work_order",
    ],
    "document.kind || CASE WHEN safety THEN ', safety' ELSE '' END": [
      "instruction",
      "instruction, safety",
      "technical",
    ],
    "document.archived_at IS NOT NULL": some,
    "document.issued_version_id IS NOT NULL": some,
    "document.keep_on_phones": some,
    "document.title_message_key": ["session.records.nameplatePhoto", null],
    "document_version.number": ["1", "2", "3", null],
    "document_version.approved_role": ["Supervisor", null],
    "document_version.copied_from_id IS NOT NULL": some,
    "document_note.settled_at IS NOT NULL": some,
    "checklist_template.retired_at IS NOT NULL": some,
    "checklist_step.kind": ["note", "pass_fail", "reading"],
    "checklist_step.required": some,
    "checklist_step.deleted_at IS NOT NULL": some,
    "checklist_step.from_template_id IS NOT NULL": some,
    "checklist_result.outcome": ["fail", "pass", null],
    "checklist_result.made_offline": some,
    "checklist_finding_response.kind": ["link", "no_action"],
    "checklist_finding_response.made_offline": some,
    "checklist_finding_recheck.kind": ["reading", "waiver"],
    "checklist_finding_recheck.made_offline": some,
    "checklist_signoff.made_offline": ["false"],
    "temporary_fix_record.kind": ["answer", "link", "mark", "resolve"],
    "temporary_fix_record.answer": ["no", "unsure", "yes", null],
    "comment.CASE WHEN work_order_id IS NOT NULL THEN 'work_order' WHEN request_id IS NOT NULL THEN 'request' WHEN asset_id IS NOT NULL THEN 'asset' ELSE 'purchase_order' END":
      ["asset", "purchase_order", "request", "work_order"],
    "comment.to_requester": some,
    "comment.made_offline": some,
    "comment_version.kind": ["edit", "post", "withdraw"],
    "comment_version.mentions <> '[]'": some,
    "request.state": ["approved", "merged", "rejected", "sent"],
    "request.from_staff": some,
    "request.suggestion_urgency_decision": [
      "accepted",
      "edited",
      "rejected",
      null,
    ],
    "request.suggestion_duplicate_decision": [
      "accepted",
      "edited",
      "rejected",
      null,
    ],
    "request_email.stopped_at IS NOT NULL": some,
    "request_suggestion.urgency": ["emergency", "high", "low", "normal", null],
    "request_suggestion.duplicate_work_order_id IS NOT NULL": some,
    "request_suggestion.related_request_id IS NOT NULL": some,
    "work_order.follow_up_step_id IS NOT NULL": some,
  };
  const stored: typeof states = {};
  for (const name of Object.keys(states)) {
    const dot = name.indexOf(".");
    const { rows } = await h.pool.query<{ state: string | null }>(
      `SELECT DISTINCT (${name.slice(dot + 1)})::text COLLATE "C" AS state
       FROM ${name.slice(0, dot)} WHERE site_id = $1 ORDER BY 1`,
      [site],
    );
    stored[name] = rows.map((row) => row.state);
  }
  assert.deepEqual(stored, states);
}

/**
 * Every file Hum calls verified holds the bytes that were sent, a purged one
 * holds none but keeps its parts' records, and an unfinished one lacks a part.
 */
async function assertFiles(
  h: SyncHarness,
  site: string,
  sent: ReadonlyMap<string, MadeFile>,
) {
  const { rows } = await h.pool.query<{
    id: string;
    state: "verified" | "purged" | "unfinished";
    part_count: number;
    parts: number;
    data: Buffer | null;
  }>(
    `SELECT m.id, m.part_count, count(p.id)::int AS parts,
            string_agg(p.data, ''::bytea ORDER BY p.part_index) AS data,
            CASE WHEN m.purged_at IS NOT NULL THEN 'purged'
                 WHEN m.verified_at IS NOT NULL THEN 'verified'
                 ELSE 'unfinished' END AS state
     FROM media m LEFT JOIN media_part p ON p.media_id = m.id
     WHERE m.site_id = $1 GROUP BY m.id
     UNION ALL
     SELECT v.id, v.part_count, count(p.id)::int,
            string_agg(p.data, ''::bytea ORDER BY p.part_index),
            CASE WHEN v.verified_at IS NOT NULL THEN 'verified'
                 ELSE 'unfinished' END
     FROM document_version v LEFT JOIN document_part p ON p.version_id = v.id
     WHERE v.copied_from_id IS NULL AND (v.site_id = $1 OR v.id = ANY($2))
     GROUP BY v.id`,
    [site, [...sent.keys()]],
  );
  const verified = rows.filter((row) => row.state === "verified");
  assert.deepEqual(
    verified.map((row) => row.id).sort(),
    [...sent.keys()].sort(),
  );
  for (const row of verified)
    assert.ok(row.data?.equals(sent.get(row.id)?.bytes ?? Buffer.of()), row.id);
  for (const row of rows.filter((row) => row.state === "purged"))
    assert.deepEqual([row.parts, row.data], [row.part_count, null], row.id);
  for (const row of rows.filter((row) => row.state === "unfinished"))
    assert.ok(row.parts < row.part_count, row.id);
}
