import assert from "node:assert/strict";
import { test } from "node:test";
import { platforms } from "./draw-part.ts";
import { closeOutSheet, workList } from "./phone-fields-1360-draw.ts";
import { read, states } from "./phone-fields-1360-states.ts";
import { today } from "./phone-fields-1360-today.ts";

// Close out's six boxes and the work list's search say, offer and send what
// they did before they became the shared field. phone-fields-1360-today.ts is
// what they said then; `changed` names every line that is not the same.

/** Lines the shared field says another way. */
type Change = { was: readonly string[]; is: readonly string[] };

/** A heading that was one box's name is now that box's label. */
const label = (words: string): Change => ({ was: [`# ${words}`], is: [words] });
const needed: Change = {
  was: ["# Reason", "Required"],
  is: ["Reason · Required"],
};
/** A box that had no name to see has one over it, in words the app has. */
const named = (words: string, box: string): Change => ({
  was: [box],
  is: [words, box],
});

const recorded = (reason: string) =>
  `Recorded as “Confirmed by Sam Kim for Ana Ruiz · ${reason}” in Activity and the audit trail.`;
const help = "Required with Other. Type why Ana can’t confirm.";
/** What is wrong stands under the box it is about, where the help was. */
const beside = (error: string, reason: string): Change => ({
  was: [help, recorded(reason), `! ${error}`],
  is: [`! ${error}`, recorded(reason)],
});

const partBox = "<(Type the part name)>";
const ownWordsBox = "<(Say it in your own words)>";

const changed: Record<string, readonly Change[]> = {
  "note, nothing yet": [label("Note (optional)")],
  "note, typed": [label("Note (optional)")],
  "note, refused": [label("Note (optional)")],
  "part, adding": [named("Add a part", partBox)],
  "part, words that match": [named("Add a part", "<be>")],
  "part, blank": [named("Add a part", "<  >")],
  "part, one there and adding": [named("Add a part", "<belt>")],
  "other, open": [named("Problem", ownWordsBox)],
  "other, typed": [named("Problem", "<Belt walked off>")],
  "other, blank": [named("Problem", ownWordsBox)],
  "other in a proposal, kept from before": [named("Cause", "<Loose bolt>")],
  "other in a proposal, blank": [named("Cause", "< >")],
  "reason, nothing chosen": [label("Reason (optional)")],
  "reason, nothing chosen and tried": [label("Reason (optional)")],
  "reason, typed for a reason of the list": [label("Reason (optional)")],
  "reason, Other": [needed],
  "reason, Other and blank": [needed, beside(help, "Other")],
  "reason, Other and typed": [needed],
  "reason, Other and confirmed": [needed],
  "reason, too long": [
    label("Reason (optional)"),
    beside("Use 500 characters or fewer.", "Has left"),
  ],
  "reason, changed meanwhile": [label("Reason (optional)")],
  "follow-up, as Hum heard it": [label("Follow-up")],
  "follow-up, changed and done": [label("Follow-up")],
  "follow-up, blank": [label("Follow-up")],
  "follow-up, too long": [label("Follow-up")],
  "parts in a proposal, adding": [named("Add a part", "<bearing>")],
};

const since = (lines: readonly string[], { was, is }: Change) => {
  const at = lines.flatMap((_, i) =>
    was.every((line, j) => lines[i + j] === line) ? [i] : [],
  );
  const [from, ...more] = at;
  assert.ok(
    from !== undefined && more.length === 0,
    `${was.join(" | ")} is there ${at.length} times`,
  );
  return [...lines.slice(0, from), ...is, ...lines.slice(from + was.length)];
};

/** At large text what is missing leaves the bar for the page, under its head. */
const gapOnPage = (lines: readonly string[]) => {
  const gap = lines.findIndex((line) =>
    /^\d+ fields? needed to complete$/.test(line),
  );
  const bar = lines.findIndex((line) => line.startsWith("[Complete]"));
  const head = lines.indexOf("# Close out");
  if (gap < 0 || bar < gap || head < 0) return lines;
  const page = head + 3; // the code, then its type, asset and priority
  return [
    ...lines.slice(0, page),
    ...lines.slice(gap, bar),
    ...lines.slice(page, gap),
    ...lines.slice(bar),
  ];
};

test("every state has its record", () => {
  assert.deepEqual(Object.keys(states), Object.keys(today));
  for (const name of Object.keys(changed)) assert.ok(name in today, name);
});

for (const [name, open] of Object.entries(states))
  test(`the same words, order and sends: ${name}`, () => {
    const lines = (changed[name] ?? []).reduce(since, [...(today[name] ?? [])]);
    for (const platform of platforms)
      for (const fontScale of [1, 3.1])
        assert.deepEqual(
          read(open({ platform, fontScale })),
          fontScale > 1 ? gapOnPage(lines) : lines,
          `${platform} at ${fontScale}`,
        );
  });

test("a note takes nothing away that is recorded already", () => {
  const screen = closeOutSheet({
    work: "preventive",
    shown: { cause: { key: "wear" }, note: "Belt was loose" },
  });
  screen.type("Belt was loose again");
  screen.tap("Complete");
  assert.deepEqual(screen.did[1], {
    complete: { note: "Belt was loose again" },
  });
});

test("a search stays in the list that was chosen", () => {
  const screen = workList();
  screen.tap("Not ready, 0");
  screen.tap("Search work");
  screen.type("belt");
  assert.ok(read(screen).includes("[Not ready, 0] on"));
});
