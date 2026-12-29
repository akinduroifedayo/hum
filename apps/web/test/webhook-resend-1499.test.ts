import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WebhookLogDetail, WebhookResend } from "@hum/session";
import type {
  WebhookLogApi,
  WebhookLogResult,
} from "../src/webhooks/delivery/api.ts";
import { createWebhookResend } from "../src/webhooks/delivery/resend.ts";

type Answer = Awaited<ReturnType<WebhookLogApi["resend"]>>;
const sent = (ids: string[], replayed = false): Answer => ({
  ok: true,
  value: { sent: ids, skipped: [], replayed },
});
const failed = (
  error:
    | "no_connection"
    | "intent_conflict"
    | "webhook_off"
    | "role_refused"
    | "delivery_unavailable"
    | "not_found",
): Answer => ({ ok: false, error: { error } });
const lost = failed("no_connection");

function delayedAnswer() {
  let finish!: (result: Answer) => void;
  const reply = new Promise<Answer>((resolve) => {
    finish = resolve;
  });
  return { reply, finish };
}

function storage() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

type Webhooks = Awaited<ReturnType<WebhookLogApi["webhooks"]>>;
const readable: Webhooks = { ok: true, value: [] };

function setup(
  answers: (Answer | Promise<Answer>)[],
  journal = storage(),
  webhooks: Webhooks[] = [],
) {
  const asked: WebhookResend[] = [];
  const refusals: { error: string; atSite: boolean }[] = [];
  let made = 0;
  const open = (personId = "ada", siteId = "site") =>
    createWebhookResend({
      siteId,
      personId,
      journal,
      newId: () => `intent-${++made}`,
      onRefused: ({ error }, atSite = false) =>
        void refusals.push({ error, atSite }),
      api: {
        webhooks: async () => webhooks.shift() ?? assert.fail("not expected"),
        resend: async (_, body) => {
          asked.push(body);
          return answers.shift() ?? assert.fail("sent once too often");
        },
        detail: async (_, id): Promise<WebhookLogResult<WebhookLogDetail>> =>
          id === "gone"
            ? { ok: false, error: { error: "not_found" } }
            : {
                ok: true,
                value: {
                  delivery: { id },
                  tries: [],
                } as unknown as WebhookLogDetail,
              },
      },
    });
  return { asked, refusals, journal, open, session: open() };
}
const settled = () => new Promise((done) => setTimeout(done));

describe("sending webhook deliveries again (#1499)", () => {
  it("sends once for two presses, then reads back what it can", async () => {
    const { session, asked, journal } = setup([sent(["a", "gone"])]);
    session.start(["a", "gone"]);
    session.start(["a", "gone"]);
    assert.equal(session.current().kind, "sending");
    assert.equal(journal.kept.size, 1, "kept before the reply");
    await settled();
    const state = session.current();
    assert.ok(state.kind === "done");
    assert.deepEqual(
      state.details.map((d) => d.delivery.id),
      ["a"],
    );
    assert.equal(asked.length, 1);
    assert.equal(journal.kept.size, 0);
  });

  it("a lost reply holds every other send and asks again under the same intent", async () => {
    const { session, asked } = setup([lost, sent(["a"], true), sent(["b"])]);
    session.start(["a"]);
    await settled();
    assert.deepEqual(session.current(), {
      kind: "unknown",
      ids: ["a"],
      why: "no_reply",
    });
    session.start(["a"]);
    session.start(["b"]);
    session.dismiss();
    assert.equal(asked.length, 1);
    session.again();
    session.again();
    await settled();
    assert.equal(asked.length, 2);
    assert.deepEqual(asked[1], asked[0]);
    const state = session.current();
    assert.ok(state.kind === "done" && state.answer.replayed);
    session.start(["b"]);
    await settled();
    assert.equal(asked[2]?.intent, "intent-2");
  });

  for (const [outcome, answer] of [
    ["success", sent(["a"])],
    ["refusal", failed("webhook_off")],
    ["service refusal", failed("delivery_unavailable")],
    ["lost reply", lost],
    ["unfinished response", failed("intent_conflict")],
  ] as const) {
    it(`a late ${outcome} cannot clear a newer send after reopening the log`, async () => {
      const { reply, finish } = delayedAnswer();
      const { session, open, asked, journal } = setup([
        reply,
        sent(["a"], true),
        lost,
        sent(["b", "a"], true),
      ]);
      session.start(["a"]);
      const reopened = open();
      reopened.again();
      await settled();
      assert.deepEqual(asked[1], asked[0]);
      reopened.start(["b", "a"]);
      await settled();
      assert.equal(reopened.current().kind, "unknown");
      assert.notEqual(asked[2]?.intent, asked[0]?.intent);

      finish(answer);
      await settled();
      if (outcome === "unfinished response") session.release();

      assert.equal(open("ada", "other").current().kind, "idle");
      assert.equal(open("priya").current().kind, "idle");
      const reload = open();
      assert.equal(reload.current().kind, "unknown");
      reload.start(["c"]);
      assert.equal(asked.length, 3);
      reload.again();
      await settled();
      assert.deepEqual(asked[3], asked[2]);
      assert.equal(reload.current().kind, "done");
      assert.equal(journal.kept.size, 0);
    });
  }

  it("keeps a new intent for the same selection while its reply is pending", async () => {
    const { reply, finish } = delayedAnswer();
    const second = delayedAnswer();
    const { session, open, asked } = setup([
      reply,
      sent(["a"], true),
      second.reply,
      sent(["a"], true),
    ]);
    session.start(["a"]);
    const reopened = open();
    reopened.again();
    await settled();
    reopened.start(["a"]);
    assert.notEqual(asked[2]?.intent, asked[0]?.intent);
    finish(sent(["a"]));
    await settled();
    assert.equal(reopened.current().kind, "sending");
    second.finish(lost);
    await settled();
    open().again();
    await settled();
    assert.deepEqual(asked[3], asked[2]);
  });

  it("a reload keeps the intent, for the same person only", async () => {
    const { session, asked, open } = setup([lost, sent(["a"], true)]);
    session.start(["a"]);
    await settled();
    assert.equal(open("priya").current().kind, "idle");
    const reopened = open();
    assert.equal(reopened.current().kind, "unknown");
    reopened.start(["a"]);
    assert.equal(asked.length, 1);
    reopened.again();
    await settled();
    assert.equal(asked[1]?.intent, asked[0]?.intent);
    assert.equal(reopened.current().kind, "done");
  });

  it("an unfinished send outlasts Refresh, and lets go only when the Admin says so", async () => {
    const { session, asked, journal } = setup([
      lost,
      failed("intent_conflict"),
    ]);
    session.start(["a"]);
    await settled();
    session.again();
    await settled();
    const state = session.current();
    assert.ok(state.kind === "unknown" && state.why === "unfinished");
    session.dismiss();
    assert.deepEqual(session.current(), state, "Refresh clears only a notice");
    assert.equal(journal.kept.size, 1);
    session.start(["a"]);
    assert.equal(asked.length, 2);
    session.release();
    assert.equal(session.current().kind, "idle");
    assert.equal(journal.kept.size, 0);
  });

  it("only an unfinished send can be let go", async () => {
    const { session, journal } = setup([lost]);
    session.start(["a"]);
    session.release();
    assert.equal(session.current().kind, "sending");
    await settled();
    session.release();
    assert.equal(session.current().kind, "unknown");
    assert.equal(journal.kept.size, 1);
  });

  it("dismissing clears a refusal or an outcome", async () => {
    const { session } = setup([failed("webhook_off"), sent(["a"])]);
    for (const kind of ["refused", "done"]) {
      session.start(["a"]);
      await settled();
      assert.equal(session.current().kind, kind);
      session.dismiss();
      assert.equal(session.current().kind, "idle");
    }
  });

  it("a refusal settles a send only when Hum can't have it already", async () => {
    const off = setup([failed("webhook_off")]);
    off.session.start(["a"]);
    await settled();
    assert.deepEqual(off.session.current(), {
      kind: "refused",
      ids: ["a"],
      error: "webhook_off",
    });
    assert.equal(off.journal.kept.size, 0);

    // Hum checks the role again after sending.
    const role = setup([failed("role_refused")]);
    role.session.start(["a"]);
    await settled();
    assert.equal(role.session.current().kind, "unknown");
    assert.equal(role.journal.kept.size, 1);

    // Refused before Hum looks the first request up.
    const down = setup([lost, failed("delivery_unavailable")]);
    down.session.start(["a"]);
    await settled();
    down.session.again();
    await settled();
    assert.equal(down.session.current().kind, "unknown");
    assert.equal(down.journal.kept.size, 1);
  });

  // Hum says `not_found` for a delivery, before sending, and for a site this
  // person can't see any more, which it also checks after sending.
  for (const [send, before] of [
    ["a first send", []],
    ["a repeated send", [lost]],
  ] as const) {
    const refusedWith = async (webhooks: Webhooks) => {
      const run = setup(
        [...before, failed("not_found"), sent(["b"])],
        storage(),
        [webhooks],
      );
      run.session.start(["a"]);
      await settled();
      if (before.length > 0) {
        run.session.again();
        await settled();
      }
      return run;
    };

    it(`${send}: a delivery that is gone settles while the site can be read`, async () => {
      const { session, journal, asked } = await refusedWith(readable);
      assert.deepEqual(session.current(), {
        kind: "refused",
        ids: ["a"],
        error: "not_found",
      });
      assert.equal(journal.kept.size, 0);
      session.start(["b"]);
      await settled();
      assert.equal(session.current().kind, "done", "the page works again");
      assert.notEqual(asked.at(-1)?.intent, asked[0]?.intent);
    });

    it(`${send}: a site that can't be read keeps the intent and closes the page`, async () => {
      for (const error of ["not_found", "role_refused"] as const) {
        const run = await refusedWith({ ok: false, error: { error } });
        assert.deepEqual(run.session.current(), {
          kind: "unknown",
          ids: ["a"],
          why: "no_reply",
        });
        assert.equal(run.journal.kept.size, 1);
        assert.deepEqual(run.refusals.at(-1), { error, atSite: true });
        run.session.start(["b"]);
        assert.equal(run.asked.length, before.length + 1);
      }
    });

    it(`${send}: a check that fails keeps the intent, and the next try can settle it`, async () => {
      const run = setup(
        [...before, failed("not_found"), failed("not_found")],
        storage(),
        [{ ok: false, error: { error: "no_connection" } }, readable],
      );
      run.session.start(["a"]);
      await settled();
      if (before.length > 0) {
        run.session.again();
        await settled();
      }
      assert.equal(run.session.current().kind, "unknown");
      assert.equal(run.journal.kept.size, 1);
      run.session.again();
      await settled();
      assert.equal(run.session.current().kind, "refused");
      assert.deepEqual(run.asked.at(-1), run.asked[0]);
      assert.equal(run.journal.kept.size, 0);
    });
  }

  it("holds the intent in memory when the browser refuses storage", async () => {
    const deny = () => {
      throw new Error("denied");
    };
    const { session, asked } = setup([lost], {
      ...storage(),
      getItem: deny,
      setItem: deny,
      removeItem: deny,
    });
    session.start(["a"]);
    await settled();
    session.start(["a"]);
    assert.equal(asked.length, 1);
    assert.equal(session.current().kind, "unknown");
  });
});
