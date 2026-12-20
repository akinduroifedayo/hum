import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { parsePartUsage, partUsagePath } from "@hum/session";
import { createConflictsService } from "../src/conflicts.ts";
import { postLiveBinCount } from "../src/part-count-posting.ts";
import { applyPartMovement } from "../src/part-movements.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("a live count posts once to the bin and cost book and holds stale or large changes", async (t) => {
  let now = Date.now();
  const h = await startSyncHarness({ now: () => now });
  t.after(() => h.close());
  const counter = await h.person("Example counter");
  const supervisor = await h.person("Example supervisor");
  const site = await h.createSite(
    "Example count site",
    [counter, supervisor],
    ["Storekeeper", "Supervisor"],
  );
  const f = await withActor(h.pool, h.admin, async (tx) => {
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Store",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      name: "Shelf",
    });
    const part = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Seal",
      stock_unit: "each",
    });
    const stock = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      bin_id: bin.id,
      part_id: part.id,
      on_hand: 10,
    });
    const ledger = await createRecord(tx, "part_site_cost", {
      site_id: site.id,
      part_id: part.id,
      currency: site.currency,
      on_hand: 10,
      stock_value: 40,
      average_cost: 4,
      has_cost_basis: true,
    });
    return { stock, ledger, part, room };
  });
  const read = async () =>
    (
      await h.pool.query<{
        balance_version: number;
        on_hand: string;
        book_quantity: string;
        stock_value: string;
        variance: string;
        last_completed_count_at: Date | null;
      }>(
        `SELECT coalesce((b.field_versions ->> 'on_hand')::int, 0) AS balance_version,
    b.on_hand, b.last_completed_count_at, l.on_hand AS book_quantity, l.stock_value, l.variance
    FROM part_bin b JOIN part_site_cost l ON l.id = $2 WHERE b.id = $1`,
        [f.stock.id, f.ledger.id],
      )
    ).rows[0];
  const opening = await read();
  assert.ok(opening);
  const input = {
    id: randomUUID(),
    bin: f.stock.id,
    countedAt: new Date(),
    balanceVersion: opening.balance_version,
    quantity: 8_000n,
    reason: "Found eight seals",
  };
  const post = (count: typeof input) =>
    withActor(h.appPool, counter, (tx) => postLiveBinCount(tx, site.id, count));
  const pair = await Promise.all([post(input), post(input)]);
  assert.deepEqual(
    pair.map((result) => "outcome" in result && result.outcome),
    ["posted", "posted"],
  );
  const token = (await h.signIn(counter)).token;
  const repeated = await h.app.request(
    `http://hum.test/api/sites/${site.id}/part-bins/${f.stock.id}/counts`,
    {
      method: "POST",
      headers: {
        ...h.bearer(token),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify({
        id: input.id,
        counted_at: input.countedAt.toISOString(),
        balance_version: input.balanceVersion,
        quantity: "8.000",
        reason: input.reason,
      }),
    },
  );
  assert.equal(repeated.status, 200);
  assert.deepEqual(await repeated.json(), { outcome: "posted", id: input.id });
  const posted = await read();
  assert.ok(posted);
  assert.deepEqual(
    {
      onHand: posted.on_hand,
      costQuantity: posted.book_quantity,
      value: posted.stock_value,
      variance: posted.variance,
      at: posted.last_completed_count_at,
    },
    {
      onHand: "8.000",
      costQuantity: "8.000",
      value: "32.0000",
      variance: "8.0000",
      at: input.countedAt,
    },
  );
  assert.equal(
    (await h.pool.query("SELECT 1 FROM part_bin_count")).rowCount,
    1,
  );
  assert.deepEqual(await post({ ...input, quantity: 9_000n }), {
    error: "id_taken",
  });
  assert.deepEqual(
    await post({ ...input, id: randomUUID(), quantity: 7_000n }),
    { outcome: "recount" },
  );

  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site.id, {
      count_approval_threshold: "4.0000",
    }),
  );
  assert.deepEqual(
    await post({
      ...input,
      id: randomUUID(),
      balanceVersion: posted.balance_version,
      quantity: 7_000n,
    }),
    {
      outcome: "approval_required",
      adjustment: -1000n,
      adjustmentValue: 40_000n,
      requiresApproval: true,
    },
  );
  assert.deepEqual(await read(), posted);
  assert.equal(
    (await h.pool.query("SELECT 1 FROM part_bin_count")).rowCount,
    1,
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site.id, { count_approval_threshold: null }),
  );
  const issueId = randomUUID();
  const issued = await withActor(h.appPool, counter, (tx) =>
    applyPartMovement(tx, site.id, {
      kind: "issue",
      id: issueId,
      bin: f.stock.id,
      order: null,
      asset: null,
      checkpoint: null,
      centre: "Consumables",
      reason: "Measured issue",
      quantity: 9000,
      seen: 8000,
    }),
  );
  assert.ok(!("error" in issued), JSON.stringify(issued));
  assert.equal(issued.on_hand, -1);
  const negative = await read();
  assert.ok(negative);
  const recovery = await post({
    ...input,
    id: randomUUID(),
    countedAt: new Date(),
    balanceVersion: negative.balance_version,
    quantity: 0n,
    reason: "Empty shelf verified",
  });
  assert.equal("outcome" in recovery && recovery.outcome, "posted");
  const restored = await read();
  assert.equal(restored?.on_hand, "0.000");
  assert.equal(restored?.stock_value, "0.0000");
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT remaining FROM part_issue_hole WHERE id = $1",
        [issueId],
      )
    ).rows,
    [{ remaining: "0.000" }],
  );

  assert.equal(
    (await h.pool.query("SELECT 1 FROM part_bin_count")).rowCount,
    2,
  );
  assert.ok(restored?.last_completed_count_at);
  const observed = new Date(restored.last_completed_count_at.getTime() + 1000);
  const returnedAt = new Date(observed.getTime() + 6 * 60 * 1000);
  const returned = await withActor(h.appPool, counter, (tx) =>
    applyPartMovement(
      tx,
      site.id,
      {
        kind: "return",
        id: randomUUID(),
        issue: issueId,
        quantity: 2000,
        seen: 0,
      },
      { madeAt: returnedAt, offline: true },
    ),
  );
  assert.ok(!("error" in returned), JSON.stringify(returned));
  assert.equal(returned.on_hand, 2);
  const lateCount = {
    ...input,
    id: randomUUID(),
    countedAt: observed,
    balanceVersion: restored.balance_version,
    reason: "Count made before stock came back",
    quantity: 1000n,
  };
  assert.deepEqual(await post({ ...lateCount, countedAt: returnedAt }), {
    outcome: "recount",
  });
  assert.equal((await read())?.on_hand, "2.000");
  const replayed = await post(lateCount);
  assert.equal("outcome" in replayed && replayed.outcome, "posted");
  assert.equal((await read())?.on_hand, "3.000");
  assert.equal((await read())?.stock_value, "12.0000");
  assert.equal(
    (await h.pool.query("SELECT 1 FROM part_bin_count")).rowCount,
    3,
  );

  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site.id, { count_approval_threshold: "4.0000" }),
  );
  const afterReplay = await read();
  assert.ok(afterReplay);
  const proposed = {
    id: randomUUID(),
    counted_at: new Date(returnedAt.getTime() + 1000).toISOString(),
    balance_version: afterReplay.balance_version,
    quantity: "2.000",
    reason: "Physical count requires a supervisor",
  };
  const queue = async (body: typeof proposed, bearer = token) =>
    h.app.request(
      `http://hum.test/api/sites/${site.id}/part-bins/${f.stock.id}/counts`,
      {
        method: "POST",
        headers: {
          ...h.bearer(bearer),
          "content-type": "application/json",
          origin: "https://hum.example.test",
        },
        body: JSON.stringify(body),
      },
    );
  const held = await queue(proposed);
  assert.equal(held.status, 202, await held.clone().text());
  const pending = (await held.json()) as { review_id: string };
  assert.deepEqual(await (await queue(proposed)).json(), pending);
  assert.deepEqual(await read(), afterReplay);

  const counterSession = {
    ...(await h.signIn(counter)),
    client: "phone" as const,
  };
  const supervisorSession = {
    ...(await h.signIn(supervisor)),
    client: "phone" as const,
  };
  const decide = async (
    identity: typeof counterSession,
    record: string,
    fields:
      | { kind: "accept"; seen: number }
      | { kind: "reject"; reason: string },
  ) =>
    (
      await h.sync.push(identity, [
        {
          change_id: randomUUID(),
          site_id: site.id,
          table: "sync_conflict",
          record_id: record,
          op: "command",
          made_at: new Date(now).toISOString(),
          made_offline: false,
          base: {},
          fields,
        },
      ])
    )[0];
  assert.equal(
    (
      await decide(counterSession, pending.review_id, {
        kind: "accept",
        seen: 0,
      })
    )?.outcome,
    "refused",
  );
  assert.equal(
    (
      await decide(supervisorSession, pending.review_id, {
        kind: "accept",
        seen: 0,
      })
    )?.outcome,
    "applied",
  );
  assert.deepEqual(await read(), afterReplay);
  now += REVIEW_UNDO_GRACE_MS + 1;
  assert.equal(await h.sync.finalizeDue(), 1);
  assert.equal(await h.sync.finalizeDue(), 0);
  const confirmed = await read();
  assert.ok(confirmed);
  assert.equal(confirmed.on_hand, "2.000");

  const rejected = await queue({
    ...proposed,
    id: randomUUID(),
    quantity: "1.000",
    balance_version: confirmed.balance_version,
  });
  assert.equal(rejected.status, 202);
  const rejectedReview = (await rejected.json()) as { review_id: string };
  assert.equal(
    (
      await decide(supervisorSession, rejectedReview.review_id, {
        kind: "reject",
        reason: "Please recount the shelf",
      })
    )?.outcome,
    "applied",
  );
  now += REVIEW_UNDO_GRACE_MS + 1;
  assert.equal(await h.sync.finalizeDue(), 1);
  assert.deepEqual(await read(), confirmed);

  // Reconnect sends an earlier physical issue after the count has posted.
  assert.ok(confirmed?.last_completed_count_at);
  const lastCountAt = confirmed.last_completed_count_at.getTime();
  const offlineIssue = {
    kind: "issue" as const,
    id: randomUUID(),
    bin: f.stock.id,
    order: null,
    asset: null,
    checkpoint: null,
    centre: "Consumables",
    reason: "Taken offline before the posted count",
    quantity: 1000,
    seen: null,
  };
  const syncIssue = (id: string, madeAt: Date) =>
    withActor(h.appPool, counter, (tx) =>
      applyPartMovement(
        tx,
        site.id,
        { ...offlineIssue, id },
        {
          madeAt,
          offline: true,
          deviceId: counterSession.device_id,
        },
      ),
    );
  const before = new Date(lastCountAt - 6 * 60_000);
  const absorbed = await syncIssue(offlineIssue.id, before);
  assert.ok(!("error" in absorbed), JSON.stringify(absorbed));
  assert.equal(absorbed.on_hand, Number(confirmed.on_hand));
  assert.equal(absorbed.movement.amount, "4.0000");
  assert.equal(absorbed.movement.variance, "-4.0000");
  assert.equal(typeof absorbed.movement.counted_in_id, "string");
  const afterPreCount = await read();
  assert.equal(afterPreCount?.stock_value, confirmed.stock_value);
  assert.equal(afterPreCount?.book_quantity, confirmed.book_quantity);
  assert.equal(Number(afterPreCount?.variance), Number(confirmed.variance) - 4);
  const retry = await syncIssue(offlineIssue.id, before);
  assert.ok(!("error" in retry));
  assert.equal(retry.fresh, false);
  assert.deepEqual(await read(), afterPreCount);

  const returnedBefore = await withActor(h.appPool, counter, (tx) =>
    applyPartMovement(
      tx,
      site.id,
      {
        kind: "return",
        id: randomUUID(),
        issue: offlineIssue.id,
        quantity: 1000,
        seen: 0,
      },
      { madeAt: new Date(lastCountAt - 5 * 60_000 - 1), offline: true },
    ),
  );
  assert.ok(!("error" in returnedBefore), JSON.stringify(returnedBefore));
  assert.equal(returnedBefore.movement.amount, "4.0000");
  assert.equal(returnedBefore.movement.variance, "4.0000");
  assert.equal(
    returnedBefore.movement.counted_in_id,
    absorbed.movement.counted_in_id,
  );
  assert.deepEqual(await read(), confirmed);

  const historyResponse = await h.app.request(
    partUsagePath(site.id, f.part.id, {
      storeroom: f.room.id,
      from: new Date(lastCountAt - 6 * 60_000).toISOString(),
      until: new Date(lastCountAt - 5 * 60_000).toISOString(),
      mode: "usage",
    }),
    { headers: h.bearer(counterSession.token) },
  );
  assert.equal(historyResponse.status, 200);
  const history = parsePartUsage(await historyResponse.json());
  assert.deepEqual(history.usage, {
    issued: "1.000",
    returned: "1.000",
    netUsed: "0.000",
  });
  assert.deepEqual(
    history.movements.map((entry) => [
      entry.kind,
      entry.countedInId,
      entry.amount,
    ]),
    [
      ["return", absorbed.movement.counted_in_id, "4.0000"],
      ["issue", absorbed.movement.counted_in_id, "4.0000"],
    ],
  );
  assert.deepEqual(await read(), confirmed);

  const later = await syncIssue(
    randomUUID(),
    new Date(lastCountAt + 6 * 60_000),
  );
  assert.ok(!("error" in later), JSON.stringify(later));
  assert.equal(later.on_hand, Number(confirmed.on_hand) - 1);
  assert.equal(later.needs_count, false);
  assert.equal(later.movement.counted_in_id, undefined);

  const uncertainId = randomUUID();
  const uncertain = await syncIssue(
    uncertainId,
    new Date(lastCountAt + 5 * 60_000),
  );
  assert.ok(!("error" in uncertain), JSON.stringify(uncertain));
  assert.equal(uncertain.on_hand, Number(confirmed.on_hand) - 2);
  assert.equal(uncertain.needs_count, true);
  assert.equal(uncertain.movement.counted_in_id, undefined);
  const pendingTiming = (
    await h.pool.query<{ id: string; fields: Record<string, string> }>(
      `SELECT c.id, ch.payload -> 'fields' AS fields FROM sync_conflict c
       JOIN sync_change ch ON ch.change_id = c.change_id
       WHERE c.site_id = $1 AND c.late_reason = 'count_timing'`,
      [site.id],
    )
  ).rows;
  assert.equal(pendingTiming.length, 1);
  assert.equal(pendingTiming[0]?.fields.movement_quantity, "1.000");
  assert.equal(
    pendingTiming[0]?.fields.counted_at,
    new Date(lastCountAt).toISOString(),
  );
  const uncertainBalance = await read();
  await syncIssue(uncertainId, new Date(lastCountAt + 5 * 60_000));
  const timingReviewId = pendingTiming[0]?.id ?? "";
  assert.equal(
    (await decide(counterSession, timingReviewId, { kind: "accept", seen: 0 }))
      ?.outcome,
    "refused",
  );
  assert.equal(
    (
      await decide(supervisorSession, timingReviewId, {
        kind: "accept",
        seen: 0,
      })
    )?.outcome,
    "applied",
  );
  now += REVIEW_UNDO_GRACE_MS + 1;
  assert.equal(await h.sync.finalizeDue(), 1);
  assert.deepEqual(await read(), uncertainBalance);
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT resolution, undo_until FROM sync_conflict WHERE id = $1",
        [timingReviewId],
      )
    ).rows,
    [{ resolution: "noted", undo_until: null }],
  );

  // The count was taken before a real return. Rejection compensates only
  // the posted count after Undo, leaving the returned unit in the ledger.
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site.id, { count_approval_threshold: null }),
  );
  const countAt = new Date(lastCountAt + 30 * 60_000);
  const returnedAfterCount = await withActor(h.appPool, counter, (tx) =>
    applyPartMovement(
      tx,
      site.id,
      {
        kind: "return",
        id: randomUUID(),
        issue: uncertainId,
        quantity: 1000,
        seen: 0,
      },
      { madeAt: new Date(countAt.getTime() + 6 * 60_000), offline: true },
    ),
  );
  assert.ok(
    !("error" in returnedAfterCount),
    JSON.stringify(returnedAfterCount),
  );
  const beforeLatePosting = await read();
  assert.ok(beforeLatePosting);
  const replayedBody = {
    ...proposed,
    id: randomUUID(),
    counted_at: countAt.toISOString(),
    balance_version: uncertainBalance?.balance_version ?? -1,
    quantity: "1.000",
  };
  const postedLate = await queue(replayedBody);
  assert.equal(postedLate.status, 200, await postedLate.clone().text());
  const withCount = await read();
  assert.equal(withCount?.on_hand, "2.000");
  assert.equal((await queue(replayedBody)).status, 200);
  const reviews = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM sync_conflict WHERE record_id = $1 AND late_reason = 'count_replayed'",
      [replayedBody.id],
    )
  ).rows;
  assert.equal(reviews.length, 1);
  const replayReview = reviews[0]?.id ?? "";
  const reject = {
    kind: "reject" as const,
    reason: "The physical count was incorrect",
  };
  assert.equal(
    (await decide(counterSession, replayReview, reject))?.outcome,
    "refused",
  );
  assert.equal(
    (await decide(supervisorSession, replayReview, reject))?.outcome,
    "applied",
  );
  assert.deepEqual(await read(), withCount);
  now += REVIEW_UNDO_GRACE_MS + 1;
  assert.equal(await h.sync.finalizeDue(), 1);
  assert.equal(await h.sync.finalizeDue(), 0);
  const reversed = await read();
  assert.deepEqual(
    { ...reversed, balance_version: beforeLatePosting.balance_version },
    beforeLatePosting,
  );
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT adjustment, reason, reviewer_id FROM part_bin_count_reversal WHERE count_id = $1",
        [replayedBody.id],
      )
    ).rows,
    [{ adjustment: "-1.000", reason: reject.reason, reviewer_id: supervisor }],
  );
  assert.equal(
    (
      await h.pool.query("SELECT 1 FROM part_bin_count WHERE id = $1", [
        replayedBody.id,
      ])
    ).rowCount,
    1,
  );
  const activity = await h.app.request(
    `http://hum.test/api/sites/${site.id}/audit?table=part&record=${f.part.id}`,
    { headers: h.bearer((await h.signIn(supervisor)).token) },
  );
  assert.equal(activity.status, 200);
  const { entries } = (await activity.json()) as {
    entries: { action: string; fields: { after: string }[] }[];
  };
  for (const [action, reason] of [
    ["Count recorded", replayedBody.reason],
    ["Count reversed", reject.reason],
  ]) {
    assert.ok(
      entries.some(
        (entry) =>
          entry.action === action &&
          entry.fields.some((field) => field.after === reason),
      ),
      `Activity includes ${action} with its saved reason`,
    );
  }
  const admin = h.bearer((await h.signIn(h.admin)).token);
  const trail = new Map<string, string>();
  for (let cursor: string | null = ""; cursor !== null; ) {
    const page = await h.app.request(
      `http://hum.test/api/sites/${site.id}/audit?cursor=${encodeURIComponent(cursor)}`,
      { headers: admin },
    );
    assert.equal(page.status, 200);
    const body = (await page.json()) as {
      entries: { id: string; action: string }[];
      nextCursor: string | null;
    };
    for (const entry of body.entries) trail.set(entry.id, entry.action);
    cursor = body.nextCursor;
  }
  const actionsOn = async (review: string) =>
    (
      await h.pool.query<{ id: string }>(
        "SELECT id::text FROM audit_entry WHERE table_name = 'sync_conflict' AND record_id = $1 ORDER BY audit_entry.id",
        [review],
      )
    ).rows.flatMap(({ id }) => trail.get(id) ?? []);
  assert.deepEqual(await actionsOn(rejectedReview.review_id), [
    "Count adjustment awaiting approval",
    "Count adjustment rejected",
  ]);
  // A count that really arrived late still says so.
  assert.deepEqual(await actionsOn(replayReview), [
    "Late entry received",
    "Late entry rejected",
  ]);
  const refusedReplay = await queue(replayedBody);
  assert.equal(refusedReplay.status, 409);
  assert.deepEqual(await refusedReplay.json(), { outcome: "rejected" });

  assert.ok(reversed);
  const offlineCount = {
    change_id: randomUUID(),
    table: "part_bin_count",
    op: "create" as const,
    record_id: randomUUID(),
    site_id: site.id,
    made_at: new Date(now + 60 * 60_000).toISOString(),
    made_offline: true,
    base: {},
    fields: {
      part_bin_id: f.stock.id,
      balance_version: reversed.balance_version,
      quantity: "10",
      reason: "Technician counted offline",
    },
  };
  const technician = await h.person("Example count technician");
  const viewer = await h.person("Example count viewer");
  await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: technician,
      roles: ["Technician"],
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: viewer,
      roles: ["Viewer"],
    });
  });
  const viewerTransport = h.httpTransport((await h.signIn(viewer)).token);
  const denied = await viewerTransport.push({
    changes: [{ ...offlineCount, change_id: randomUUID() }],
  });
  assert.equal(denied.receipts[0]?.outcome, "refused");
  assert.deepEqual(await read(), reversed);
  const technicianToken = (await h.signIn(technician)).token;
  const transport = h.httpTransport(technicianToken);
  const push = async () =>
    (await transport.push({ changes: [offlineCount] })).receipts[0];
  const firstCountReceipt = await push();
  assert.equal(
    firstCountReceipt?.outcome,
    "applied",
    JSON.stringify(firstCountReceipt),
  );
  const replay = await push();
  assert.equal(replay?.replayed, true);
  assert.equal((await read())?.on_hand, "10.000");
  assert.deepEqual(
    (
      await h.pool.query("SELECT id FROM part_bin_count WHERE id = $1", [
        offlineCount.record_id,
      ])
    ).rows,
    [{ id: offlineCount.record_id }],
  );
  // Simulate a committed POST whose response never reached the phone.
  const beforeLostReply = await read();
  assert.ok(beforeLostReply);
  const lostReplyCount = {
    ...offlineCount,
    change_id: randomUUID(),
    record_id: randomUUID(),
    made_at: new Date(Date.parse(offlineCount.made_at) + 60_000).toISOString(),
    fields: {
      ...offlineCount.fields,
      balance_version: beforeLostReply.balance_version,
      quantity: "9.5",
    },
  };
  const sent = await queue(
    {
      id: lostReplyCount.record_id,
      counted_at: lostReplyCount.made_at,
      balance_version: lostReplyCount.fields.balance_version,
      quantity: lostReplyCount.fields.quantity,
      reason: lostReplyCount.fields.reason,
    },
    technicianToken,
  );
  assert.equal(sent.status, 200, await sent.clone().text());
  const afterLostReply = await read();
  assert.equal(afterLostReply?.on_hand, "9.500");
  const receipt = (await transport.push({ changes: [lostReplyCount] }))
    .receipts[0];
  assert.equal(receipt?.outcome, "applied", JSON.stringify(receipt));
  assert.deepEqual(await read(), afterLostReply);
  assert.equal(
    (
      await h.pool.query("SELECT id FROM part_bin_count WHERE id = $1", [
        lostReplyCount.record_id,
      ])
    ).rowCount,
    1,
  );
});

test("a held discrepancy shows the cost variance it was judged on, and only to people who may see part costs", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const counter = await h.person("Example counter");
  const supervisor = await h.person("Example supervisor");
  const requester = await h.person("Example requester");
  const site = await h.createSite(
    "Example variance site",
    [supervisor],
    ["Supervisor"],
  );
  const { stock, ledger } = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [counter, "Storekeeper"],
      [requester, "Requester"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Store",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      name: "Shelf",
    });
    const part = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Seal",
      stock_unit: "each",
    });
    const stock = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      bin_id: bin.id,
      part_id: part.id,
      on_hand: 10,
    });
    const ledger = await createRecord(tx, "part_site_cost", {
      site_id: site.id,
      part_id: part.id,
      currency: site.currency,
      on_hand: 10,
      stock_value: 80,
      average_cost: 8,
      has_cost_basis: true,
    });
    await updateRecord(tx, "site", site.id, {
      count_approval_threshold: "10.0000",
    });
    return { stock, ledger };
  });
  const held = await withActor(h.appPool, counter, (tx) =>
    postLiveBinCount(
      tx,
      site.id,
      {
        id: randomUUID(),
        bin: stock.id,
        countedAt: new Date(),
        balanceVersion: 0,
        quantity: 8_000n,
        reason: "Two seals missing",
      },
      { deviceId: randomUUID() },
    ),
  );
  assert.equal("outcome" in held && held.outcome, "awaiting_approval");
  // A later price never restates what the count was judged on.
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_site_cost", ledger.id, {
      stock_value: 90,
      average_cost: 9,
    }),
  );
  const conflicts = createConflictsService({ pool: h.appPool });
  const session = async (person: string) => ({
    ...(await h.signIn(person)),
    client: "phone" as const,
  });
  const onWeb = async (person: string) => {
    const view = await conflicts.list(await session(person), site.id);
    return "error" in view ? view : view.review.map(({ row }) => row);
  };
  const onPhone = async (person: string) => {
    const pull = await h.sync.pull(await session(person), { cursors: {} });
    return pull.pages
      .flatMap((page) => page.rows)
      .filter(({ table }) => table === "sync_conflict")
      .map(({ row }) => row);
  };
  const variance = { amount: "16.0000", currency: site.currency };
  for (const read of [onWeb, onPhone]) {
    const rows = await read(supervisor);
    assert.ok(Array.isArray(rows));
    assert.deepEqual(
      rows.map((row) => row.cost_variance),
      [variance],
    );
  }
  // Nor does a later currency, on the site or on its cost book.
  await withActor(h.pool, h.admin, async (tx) => {
    const currency = site.currency === "EUR" ? "USD" : "EUR";
    await updateRecord(tx, "site", site.id, { currency });
    await updateRecord(tx, "part_site_cost", ledger.id, { currency });
  });
  for (const read of [onWeb, onPhone]) {
    const rows = await read(supervisor);
    assert.ok(Array.isArray(rows));
    assert.deepEqual(
      rows.map((row) => row.cost_variance),
      [variance],
    );
  }
  // A company role in another organisation never reads this site's entries.
  const outsider = await withActor(h.pool, h.admin, async (tx) => {
    const other = await createRecord(tx, "organisation", {
      name: "Example other organisation",
    });
    return createRecord(tx, "person", {
      organisation_id: other.id,
      name: "Example outside admin",
      company_role: "Admin",
    });
  });
  assert.deepEqual(
    await conflicts.list(
      { ...(await session(supervisor)), person_id: outsider.id },
      site.id,
    ),
    { error: "not_found" },
  );
  // No cost access: a requester reads no site record, and a marker names no entry.
  assert.deepEqual(await onWeb(requester), { error: "not_found" });
  assert.doesNotMatch(
    JSON.stringify(await onPhone(requester)),
    /cost_variance|16\.0000|8\.0000/,
  );
});
