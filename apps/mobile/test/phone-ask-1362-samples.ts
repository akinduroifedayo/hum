import { backlogOrderFacts, MAX_ASK_QUESTIONS } from "@hum/session";
import type { Look } from "./draw-part.ts";
import {
  ASSET,
  asked,
  BACKLOG,
  box,
  draft,
  JOB,
  job,
  jobs,
  type Page,
  type Phone,
  phone,
  press,
} from "./phone-ask-1362-draw.ts";

// Every state Ask Hum has on a phone, on invented jobs.

const opens =
  (over: Partial<Page>, then: (on: Phone) => unknown = () => {}) =>
  async (look: Look): Promise<Phone> => {
    const on = phone(look, over);
    await then(on);
    await on.settle();
    return on;
  };
const Q = "Which backlog jobs concern this asset?";
const P1 = "Show P1 jobs for this asset";
const DRAFT = "Draft a follow-up: Check the seal after one week";

export const shows: Record<string, (look: Look) => Promise<Phone>> = {
  "the button, closed": opens({}),
  "the button without its words": opens({ crowded: true }),
  "checking, first time": opens({}, (on) => {
    on.server.hold = true;
    return press(on, "Ask Hum");
  }),
  "nothing asked, on the backlog": opens({ here: BACKLOG }, (on) => asked(on)),
  "nothing asked, on an asset": opens({}, (on) => asked(on)),
  "nothing asked, on a job, may plan": opens({ here: JOB }, (on) => asked(on)),
  "nothing asked, on a job, may not plan": opens(
    { here: JOB, held: ["Technician"] },
    (on) => asked(on),
  ),
  "nothing asked, the page leaves something out": opens(
    { here: BACKLOG, note: "It doesn’t use these filters: Crew." },
    (on) => asked(on),
  ),
  "nothing asked, from a chart": opens(
    { chartNote: "Ask Hum starts from this chart’s jobs." },
    (on) => asked(on),
  ),
  "nothing asked, another page now": opens({}, async (on) => {
    await asked(on);
    on.page.here = JOB;
  }),
  "words typed": opens({}, async (on) => {
    await asked(on);
    box(on.draw()).onChangeText("Show jobs on hold");
  }),
  "one answer, four jobs": opens({}, (on) => {
    on.server.answers[Q] = jobs(4);
    return asked(on, Q);
  }),
  "nine jobs": opens({}, (on) => {
    on.server.answers[Q] = jobs(9);
    return asked(on, Q);
  }),
  "nine jobs, all shown": opens({}, async (on) => {
    on.server.answers[Q] = jobs(9);
    await asked(on, Q);
    await press(on, "Show all 9 jobs");
  }),
  "one job without an ID": opens({}, (on) => {
    const found = jobs(1);
    if (found.kind === "jobs")
      found.orders = [job(1, { code: null, asset: null, scheduled_day: null })];
    on.server.answers[Q] = found;
    return asked(on, Q);
  }),
  "no jobs, and how many before": opens({}, (on) => {
    on.server.answers[Q] = jobs(0, {
      as_of: "2026-12-15T15:00:00.000Z",
      count: 3,
    });
    return asked(on, Q);
  }),
  "jobs, and no history then": opens({}, (on) => {
    on.server.answers[Q] = jobs(2, {
      as_of: "2026-12-15T15:00:00.000Z",
      count: null,
    });
    return asked(on, Q);
  }),
  "a question Hum can't read": opens({}, (on) => {
    on.server.answers["What is the weather?"] = { kind: "unsupported" };
    return asked(on, "What is the weather?");
  }),
  "a question they may not ask": opens({}, (on) => {
    on.server.answers[DRAFT] = { kind: "not_allowed" };
    return asked(on, DRAFT);
  }),
  "an answer Hum can't give now": opens({}, (on) => {
    on.server.answers[Q] = { kind: "unavailable" };
    return asked(on, Q);
  }),
  "a draft": opens({ here: JOB }, (on) => {
    on.server.answers[DRAFT] = draft;
    return asked(on, DRAFT);
  }),
  "a draft, rejected": opens({ here: JOB }, async (on) => {
    on.server.answers[DRAFT] = draft;
    await asked(on, Q, DRAFT);
    await press(on, "Reject draft");
  }),
  "two questions, both suggestions used": opens({}, (on) => asked(on, Q, P1)),
  "answers, another page now": opens({}, async (on) => {
    await asked(on, Q);
    on.page.here = JOB;
  }),
  "answers, the page leaves something out": opens(
    { note: "It doesn’t use these filters: Crew." },
    (on) => asked(on, Q),
  ),
  "a job on its way to this phone": opens({}, async (on) => {
    await asked(on, Q);
    await press(on, jobLabel(1));
  }),
  "a job that hasn't come": opens({ patience: 1 }, async (on) => {
    await asked(on, Q);
    await press(on, jobLabel(1));
    await new Promise((done) => setTimeout(done, 10));
  }),
  "as many questions as it keeps": opens({}, (on) => {
    const questions = Array.from(
      { length: MAX_ASK_QUESTIONS },
      (_, i) => `Show P${(i % 4) + 1} jobs, ${i}`,
    );
    for (const question of questions) on.server.answers[question] = jobs(0);
    return asked(on, ...questions);
  }),
  "checking again": opens({}, async (on) => {
    await asked(on, Q);
    on.server.hold = true;
    on.ask().session.recheck();
  }),
  "access not checked": opens({}, async (on) => {
    await asked(on, Q);
    on.server.outcome = { state: "unverified" };
    on.ask().session.recheck();
  }),
  "ended, access changed": opens({}, async (on) => {
    await asked(on, Q);
    on.server.outcome = { state: "changed" };
    on.ask().session.recheck();
  }),
  "ended, no access": opens({}, async (on) => {
    await asked(on, Q);
    on.server.outcome = { state: "no_access" };
    on.ask().session.recheck();
  }),
  "ended, Hum's AI is off": opens({}, async (on) => {
    await asked(on, Q);
    on.server.outcome = { state: "ai_off" };
    on.ask().session.recheck();
  }),
  "ended, signed out": opens({}, async (on) => {
    await asked(on, Q);
    on.server.outcome = { state: "signed_out", error: "session_ended" };
    on.ask().session.recheck();
  }),
  minimized: opens({}, async (on) => {
    await asked(on, Q);
    await press(on, "Minimize conversation");
  }),
  "minimized, access not checked": opens({}, async (on) => {
    await asked(on, Q);
    await press(on, "Minimize conversation");
    on.server.outcome = { state: "unverified" };
    on.ask().session.recheck();
  }),
  "minimized, then ended": opens({}, async (on) => {
    await asked(on, Q);
    await press(on, "Minimize conversation");
    on.server.outcome = { state: "changed" };
    on.ask().session.recheck();
  }),
};

/** What a job's row is called. */
export function jobLabel(n: number) {
  const { code, title } = job(n);
  return [title, code, ...backlogOrderFacts(job(n))].join(" · ");
}

export { ASSET, Q as QUESTION };
