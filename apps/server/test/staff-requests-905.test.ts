import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type LabelRef,
  labelToken,
  type NewRequest,
  permissions,
  type Role,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import {
  count,
  PASSWORD,
  type SignedIn,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Roles rule 7, *Staff send requests too* (#905): a person with a staff role
// at a site, there or at company level, sends a request in Hum at any site,
// signed in, outside the open request link limits. A Viewer and a contractor
// guest may not; a Requester keeps their rules and limits.

const STAFF: readonly Role[] = [
  "Technician",
  "Team lead",
  "Planner",
  "Storekeeper",
  "Supervisor",
  "Manager",
  "Admin",
];

interface Plant {
  id: string;
  asset: LabelRef;
  location: LabelRef;
}

let h: SyncHarness;
let open: Plant;
let signIn: Plant;
let openLimited: Plant;
let signInLimited: Plant;
const atSite = new Map<Role, SignedIn>();
const atCompany = new Map<Role, SignedIn>();
let viewer: SignedIn;
let companyViewer: SignedIn;
let requester: SignedIn;

async function plant(name: string, signInRequired: boolean): Promise<Plant> {
  const site = await h.createSite(name, []);
  return withActor(h.pool, h.admin, async (tx) => {
    if (signInRequired)
      await updateRecord(tx, "site", site.id, {
        request_sign_in_required: true,
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Filling Line 2",
    });
    const filler = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Rotary Filler",
      location_id: line.id,
    });
    return {
      id: site.id,
      asset: { kind: "asset", id: filler.id },
      location: { kind: "location", id: line.id },
    };
  });
}

async function member(person: SignedIn, plants: Plant[], roles: Role[]) {
  await withActor(h.pool, h.admin, async (tx) => {
    for (const p of plants)
      await createRecord(tx, "site_member", {
        site_id: p.id,
        person_id: person.person_id,
        roles,
      });
  });
}

async function limits(p: Plant, perCode: number, perDevice: number) {
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", p.id, {
      request_limit_per_code: perCode,
      request_limit_per_device: perDevice,
    }),
  );
}

before(async () => {
  h = await startSyncHarness();
  open = await plant("Riverside Plant", false);
  signIn = await plant("Hillcrest Plant", true);
  openLimited = await plant("Bayview Plant", false);
  signInLimited = await plant("Northgate Plant", true);
  await limits(openLimited, 1, 1);
  await limits(signInLimited, 1, 1);
  for (const role of STAFF) {
    const here = await h.signIn(await h.person(`Site ${role} Sample`));
    await member(here, [open, signIn, openLimited, signInLimited], [role]);
    atSite.set(role, here);
    atCompany.set(
      role,
      await h.signIn(await h.person(`Company ${role} Sample`, role)),
    );
  }
  viewer = await h.signIn(await h.person("Vera Viewer"));
  await member(viewer, [open, signIn], ["Viewer"]);
  companyViewer = await h.signIn(await h.person("Cole Viewer", "Viewer"));
  requester = await h.signIn(await h.person("Rhea Requester"));
  await member(requester, [signIn, signInLimited], ["Requester"]);
});

after(() => h.close());

const tech = () => atSite.get("Technician") as SignedIn;

function report(ref: LabelRef): NewRequest {
  return {
    id: randomUUID(),
    label: labelToken(ref),
    description: "Filler valve dripping onto the conveyor",
    photos: [],
  };
}

/** Sends from the app (`requester`), or by the open link (`public`) with no session. */
function send(
  input: NewRequest,
  sender?: SignedIn,
  kind: "requester" | "public" = "requester",
  address = "192.0.2.10",
  headers: Record<string, string> = {},
) {
  return h.app.request(
    `http://hum.test/api/${kind}/requests`,
    {
      method: "POST",
      headers: {
        ...headers,
        ...(sender && h.bearer(sender.token)),
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    },
    { incoming: { socket: { remoteAddress: address } } },
  );
}

async function sent(response: Response, status: number, error?: string) {
  const body = (await response.json()) as { error?: string };
  assert.equal(response.status, status, JSON.stringify(body));
  if (error) assert.equal(body.error, error);
}

async function lookup(ref: LabelRef, sender: SignedIn) {
  const res = await h.app.request(
    `http://hum.test/api/requester/labels/${labelToken(ref)}`,
    { headers: h.bearer(sender.token) },
  );
  assert.equal(res.status, 200);
  return ((await res.json()) as { outcome: string }).outcome;
}

function queued(p: Plant, ref: LabelRef): Change {
  return {
    change_id: randomUUID(),
    record_id: randomUUID(),
    site_id: p.id,
    table: "request",
    op: "create",
    fields: {
      label_token: labelToken(ref),
      description: "Filler valve dripping onto the conveyor",
    },
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
  };
}

async function push(change: Change, sender: SignedIn): Promise<Receipt> {
  const { receipts } = await h
    .httpTransport(sender.token)
    .push({ changes: [change] });
  const receipt = receipts[0];
  assert.ok(receipt);
  return receipt;
}

async function fromStaff(id: string): Promise<boolean | undefined> {
  const res = await h.pool.query<{ from_staff: boolean }>(
    "SELECT from_staff FROM request WHERE id = $1",
    [id],
  );
  return res.rows[0]?.from_staff;
}

async function createdAs(id: string) {
  const res = await h.pool.query<{ role: string; company: boolean }>(
    `SELECT actor_role AS role, actor_company_role AS company FROM audit_entry
     WHERE table_name = 'request' AND record_id = $1 AND action = 'create'`,
    [id],
  );
  return res.rows;
}

describe("who may send a request from the app (Roles rule 7, #905)", () => {
  it("accepts each staff role held at the site, on an open site and on a sign-in site", async () => {
    for (const role of STAFF)
      for (const p of [open, signIn]) {
        const input = report(p.asset);
        await sent(await send(input, atSite.get(role)), 201);
        assert.equal(await fromStaff(input.id), true, `${role}`);
        assert.deepEqual(await createdAs(input.id), [{ role, company: false }]);
      }
  });

  it("accepts each staff role held at company level only", async () => {
    for (const role of STAFF)
      for (const p of [open, signIn]) {
        const input = report(p.location);
        await sent(await send(input, atCompany.get(role)), 201);
        assert.equal(await fromStaff(input.id), true, `${role}`);
        assert.deepEqual(await createdAs(input.id), [{ role, company: true }]);
      }
  });

  it("refuses a Viewer at the site, a company-level Viewer and a contractor guest", async () => {
    const guest = await guestAt(open, "kai.brandt@northside.example");

    const refused: string[] = [];
    for (const p of [open, signIn])
      for (const sender of [viewer, companyViewer]) {
        const input = report(p.asset);
        refused.push(input.id);
        await sent(await send(input, sender), 403, "no_access");
      }
    const byGuest = report(open.asset);
    refused.push(byGuest.id);
    await sent(await send(byGuest, guest), 403, "no_access");
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM request WHERE id = ANY($1::uuid[])",
        [refused],
      ),
      0,
    );
  });

  it("keeps a Requester's rules: accepted where the site requires sign-in, refused where it doesn't", async () => {
    const accepted = report(signIn.asset);
    await sent(await send(accepted, requester), 201);
    assert.equal(await fromStaff(accepted.id), false);
    assert.deepEqual(await createdAs(accepted.id), [
      { role: "Requester", company: false },
    ]);

    const lapsed = await plant("Elm Street Depot", true);
    await member(requester, [lapsed], ["Requester"]);
    assert.equal(await lookup(lapsed.asset, requester), "requester_form");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", lapsed.id, { request_sign_in_required: false }),
    );
    await sent(await send(report(lapsed.asset), requester), 403, "no_access");
    assert.equal(await lookup(lapsed.asset, requester), "no_access");
  });

  it("shows staff the app form on an open site and a Viewer no form", async () => {
    for (const p of [open, signIn]) {
      assert.equal(await lookup(p.asset, tech()), "requester_form");
      assert.equal(
        await lookup(p.asset, atCompany.get("Manager") as SignedIn),
        "requester_form",
      );
      assert.equal(await lookup(p.asset, viewer), "no_access");
      assert.equal(await lookup(p.asset, companyViewer), "no_access");
    }
  });
});

/** One person signed in as a contractor guest of the site, with no role there. */
async function guestAt(p: Plant, email: string): Promise<SignedIn> {
  const invited = await h.app.request(
    `http://hum.test/api/sites/${p.id}/guests`,
    {
      method: "POST",
      headers: {
        ...h.bearer((atCompany.get("Planner") as SignedIn).token),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Kai Brandt",
        email,
        ends_on: "2099-12-31",
      }),
    },
  );
  const invite = (await invited.json()) as { link: { token: string } };
  assert.equal(invited.status, 201, JSON.stringify(invite));
  const used = await h.app.request(
    `http://hum.test/api/links/${invite.link.token}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      }),
    },
  );
  const session = (await used.json()) as { token: string };
  assert.equal(used.status, 200, JSON.stringify(session));
  return { person_id: "", device_id: "", token: session.token };
}

async function saved(id: string): Promise<number> {
  return count(
    h.pool,
    `SELECT (SELECT count(*) FROM request WHERE id = $1)
          + (SELECT count(*) FROM audit_entry WHERE record_id = $1)
          + (SELECT count(*) FROM hum_event WHERE record_id = $1) AS n`,
    [id],
  );
}

// Roles rule 7: where a site requires sign-in, the open link is no way round
// the app route's check on who may send.
describe("the open link where the site requires sign-in (#905)", () => {
  /** Sends by both routes; both must accept, or both refuse and save nothing. */
  async function bothRoutes(p: Plant, sender: SignedIn, may: boolean) {
    for (const kind of ["requester", "public"] as const) {
      const input = report(p.asset);
      await sent(
        await send(input, sender, kind),
        may ? 201 : 403,
        may ? undefined : "no_access",
      );
      if (!may) assert.equal(await saved(input.id), 0, kind);
    }
  }

  it("refuses a Viewer, at the site or at company level, and saves nothing", async () => {
    await bothRoutes(signIn, viewer, false);
    await bothRoutes(signIn, companyViewer, false);
  });

  it("refuses a contractor guest and saves nothing", async () => {
    const guest = await guestAt(signIn, "kai.gated@northside.example");
    await bothRoutes(signIn, guest, false);
  });

  it("accepts a Requester, each staff role, and a Viewer who is also a Requester", async () => {
    // Its own site, so the sends stay inside the open link limits.
    const p = await plant("Quarry Road Plant", true);
    await limits(p, 100, 100);
    await member(requester, [p], ["Requester"]);
    await bothRoutes(p, requester, true);
    for (const role of STAFF)
      await bothRoutes(p, atCompany.get(role) as SignedIn, true);
    const both = await h.signIn(await h.person("Remy Both"));
    await member(both, [p], ["Viewer", "Requester"]);
    await bothRoutes(p, both, true);
  });

  it("follows the role table's send row, so a custom role comes out the same on both routes", async () => {
    // Custom roles aren't built yet; changing a built-in role's row stands in.
    const p = await plant("Canal Street Plant", true);
    const row = permissions.sendAppRequest as { allowed: readonly Role[] };
    const before = row.allowed;
    const technician = atCompany.get("Technician") as SignedIn;
    try {
      row.allowed = before.filter((role) => role !== "Technician");
      await bothRoutes(p, technician, false);
      row.allowed = [...before, "Viewer"];
      await bothRoutes(p, companyViewer, true);
    } finally {
      row.allowed = before;
    }
    await bothRoutes(p, technician, true);
    await bothRoutes(p, companyViewer, false);
  });

  it("refuses a Viewer's send that meets an Admin turning sign-in on", async () => {
    const p = await plant("Mill Lane Depot", false);
    const input = report(p.asset);
    let sending: Promise<Response> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "site", p.id, { request_sign_in_required: true });
      // The link still reads as open here; the send must wait for the Admin.
      sending = Promise.resolve(send(input, companyViewer, "public"));
      const answered = sending.then(() => true);
      const until = Date.now() + 5000;
      for (;;) {
        const waiting = await h.pool.query(
          `SELECT 1 FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (waiting.rows.length > 0) break;
        const early = await Promise.race([
          answered,
          new Promise<false>((done) => setTimeout(() => done(false), 20)),
        ]);
        assert.equal(early, false, "answered before the setting was saved");
        assert.ok(Date.now() < until, "the send never waited");
      }
    });
    await sent(await (sending as Promise<Response>), 403, "no_access");
    assert.equal(await saved(input.id), 0);
  });

  it("still opens the record, not the form, for a Viewer who scans", async () => {
    const res = await h.app.request(
      `http://hum.test/api/public/labels/${labelToken(signIn.asset)}`,
      { headers: h.bearer(viewer.token) },
    );
    assert.deepEqual(await res.json(), { outcome: "open" });
  });
});

describe("the open link where the site doesn't require sign-in (#905)", () => {
  it("takes a Viewer's and a contractor guest's report like anyone else's, within the link's limits", async () => {
    const p = await plant("Orchard Road Plant", false);
    await limits(p, 1, 100);
    const guest = await guestAt(p, "kai.open@northside.example");
    const senders = { viewer: companyViewer, guest, "signed out": undefined };
    for (const [who, sender] of Object.entries(senders)) {
      const place = await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "location", { site_id: p.id, name: `Bay ${who}` }),
      );
      const ref: LabelRef = { kind: "location", id: place.id };
      const first = report(ref);
      await sent(await send(first, sender, "public"), 201);
      assert.equal(await fromStaff(first.id), false, who);
      const second = report(ref);
      await sent(await send(second, sender, "public"), 429, "label_limit");
      assert.equal(await saved(second.id), 0, who);
    }
  });

  it("counts a Viewer's and a contractor guest's sends against their device", async () => {
    const p = await plant("Station Road Plant", false);
    await limits(p, 100, 1);
    const guest = await guestAt(p, "kai.device@northside.example");
    for (const sender of [companyViewer, guest]) {
      const first = await send(report(p.asset), sender, "public");
      const cookie = first.headers.get("set-cookie")?.split(";")[0] ?? "";
      await sent(first, 201);
      const second = report(p.location);
      await sent(
        await send(second, sender, "public", undefined, { cookie }),
        429,
        "device_limit",
      );
      assert.equal(await saved(second.id), 0);
    }
  });
});

describe("staff and the open request link limits (#905)", () => {
  it("lets staff send past the limits without using them up", async () => {
    const ref = openLimited.asset;
    for (let i = 0; i < 3; i++)
      await sent(
        await send(report(ref), tech(), "requester", "192.0.2.20"),
        201,
      );
    // The label's one public send an hour is still free, from the same address.
    await sent(await send(report(ref), undefined, "public", "192.0.2.20"), 201);
    await sent(
      await send(report(ref), undefined, "public", "192.0.2.21"),
      429,
      "label_limit",
    );
    // Staff still send once the public link's budget is spent.
    await sent(await send(report(ref), tech(), "requester", "192.0.2.21"), 201);
  });

  it("keeps a Requester's label and device limits, uncounted staff sends aside", async () => {
    const supervisor = atSite.get("Supervisor") as SignedIn;
    for (let i = 0; i < 2; i++)
      await sent(await send(report(signInLimited.asset), supervisor), 201);
    await sent(await send(report(signInLimited.asset), requester), 201);
    await sent(
      await send(report(signInLimited.asset), requester),
      429,
      "label_limit",
    );
    await sent(
      await send(report(signInLimited.location), requester),
      429,
      "device_limit",
    );
  });
});

describe("a staff request is any other request once sent (#905)", () => {
  it("waits in Request Triage, Sent, and is counted as waiting", async () => {
    const input = report(open.asset);
    await sent(await send(input, tech()), 201);
    const listed = await h.app.request(
      `http://hum.test/api/sites/${open.id}/requests`,
      { headers: h.bearer((atSite.get("Planner") as SignedIn).token) },
    );
    assert.equal(listed.status, 200);
    const { requests } = (await listed.json()) as {
      requests: { id: string; state: string; created_by: string | null }[];
    };
    const found = requests.find((r) => r.id === input.id);
    assert.deepEqual(found && [found.state, found.created_by], [
      "sent",
      tech().person_id,
    ]);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM hum_event WHERE kind = 'request_waiting' AND record_id = $1",
        [input.id],
      ),
      1,
    );
  });

  it("takes a web session's report from an asset page the same way", async () => {
    // The web's asset page reads and sends with its session cookie.
    const web = await h.auth.signIn({
      email: "site.technician.sample@example.test",
      password: PASSWORD,
      client: "web",
      device_id: randomUUID(),
    });
    assert.ok(web.ok);
    const cookie = { cookie: `hum_session=${web.token}` };
    const looked = await h.app.request(
      `http://hum.test/api/requester/labels/${labelToken(open.asset)}`,
      { headers: cookie },
    );
    const { outcome, form } = (await looked.json()) as {
      outcome: string;
      form: { place: { name: string; path: string[] } };
    };
    assert.equal(outcome, "requester_form");
    assert.deepEqual(
      [form.place.name, form.place.path],
      ["Rotary Filler", ["Filling Line 2"]],
    );
    const input = report(open.asset);
    await sent(
      await h.app.request("http://hum.test/api/requester/requests", {
        method: "POST",
        headers: { ...cookie, "content-type": "application/json" },
        body: JSON.stringify(input),
      }),
      201,
    );
    const listed = await h.app.request(
      `http://hum.test/api/sites/${open.id}/requests`,
      { headers: h.bearer((atSite.get("Planner") as SignedIn).token) },
    );
    const { requests } = (await listed.json()) as {
      requests: { id: string; state: string; created_by: string | null }[];
    };
    const found = requests.find((r) => r.id === input.id);
    assert.deepEqual(found && [found.state, found.created_by], [
      "sent",
      tech().person_id,
    ]);
    assert.equal(await fromStaff(input.id), true);
  });

  it("takes a staff report queued offline and refuses a Viewer's", async () => {
    for (const [p, sender, role, company] of [
      [open, tech(), "Technician", false],
      [signIn, atCompany.get("Planner") as SignedIn, "Planner", true],
    ] as const) {
      const change = queued(p, p.asset);
      const receipt = await push(change, sender);
      assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
      assert.equal(await fromStaff(change.record_id), true);
      assert.deepEqual(await createdAs(change.record_id), [{ role, company }]);
      const events = await h.pool.query(
        `SELECT actor_role FROM hum_event
         WHERE record_id = $1 AND kind = 'request_waiting'`,
        [change.record_id],
      );
      assert.deepEqual(events.rows, [{ actor_role: role }]);
    }
    const byViewer = queued(open, open.asset);
    assert.deepEqual(await push(byViewer, viewer), {
      change_id: byViewer.change_id,
      outcome: "refused",
      reason: "not_allowed",
    });
    assert.equal(await fromStaff(byViewer.record_id), undefined);
  });
});

describe("request.from_staff is set once, by a person (#905)", () => {
  it("cannot change after the request is sent", async () => {
    const input = report(open.location);
    await sent(await send(input, tech()), 201);
    await assert.rejects(
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "request", input.id, { from_staff: false }),
      ),
      /request_fixed/,
    );
    const linkSent = report(open.location);
    await sent(await send(linkSent, undefined, "public", "192.0.2.30"), 201);
    assert.equal(await fromStaff(linkSent.id), false);
    await assert.rejects(
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "request", linkSent.id, { from_staff: true }),
      ),
      /request_fixed/,
    );
  });

  it("is never set by a link sender", async () => {
    const id = randomUUID();
    await assert.rejects(
      withActor(h.pool, `request:${id}`, (tx) =>
        createRecord(tx, "request", {
          id,
          site_id: open.id,
          location_id: open.location.id,
          description: "Filler valve dripping onto the conveyor",
          token_hash: "c".repeat(64),
          device_hash: "c".repeat(64),
          ip_hash: "c".repeat(64),
          from_staff: true,
        }),
      ),
      /request_actor/,
    );
  });
});
