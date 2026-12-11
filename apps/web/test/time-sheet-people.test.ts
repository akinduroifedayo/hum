import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createLabourApi, type PeriodAnswer } from "../src/labour-api.ts";
import { LONG_WAIT_MS } from "../src/loading-phase-model.ts";
import {
  type AnswerState,
  answerFor,
  answerToKeep,
  everyoneLabel,
  exportState,
  fieldSummary,
  knownNames,
  longWaitLeft,
  longWaitShown,
  matchesSpoken,
  menuState,
  newAsk,
  type PickerRow,
  periodChanged,
  periodKey,
  pickedEntries,
  pickerFooter,
  pickerRows,
  RECOUNT_DELAY_MS,
  rowLabel,
  sentAt,
  toggleEveryone,
  togglePerson,
} from "../src/time-sheet-people-model.ts";

const signal = new AbortController().signal;
const site = "Dallas Plant 02";
const marco = "00000000-0000-4000-8000-000000000001";
const dana = "00000000-0000-4000-8000-000000000002";
const sam = "00000000-0000-4000-8000-000000000003";
const kai = "00000000-0000-4000-8000-000000000004";
const lee = "00000000-0000-4000-8000-000000000005";
const gone = "00000000-0000-4000-8000-000000000006";

const answer: PeriodAnswer = {
  people: [
    {
      person_id: dana,
      name: "Dana Reyes",
      guest: false,
      roles: ["Technician"],
      access_ended: false,
      entries: 0,
      email: "dana@example.test",
    },
    {
      person_id: kai,
      name: "Kai Brandt",
      guest: true,
      roles: [],
      access_ended: false,
      entries: 4,
      email: "kai@northside.example",
    },
    {
      person_id: lee,
      name: "Lee Ortiz",
      guest: false,
      roles: [],
      access_ended: true,
      entries: 2,
    },
    {
      person_id: marco,
      name: "Marco Vélez",
      guest: false,
      roles: ["Technician"],
      access_ended: false,
      entries: 38,
    },
    {
      person_id: sam,
      name: "Sam Kim",
      guest: false,
      roles: ["Supervisor", "Planner"],
      access_ended: false,
      entries: 170,
    },
  ],
  total: 214,
  any_entries: true,
};
const label = (row: PickerRow | undefined) => (row ? rowLabel(row) : "");
const held: AnswerState = { kind: "held", answer };
const names = knownNames(
  knownNames(
    new Map(),
    [
      {
        person_id: gone,
        name: "Ola Gone",
        guest: false,
        roles: ["Technician"],
      },
    ],
    true,
  ),
  answer.people,
  true,
);

test("the Period answer reads people, counts, total and any_entries from the site route, never money", async () => {
  const calls: string[] = [];
  const bodies: unknown[] = [
    answer,
    { ...answer, total: -1 },
    { ...answer, people: [{ ...answer.people[0], entries: 1.5 }] },
    { people: [], total: 0, any_entries: "no" },
  ];
  const api = createLabourApi(async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.method, "GET");
    assert.equal(init?.signal, signal);
    return Response.json(bodies.shift());
  });
  const period = { from: "2026-12-01", to: "2026-12-08" };
  const read = await api.timeSheetPeople("site a", period, signal);
  assert.ok(read.ok);
  assert.deepEqual(read.value, answer);
  assert.equal(read.value.people[2]?.email, undefined);
  for (let left = 3; left > 0; left -= 1)
    assert.equal(
      (await api.timeSheetPeople("site a", period, signal)).ok,
      false,
    );
  assert.deepEqual(calls, [
    "/api/sites/site%20a/time-sheet/people?from=2026-12-01&to=2026-12-08",
    "/api/sites/site%20a/time-sheet/people?from=2026-12-01&to=2026-12-08",
    "/api/sites/site%20a/time-sheet/people?from=2026-12-01&to=2026-12-08",
    "/api/sites/site%20a/time-sheet/people?from=2026-12-01&to=2026-12-08",
  ]);
  assert.equal(
    "timeSheetCount" in api,
    false,
    "the old count client is gone with its endpoint",
  );
});

test("Everyone and named people are never on together, and nothing falls back to Everyone", () => {
  assert.deepEqual(togglePerson("everyone", marco), [marco]);
  assert.deepEqual(togglePerson([marco], dana), [marco, dana]);
  assert.deepEqual(togglePerson([marco, dana], marco), [dana]);
  assert.deepEqual(togglePerson([dana], dana), []);
  assert.equal(toggleEveryone([marco, dana]), "everyone");
  assert.equal(toggleEveryone([]), "everyone");
  assert.deepEqual(toggleEveryone("everyone"), []);
});

test("N is the site total with Everyone, else the sum of the picked people's rows, from the answer already held", () => {
  assert.equal(pickedEntries("everyone", answer), 214);
  assert.equal(pickedEntries([marco, sam], answer), 208);
  assert.equal(pickedEntries([marco, gone], answer), 38);
  assert.equal(pickedEntries([], answer), 0);
  assert.equal(pickedEntries([marco], null), null);
  assert.equal(pickedEntries("everyone", null), null);
});

test("a count is never shown for a Period other than the current one; the recount waits 300ms", () => {
  assert.equal(RECOUNT_DELAY_MS, 300);
  const now = periodKey({ from: "2026-12-01", to: "2026-12-08" });
  const older = periodKey({ from: "2026-11-01", to: "2026-12-08" });
  assert.notEqual(now, older);
  assert.deepEqual(answerFor(null, now), { kind: "pending" });
  assert.deepEqual(answerFor({ key: older, state: held }, now), {
    kind: "pending",
  });
  assert.deepEqual(answerFor({ key: now, state: held }, now), held);
  assert.deepEqual(answerFor({ key: now, state: { kind: "failed" } }, now), {
    kind: "failed",
  });
});

test("going back to a Period before the newer one answers recounts it, never reusing the old answer", () => {
  const a = periodKey({ from: "2026-12-01", to: "2026-12-08" });
  const b = periodKey({ from: "2026-11-01", to: "2026-12-08" });
  const exportFor = (state: AnswerState) =>
    exportState({
      online: true,
      periodValid: true,
      picks: "everyone",
      answer: state,
      site,
      locale: "en-US",
    });
  // A's answer is held and Export is on.
  let kept: { key: string; state: AnswerState } | null = {
    key: a,
    state: held,
  };
  assert.equal(exportFor(answerFor(kept, a)).primary.disabled, false);
  // A → B: disabled at once while B is asked for.
  kept = periodChanged(kept, b);
  assert.equal(exportFor(answerFor(kept, b)).row, 4);
  // B → A before B answers: still disabled, and A is asked for afresh.
  kept = periodChanged(kept, a);
  const back = exportFor(answerFor(kept, a));
  assert.equal(back.row, 4);
  assert.equal(back.primary.disabled, true);
  assert.equal(back.primary.label, "Export – entries");
  // The same Period again (no change) keeps the answer held for it.
  const same = { key: a, state: held };
  assert.equal(periodChanged(same, a), same);
});

test("rows are A–Z with role, Guest or Access ended, picked former workers stay, and the Everyone row hides while searching", () => {
  const all = pickerRows({
    answer,
    picks: [gone],
    names,
    query: "",
    admin: false,
  });
  assert.equal(all.everyone, true);
  assert.deepEqual(
    all.rows.map((row) => [
      row.name,
      row.detail,
      row.guest,
      row.entries,
      row.picked,
    ]),
    [
      ["Dana Reyes", "Technician", false, 0, false],
      ["Kai Brandt", "", true, 4, false],
      ["Lee Ortiz", "Access ended", false, 2, false],
      ["Marco Vélez", "Technician", false, 38, false],
      ["Ola Gone", "Access ended", false, 0, true],
      ["Sam Kim", "Planner, Supervisor", false, 170, false],
    ],
  );
  assert.equal(label(all.rows[3]), "Marco Vélez, Technician, 38 entries");
  assert.equal(label(all.rows[1]), "Kai Brandt, Guest, 4 entries");
  assert.equal(label(all.rows[2]), "Lee Ortiz, Access ended, 2 entries");
  assert.equal(
    everyoneLabel(site, 214),
    "Everyone at Dallas Plant 02, 214 entries",
  );
  assert.equal(
    everyoneLabel(site, null),
    "Everyone at Dallas Plant 02, entry count unavailable",
  );

  const search = (query: string, admin = false, picks: string[] = []) =>
    pickerRows({ answer, picks, names, query, admin });
  assert.equal(search("mar").everyone, false);
  assert.deepEqual(
    search("MARCO").rows.map((row) => row.name),
    ["Marco Vélez"],
  );
  assert.deepEqual(
    search("velez").rows.map((row) => row.name),
    ["Marco Vélez"],
  );
  assert.deepEqual(
    search("planner").rows.map((row) => row.name),
    ["Sam Kim"],
  );
  assert.deepEqual(
    search("northside").rows,
    [],
    "a Manager never matches email",
  );
  assert.deepEqual(
    search("northside", true).rows.map((row) => row.name),
    ["Kai Brandt"],
  );
  const hidden = search("dana", false, [marco]);
  assert.deepEqual(
    hidden.rows.map((row) => row.name),
    ["Dana Reyes"],
  );
  assert.equal(matchesSpoken(4), "4 people match");
  assert.equal(matchesSpoken(1), "1 person matches");
});

test("a picked guest who drops out of the next answer reads Access ended, not Guest", () => {
  const next: PeriodAnswer = {
    ...answer,
    people: answer.people.filter((person) => person.person_id !== kai),
  };
  const rows = pickerRows({
    answer: next,
    picks: [kai],
    names,
    query: "",
    admin: false,
  }).rows;
  const row = rows.find((r) => r.id === kai);
  assert.ok(row);
  assert.equal(row.ended, true);
  assert.equal(row.guest, false, "Access ended wins over the Guest badge");
  assert.equal(row.detail, "Access ended");
  assert.equal(label(row), "Kai Brandt, Access ended, 0 entries");
});

test("email search follows the current role, and an Admin's emails go once Admin access ends", () => {
  // The dialog gates email search on the role now, never on the answer held.
  const tsx = readFileSync(
    new URL("../src/labour/TimeSheetExportDialog.tsx", import.meta.url),
    "utf8",
  );
  const page = readFileSync(
    new URL("../src/labour/LabourSettingsPage.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(tsx, /email !== undefined/);
  assert.match(page, /<TimeSheetExportDialog[\s\S]*?admin=\{admin\}/);
  // Downgraded to Manager: nothing held still carries an email.
  const forgotten = knownNames(names, [], false);
  assert.equal(
    [...forgotten.values()].some((person) => "email" in person),
    false,
  );
  const plain = answerToKeep(held, false);
  assert.equal(plain.kind, "held");
  assert.equal(
    plain.kind === "held" && plain.answer.people.some((p) => "email" in p),
    false,
  );
  assert.deepEqual(answerToKeep({ kind: "pending" }, false), {
    kind: "pending",
  });
  // Even a search still flagged Admin finds no email once they're dropped.
  for (const answer of [null, plain.kind === "held" ? plain.answer : null])
    assert.deepEqual(
      pickerRows({
        answer,
        picks: [kai],
        names: forgotten,
        query: "northside",
        admin: true,
      }).rows,
      [],
    );
});

test("an Admin's Period answer that lands after a downgrade to Manager brings no email back", () => {
  // Asked as Admin, answered after the role became Manager: the role when the
  // answer is stored decides, not the role when it was asked for.
  const known = knownNames(knownNames(names, [], false), answer.people, false);
  assert.equal(
    [...known.values()].some((person) => "email" in person),
    false,
    "the known-person map keeps no email",
  );
  const late = answerToKeep(held, false);
  assert.equal(
    late.kind === "held" && late.answer.people.some((p) => "email" in p),
    false,
    "the held answer keeps no email",
  );
  const lateAnswer = late.kind === "held" ? late.answer : null;
  for (const admin of [false, true])
    assert.deepEqual(
      pickerRows({
        answer: lateAnswer,
        picks: [kai],
        names: known,
        query: "northside",
        admin,
      }).rows,
      [],
    );
  // Still Admin when it lands: the emails stay for Admin search.
  assert.deepEqual(answerToKeep(held, true), held);
  assert.equal(
    knownNames(new Map(), answer.people, true).get(kai)?.email,
    "kai@northside.example",
  );
  // The dialog stores every answer under the role at write time, read through
  // a ref, never the role captured when the request was made.
  const tsx = readFileSync(
    new URL("../src/labour/TimeSheetExportDialog.tsx", import.meta.url),
    "utf8",
  );
  const stored =
    /\.timeSheetPeople\([\s\S]*?RECOUNT_DELAY_MS\)/.exec(tsx)?.[0] ?? "";
  assert.match(stored, /const asAdmin = adminNow\.current/);
  assert.match(stored, /knownNames\(was, result\.value\.people, asAdmin\)/);
  assert.match(stored, /answerToKeep\([\s\S]*?asAdmin,?\s*\)/);
  assert.match(tsx, /adminNow\.current = admin/);
});

test("the long-wait loader counts 2s from the count's start, so People opened 2.5s in shows it at once", () => {
  assert.equal(LONG_WAIT_MS, 2000);
  const asked = 1_000_000;
  assert.equal(longWaitLeft(asked, asked), 2000);
  assert.equal(longWaitLeft(asked, asked + 500), 1500);
  // People opened 2.5s into an unanswered count: no more skeleton wait.
  assert.equal(longWaitLeft(asked, asked + 2500), 0);
  assert.equal(longWaitLeft(asked, asked + 2000), 0);
});

test("the long wait belongs to one ask: A→B→A, offline→online and clear→restore never reuse an earlier send", () => {
  // Each time a count starts it is a new ask, even for the same Period, so a
  // send recorded for an earlier ask can never stand for the live one.
  const t0 = 1_000_000;
  const a1 = newAsk("A");
  const sentA1 = { ask: a1, at: t0 };
  assert.equal(sentAt(a1, sentA1), t0);
  // A→B→A: back on A it is a fresh ask; A's old send doesn't count.
  const b = newAsk("B");
  assert.equal(sentAt(b, sentA1), null);
  const a2 = newAsk("A");
  assert.equal(sentAt(a2, sentA1), null);
  assert.equal(longWaitShown(a2, sentA1, t0 + 5000), false);
  // Offline (or a date cleared): no live ask, so no loader at all.
  assert.equal(sentAt(null, sentA1), null);
  assert.equal(longWaitShown(null, sentA1, t0 + 5000), false);
  // Back online / date restored: a new ask; until its own send, no loader.
  const a3 = newAsk("A");
  assert.equal(longWaitShown(a3, sentA1, t0 + 9000), false);
  // Its own send starts the 2s: 1,999 ms no loader, 2,000 ms loader.
  const sentA3 = { ask: a3, at: t0 + 9000 };
  assert.equal(longWaitShown(a3, sentA3, t0 + 9000 + 1999), false);
  assert.equal(longWaitShown(a3, sentA3, t0 + 9000 + 2000), true);
});

test("with no answer held, only the picked rows show, A–Z, with count unavailable, and search filters them", () => {
  const none = pickerRows({
    answer: null,
    picks: [sam, marco],
    names,
    query: "",
    admin: false,
  });
  assert.deepEqual(
    none.rows.map((row) => [row.name, row.entries, row.picked]),
    [
      ["Marco Vélez", null, true],
      ["Sam Kim", null, true],
    ],
  );
  assert.equal(
    label(none.rows[0]),
    "Marco Vélez, Technician, entry count unavailable",
  );
  assert.deepEqual(
    pickerRows({
      answer: null,
      picks: [sam, marco],
      names,
      query: "sam",
      admin: false,
    }).rows.map((row) => row.name),
    ["Sam Kim"],
  );
  assert.deepEqual(
    pickerRows({
      answer: null,
      picks: "everyone",
      names,
      query: "",
      admin: false,
    }).rows,
    [],
  );
});

test("the field summary drops to a count or the short Everyone before clipping, and its name carries the full state", () => {
  assert.deepEqual(fieldSummary({ picks: "everyone", answer, names, site }), {
    options: ["Everyone at Dallas Plant 02 (5)", "Everyone (5)"],
    muted: false,
    label: "People, Everyone at Dallas Plant 02, 5 people",
  });
  assert.deepEqual(
    fieldSummary({ picks: "everyone", answer: null, names, site }),
    {
      options: ["Everyone at Dallas Plant 02", "Everyone"],
      muted: false,
      label: "People, Everyone at Dallas Plant 02",
    },
  );
  assert.deepEqual(fieldSummary({ picks: [marco], answer, names, site }), {
    options: ["Marco Vélez", "1 person"],
    muted: false,
    label: "People, 1 picked: Marco Vélez",
  });
  assert.deepEqual(
    fieldSummary({ picks: [marco, dana], answer: null, names, site }),
    {
      options: ["Marco Vélez, Dana Reyes", "2 people"],
      muted: false,
      label: "People, 2 picked: Marco Vélez, Dana Reyes",
    },
  );
  assert.deepEqual(
    fieldSummary({ picks: [marco, dana, sam], answer, names, site }),
    {
      options: ["3 people"],
      muted: false,
      label: "People, 3 picked: Marco Vélez, Dana Reyes, Sam Kim",
    },
  );
  assert.deepEqual(fieldSummary({ picks: [], answer, names, site }), {
    options: ["Nobody picked"],
    muted: true,
    label: "People, nobody picked",
  });
});

test("the footer reads N picked with Clear, or Everyone with Clear hidden", () => {
  assert.deepEqual(pickerFooter("everyone"), {
    text: "Everyone",
    count: null,
    clear: false,
  });
  assert.deepEqual(pickerFooter([marco, dana, sam]), {
    text: "3 picked",
    count: 3,
    clear: true,
  });
  assert.deepEqual(pickerFooter([]), {
    text: "0 picked",
    count: 0,
    clear: true,
  });
});

test("the first table row that applies wins the primary and the one export message", () => {
  const state = (overrides: Partial<Parameters<typeof exportState>[0]>) =>
    exportState({
      online: true,
      periodValid: true,
      picks: "everyone",
      answer: held,
      site,
      locale: "en-US",
      ...overrides,
    });
  const brief = (s: ReturnType<typeof exportState>) => [
    s.row,
    s.primary.hidden ? null : s.primary.label,
    s.primary.disabled,
    s.message?.text ?? null,
    s.message?.where ?? null,
  ];

  assert.deepEqual(brief(state({ online: false, picks: [] })), [
    2,
    null,
    true,
    "Exporting time sheets needs a connection.",
    "fields",
  ]);
  assert.equal(state({ online: false }).message?.offline, true);
  assert.deepEqual(brief(state({ picks: [], answer: { kind: "pending" } })), [
    3,
    "Export 0 entries",
    true,
    "Pick at least one person, or Everyone.",
    "people",
  ]);
  assert.deepEqual(brief(state({ answer: { kind: "pending" } })), [
    4,
    "Export – entries",
    true,
    "Counting entries…",
    "primary",
  ]);
  assert.equal(state({ answer: { kind: "pending" } }).message?.muted, true);
  const failed = state({ picks: [marco], answer: { kind: "failed" } });
  assert.deepEqual(brief(failed), [
    5,
    "Export – entries",
    true,
    "Couldn’t count entries.",
    "primary",
  ]);
  assert.equal(failed.message?.retry, true);
  const empty: AnswerState = {
    kind: "held",
    answer: { people: [], total: 0, any_entries: false },
  };
  assert.deepEqual(brief(state({ answer: empty })), [
    6,
    "Export 0 entries",
    true,
    "No time logged at Dallas Plant 02 yet.",
    "period",
  ]);
  assert.deepEqual(brief(state({ picks: [dana] })), [
    7,
    "Export 0 entries",
    true,
    "No time logged by these people in this period.",
    "period",
  ]);
  const quiet: AnswerState = {
    kind: "held",
    answer: { ...answer, total: 0, people: [] },
  };
  assert.deepEqual(brief(state({ answer: quiet })), [
    7,
    "Export 0 entries",
    true,
    "No time logged at Dallas Plant 02 in this period.",
    "period",
  ]);
  const ready = state({});
  assert.deepEqual(brief(ready), [8, "Export 214 entries", false, null, null]);
  assert.equal(ready.primary.entries, "214");
  assert.equal(ready.spoken, "214 entries");
  assert.deepEqual(brief(state({ picks: [lee, gone] })), [
    8,
    "Export 2 entries",
    false,
    null,
    null,
  ]);
  const big: AnswerState = {
    kind: "held",
    answer: { ...answer, total: 12_480 },
  };
  assert.deepEqual(brief(state({ answer: big })), [
    8,
    "Prepare 12,480 entries",
    false,
    null,
    null,
  ]);
  assert.equal(state({ answer: big }).primary.prepare, true);
  assert.equal(
    state({ answer: { ...big, answer: { ...answer, total: 5000 } } }).primary
      .prepare,
    false,
  );
  const one: AnswerState = { kind: "held", answer: { ...answer, total: 1 } };
  assert.equal(state({ answer: one }).primary.label, "Export 1 entry");
  assert.equal(state({ answer: one }).spoken, "1 entry");
  assert.equal(failed.spoken, "Couldn’t count entries.");
});

test("menu states: loading, failed, offline with or without an answer, and no match only after the list loaded", () => {
  assert.equal(
    menuState({
      online: true,
      answer: { kind: "pending" },
      query: "",
      shown: 0,
    }),
    "loading",
  );
  assert.equal(
    menuState({
      online: true,
      answer: { kind: "failed" },
      query: "",
      shown: 0,
    }),
    "failed",
  );
  assert.equal(
    menuState({ online: false, answer: held, query: "", shown: 5 }),
    "offline-held",
  );
  assert.equal(
    menuState({
      online: false,
      answer: { kind: "failed" },
      query: "",
      shown: 1,
    }),
    "offline-none",
  );
  assert.equal(
    menuState({ online: true, answer: held, query: "", shown: 5 }),
    "ready",
  );
  assert.equal(
    menuState({ online: true, answer: held, query: "kowal", shown: 0 }),
    "no-match",
  );
  assert.equal(
    menuState({
      online: true,
      answer: { kind: "pending" },
      query: "kowal",
      shown: 0,
    }),
    "loading",
  );
});
