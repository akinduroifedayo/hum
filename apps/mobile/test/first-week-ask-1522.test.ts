import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firstWeekQuestions } from "@hum/session";
import { askWholeSite } from "../src/ask/session.ts";
import { BACKLOG, PERSON, phone, press } from "./phone-ask-1362-draw.ts";
import { heard } from "./phone-requests-1358-draw.ts";

const LIST = askWholeSite("first_week");
const NEEDS = /Ask Hum needs a connection/;
const said = (drawn: ReturnType<ReturnType<typeof phone>["draw"]>) =>
  heard(drawn).join("\n");

describe("Ask Hum about the first week, with no connection (#1522)", () => {
  it("opens, says it needs a connection and sends nothing", async () => {
    const on = phone({}, { here: LIST, online: false });
    const open = said(await press(on, "Ask Hum"));
    assert.match(open, NEEDS);
    assert.doesNotMatch(open, /Try again/);
    on.appState("background");
    on.appState("active");
    await on.settle();
    assert.equal(on.ask().session.ask("Show P1 jobs"), false);
    assert.deepEqual(on.server.sent, []);
    on.ask().session.leave();
    assert.equal(on.ask().place, null, "nothing was asked, so nothing stays");
  });

  it("starts by itself once the connection is back", async () => {
    const on = phone({}, { here: LIST, online: false });
    await press(on, "Ask Hum");
    on.page.online = true;
    const open = said(await on.settle());
    assert.doesNotMatch(open, NEEDS);
    assert.match(open, /What do you need to know/);
    assert.equal(on.server.sent.length, 1);
    assert.deepEqual(on.server.sent[0]?.scope, LIST);
  });

  it("hides an answer when the connection goes, and asks again on return", async () => {
    const on = phone({}, { here: LIST });
    await press(on, "Ask Hum");
    assert.ok(on.ask().session.ask("Show P1 jobs"));
    await on.settle();
    const sent = on.server.sent.length;
    on.page.online = false;
    assert.match(said(await on.settle()), NEEDS);
    assert.equal(on.server.sent.length, sent);
    on.page.online = true;
    assert.match(said(await on.settle()), /Show P1 jobs/);
  });

  it("sends nothing for another page's conversation opened from the list", async () => {
    const on = phone({}, { here: BACKLOG });
    await press(on, "Ask Hum");
    assert.ok(on.ask().session.ask("Show P1 jobs"));
    await on.settle();
    on.ask().session.leave();
    on.page.here = LIST;
    on.ask().session.pageIs(LIST);
    const sent = on.server.sent.length;
    on.page.online = false;
    await on.settle();
    on.ask().session.restore();
    assert.match(said(await on.settle()), NEEDS);
    assert.equal(on.server.sent.length, sent);
  });

  it("leaves every other page as it was", async () => {
    const on = phone({}, { here: BACKLOG, online: false, personId: PERSON });
    on.server.outcome = { state: "unverified" };
    const open = said(await press(on, "Ask Hum"));
    assert.match(open, /Try again/);
    assert.doesNotMatch(open, NEEDS);
    assert.equal(on.server.sent.length, 1);
  });
});

describe("Ask Hum on the PM step (#1522)", () => {
  for (const kind of ["pms_off", "no_pm"] as const) {
    it(`rechecks a ${kind} link before leaving the sheet`, async () => {
      const on = phone(
        {},
        { here: LIST, step: "pms", held: ["Admin", "Planner"] },
      );
      const question = firstWeekQuestions[kind];
      const record = { id: PERSON, code: "A-1", name: "Pump", critical: true };
      on.server.answers[question] = { kind, records: [record] };
      const opened = said(await press(on, "Ask Hum"));
      assert.ok(opened.includes(question));
      assert.doesNotMatch(opened, /jobs/);
      await press(on, question);
      const before = on.server.sent.length;
      await press(on, "A-1 · Pump");
      assert.equal(on.server.sent.length, before + 1);
      assert.deepEqual(on.did, [
        "the sheet has gone",
        `open ${kind === "pms_off" ? "pm" : "asset"} ${PERSON}`,
      ]);
    });
  }

  it("updates the starters with the step and loses a held reply when Admin access goes", async () => {
    const on = phone(
      {},
      { here: LIST, step: "pms", held: ["Admin", "Planner"] },
    );
    await press(on, "Ask Hum");
    on.page.step = "close";
    assert.ok(!said(on.draw()).includes(firstWeekQuestions.pms_off));
    on.page.step = "pms";
    on.server.hold = true;
    await press(on, firstWeekQuestions.pms_off);
    on.page.held = ["Planner"];
    on.draw();
    on.server.release();
    await on.settle();
    assert.equal(on.ask().place, null);
    assert.deepEqual(on.did, []);
  });
});
