import { type AiSettingsView, aiFeatures } from "../src/ai.ts";

// Try again and a feature save under way together (#1487): what each call
// answers, and what the page must show once both have. An invented model.

const SHED = { id: "shed", label: "Shed server" };
const BARN = { id: "barn", label: "Barn server" };
type Provider = typeof SHED;
type Over = Partial<AiSettingsView>;

const on = (provider: Provider) => ({ kind: "ready", provider }) as const;
const down = (provider: Provider) =>
  ({ kind: "unavailable", reason: "unreachable", provider }) as const;
const setup = (profile: Provider) =>
  ({ mode: "local", profile, secret: { last4: "7Q2m" } }) as const;

/** The site's settings at `version`, with these features off. */
const at = (
  version: number,
  off: readonly string[],
  over: Over = {},
): AiSettingsView => ({
  site_id: "s-1",
  install: "self_host",
  version,
  mode: "local",
  resume_mode: null,
  status: on(SHED),
  features: Object.fromEntries(
    aiFeatures.map((f) => [f, !off.includes(f)]),
  ) as AiSettingsView["features"],
  saved: setup(SHED),
  catalog: {
    managed: null,
    providers: [],
    agents: [],
    local_servers: [SHED, BARN],
  },
  import_disclosure: null,
  ...over,
});

const MINE = ["ask_hum"];
const outage = { status: down(SHED) };
const barn = { status: on(BARN), saved: setup(BARN) };
const barnDown = { status: down(BARN), saved: setup(BARN) };
const lost = { ...outage, saved: null };
const off = {
  mode: "off",
  resume_mode: "local",
  status: { kind: "off" },
} as const;

export type AiShown = "on" | "unreachable" | "set up again" | "off";

export interface AiRace {
  /** What the page shows when both calls start. */
  open: AiSettingsView;
  save: AiSettingsView | "fails";
  read: AiSettingsView | "fails";
  end: { version: number; off: readonly string[]; shown: AiShown };
}

const race = (
  open: Over,
  save: AiRace["save"],
  read: AiRace["read"],
  version: number,
  shown: AiShown,
  off: readonly string[] = MINE,
): AiRace => ({
  open: at(3, [], open),
  save,
  read,
  end: { version, off, shown },
});

/**
 * The page is from before Hum's database was replaced by an older copy of
 * itself. Its session is in the copy, so both calls answer, from lower versions.
 */
const copied = (read: Over, shown: AiShown): AiRace => ({
  open: at(13, ["week_drafts"], outage),
  save: at(2, MINE),
  read: at(1, [], read),
  end: { version: 2, off: MINE, shown },
});

/** Every start and answer order must end the same. */
export const aiRaces: Record<string, AiRace> = {
  "the read, taken before the save, reaches it": race(
    outage,
    at(4, MINE),
    at(3, []),
    4,
    "on",
  ),
  "the read, taken after the save, reaches it": race(
    outage,
    at(4, MINE),
    at(4, MINE),
    4,
    "on",
  ),
  "the read, taken before the save, still can't reach it": race(
    outage,
    at(4, MINE),
    at(3, [], outage),
    4,
    "unreachable",
  ),
  "the read, taken after the save, still can't reach it": race(
    outage,
    at(4, MINE),
    at(4, MINE, outage),
    4,
    "unreachable",
  ),
  "another Admin saved a feature between them": race(
    outage,
    at(5, ["week_drafts", ...MINE]),
    at(3, []),
    5,
    "on",
    ["week_drafts", ...MINE],
  ),
  "another Admin saved a feature after mine, and the read has it": race(
    outage,
    at(4, MINE),
    at(5, ["week_drafts", ...MINE]),
    5,
    "on",
    ["week_drafts", ...MINE],
  ),
  "the setup changed after an unreachable read": race(
    outage,
    at(5, MINE, barn),
    at(3, [], outage),
    5,
    "on",
  ),
  "the setup changed after a read that reached the old one": race(
    outage,
    at(5, MINE, barn),
    at(3, []),
    5,
    "on",
  ),
  "the setup changed before the read, which can't reach the new one": race(
    outage,
    at(5, MINE, barn),
    at(4, [], barnDown),
    5,
    "unreachable",
  ),
  "the setup changed after the save, and the read has it": race(
    outage,
    at(4, MINE),
    at(5, MINE, barn),
    5,
    "on",
  ),
  "the setup changed after the save, and the read can't reach it": race(
    outage,
    at(4, MINE),
    at(5, MINE, barnDown),
    5,
    "unreachable",
  ),
  "AI was turned off after the read": race(
    outage,
    at(5, MINE, off),
    at(3, []),
    5,
    "off",
  ),
  "AI was turned off after the save, and the read has it": race(
    outage,
    at(4, MINE),
    at(5, MINE, off),
    5,
    "off",
  ),
  "the save fails and the read reaches it": race(
    outage,
    "fails",
    at(3, []),
    3,
    "on",
    [],
  ),
  "the save fails and the read still can't reach it": race(
    outage,
    "fails",
    at(3, [], outage),
    3,
    "unreachable",
    [],
  ),
  "the read fails": race(outage, at(4, MINE), "fails", 4, "unreachable"),
  "a lost token, still lost": race(
    lost,
    at(4, MINE, lost),
    at(3, [], lost),
    4,
    "set up again",
  ),
  "a lost token, set up after the read": race(
    lost,
    at(5, MINE),
    at(3, [], lost),
    5,
    "on",
  ),
  "a lost token, set up before the read": race(
    lost,
    at(5, MINE),
    at(4, []),
    5,
    "on",
  ),
  "a lost token, set up after the save, and the read has it": race(
    lost,
    at(4, MINE, lost),
    at(5, MINE),
    5,
    "on",
  ),
  "an older copy of the database answers, and reaches it": copied({}, "on"),
  "an older copy of the database answers, and can't reach it": copied(
    outage,
    "unreachable",
  ),
  "a provider that answered goes down": race(
    {},
    at(4, MINE),
    at(3, [], outage),
    4,
    "unreachable",
  ),
};
