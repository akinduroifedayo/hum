import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type LabelRef,
  labelToken,
  type RequestMatch,
  type Role,
} from "@hum/session";
import {
  PASSWORD,
  type SignedIn,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// M6.5 C and check 9 (#1693): before staff send a request, Hum shows the open
// requests like it that they may already read. Nobody else learns that any
// exist, and nothing about sending changes. Hum's AI is never asked.

const LEAK = "Seal leaking on the drive end, water on the floor";

interface Plant {
  id: string;
  pump: LabelRef;
  spare: LabelRef;
  line: LabelRef;
}

let h: SyncHarness;
let lakeside: Plant;
let hillcrest: Plant;
let tech: SignedIn;

async function plant(name: string): Promise<Plant> {
  const site = await h.createSite(name, []);
  return withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "site", site.id, { request_sign_in_required: true });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Pump Hall",
    });
    const asset = async (called: string): Promise<LabelRef> => ({
      kind: "asset",
      id: (
        await createRecord(tx, "asset", {
          site_id: site.id,
          name: called,
          location_id: line.id,
        })
      ).id,
    });
    return {
      id: site.id,
      pump: await asset("Transfer Pump"),
      spare: await asset("Standby Pump"),
      line: { kind: "location", id: line.id },
    };
  });
}

async function join(person: string, at: Plant, roles: Role[]) {
  return withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: at.id,
      person_id: person,
      roles,
    }),
  );
}

async function someone(name: string, ...held: [Plant, Role[]][]) {
  const id = await h.person(name);
  for (const [at, roles] of held) await join(id, at, roles);
  return h.signIn(id);
}

/** A contractor guest at the site, invited by a company Planner. */
async function guestAt(at: Plant): Promise<SignedIn> {
  const inviter = await h.signIn(await h.person("Paz Planner", "Planner"));
  const post = (path: string, body: unknown, headers = {}) =>
    h.app.request(`http://hum.test${path}`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const invited = await post(
    `/api/sites/${at.id}/guests`,
    {
      name: "Kai Contractor",
      email: "kai.contractor@example.test",
      ends_on: "2099-12-31",
    },
    h.bearer(inviter.token),
  );
  assert.equal(invited.status, 201);
  const { link } = (await invited.json()) as { link: { token: string } };
  const used = await post(`/api/links/${link.token}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.equal(used.status, 200);
  const { token } = (await used.json()) as { token: string };
  return { person_id: "", device_id: "", token };
}

/** Sends as `sender` from the app. */
async function send(
  ref: LabelRef,
  description: string,
  sender: SignedIn,
  id: string = randomUUID(),
) {
  const res = await h.app.request(
    "http://hum.test/api/requester/requests",
    {
      method: "POST",
      headers: {
        ...h.bearer(sender.token),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id,
        label: labelToken(ref),
        description,
        photos: [],
      }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  assert.equal(res.status, 201, await res.clone().text());
  return id;
}

async function ask(
  label: string,
  sender: SignedIn | null,
  body: Record<string, unknown> = { description: LEAK },
) {
  const res = await h.app.request(
    `http://hum.test/api/requester/labels/${label}/matches`,
    {
      method: "POST",
      headers: {
        ...(sender && h.bearer(sender.token)),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  return { status: res.status, headers: res.headers, text: await res.text() };
}

async function matches(
  ref: LabelRef,
  sender: SignedIn,
  description = LEAK,
  draft_id?: string,
): Promise<RequestMatch[]> {
  const res = await ask(labelToken(ref), sender, {
    description,
    ...(draft_id ? { draft_id } : {}),
  });
  assert.equal(res.status, 200, res.text);
  return (JSON.parse(res.text) as { matches: RequestMatch[] }).matches;
}

before(async () => {
  h = await startSyncHarness();
  lakeside = await plant("Lakeside Plant");
  hillcrest = await plant("Hillcrest Plant");
  tech = await someone("Tess Technician", [lakeside, ["Technician"]]);
});

after(() => h.close());

describe("open requests like a staff member's draft (#1693)", () => {
  it("shows the one of two similar requests the person may read, and still takes theirs", async () => {
    const far = await someone("Hal Hillcrest", [hillcrest, ["Technician"]]);
    const near = await send(lakeside.pump, "Water leaking from the seal", tech);
    const hidden = await send(
      hillcrest.pump,
      "Water leaking from the seal",
      far,
    );

    const shown = await matches(lakeside.pump, tech);
    assert.deepEqual(
      shown.map((m) => [m.id, m.description]),
      [[near, "Water leaking from the seal"]],
    );
    assert.deepEqual(Object.keys(shown[0] ?? {}).sort(), [
      "description",
      "id",
      "sent_at",
    ]);
    // The hidden one leaves no trace: the answer is that of an unknown label.
    const refused = await ask(labelToken(hillcrest.pump), tech);
    const unknown = await ask(
      labelToken({ kind: "asset", id: randomUUID() }),
      tech,
    );
    assert.deepEqual(
      [refused.status, refused.text],
      [unknown.status, unknown.text],
    );
    assert.equal(refused.status, 404);
    assert.ok(!refused.text.includes(hidden));

    const mine = await send(lakeside.pump, LEAK, tech);
    const states = await h.pool.query<{ state: string }>(
      "SELECT state FROM request WHERE id = ANY($1::uuid[])",
      [[near, mine]],
    );
    assert.deepEqual(
      states.rows.map((r) => r.state),
      ["sent", "sent"],
    );
  });

  it("stops at once when access is revoked or the role changes, on the same session", async () => {
    const id = await h.person("Rory Revoked");
    const member = await join(id, lakeside, ["Technician"]);
    const rory = await h.signIn(id);
    assert.equal((await matches(lakeside.pump, rory)).length > 0, true);
    const change = (roles: Role[]) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", member.id, { roles }),
      );
    await change(["Requester"]);
    assert.equal((await ask(labelToken(lakeside.pump), rory)).status, 404);
    await change(["Technician"]);
    assert.equal((await ask(labelToken(lakeside.pump), rory)).status, 200);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", member.id),
    );
    assert.equal((await ask(labelToken(lakeside.pump), rory)).status, 404);
  });

  it("gives a Requester, a Viewer, a guest and no session the same answer with and without a match", async () => {
    const requester = await someone("Rhea Requester", [
      lakeside,
      ["Requester"],
    ]);
    await send(lakeside.pump, "Seal leaking, water on the floor", requester);
    const viewer = await someone("Vera Viewer", [lakeside, ["Viewer"]]);
    const both = await someone(
      "Bo Both",
      [lakeside, ["Requester"]],
      [hillcrest, ["Technician"]],
    );
    const guest = await guestAt(lakeside);
    for (const who of [requester, viewer, both, guest, null]) {
      const withMatch = await ask(labelToken(lakeside.pump), who);
      const without = await ask(labelToken(lakeside.spare), who);
      assert.deepEqual(
        [withMatch.status, withMatch.text],
        [without.status, without.text],
      );
      assert.equal(withMatch.status, who ? 404 : 401);
    }
  });

  it("leaves the label's public form without a word about them", async () => {
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", lakeside.id, {
        request_sign_in_required: false,
      }),
    );
    const form = async (ref: LabelRef) => {
      const res = await h.app.request(
        `http://hum.test/api/public/labels/${labelToken(ref)}`,
      );
      return (await res.json()) as {
        outcome: string;
        form: { place: unknown };
      };
    };
    const [busy, quiet] = [
      await form(lakeside.pump),
      await form(lakeside.spare),
    ];
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", lakeside.id, { request_sign_in_required: true }),
    );
    assert.equal(busy.outcome, "form");
    assert.deepEqual(
      { ...busy, form: { ...busy.form, place: null } },
      { ...quiet, form: { ...quiet.form, place: null } },
    );
    const open = await h.app.request(
      `http://hum.test/api/public/labels/${labelToken(lakeside.pump)}/matches`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description: LEAK }),
      },
    );
    assert.equal(open.status, 404);
  });

  it("matches only waiting requests about the same asset or place, best first, three at most", async () => {
    const [first, decided, other] = [
      await send(lakeside.spare, "Seal leaking on the drive end", tech),
      await send(lakeside.spare, "Drive seal leaking badly", tech),
      await send(lakeside.spare, "Guard rattles when running", tech),
    ];
    const place = await send(
      lakeside.line,
      "Seal leaking, water on floor",
      tech,
    );
    const planner = await someone("Pia Planner", [lakeside, ["Planner"]]);
    const res = await h.app.request(
      `http://hum.test/api/requests/${decided}/decision`,
      {
        method: "POST",
        headers: {
          ...h.bearer(planner.token),
          "content-type": "application/json",
        },
        body: JSON.stringify({ kind: "reject", reason: "Already fixed" }),
      },
    );
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(
      (await matches(lakeside.spare, tech)).map((m) => m.id),
      [first],
    );
    assert.deepEqual(
      (await matches(lakeside.line, tech)).map((m) => m.id),
      [place],
    );
    assert.deepEqual(await matches(lakeside.spare, tech, "Lamp is out"), []);
    assert.deepEqual(
      (await matches(lakeside.spare, tech, "Guard rattles")).map((m) => m.id),
      [other],
    );
    for (const words of ["Drive seal", "Leaking seal", "Seal leaking on drive"])
      await send(lakeside.spare, words, tech);
    const many = await matches(lakeside.spare, tech, "Seal leaking drive");
    assert.equal(many.length, 3);
    assert.equal(many[0]?.description, "Seal leaking on drive");
  });

  it("never offers a draft its own earlier send, whose answer was lost", async () => {
    const id = await send(hillcrest.spare, LEAK, await hillcrestTech());
    const who = await hillcrestTech();
    assert.deepEqual(
      (await matches(hillcrest.spare, who)).map((m) => m.id),
      [id],
    );
    assert.deepEqual(await matches(hillcrest.spare, who, LEAK, id), []);
    // The retry lands on the same request.
    assert.equal(await send(hillcrest.spare, LEAK, who, id), id);
    assert.deepEqual(await matches(hillcrest.spare, who, LEAK, id), []);
  });

  it("refuses words it can't read, keeps answers out of caches and writes nothing", async () => {
    const rows = async () =>
      (
        await h.pool.query<{ n: string }>(
          `SELECT (SELECT count(*) FROM audit_entry) || '/' ||
                  (SELECT count(*) FROM request_suggestion) AS n`,
        )
      ).rows[0]?.n;
    const was = await rows();
    for (const body of [
      {},
      { description: " " },
      { description: 4 },
      { description: "x".repeat(5000) },
      { description: LEAK, draft_id: "7" },
      { description: LEAK, site_id: hillcrest.id },
    ])
      assert.equal(
        (await ask(labelToken(lakeside.pump), tech, body)).status,
        400,
        JSON.stringify(body).slice(0, 60),
      );
    assert.equal((await ask("nonsense", tech)).status, 404);
    const ok = await ask(labelToken(lakeside.pump), tech);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.equal(await rows(), was);
  });
});

let theirs: Promise<SignedIn> | undefined;
/** One person for a send and its retry: a replay is by the same sender. */
const hillcrestTech = () => {
  theirs ??= someone("Hana Hillcrest", [hillcrest, ["Technician"]]);
  return theirs;
};
