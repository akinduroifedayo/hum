import assert from "node:assert/strict";
import { test } from "node:test";
import { platforms } from "./draw-part.ts";
import { read, shows } from "./phone-purchases-1357-samples.ts";
import { today } from "./phone-purchases-1357-today.ts";

// The purchase screens in the new look say and do what they did before: every
// fact is still there, and every action is there for the same person, in the
// same order and just as usable. What moved or got better words is listed here.

/** A name and its number are two lines now, read with a comma between them. */
const plain = (line: string) =>
  line.replaceAll("‑", "-").replaceAll(/[  ]/g, " ").replaceAll(", ", " ");
/** The single facts in some lines: a code, a name, a number with its word. */
const facts = (lines: readonly string[]) =>
  lines.flatMap((line) =>
    plain(line)
      .replace(/^\[(.*)\].*$/, "$1")
      .replace(/^# /, "")
      .split(" · ")
      .filter((fact) => fact.trim() !== ""),
  );
type Action = { says: string; state: string };
const actions = (lines: readonly string[]): Action[] =>
  lines.flatMap((line) => {
    const found = /^\[(.*)\](.*)$/.exec(plain(line));
    return found
      ? [{ says: found[1] as string, state: (found[2] as string).trim() }]
      : [];
  });

/** Words that changed, for every screen: what it said, and what it says now. */
const swapped: Record<string, string> = {
  // The mark for a picked request is drawn, and spoken as chosen.
  "○ Conveyor bearing": "Conveyor bearing",
  "✓ Conveyor bearing": "Conveyor bearing",
};
const splitDates = {
  // The page is named by the order it shows.
  Purchases: "PO-0009",
  // A date a person reads, and a word where there is none.
  "Expected arrival 2027-01-08": "Expected arrival Fri 8 Jan 2027",
  "Expected arrival –": "Expected arrival Unavailable",
};
const failedRecord = "This purchase didn’t load.";
/** The same, in one state only. */
const swappedIn: Record<string, Record<string, string>> = {
  "list, no orders": { "No records yet": "No purchase orders yet" },
  // It waits for purchases, not for vendors.
  "list, loading": { "Loading vendors…": "Loading purchases…" },
  "record, loading": { "Loading vendors…": "Loading purchase…" },
  // What did not load was never refused.
  "list, failed": {
    "This action is unavailable.": "Couldn’t load purchases",
  },
  "record, failed": { "This action is unavailable.": failedRecord },
  "choose an order, failed": {
    "This action is unavailable.": "Couldn’t load purchases",
    "Refresh order": "Retry",
  },
  // The way back names the record, and stands in the bar at the top.
  "held units, closing": { "Back to delivery": "Back to PO-0007" },
  // The field is named by the job and what it needs, once.
  "combine or split, enter": {
    "Units for job WO-0031 Reseal the pump = ()":
      "WO-0031 Reseal the pump Units for job 5 = ()",
  },
  "order, a service with its date": { "2027-01-11": "Mon 11 Jan 2027" },
  "split order, failed": {
    Purchases: "Order",
    "The requester and editors of pending terms cannot decide.": failedRecord,
  },
  "split order, loading": { Purchases: "Order" },
  // A new request is submitted, as on web. Only a change is saved.
  "draft, new": { "Save changes": "Submit request" },
  "draft, parts did not load": {
    "Save changes": "Submit request",
    "The requester and editors of pending terms cannot decide.":
      "The parts, vendors or prices didn’t load. Try again.",
  },
  "split order, no signal": { Purchases: "Order" },
  ...Object.fromEntries(
    [
      "waiting for this person",
      "a reason written",
      "waiting for someone else",
      "two currencies",
      "rejected",
      "may amend",
      "amending",
      "sent and part received",
      "a service line",
    ].map((state) => [`split order, ${state}`, splitDates]),
  ),
};
const waitingFirst = [
  "Close",
  "Purchase requests",
  "Purchase orders",
  "New request",
  "PR-0012",
  "Conveyor bearing",
  "PR-0010",
  "Example Seal Supply",
  "PR-0008",
  "Next page",
  "Combine requests",
];
/** Actions that are in another place in a state now, in their new order. */
const reordered: Record<string, readonly string[]> = {
  // What waits for this person comes first. What is picked is acted on below.
  "list, requests": waitingFirst,
  "list, requests, may only read": waitingFirst,
  "list, one request picked": waitingFirst,
  "list, more to come": waitingFirst,
  // Android's button to receive floats, so it was always read last.
  "android: list, orders": [
    "Close",
    "Purchase requests",
    "Purchase orders",
    "PO-0009",
    "PO-0007",
    "Receive delivery",
  ],
  // The next step on an order is the filled one, under the page.
  "order, part of it received": ["Close", "", "Comments", "Receive delivery"],
  "order, held units to settle": [
    "Close",
    "",
    "Record supplier return (2)",
    "Review order amendment",
    "Close unavailable balance",
    "Comments",
    "Receive delivery",
  ],
  "order, a service": [
    "Close",
    "Service",
    "Add vendor date",
    "Comments",
    "Record service completion",
  ],
  "order, a service with its date": [
    "Close",
    "Service",
    "Amend order",
    "Remove vendor date",
    "Comments",
    "Record service completion",
  ],
  "split order, sent and part received": ["Close", "", "Receive delivery"],
};
/** The way back stands on the page itself now, and not on one around it. */
const added: Record<string, readonly string[]> = Object.fromEntries([
  ...["enter", "wrong numbers", "review", "no signal", "a service"].map(
    (state) => [`receive, ${state}`, ["Back to PO-0007"]],
  ),
  ...["first item", "second item", "review"].map((state) => [
    `receive a split order, ${state}`,
    ["Back to PO-0009"],
  ]),
  ...["new", "amend", "from a low stock alert", "parts did not load"].map(
    (state) => [`draft, ${state}`, ["Back to Purchases"]],
  ),
]);
/** How a control stands, where it says it better now. */
const stands: Record<string, Record<string, string>> = {
  // The vendor in use can't be picked again, and says that it is the one.
  "split order, amending": { "Sample Bearing Co": "chosen" },
};

const now = (state: string, fact: string) =>
  plain(swappedIn[state]?.[fact] ?? swapped[fact] ?? fact);

for (const platform of platforms)
  for (const state of Object.keys(shows))
    test(`${platform}: ${state}, says and does what it did`, async () => {
      const before = today[state];
      assert.ok(before, "a state with no record of what it said");
      const lines = await read(state, platform);
      const said = plain(lines.join("\n"));
      assert.deepEqual(
        facts(before)
          .map((fact) => now(state, fact))
          .filter((fact) => !said.includes(fact)),
        [],
        `gone from:\n${lines.join("\n")}`,
      );
      const after = actions(lines);
      const wanted = [
        ...(added[state] ?? []).map((says) => ({ says: [says], state: "" })),
        ...actions(before).map(({ says, state: how }) => ({
          says: says.split(" · ").map((fact) => now(state, fact)),
          state: stands[state]?.[says] ?? how,
        })),
      ];
      const order = reordered[`${platform}: ${state}`] ?? reordered[state];
      if (order)
        wanted.sort(
          (a, b) =>
            order.indexOf(a.says[0] as string) -
            order.indexOf(b.says[0] as string),
        );
      assert.equal(
        after.length,
        wanted.length,
        `other actions:\n${lines.join("\n")}`,
      );
      for (const [i, want] of wanted.entries()) {
        const got = after[i] as Action;
        assert.ok(
          want.says.every((fact) => got.says.includes(fact)),
          `"${want.says.join(" · ")}" is "${got.says}"`,
        );
        assert.equal(got.state, want.state, `how "${got.says}" stands`);
      }
    });

test("every state recorded before is still drawn", () => {
  assert.deepEqual(Object.keys(shows), Object.keys(today));
});
