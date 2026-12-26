import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_KEY_PREFIX,
  AGENT_WRITES_HEADER,
  agentWrites,
  COMMENT_EDIT_MS,
  type CommentMention,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { callHeaders, type SyncHarness, services } from "./sync-harness.ts";

/** Words a person might paste: shaped like a key, and no key. */
export const LIKE_A_KEY = `The panel shows ${AGENT_KEY_PREFIX}SampleOnlyNotAKey0000000000000000000000000`;

/** How long ago the older comments were made. */
const OLD_MS = COMMENT_EDIT_MS + 60_000;

// biome-ignore lint/suspicious/noExplicitAny: answers of several routes
type Answer = any;
interface Caller {
  id: string;
  /** What signs them in: a session's token, or a program's key. */
  secret: string;
}

/**
 * A program's comments and proposals in every state an install can hold
 * (#1473), made over the API: what a full export and a restore must keep.
 * `time.now` is the clock `h` was started with. Invented data.
 */
export async function programComments(h: SyncHarness, time: { now: number }) {
  const admin = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Riverside Plant 04", [])).id;
  const callers: Record<string, Caller> = {
    Ada: { id: h.admin, secret: admin },
  };
  const members: Record<string, string> = {};
  const finalizeDue = () =>
    services(
      h.appPool,
      undefined,
      undefined,
      () => time.now,
    ).agentProposals.finalizeDue();

  async function send(
    who: string,
    method: string,
    path: string,
    body?: object,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; text: string; body: Answer }> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders({
        ...h.bearer(callers[who]?.secret as string),
        [AGENT_WRITES_HEADER]: agentWrites.join(),
        ...headers,
      }),
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, text, body: JSON.parse(text) };
  }
  async function ok(...call: Parameters<typeof send>): Promise<Answer> {
    const res = await send(...call);
    assert.ok(res.status < 300, `${call[1]} ${call[2]}: ${res.text}`);
    return res.body;
  }

  const staff: [string, Role][] = [
    ["Priya", "Planner"],
    ["Tess", "Technician"],
    ["Owen", "Technician"],
    ["Lena", "Technician"],
    ["Vera", "Technician"],
  ];
  for (const [name, role] of staff) {
    const id = await h.person(`${name} Sample`);
    callers[name] = { id, secret: (await h.signIn(id)).token };
    await withActor(h.pool, h.admin, async (tx) => {
      const member = await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: [role],
      });
      members[name] = member.id;
    });
  }
  const hall = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Bay 2" }),
  );
  const added = parseAgentWithKey(
    await ok("Ada", "POST", "/api/agents", {
      kind: "integration",
      name: "Line Watch",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    } satisfies AddAgentRequest),
  );
  const program = added.agent.id;
  callers["Line Watch"] = { id: program, secret: added.key.key };

  const mentionsIn = (body: string): CommentMention[] =>
    [...body.matchAll(/@(\w+) Sample/g)].map((m) => ({
      kind: "person",
      id: callers[m[1] as string]?.id as string,
      label: m[0].slice(1),
      at: m.index,
    }));
  const words = (body: string) => ({ body, mentions: mentionsIn(body) });
  const makeOrder = async (title: string): Promise<string> =>
    (
      await ok("Priya", "POST", `/api/sites/${site}/work-orders`, {
        asset_id: null,
        location_id: hall.id,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      })
    ).work_order.id;
  const grant = (on: boolean) =>
    ok("Ada", "PUT", `/api/agents/${program}/grants`, {
      site_id: site,
      action: "commentOnWorkOrders",
      on,
    });
  const at = (order: string, comment?: string) =>
    `/api/work-orders/${order}/comments${comment ? `/${comment}` : ""}`;
  const reason = "The run log shows the same fault twice";
  const propose = async (order: string, body: string): Promise<string> =>
    (await ok("Line Watch", "POST", at(order), { ...words(body), reason }))
      .proposal.id;
  const proposeEdit = async (
    order: string,
    comment: string,
    body: string,
  ): Promise<string> =>
    (
      await ok("Line Watch", "PATCH", at(order, comment), {
        ...words(body),
        reason,
      })
    ).proposal.id;
  const direct = async (order: string, body: string): Promise<string> => {
    await grant(true);
    const res = await ok("Line Watch", "POST", at(order), {
      ...words(body),
      reason,
    });
    await grant(false);
    return res.written.comment.id;
  };
  const withdraw = (order: string, comment: string) =>
    ok("Line Watch", "POST", `${at(order, comment)}/withdraw`);
  async function confirm(id: string, more: object = {}, who = "Tess") {
    const path = `/api/agent-proposals/${id}`;
    const { proposal } = await ok(who, "GET", path);
    return ok(who, "POST", `${path}/confirm`, { seen: proposal.seen, ...more });
  }
  const reject = (id: string) =>
    ok("Tess", "POST", `/api/agent-proposals/${id}/reject`, {
      reason: "Already on the board",
    });
  async function save(count: number) {
    time.now += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await finalizeDue(), count);
  }

  /**
   * Makes comments, and any confirm of an edit of one, older by the same
   * time: the database's own clock keeps the 15 minutes, and nothing in Hum
   * can move it.
   */
  async function age(comments: string[]) {
    const db = await h.pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SET LOCAL session_replication_role = replica");
      for (const sql of [
        "UPDATE comment SET created_at = created_at - $2 * interval '1 millisecond' WHERE id = ANY($1::uuid[])",
        "UPDATE agent_proposal SET confirm_reached_at = confirm_reached_at - $2 * interval '1 millisecond' WHERE comment_id = ANY($1::uuid[])",
      ])
        await db.query(sql, [comments, OLD_MS]);
      await db.query("COMMIT");
    } finally {
      db.release();
    }
  }

  const order = await makeOrder("Belt slips at speed");
  const order2 = await makeOrder("Guard rattles");
  const goneOrder = await makeOrder("Entered twice");
  const byPerson = randomUUID();
  await ok("Tess", "POST", "/api/comments", {
    id: byPerson,
    table: "work_order",
    record: order,
    body: LIKE_A_KEY,
    mentions: [],
  });

  // Sent twice with one request ID: one comment, and one saved answer.
  await grant(true);
  const requestId = randomUUID();
  const sent = [];
  for (let n = 0; n < 2; n++)
    sent.push(
      await send(
        "Line Watch",
        "POST",
        at(order),
        { ...words("Belt slips again. @Owen Sample"), reason },
        { "x-hum-request-id": requestId },
      ),
    );
  assert.deepEqual([sent[0]?.status, sent[1]?.text], [200, sent[0]?.text]);
  const granted: string = sent[0]?.body.written.comment.id;
  await ok("Line Watch", "PATCH", at(order, granted), {
    ...words("Belt slips again at 60 Hz. @Owen Sample"),
    reason,
  });
  await grant(false);
  const withdrawn = await direct(order, "Wrong line, sorry");
  await withdraw(order, withdrawn);

  const asProposed = await propose(order, "Belt looks worn. @Owen Sample");
  await confirm(asProposed);
  const reworded = await propose(order, "Belt slipped thrice. @Lena Sample");
  const better = "Belt slipped three times since Monday. @Owen Sample";
  await confirm(reworded, {
    edits: { comment: better },
    mentions: mentionsIn(better),
  });
  const edited = await direct(order, "Tension is low");
  const confirmedEdit = await proposeEdit(
    order,
    edited,
    "Tension is 40 N, too low. @Owen Sample",
  );
  await confirm(confirmedEdit);
  await save(3);

  const rejected = await propose(order2, "Please stop the line");
  const rejectedEdit = await proposeEdit(order, edited, "Tension is fine");
  await reject(rejected);
  await reject(rejectedEdit);
  await save(2);

  // Sent back: a mentioned person left, and the decider's role changed, inside Undo.
  const backMention = await propose(order2, "Ask @Lena Sample about it");
  const backRole = await propose(order2, "Check the filter");
  // Edits confirmed in time that couldn't be saved after the 15 minutes.
  const firsts: Record<string, string> = {};
  for (const name of [
    "comment_withdrawn",
    "comment_edit_window",
    "comment_changed",
    "role_refused",
    "mention_refused",
  ])
    firsts[name] = await direct(order2, `First words: ${name}`);
  firsts.not_saved = await direct(goneOrder, "First words: not_saved");
  const closed: Record<string, string> = {};
  for (const [name, comment] of Object.entries(firsts))
    closed[name] = await proposeEdit(
      name === "not_saved" ? goneOrder : order2,
      comment,
      name === "mention_refused"
        ? "Ask @Lena Sample first"
        : `Better words: ${name}`,
    );
  await confirm(backMention);
  await confirm(backRole, {}, "Vera");
  const { comment_changed, role_refused, mention_refused, not_saved } = closed;
  const overtaking = await proposeEdit(
    order2,
    firsts.comment_changed as string,
    "Even better words",
  );
  await confirm(overtaking);
  time.now += 1;
  await confirm(comment_changed as string);
  await confirm(role_refused as string, {}, "Vera");
  await confirm(mention_refused as string);
  await confirm(not_saved as string);
  await withdraw(order2, firsts.comment_withdrawn as string);
  await withActor(h.pool, h.admin, async (tx) => {
    await removeRecord(tx, "site_member", members.Lena as string);
    await updateRecord(tx, "site_member", members.Vera as string, {
      roles: ["Viewer"],
    });
  });
  const lost = await h.pool.connect();
  try {
    await lost.query("BEGIN");
    await lost.query("SET LOCAL session_replication_role = replica");
    await lost.query("UPDATE work_order SET deleted_at = now() WHERE id = $1", [
      goneOrder,
    ]);
    await lost.query("COMMIT");
  } finally {
    lost.release();
  }
  await age(Object.values(firsts));
  time.now += REVIEW_UNDO_GRACE_MS + 1;
  await finalizeDue();

  // Two still inside Undo, and three nobody has decided. One edit runs out of
  // time with nothing having looked at it since.
  const undoFirst = await direct(order, "Noise at the drive end");
  const inUndo = await propose(order, "Bearing is hot, 82 °C. @Owen Sample");
  const inUndoEdit = await proposeEdit(order, undoFirst, "Noise at both ends");
  const waiting = await propose(order, "Order a new belt? @Owen Sample");
  const waitingEdit = await proposeEdit(
    order,
    edited,
    "Tension is 41 N, too low",
  );
  const old = await direct(order2, "Old note");
  const oldEdit = await proposeEdit(order2, old, "Old note, too late");
  await confirm(inUndo);
  await confirm(inUndoEdit);
  await age([old]);

  return {
    site,
    program,
    callers,
    orders: { order, order2, goneOrder },
    requestId,
    /** The answer both sends of the granted comment got. */
    answer: sent[0]?.text as string,
    byPerson,
    granted,
    withdrawn,
    asProposed,
    reworded,
    better,
    edited,
    confirmedEdit,
    rejected,
    rejectedEdit,
    backMention,
    backRole,
    overtaking,
    /** Each reason an edit closed for, and its proposal. */
    closed: closed as Record<string, string>,
    undoFirst,
    inUndo,
    inUndoEdit,
    waiting,
    waitingEdit,
    old,
    oldEdit,
  };
}
export type ProgramComments = Awaited<ReturnType<typeof programComments>>;
