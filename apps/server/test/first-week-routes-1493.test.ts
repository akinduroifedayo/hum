import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  firstWeekProgress,
  firstWeekSteps,
  newReportChart,
  parseFirstWeek,
} from "@hum/session";
import {
  callHeaders,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;

const SAVED = [200, { saved: true }];
const NOT_FOUND = [404, { error: "not_found" }];
const BAD_REQUEST = [400, { error: "bad_request" }];

describe("the first week routes (#1493)", () => {
  let h: SyncHarness;
  let home: string;
  let ada: Headers;

  const call = async (
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<[number, unknown]> => {
    const res = await h.app.request(`http://hum.test/api${path}`, {
      method,
      headers: callHeaders(who),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return [res.status, await res.json()];
  };
  const bearer = async (person: string) =>
    h.bearer((await h.signIn(person)).token);
  /** Every route, with a request that is well formed. */
  const every = (): [string, string, unknown?][] => [
    ["GET", "/first-week"],
    ["PUT", "/first-week/steps/data", { skipped: true }],
    ["PUT", "/first-week/visibility", { hidden: true }],
    ["PUT", "/first-week/completion-seen", {}],
    ["POST", "/first-week/report-opened", { site_id: home, report_id: null }],
  ];
  const row = async () =>
    (await h.pool.query("SELECT * FROM first_week_list")).rows[0];
  const read = async () => {
    const [status, body] = await call(ada, "GET", "/first-week");
    assert.equal(status, 200, JSON.stringify(body));
    return parseFirstWeek(body);
  };
  async function report(owner: string, site: string): Promise<string> {
    const id = randomUUID();
    const definition = {
      charts: [newReportChart(randomUUID(), "backlog_count")],
    };
    const [status, body] = await call(
      await bearer(owner),
      "PUT",
      `/sites/${site}/reports/${id}`,
      { name: `Backlog ${id}`, revision: 0, definition },
    );
    assert.equal(status, 200, JSON.stringify(body));
    return id;
  }

  beforeEach(async () => {
    h = await startSyncHarness();
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    ada = await bearer(h.admin);
  });
  afterEach(() => h?.close());

  it("reads the list and saves each choice as the first Admin's own", async () => {
    const put = (path: string, body: unknown) =>
      call(ada, "PUT", `/first-week/${path}`, body);
    assert.deepEqual(await put("steps/labels", { skipped: true }), SAVED);
    assert.deepEqual(await put("visibility", { hidden: true }), SAVED);
    const list = await read();
    assert.equal(list.site_id, home);
    assert.equal(list.hidden, true);
    assert.equal(firstWeekProgress(list.steps).skipped, 1);
    assert.deepEqual(await put("steps/labels", { skipped: false }), SAVED);
    assert.deepEqual(await put("visibility", { hidden: false }), SAVED);
    const back = await read();
    assert.equal(back.hidden, false);
    assert.equal(firstWeekProgress(back.steps).skipped, 0);

    const { rows } = await h.pool.query(
      `SELECT DISTINCT created_by, source, actor_role FROM audit_entry
       WHERE table_name = 'first_week_list' AND action = 'update'`,
    );
    assert.deepEqual(rows, [
      { created_by: h.admin, source: "person", actor_role: "Admin" },
    ]);
  });

  it("marks the finished list as seen only once every step is done", async () => {
    const seen = () => call(ada, "PUT", "/first-week/completion-seen", {});
    assert.deepEqual(await seen(), [409, { error: "not_finished" }]);
    const done = Object.fromEntries(
      firstWeekSteps.map((step) => [
        step,
        {
          at: "2026-12-21T09:00:00.000Z",
          by_name: "Sam Sample",
          record_id: step === "report" ? null : randomUUID(),
        },
      ]),
    );
    await withActor(h.pool, "system:test", async (tx) =>
      updateRecord(tx, "first_week_list", (await row()).id, { done }),
    );
    assert.deepEqual(await seen(), SAVED);
    assert.equal((await read()).completion_seen, true);
  });

  it("refuses a step it doesn't know and a body it can't read", async () => {
    const wrong: [string, string, unknown][] = [
      ["PUT", "/first-week/steps/tour", { skipped: true }],
      ["PUT", "/first-week/steps/data", {}],
      ["PUT", "/first-week/steps/data", { skipped: "yes" }],
      ["PUT", "/first-week/visibility", []],
      ["PUT", "/first-week/visibility", { hidden: null }],
      ["POST", "/first-week/report-opened", { report_id: null }],
      ["POST", "/first-week/report-opened", { site_id: home }],
      [
        "POST",
        "/first-week/report-opened",
        { site_id: "home", report_id: null },
      ],
      [
        "POST",
        "/first-week/report-opened",
        { site_id: home, report_id: "backlog" },
      ],
    ];
    for (const [method, path, body] of wrong)
      assert.deepEqual(
        await call(ada, method, path, body),
        BAD_REQUEST,
        `${path} ${JSON.stringify(body)}`,
      );
    assert.equal((await row()).version, 1);
  });

  it("answers the same for a report that is missing and one the first Admin can't read", async () => {
    const depot = (await h.createSite("Example Depot", [])).id;
    const second = await h.person("Second Admin", "Admin");
    const opened = (site_id: string, report_id: string | null) =>
      call(ada, "POST", "/first-week/report-opened", { site_id, report_id });
    const theirs = await report(second, home);
    assert.deepEqual(await opened(home, theirs), NOT_FOUND);
    assert.deepEqual(await opened(home, randomUUID()), NOT_FOUND);
    assert.deepEqual(await opened(depot, null), NOT_FOUND);
    assert.deepEqual((await row()).done, {});

    const mine = await report(h.admin, home);
    assert.deepEqual(await opened(home, mine), SAVED);
    assert.equal((await row()).done.report.record_id, mine);
    // Once theirs is kept, an unreadable one still says nothing about itself.
    assert.deepEqual(await opened(home, theirs), NOT_FOUND);
    assert.deepEqual(await opened(home, null), SAVED);
    assert.equal((await row()).done.report.record_id, mine);
  });

  it("refuses every key, one acting for the first Admin and one of a service included", async () => {
    const before = await row();
    for (const acts_for_id of [h.admin, null]) {
      const [status, body] = await call(ada, "POST", "/agents", {
        name: acts_for_id ? "Example Agent" : "Example Integration",
        acts_for_id,
        sites: [{ site_id: home, roles: ["Admin"] }],
        company_role: null,
      });
      assert.equal(status, 201, JSON.stringify(body));
      const key = {
        authorization: `Bearer ${(body as { key: { key: string } }).key.key}`,
      };
      for (const [method, path, sent] of every()) {
        const [refused, why] = await call(key, method, path, sent);
        assert.equal(refused, 403, `${method} ${path}`);
        assert.equal((why as { error: string }).error, "person_only");
      }
    }
    assert.deepEqual(await row(), before);
  });

  it("finds no list for anyone else, signed in or not", async () => {
    const before = await row();
    const second = await h.person("Second Admin", "Admin");
    const viewer = await h.person("Vera Viewer");
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: home,
        person_id: viewer,
        roles: ["Viewer"],
      });
    });
    const [status, guest] = await call(ada, "POST", `/sites/${home}/guests`, {
      name: "Cam Contractor",
      email: "cam@example.test",
      ends_on: "2099-12-31",
    });
    assert.equal(status, 201);
    const { token } = (guest as { link: { token: string } }).link;
    const [joined, contractor] = await call({}, "POST", `/links/${token}`, {
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    });
    assert.equal(joined, 200, JSON.stringify(contractor));
    for (const who of [
      await bearer(second),
      await bearer(viewer),
      h.bearer((contractor as { token: string }).token),
    ]) {
      for (const [method, path, body] of every())
        assert.deepEqual(
          await call(who, method, path, body),
          NOT_FOUND,
          `${method} ${path}`,
        );
    }
    for (const [method, path, body] of every())
      assert.deepEqual(await call({}, method, path, body), [
        401,
        { error: "signed_out" },
      ]);
    assert.deepEqual(await row(), before);
  });

  it("reads the first Admin's access again on every call", async () => {
    const second = await bearer(await h.person("Second Admin", "Admin"));
    assert.equal((await call(ada, "GET", "/first-week"))[0], 200);
    const { rows } = await h.pool.query(
      "SELECT company_role FROM person WHERE id = $1",
      [h.admin],
    );
    assert.equal(rows[0].company_role, "Admin");
    // Same session, now only a Viewer at the site.
    await withActor(h.pool, h.admin, async (tx) => {
      const member = await tx.client.query(
        "SELECT id FROM site_member WHERE person_id = $1",
        [h.admin],
      );
      await updateRecord(tx, "site_member", member.rows[0].id, {
        roles: ["Viewer"],
      });
      await updateRecord(tx, "person", h.admin, { company_role: null });
    });
    for (const [method, path, body] of every())
      assert.deepEqual(await call(ada, method, path, body), NOT_FOUND);

    await call(second, "POST", `/people/${h.admin}/end-access`, {});
    for (const [method, path, body] of every())
      assert.equal((await call(ada, method, path, body))[0], 401);
  });
});
