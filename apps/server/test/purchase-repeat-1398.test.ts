import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import { purchasePhoneData } from "./purchase-phone-data.ts";

type Sent = {
  error?: string;
  request?: {
    id: string;
    status: string;
    terms: { stock_units: number } | null;
    order: { id: string } | null;
  };
};

test("a purchase request sent again with its draft's operation id is saved once", async (t) => {
  const { h, site, other, buyer, editor, reviewer, fixture } =
    await purchasePhoneData();
  t.after(() => h.close());
  const root = `/api/sites/${site.id}/purchase-requests`;
  const post = async (person: string, path: string, body: object) => {
    const response = await h.app.request(`http://hum.test${path}`, {
      method: "POST",
      headers: {
        ...h.bearer((await h.signIn(person)).token),
        origin: "https://hum.example.test",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as Sent };
  };
  const draft = (operation_id?: unknown, units = 8) => ({
    ...(operation_id !== undefined && { operation_id }),
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units,
    jobs: [{ work_order_id: fixture.job.id, units: 2 }],
  });
  const count = async (table: string) =>
    Number(
      (await h.pool.query(`SELECT count(*) FROM ${table}`)).rows[0]?.count,
    );
  const saved = (answer: Awaited<ReturnType<typeof post>>) => {
    assert.equal(answer.status, 201, JSON.stringify(answer.body));
    assert.ok(answer.body.request);
    return answer.body.request;
  };

  const operation = randomUUID();
  const first = saved(await post(buyer, root, draft(operation)));
  assert.equal(
    saved(await post(buyer, root, draft(operation.toUpperCase()))).id,
    first.id,
  );
  assert.equal(await count("purchase_request"), 1);
  assert.equal(await count("purchase_request_job"), 1);
  assert.equal(await count("purchase_history"), 1);

  // The same draft again after its units changed is still the same draft.
  const changed = saved(await post(buyer, root, draft(operation, 30)));
  assert.equal(changed.id, first.id);
  assert.deepEqual(changed.terms, first.terms);

  const together = randomUUID();
  const answers = await Promise.all(
    [1, 2, 3].map(() => post(buyer, root, draft(together))),
  );
  const ids = new Set(answers.map((answer) => saved(answer).id));
  assert.equal(ids.size, 1);
  assert.ok(!ids.has(first.id), "a new draft is a new request");
  assert.equal(await count("purchase_request"), 2);

  // Nobody else can claim or read it by its operation id.
  assert.deepEqual(await post(editor, root, draft(operation)), {
    status: 409,
    body: { error: "receipt_conflict" },
  });
  assert.equal(
    (
      await post(
        buyer,
        `/api/sites/${other.id}/purchase-requests`,
        draft(operation),
      )
    ).status,
    404,
  );
  for (const malformed of ["", "draft", 7, null])
    assert.equal((await post(buyer, root, draft(malformed))).status, 400);
  assert.equal(await count("purchase_request"), 2);

  // A repeat answers with the request as it is now, whatever happened since.
  const { version } = (
    await h.pool.query<{ version: number }>(
      "SELECT version FROM purchase_request WHERE id = $1",
      [first.id],
    )
  ).rows[0] ?? { version: 0 };
  assert.equal(
    (
      await post(reviewer, `${root}/${first.id}/decision`, {
        version,
        decision: "approve",
      })
    ).status,
    200,
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, { last_price: null }),
  );
  const late = saved(await post(buyer, root, draft(operation)));
  assert.equal(late.id, first.id);
  assert.equal(late.status, "approved");
  assert.equal(await count("purchase_request"), 2);

  // An app that sends no operation id still saves each submit.
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, { last_price: "60.00" }),
  );
  saved(await post(buyer, root, draft()));
  saved(await post(buyer, root, draft()));
  assert.equal(await count("purchase_request"), 4);
});

test("a direct item sent again with its draft's operation id is saved once", async (t) => {
  const { h, site, buyer, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  assert.ok(h.purchasing);
  const input = {
    operation_id: randomUUID(),
    part_bin_id: null,
    destination: {
      line_kind: "item" as const,
      part_id: fixture.part.id,
      work_order_id: fixture.job.id,
    },
    part_vendor_id: fixture.first.id,
    units: 2,
    jobs: [],
  };
  const answers = await Promise.all([
    h.purchasing.submit(buyer, site.id, input),
    h.purchasing.submit(buyer, site.id, input),
  ]);
  const ids = answers.map((answer) => {
    assert.ok("request" in answer, JSON.stringify(answer));
    return answer.request.id;
  });
  assert.equal(ids[0], ids[1]);
  assert.equal(
    (await h.pool.query("SELECT id FROM purchase_request")).rowCount,
    1,
  );
});
