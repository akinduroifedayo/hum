import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Part } from "./draw-part.ts";
import {
  ASSET,
  asked,
  BACKLOG,
  box,
  draft,
  JOB,
  jobs,
  type Phone,
  phone,
  press,
} from "./phone-ask-1362-draw.ts";
import { jobLabel, QUESTION } from "./phone-ask-1362-samples.ts";
import { heard, isPress } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// What Ask Hum does on phones (#1362): what each button sends, keeps, clears
// and moves to. The look is the test beside this one.

const P1 = "Show P1 jobs for this asset";
const DRAFT = "Draft a follow-up: Check the seal after one week";
const TYPED = "Show jobs on hold";
const STRIP = "Return to Line 3";

const says = (drawn: Drawn) => heard(drawn).join("\n");
const offers = (drawn: Drawn, label: string) =>
  drawn.parts.some((p) => isPress(p) && p.props.label === label);
const sheet = (drawn: Drawn): Part | undefined =>
  drawn.parts.find(
    (p) => typeof p.type === "function" && p.type.name === "DetentSheet",
  );
const isOpen = (on: Phone) => sheet(on.draw()) !== undefined;
/** A swipe down, Back on Android and a tap outside all end here. */
const swipe = (on: Phone) => {
  const part = sheet(on.draw());
  assert.ok(part, "the sheet is open");
  (part.props.onClose as () => void)();
  return on.settle();
};
const type = (on: Phone, words: string) => box(on.draw()).onChangeText(words);
const typed = (on: Phone) => box(on.draw()).value;
const questions = (on: Phone) => on.server.sent.map((r) => r.questions);

describe("a question", () => {
  it("is sent with what it is about and the ones before it", async () => {
    const on = phone();
    await asked(on, `  ${QUESTION} `, P1);
    assert.deepEqual(on.server.sent, [
      { scope: ASSET, access: null, questions: [] },
      { scope: ASSET, access: "stamp", questions: [QUESTION] },
      { scope: ASSET, access: "stamp", questions: [QUESTION, P1] },
    ]);
    assert.equal(typed(on), "", "the box is empty again");
  });

  it("goes with the keyboard's send key too", async () => {
    const on = phone();
    await asked(on);
    type(on, TYPED);
    box(on.draw()).onSubmitEditing();
    await on.settle();
    assert.deepEqual(questions(on), [[], [TYPED]]);
  });

  it("isn't sent while it is blank or access is being checked", async () => {
    const on = phone();
    on.server.hold = true;
    await press(on, "Ask Hum");
    type(on, TYPED);
    box(on.draw()).onSubmitEditing();
    await assert.rejects(press(on, "Send question"), /no button/);
    assert.deepEqual(questions(on), [[]]);
    on.server.release();
    await on.settle();
    assert.equal(typed(on), TYPED, "what was typed waits");
    type(on, "   ");
    box(on.draw()).onSubmitEditing();
    await assert.rejects(press(on, "Send question"), /no button/);
    assert.deepEqual(questions(on), [[]]);
  });

  it("is asked at once from a suggestion, which then goes", async () => {
    const on = phone();
    await asked(on);
    await press(on, QUESTION);
    assert.ok(!offers(on.draw(), QUESTION));
    const after = await press(on, P1);
    assert.deepEqual(questions(on), [[], [QUESTION], [QUESTION, P1]]);
    assert.ok(!offers(after, P1));
  });

  it("is only started by the follow-up suggestion", async () => {
    for (const first of [[], [QUESTION]]) {
      const on = phone({}, { here: JOB });
      await asked(on, ...first);
      const sent = on.server.sent.length;
      await press(on, "Draft a follow-up job");
      assert.match(typed(on), /^Draft a follow-up/);
      assert.deepEqual(on.did, ["focus the question box"]);
      assert.equal(on.server.sent.length, sent, "nothing is asked yet");
    }
  });

  it("brings its answer into view, without motion where that is off", async () => {
    for (const reduceMotion of [false, true]) {
      const on = phone({}, { reduceMotion });
      await asked(on, QUESTION);
      assert.equal(on.scrolled.length, 0, "the first one is in view already");
      await press(on, P1);
      assert.deepEqual(
        on.scrolled.map(({ animated }) => animated),
        [!reduceMotion],
      );
    }
  });
});

describe("a work order in an answer", () => {
  it("opens when this phone has it", async () => {
    const on = phone({}, { holds: ["job-1"] });
    await asked(on, QUESTION);
    const after = await press(on, jobLabel(1));
    assert.deepEqual(on.did, ["the sheet has gone", "open job-1"]);
    assert.ok(!isOpen(on) && offers(after, STRIP));
  });

  it("is checked once, and the sheet makes way without asking again (#1363)", async () => {
    const on = phone({}, { holds: ["job-1"] });
    await asked(on, QUESTION);
    const before = on.server.sent.length;
    const after = await press(on, jobLabel(1));
    assert.deepEqual(questions(on).slice(before), [[QUESTION]]);
    assert.ok(offers(after, STRIP), says(after));
    const back = await press(on, STRIP);
    assert.deepEqual(questions(on).slice(before + 1), [[QUESTION]]);
    assert.ok(says(back).includes(jobLabel(1)));
  });

  it("is checked with the sheet still up, and opens once the sheet has gone", async () => {
    const on = phone({}, { holds: ["job-1"] });
    await asked(on, QUESTION);
    on.server.hold = true;
    await press(on, jobLabel(1));
    assert.deepEqual(on.did, []);
    assert.equal(isOpen(on), true);
    on.server.release();
    await on.settle();
    assert.deepEqual(on.did, ["the sheet has gone", "open job-1"]);
  });

  it("is fetched when this phone lacks it, says so, and opens when it comes", async () => {
    const on = phone();
    await asked(on, QUESTION);
    await press(on, jobLabel(1));
    assert.deepEqual(on.did, ["sync"]);
    const words = "Getting this job. It opens when it arrives.";
    assert.equal(on.announced.at(-1), words);
    assert.ok(offers(on.draw(), `${jobLabel(1)} · ${words}`));
    assert.ok(offers(on.draw(), jobLabel(2)), "no other row says it");
    on.page.holds = ["job-1"];
    await on.settle();
    assert.deepEqual(on.did, ["sync", "the sheet has gone", "open job-1"]);
  });

  it("is checked once when it comes, though the check takes the answer away and back", async () => {
    const on = phone();
    await asked(on, QUESTION);
    await press(on, jobLabel(1));
    const checks = () =>
      questions(on).filter((sent) => sent.includes(QUESTION)).length;
    const before = checks();
    // The app draws each change of the conversation as it happens. The cap ends
    // a check that starts the next one.
    on.ask().session.subscribe(() => {
      if (checks() < before + 5) queueMicrotask(() => on.draw());
    });
    on.page.holds = ["job-1"];
    await on.settle();
    assert.equal(checks(), before + 1);
    assert.deepEqual(on.did, ["sync", "the sheet has gone", "open job-1"]);
  });

  it("stays shut once the answer no longer lists it", async () => {
    const on = phone();
    await asked(on, QUESTION);
    on.server.answers[QUESTION] = jobs(0);
    const after = await press(on, jobLabel(1));
    assert.deepEqual(on.did, []);
    assert.ok(!offers(after, jobLabel(1)));
  });

  it("shows four of nine, then all, then four", async () => {
    const on = phone();
    on.server.answers[QUESTION] = jobs(9);
    const rows = (drawn: Drawn) =>
      Array.from({ length: 9 }, (_, i) => jobLabel(i + 1)).filter((label) =>
        offers(drawn, label),
      ).length;
    assert.equal(rows(await asked(on, QUESTION)), 4);
    assert.equal(rows(await press(on, "Show all 9 jobs")), 9);
    assert.equal(rows(await press(on, "Show fewer")), 4);
  });
});

describe("a draft", () => {
  const drafted = async () => {
    const on = phone({}, { here: JOB });
    on.server.answers[DRAFT] = draft;
    await asked(on, DRAFT);
    return on;
  };

  it("opens in the form, with the conversation kept under the header", async () => {
    const on = await drafted();
    await press(on, "Review draft");
    assert.deepEqual(on.did, [
      "the sheet has gone",
      "review Check the seal after one week",
    ]);
    assert.equal(isOpen(on), false);
    assert.ok(offers(on.draw(), STRIP));
  });

  it("is taken out by Reject draft, and nothing is opened", async () => {
    const on = await drafted();
    const after = await press(on, "Reject draft");
    assert.ok(!offers(after, "Review draft") && !offers(after, "Reject draft"));
    assert.deepEqual(on.did, []);
    assert.equal(isOpen(on), true);
  });
});

describe("the conversation", () => {
  it("is kept by Minimize and by a swipe once something was asked", async () => {
    for (const put of [
      (on: Phone) => press(on, "Minimize conversation"),
      swipe,
    ]) {
      const on = phone();
      await asked(on, QUESTION);
      const strip = await put(on);
      assert.equal(isOpen(on), false);
      assert.ok(offers(strip, STRIP), says(strip));
      const back = await press(on, STRIP);
      assert.ok(says(back).includes(jobLabel(1)));
    }
  });

  it("ends with Close", async () => {
    const on = phone();
    await asked(on, QUESTION);
    const after = await press(on, "Close");
    assert.equal(isOpen(on), false);
    assert.ok(!offers(after, STRIP), says(after));
    await press(on, "Ask Hum");
    assert.ok(!says(on.draw()).includes(jobLabel(1)), "a new one is empty");
  });

  it("starts empty with New conversation, about the same thing", async () => {
    const on = phone();
    await asked(on, QUESTION);
    on.page.here = BACKLOG;
    type(on, TYPED);
    await press(on, "New conversation");
    assert.equal(typed(on), "");
    const last = on.server.sent.at(-1);
    assert.deepEqual([last?.scope, last?.questions], [ASSET, []]);
    assert.ok(!says(on.draw()).includes(jobLabel(1)));
  });

  it("has one button that starts one about the page now shown", async () => {
    const on = phone();
    await asked(on, QUESTION);
    on.page.here = JOB;
    await press(on, "Ask about this job");
    const last = on.server.sent.at(-1);
    assert.deepEqual([last?.scope, last?.questions], [JOB, []]);
  });

  it("leaves the strip when it has ended and is dismissed", async () => {
    const on = phone();
    await asked(on, QUESTION);
    await press(on, "Minimize conversation");
    on.server.outcome = { state: "changed" };
    on.ask().session.recheck();
    await on.settle();
    const strip = on
      .draw()
      .parts.find((p) => isPress(p) && p.props.label !== "Ask Hum");
    assert.ok(strip);
    await press(on, String(strip.props.label));
    assert.equal(on.ask().place, null);
  });
});

describe("words typed before the first question", () => {
  const away: Record<string, (on: Phone) => Promise<unknown>> = {
    "a swipe": swipe,
    Close: (on) => press(on, "Close"),
    "the page changing under it": async (on) => {
      on.ask().session.leave();
      on.page.here = JOB;
      await on.settle();
    },
  };
  for (const [name, put] of Object.entries(away))
    it(`are there again after ${name}`, async () => {
      const on = phone();
      await asked(on);
      type(on, TYPED);
      await put(on);
      assert.equal(isOpen(on), false);
      await press(on, "Ask Hum");
      assert.equal(typed(on), TYPED);
      await press(on, "Send question");
      assert.deepEqual(on.server.sent.at(-1)?.questions, [TYPED]);
      assert.equal(typed(on), "", "and gone once they are sent");
    });

  it("are there again when it was put away more than once", async () => {
    const on = phone();
    await asked(on);
    type(on, TYPED);
    for (let i = 0; i < 2; i++) {
      await swipe(on);
      await press(on, "Ask Hum");
    }
    assert.equal(typed(on), TYPED);
  });

  it("aren't kept from a conversation that had begun and was closed", async () => {
    const on = phone();
    await asked(on, QUESTION);
    type(on, TYPED);
    await press(on, "Close");
    await press(on, "Ask Hum");
    assert.equal(typed(on), "");
  });

  // Its answer leaves the thread as empty as before its question (#1363).
  it("aren't kept once its only draft was rejected or saved", async () => {
    for (const end of ["rejected", "saved"]) {
      const on = phone();
      on.server.answers[DRAFT] = draft;
      await asked(on, DRAFT);
      if (end === "saved") {
        const review = await on.ask().session.review(0);
        assert.ok(review);
        review.saved();
        await on.settle();
      } else await press(on, "Reject draft");
      assert.ok(!offers(on.draw(), "Reject draft"), end);
      type(on, TYPED);
      await press(on, "Close");
      await press(on, "Ask Hum");
      assert.equal(typed(on), "", end);
    }
  });

  it("aren't kept once a question was sent, answered or not (#1363)", async () => {
    const on = phone();
    await asked(on);
    on.server.hold = true;
    type(on, QUESTION);
    await press(on, "Send question");
    type(on, TYPED);
    await press(on, "Close");
    on.server.hold = false;
    on.server.release();
    await on.settle();
    await press(on, "Ask Hum");
    assert.equal(typed(on), "");
  });

  it("aren't kept once access ended the conversation", async () => {
    for (const state of ["changed", "no_access", "ai_off"] as const) {
      const on = phone();
      await asked(on);
      type(on, TYPED);
      on.server.outcome = { state };
      on.ask().session.recheck();
      await on.settle();
      await press(on, "Close");
      on.server.outcome = null;
      await press(on, "Ask Hum");
      assert.equal(typed(on), "", state);
    }
  });

  it("are never shown to someone else, elsewhere or in another role", async () => {
    const others: Partial<Phone["page"]>[] = [
      { personId: "00000000-0000-4000-8000-0000000000e2" },
      { siteId: "00000000-0000-4000-8000-000000000d03" },
      { held: ["Technician"] },
    ];
    for (const other of others)
      for (const put of [swipe, null]) {
        const on = phone();
        await asked(on);
        type(on, TYPED);
        await put?.(on);
        const before = { ...on.page };
        Object.assign(on.page, other);
        await on.settle();
        assert.ok(!says(on.draw()).includes(TYPED));
        await press(on, "Ask Hum");
        assert.equal(typed(on), "", JSON.stringify(other));
        // Nor when the first person is back.
        await swipe(on);
        Object.assign(on.page, before);
        await on.settle();
        await press(on, "Ask Hum");
        assert.equal(typed(on), "", `back from ${JSON.stringify(other)}`);
      }
  });

  it("are never shown to someone else who comes in from a chart", async () => {
    const on = phone();
    await asked(on);
    type(on, TYPED);
    await swipe(on);
    Object.assign(on.page, {
      personId: "00000000-0000-4000-8000-0000000000e2",
    });
    await on.settle();
    on.draw();
    // A chart's own Ask Hum starts it without the button in the bar.
    on.ask().session.start(ASSET);
    await on.settle();
    assert.equal(isOpen(on), true);
    assert.equal(typed(on), "");
  });
});

describe("a screen reader's place", () => {
  const TITLE = /HumText$/;
  const placed = (on: Phone) =>
    on.focused.map((at) => (at as { host: string }).host);

  it("goes to the title from Try again, which leaves the sheet", async () => {
    const on = phone();
    await asked(on, QUESTION);
    on.server.outcome = { state: "unverified" };
    on.ask().session.recheck();
    await on.settle();
    assert.deepEqual(on.focused, []);
    on.server.outcome = null;
    on.server.hold = true;
    await press(on, "Try again");
    const title = on
      .draw()
      .parts.find((p) => p.props.accessibilityRole === "header");
    assert.ok(title);
    assert.match(title.path, TITLE);
    assert.deepEqual(placed(on), [title.path]);
    on.server.release();
    assert.ok(says(await on.settle()).includes(jobLabel(1)), "it is back");
  });

  it("goes to the title from Start a new conversation", async () => {
    for (const state of ["changed", "no_access"] as const) {
      const on = phone();
      await asked(on, QUESTION);
      on.server.outcome = { state };
      on.ask().session.recheck();
      await on.settle();
      on.server.outcome = null;
      await press(on, "Start a new conversation");
      assert.equal(on.focused.length, 1, state);
      assert.equal(typed(on), "");
    }
  });

  it("isn't moved by a question or a suggestion", async () => {
    const on = phone();
    await asked(on, QUESTION);
    await press(on, P1);
    assert.deepEqual(on.focused, []);
  });
});
