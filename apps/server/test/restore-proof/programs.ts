import assert from "node:assert/strict";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  agentWrites,
  COMMENT_EDIT_MS,
  type CommentMention,
  type GrantAction,
  type Role,
} from "@hum/session";
import { REVIEW_UNDO_GRACE_MS } from "../../src/undo-time.ts";
import { type SyncHarness, services } from "../sync-harness.ts";

const MINUTE = 60_000;

/** What a service answered, once it is not a refusal. */
function done<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

/**
 * Adds the meter readings, comments, status moves and requests agents send
 * (#1472, #1473, #1474, #1475): each kind waiting and confirmed or saved under
 * a grant, and an edit closed for every reason Hum has. `../program-comments.ts` makes the same reasons, but it ages the
 * comments and removes a work order with Hum's triggers off. Here Hum's own
 * services make them all: their clock passes a comment's 15 minutes, and stays
 * under the hour ahead at which `seedAccess` leaves decisions inside Undo.
 */
export async function seedPrograms(h: SyncHarness) {
  const { admin } = h;
  const start = Date.now();
  let clock = start;
  const hum = services(h.appPool, undefined, undefined, () => clock);
  const { agents, agentProposals, comments, meters, people } = hum;
  const { id: site } = await h.createSite("PG Tile Kiln", []);

  const setRoles = async (person: string, from: Role[], roles: Role[]) =>
    done(
      await people.changeRoles(admin, person, {
        scope: "site",
        site_id: site,
        from,
        roles,
      }),
    );
  const join = async (name: string, role: Role) => {
    const id = await h.person(name);
    await setRoles(id, [], [role]);
    return id;
  };
  const planner = await join("PG Maud Kiln", "Planner");
  const technician = await join("PG Ravi Clay", "Technician");
  const demoted = await join("PG Suri Glaze", "Technician");
  const leaver = await join("PG Yann Slip", "Technician");

  const add = (table: "location" | "asset", fields: object) =>
    withActor(h.pool, admin, (tx) =>
      createRecord(tx, table, { site_id: site, ...fields }),
    ).then((made) => made.id);
  const kiln = await add("asset", {
    name: "PG Tunnel kiln",
    location_id: await add("location", { name: "PG Kiln hall" }),
  });

  const program = async (name: string, role: Role) => {
    const { agent, key } = done(
      await agents.add(admin, {
        kind: "integration",
        name,
        acts_for_id: null,
        sites: [{ site_id: site, roles: [role] }],
        company_role: null,
      }),
    );
    const caller = await agents.authenticate(key.key);
    assert.ok(caller && "agentId" in caller);
    type Call = Parameters<typeof agentProposals.propose>[1];
    const send = (call: Call) => agentProposals.propose(caller, call);
    return {
      caller,
      secret: key.key,
      send,
      async propose(call: Call) {
        const made = done(await send(call));
        assert.ok("proposal" in made, JSON.stringify(made));
        return made.proposal.id;
      },
      /** Sends it under a grant given for this one write, so it is saved at once. */
      async write(action: GrantAction, call: Call) {
        const grant = async (on: boolean) =>
          done(
            await agents.setGrant(admin, agent.id, {
              site_id: site,
              action,
              on,
            }),
          );
        await grant(true);
        const made = done(await send(call));
        assert.ok("written" in made, JSON.stringify(made));
        await grant(false);
        return made.written;
      },
    };
  };
  const confirm = async (id: string, person = technician) => {
    const { seen } = done(
      await agentProposals.detail(person, id, agentWrites),
    ).proposal;
    done(await agentProposals.confirm(person, id, { seen }));
  };

  // A Team lead's integration reads the kiln's meter.
  const { meter } = done(
    await meters.save(planner, site, kiln, true, {
      name: "PG Firing hours",
      kind: "hours",
      unit: "hr",
    }),
  );
  const reading = (value: number) => ({
    kind: "meter_reading" as const,
    siteId: site,
    reading: {
      meter_id: meter.id,
      value,
      // It fires without a stop, and showed 200 when this began.
      recorded_at: new Date(start - (200 - value) * 60 * MINUTE),
    },
    reason: "Read from the kiln's controller",
    sources: [],
  });
  const gauge = await program("PG Kiln Gauge", "Team lead");
  const directReading = await gauge.write("recordMeterReading", reading(100));
  assert.ok(directReading.reading);
  const settledReading = await gauge.propose(reading(108));
  await confirm(settledReading);

  // A Technician's integration comments on a work order.
  const { detail } = done(
    await hum.workOrders.create(planner, site, {
      asset_id: kiln,
      location_id: null,
      title: "PG Kiln door leaks heat",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    }),
  );
  const workOrderId = detail.work_order.id;
  const about = { workOrderId, reason: "The log shows it twice", sources: [] };
  const words = (body: string, mentions: CommentMention[] = []) => ({
    body,
    mentions,
  });
  const watch = await program("PG Kiln Watch", "Technician");
  const post = async (body: string) => {
    const { comment } = await watch.write("commentOnWorkOrders", {
      ...about,
      kind: "comment",
      words: words(body),
    });
    assert.ok(comment);
    return comment.id;
  };
  const edit = (commentId: string, after: ReturnType<typeof words>) =>
    watch.propose({ ...about, kind: "comment_edit", commentId, words: after });
  /** A comment, and an edit of it that waits for a person. */
  const edited = async (body: string, after = words(`${body}, twice`)) => {
    const comment = await post(body);
    return { comment, id: await edit(comment, after) };
  };

  const posted = await watch.propose({
    ...about,
    kind: "comment",
    words: words("PG The seal looks burnt"),
  });
  await confirm(posted);
  const settled = await edited("PG Door gap is 4 mm");
  await confirm(settled.id);

  // Each edit below can't be saved for its own reason, and its comment's 15
  // minutes are over when Hum tries.
  await edited("PG Nobody decides this one");
  const withdrawn = await edited("PG Wrong kiln, sorry");
  done(
    await agentProposals.withdrawComment(
      watch.caller,
      workOrderId,
      withdrawn.comment,
    ),
  );
  const changed = await edited("PG Heat loss is 3 kW");
  const overtaking = await edit(changed.comment, words("PG It is 5 kW"));
  await confirm(overtaking);
  clock += 1;
  await confirm(changed.id);
  const byDemoted = await edited("PG Latch sticks");
  await confirm(byDemoted.id, demoted);
  const naming = await edited(
    "PG Ask someone about the latch",
    words("PG Ask @PG Yann Slip about it", [
      { kind: "person", id: leaver, label: "PG Yann Slip", at: 7 },
    ]),
  );
  await confirm(naming.id);
  const taken = await edited("PG Hinge is dry");
  await confirm(taken.id);
  await setRoles(demoted, ["Technician"], ["Viewer"]);
  await setRoles(leaver, ["Technician"], []);
  // A person's comment takes the id Hum would save that last edit under.
  done(
    await comments.post(
      technician,
      { table: "work_order", id: workOrderId },
      taken.id,
      words("PG I greased the hinge"),
      [],
    ),
  );
  clock += COMMENT_EDIT_MS + REVIEW_UNDO_GRACE_MS + MINUTE;
  // The reading, the comment, and seven edits; Hum settles nothing else here.
  assert.equal(await agentProposals.finalizeDue(), 9);

  // Still inside Undo when the plant is exported: Hum's clock runs 10 minutes
  // ahead, so nothing the later seeds do ends it.
  clock = Date.now() + 10 * MINUTE;
  const pending = await edited("PG Fan belt squeals");
  const pendingReading = await gauge.propose(reading(116));
  await confirm(pending.id);
  await confirm(pendingReading);
  // And nobody has decided these.
  await watch.propose({
    ...about,
    kind: "comment",
    words: words("PG Order a new seal?"),
  });
  await gauge.propose(reading(118));

  // A Planner's integration moves work on, and one that is only a Requester
  // sends requests, as a site that requires sign-in lets it.
  const scheduler = await program("PG Kiln Scheduler", "Planner");
  const plan = {
    kind: "status_move" as const,
    move: { kind: "plan" as const, from: "approved" as const },
    reason: "The crew is free",
    sources: [],
  };
  const { detail: second } = done(
    await hum.workOrders.create(planner, site, {
      asset_id: kiln,
      location_id: null,
      title: "PG Kiln car wheel squeaks",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    }),
  );
  await scheduler.write("moveWorkOrderStatus", {
    ...plan,
    workOrderId: second.work_order.id,
  });
  await scheduler.propose({ ...plan, workOrderId });
  await withActor(h.pool, admin, (tx) =>
    updateRecord(tx, "site", site, { request_sign_in_required: true }),
  );
  const desk = await program("PG Front Desk", "Requester");
  const request = (description: string) => ({
    kind: "request_create" as const,
    siteId: site,
    request: { asset_id: kiln, location_id: null, description },
    reason: "Asked at the desk",
    sources: [],
  });
  const directRequest = await desk.write(
    "sendAppRequest",
    request("PG The kiln hall is dark"),
  );
  await confirm(await desk.propose(request("PG The kiln door drags")), planner);
  await desk.propose(request("PG The kiln hall smells of gas"));

  // Viewer is a role an agent may hold, but nothing it proposes is allowed.
  const viewer = await program("PG Wall Screen", "Viewer");
  for (const call of [
    reading(120),
    { ...about, kind: "comment" as const, words: words("PG Hello") },
  ])
    assert.deepEqual(await viewer.send(call), { error: "role_refused" });

  return {
    site,
    workOrderId,
    meter: meter.id,
    asset: kiln,
    comment: settled.comment,
    reading: directReading.reading.id,
    request: directRequest.record_id,
    pendingEdit: pending.id,
    pendingReading,
    secrets: [watch, gauge, scheduler, desk, viewer].map((p) => p.secret),
    grants: [
      [watch.caller.agentId, "commentOnWorkOrders"],
      [gauge.caller.agentId, "recordMeterReading"],
      [desk.caller.agentId, "sendAppRequest"],
      [scheduler.caller.agentId, "moveWorkOrderStatus"],
    ] as const,
  };
}
