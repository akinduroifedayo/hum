// What reads differently on purpose after the redesign (#1361). Everything
// else in `today` must still be said, in the same order.

type Lines = string[];
type Move = (lines: Lines, name: string, platform: string) => Lines;

/** How many of the invented people and agents each tab says it has. */
const PEOPLE = 7;
const AGENTS = 2;

/**
 * Each tab carries its own count, so a list says how many it has once. While
 * someone searches, the count says how many of them are left. The search box
 * is the app's own, whose clear button names itself.
 */
const search: Move = (lines, name) => {
  const counted = lines.some((line) => line.startsWith("[People · "));
  if (!name.startsWith("people:") || !counted) return lines;
  const agents = name === "people: no agents" ? 0 : AGENTS;
  const all = lines.includes("[Agents & integrations] chosen")
    ? agents
    : PEOPLE;
  const left = lines.find((line) => /^\d+$/.test(line));
  return lines
    .filter((line) => line !== left)
    .flatMap((line) => {
      if (/^\[Agents & integrations\]/.test(line))
        return [line.replace("integrations", `integrations · ${agents}`)];
      if (line !== "[Clear filter]") return [line];
      return ["[Clear search]", ...(left ? [`${left} / ${all}`] : [])];
    });
};

/** A person's page starts with their name and role: these are the roles. */
const roles: Record<string, string> = {
  "Lena Okafor": "Admin · Every site",
  "Sam Whitaker": "Manager · Every site",
  "Grace Mensah": "Technician",
  "Iris Novak": "Requester",
  "Omar Haddad": "Supervisor",
  "Nora Lind": "Technician",
  "Ruth Adeyemi": "Technician · Storekeeper",
};
const roleUnderName: Move = (lines, name) => {
  const at = lines.findIndex(
    (line, i) => line.startsWith("# ") && /^\S+@\S+$/.test(lines[i + 1] ?? ""),
  );
  const role = roles[lines[at]?.slice(2) ?? ""];
  return role && /^(person|roles):/.test(name)
    ? [...lines.slice(0, at + 1), role, ...lines.slice(at + 1)]
    : lines;
};

/** Why sign-in is locked, and who may open it sooner, are one paragraph. */
const lock: Move = (lines) => {
  const at = lines.findIndex((line) => line.endsWith("can unlock it sooner."));
  return at < 1
    ? lines
    : [
        ...lines.slice(0, at - 1),
        `${lines[at - 1]} ${lines[at]}`,
        ...lines.slice(at + 1),
      ];
};

/**
 * A site someone may not open is a row to read, not a button that never
 * answers. Its facts are read one by one, like every row's.
 */
const readOnlySites: Move = (lines, name) =>
  name.startsWith("sites:")
    ? lines.map((line) =>
        /^\[.* Plant \d+, .*\] dimmed$/.test(line)
          ? line.replace(/^\[(.*)\] dimmed$/, "$1").replaceAll(" · ", ", ")
          : line,
      )
    : lines;

/** More starts with the person; its other rows keep their order. */
const personFirst: Move = (lines, name) => {
  const at = lines.findIndex((line) => line.startsWith("[Dana Reyes"));
  const first = lines.findIndex((line) => line.startsWith("["));
  if (!name.startsWith("more:") || at < 0) return lines;
  const person = lines[at] ?? "";
  const rest = lines.filter((_, i) => i !== at);
  return [...rest.slice(0, first), person, ...rest.slice(first)];
};

/** With nothing saved, the page says why its list is missing, with no heading over the gap. */
const nothingSaved: Move = (lines, name) =>
  /^people: .*, nothing saved$/.test(name)
    ? lines
        .filter((line) => line !== "# Dallas Plant 02")
        .map((line) =>
          line === "People and roles change only with a connection."
            ? "Connect to Hum to load people and agents."
            : line,
        )
    : lines;

/** Two downtime actions joined the role list, and a permission a site's roles (#1734). */
const stops: Move = (lines, name) => {
  const listed = lines.indexOf(
    "Requester. Record an asset stop and restart on assigned work. Not allowed",
  );
  if (listed >= 0)
    return lines.toSpliced(
      listed + 1,
      0,
      "Requester. Record downtime without a work order. Set for each person at a site, not by role. Not allowed",
      "Requester. Link downtime to a work order. Not allowed",
    );
  const remove = lines.findIndex((line) =>
    line.startsWith("[Remove site roles]"),
  );
  return !name.startsWith("roles: a site") || remove < 0
    ? lines
    : lines.toSpliced(
        remove,
        0,
        "Record downtime without a work order",
        "On any machine at this site. Gives no rights to work orders or to correct downtime.",
        `[Record downtime without a work order]${name.endsWith("saving") ? " dimmed" : ""}`,
      );
};

const moves: Move[] = [
  search,
  stops,
  roleUnderName,
  lock,
  readOnlySites,
  personFirst,
  nothingSaved,
];

export const moved = (name: string, before: Lines, platform: string): Lines =>
  moves.reduce((lines, move) => move(lines, name, platform), before);
