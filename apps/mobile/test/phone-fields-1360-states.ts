import type { Look } from "./draw-part.ts";
import {
  closeOutSheet,
  proposalScreen,
  reasonScreen,
  type Screen,
  shows,
  workList,
} from "./phone-fields-1360-draw.ts";

// Every state the six boxes of Close out and the work list's search can be
// in, reached the way a person reaches it.

const typedLists = { listsKnown: false, online: false };
const long = "x".repeat(2001);
const refused = (field: string) => () => ({
  ok: false,
  field,
  problem: "too_long",
});

const steps = (screen: Screen, ...does: ((s: Screen) => unknown)[]) => {
  for (const one of does) one(screen);
  return screen;
};
const tap = (label: string) => (s: Screen) => s.tap(label);
const type = (text: string, field?: number) => (s: Screen) =>
  s.type(text, field);

const ownWords = "Other, Say it in your own words";

/** All three typed, no parts, and Complete pressed. */
const typedAll = [
  type("Belt slipped", 0),
  type("Worn pulley", 1),
  type("Changed the pulley", 2),
  tap("No parts used"),
  tap("Complete"),
];

export const states: Record<string, (look?: Look) => Screen> = {
  "sheet, lists on the phone": (look) => closeOutSheet({}, look),
  "sheet, getting the lists": (look) =>
    closeOutSheet({ listsKnown: false }, look),
  "typed, nothing yet": (look) => closeOutSheet(typedLists, look),
  "typed, one of three": (look) =>
    steps(closeOutSheet(typedLists, look), type("Belt slipped")),
  "typed, two missing": (look) =>
    steps(closeOutSheet(typedLists, look), type("Belt slipped"), (s) =>
      s.tap("Complete"),
    ),
  "typed, only spaces": (look) =>
    steps(
      closeOutSheet(typedLists, look),
      type("   ", 1),
      tap("No parts used"),
      tap("Complete"),
    ),
  "typed, refused": (look) =>
    steps(
      closeOutSheet({ ...typedLists, complete: refused("cause") }, look),
      ...typedAll,
    ),
  "typed, refused and changed": (look) =>
    steps(
      closeOutSheet({ ...typedLists, complete: refused("cause") }, look),
      ...typedAll,
      type("Worn", 1),
    ),
  "note, nothing yet": (look) => closeOutSheet({ work: "preventive" }, look),
  "note, typed": (look) =>
    steps(
      closeOutSheet({ work: "preventive" }, look),
      type("Second belt this year"),
    ),
  "note, refused": (look) =>
    steps(
      closeOutSheet({ work: "preventive", complete: refused("note") }, look),
      type(long),
      tap("Complete"),
    ),
  "part, adding": (look) => steps(closeOutSheet({}, look), tap("Add a part")),
  "part, words that match": (look) =>
    steps(closeOutSheet({}, look), tap("Add a part"), type("be")),
  "part, blank": (look) =>
    steps(closeOutSheet({}, look), tap("Add a part"), type("  "), tap("Add")),
  "part, added": (look) =>
    steps(
      closeOutSheet({}, look),
      tap("Add a part"),
      type("Roller guide"),
      tap("Add"),
    ),
  "part, one there and adding": (look) =>
    steps(
      closeOutSheet({}, look),
      tap("Add a part"),
      type("belt"),
      tap("Use Belt B-42, typed here before"),
      tap("Add a part"),
      type("belt"),
    ),
  "other, open": (look) =>
    steps(
      closeOutSheet({}, look),
      tap("Problem, Required: Choose from the site list"),
      tap(ownWords),
    ),
  "other, typed": (look) =>
    steps(
      closeOutSheet({}, look),
      tap("Problem, Required: Choose from the site list"),
      tap(ownWords),
      type("Belt walked off"),
    ),
  "other, blank": (look) =>
    steps(
      closeOutSheet({}, look),
      tap("Problem, Required: Choose from the site list"),
      tap(ownWords),
      tap("Done"),
    ),
  "other, done": (look) =>
    steps(
      closeOutSheet({}, look),
      tap("Problem, Required: Choose from the site list"),
      tap(ownWords),
      type("Belt walked off"),
      tap("Done"),
    ),
  "other in a proposal, kept from before": (look) =>
    proposalScreen("cause", { key: "other", text: "Loose bolt" }, look),
  "other in a proposal, blank": (look) =>
    steps(
      proposalScreen("cause", { key: "other", text: "Loose bolt" }, look),
      type(" "),
      tap("Done"),
    ),
  "reason, nothing chosen": (look) => reasonScreen(undefined, look),
  "reason, nothing chosen and tried": (look) =>
    steps(reasonScreen(undefined, look), tap("Confirm for Ana")),
  "reason, typed for a reason of the list": (look) =>
    steps(reasonScreen(undefined, look), tap("Has left"), type("Last Friday")),
  "reason, Other": (look) => steps(reasonScreen(undefined, look), tap("Other")),
  "reason, Other and blank": (look) =>
    steps(reasonScreen(undefined, look), tap("Other"), tap("Confirm for Ana")),
  "reason, Other and typed": (look) =>
    steps(reasonScreen(undefined, look), tap("Other"), type("Off sick today")),
  "reason, Other and confirmed": (look) =>
    steps(
      reasonScreen(undefined, look),
      tap("Other"),
      type(" Off sick today "),
      tap("Confirm for Ana"),
    ),
  "reason, too long": (look) =>
    steps(
      reasonScreen(undefined, look),
      tap("Has left"),
      type("y".repeat(501)),
      tap("Confirm for Ana"),
    ),
  "reason, changed meanwhile": (look) =>
    steps(
      reasonScreen(() => ({ ok: false, problem: "nothing_to_confirm" }), look),
      tap("Has left"),
      tap("Confirm for Ana"),
    ),
  "follow-up, as Hum heard it": (look) =>
    proposalScreen("follow_up", { title: "Order a spare pulley" }, look),
  "follow-up, changed and done": (look) =>
    steps(
      proposalScreen("follow_up", { title: "Order a spare pulley" }, look),
      type("Order two spare pulleys"),
      tap("Done"),
    ),
  "follow-up, blank": (look) =>
    steps(
      proposalScreen("follow_up", { title: "Order a spare pulley" }, look),
      type(" "),
      tap("Done"),
    ),
  "follow-up, too long": (look) =>
    steps(proposalScreen("follow_up", null, look), type("z".repeat(201)), (s) =>
      s.tap("Done"),
    ),
  "parts in a proposal, adding": (look) =>
    steps(
      proposalScreen("parts_used", [{ name: "Belt B-42", quantity: 2 }], look),
      tap("Add a part"),
      type("bearing"),
    ),
  "parts in a proposal, added and done": (look) =>
    steps(
      proposalScreen("parts_used", [{ name: "Belt B-42", quantity: 2 }], look),
      tap("Add a part"),
      type("Roller guide"),
      (s) => s.submit(),
      tap("Done"),
    ),
  "parts in a proposal, none given": (look) =>
    steps(proposalScreen("parts_used", null, look), tap("Done")),
  "search, closed": (look) => workList({}, look),
  "search, open": (look) => steps(workList({}, look), tap("Search work")),
  "search, words that match": (look) =>
    steps(workList({}, look), tap("Search work"), type("belt")),
  "search, nothing found": (look) =>
    steps(workList({}, look), tap("Search work"), type("gearbox")),
  "search, cleared": (look) =>
    steps(
      workList({}, look),
      tap("Search work"),
      type("belt"),
      tap("Clear search"),
    ),
  "search, closed again": (look) =>
    steps(workList({}, look), tap("Search work"), tap("Close search")),
  "search, before the first load": (look) =>
    steps(workList({ loaded: false }, look), tap("Search work")),
};

const short = (line: string) =>
  line.replace(/(\w)\1{99,}/g, (run) => `${run[0]} times ${run.length}`);

/** What a screen says, in order, then what it has sent or asked. */
export const read = (screen: Screen) => [
  ...shows(screen.now()).map(short),
  ...screen.did.map((one) =>
    short(`> ${typeof one === "string" ? one : JSON.stringify(one)}`),
  ),
];
