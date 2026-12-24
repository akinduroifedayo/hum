// What reads differently on purpose after the redesign (#1356). Everything
// else in `today` must still be said, in the same order.

type Lines = string[];
type Move = (lines: Lines, name: string, platform: string) => Lines;

/** One line said another way. */
const say =
  (before: string, after: string): Move =>
  (lines) =>
    lines.map((line) => (line === before ? after : line));

/** The search box is the app's own, whose clear button names itself. */
const search: Move = (lines) =>
  lines.map((line, i) =>
    line === "[Clear]" && /^Search .* = /.test(lines[i - 1] ?? "")
      ? "[Clear search]"
      : line,
  );

/**
 * A sheet's own words stay; its Save sits beside its title, so it is read
 * before the fields, and so is what went wrong. A choice names itself and
 * says which answer is chosen. While it saves, an iPhone shows a turning
 * mark and Android the same word, dimmed.
 */
const addPart: Move = (lines, name, platform) => {
  if (!name.startsWith("stock: add a part")) return lines;
  const [title = "", ...rest] = lines;
  const save = rest.find((line) => line.startsWith("[Sav")) ?? "";
  const first = rest.indexOf("[Local]");
  const wrong = rest.find(
    (line, i) => i > first && !line.startsWith("[") && line !== save,
  );
  const saving = platform === "ios" ? [] : ["[Save] dimmed"];
  return [
    `# ${title}`,
    ...(save === "[Save]" ? [save] : saving),
    ...(wrong ? [wrong] : []),
    ...rest
      .filter((line) => line !== save && line !== wrong)
      .flatMap((line) =>
        line === "[Local]" ? ["Catalogue scope", "[Local] chosen"] : [line],
      ),
  ];
};

/** A heading and its count are one heading, as on every other list. */
const dueBins: Move = (lines) => {
  const at = lines.indexOf("# Bins due for counting");
  return at < 0
    ? lines
    : [
        ...lines.slice(0, at),
        `# Bins due for counting · ${lines[at + 1]}`,
        ...lines.slice(at + 2),
      ];
};

/**
 * A part's code stands in the bar at the top, its name on the page with its
 * scope and stock unit in one line under it, then its label's button.
 */
const partHead: Move = (lines) => {
  const at = lines.findIndex(
    (line, i) => line.startsWith("# ") && /^P-\d+$/.test(lines[i + 1] ?? ""),
  );
  if (at < 0) return lines;
  const [name = "", code = "", scope, unit] = lines.slice(at);
  const label = lines[at - 1] === "[QR label]" ? ["[QR label]"] : [];
  return [
    ...lines.slice(0, at - label.length),
    code,
    name,
    `${scope} · ${unit}`,
    ...label,
    ...lines.slice(at + 4),
  ];
};

/**
 * Each figure is read in one stop: its name, the number, the part's unit. The
 * part's own free count says it when there is none; a bin's never did.
 */
const figures: Move = (lines) => {
  const names = ["Available", "On hand", "Reserved", "On order"];
  const unit = lines.some((line) => line.endsWith(" · kg")) ? "kg" : "ea";
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const value = lines[i + 1] ?? "";
    if (!names.includes(line) || !/^-?\d+$/.test(value)) {
      out.push(line);
      continue;
    }
    const whole = /totals$/.test(lines[i - 1] ?? "") && Number(value) <= 0;
    out.push(`${line}, ${value} ${unit}${whole ? ", None free" : ""}`);
    i++;
  }
  return out;
};

/** The names of a part's groups are headings, as on every other record. */
const partHeadings: Move = (lines) =>
  lines.map((line) =>
    /^(.* totals|Storerooms and bins · \d+|Technical documents)$/.test(line)
      ? `# ${line}`
      : line === "[+ Add bin]"
        ? "[Add bin]"
        : line,
  );

/** A storeroom's targets are facts: the name, then the amount or `Unset`. */
const targets: Move = (lines) =>
  lines.map((line) =>
    line.replace(/^(Minimum|Maximum) (\d+ ea|Unset)$/, "$1, $2"),
  );

/**
 * The sheet that changes a storeroom's targets: its title is a heading, what
 * went wrong stands before the fields, and each field says its unit. Closing
 * it while it saves still does nothing, but the button is not grey.
 */
const changeTargets: Move = (lines) => {
  if (lines[0] !== "Edit stock targets") return lines;
  const [title, room = "", ...rest] = lines;
  const wrong = rest.filter((line) =>
    /^Stock targets (changed|could)/.test(line),
  );
  return [
    `# ${title}`,
    room,
    ...wrong,
    ...rest
      .filter((line) => !wrong.includes(line))
      .map((line) =>
        line === "[Cancel] dimmed"
          ? "[Cancel]"
          : line.replace(/^(Minimum|Maximum) = /, "$1, ea = "),
      ),
  ];
};

/** The Add bin sheet, as Add part: today no choice said it was chosen. */
const addBin: Move = (lines, _name, platform) => {
  if (lines[0] !== "Add bin") return lines;
  const [title, site = "", ...rest] = lines;
  const wrong = rest.filter((line) =>
    /^(Choose or enter|This part is already|Could not save)/.test(line),
  );
  const named = rest.some((line) => line.startsWith("New bin name"));
  const chosen = ["[Main store]", named ? "[+ Bin]" : "[A-01]"];
  const saving = platform === "ios" ? [] : ["[Save] dimmed"];
  return [
    `# ${title}`,
    ...(rest.includes("[Save]") ? ["[Save]"] : saving),
    site,
    ...wrong,
    ...rest
      .filter((line) => !wrong.includes(line) && !line.startsWith("[Sav"))
      .flatMap((line) => [
        ...(line === "[Main store]" ? ["Storeroom"] : []),
        ...(line === "[A-01]" ? ["Bin"] : []),
        chosen.includes(line) ? `${line} chosen` : line,
      ]),
  ];
};

/** A name and its value are read in one stop. */
const facts: Move = (lines, name) => {
  if (!/^(vendors|opening|moves):/.test(name)) return lines;
  const names = [
    "Price per ea",
    "Last pack price",
    "Usual lead",
    "Expected",
    "Vendor part number",
    "Site opening value",
    "Average per stock unit",
    "Issued",
    "Returned",
    "Net used",
  ];
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const pair = names.includes(line);
    out.push(pair ? `${line}, ${lines[++i]}` : line);
  }
  return out;
};

/** What a row that opens something is called: its lines, one after another. */
const rowNames: Move = (lines, name) =>
  /^(vendors|opening|moves):/.test(name)
    ? lines.map((line) =>
        line
          .replace(
            /^\[Harbor SupplyLocal · Preferred\]/,
            () => "[Harbor Supply, Local, Preferred]",
          )
          .replace(/^\[Lakeside FiltersShared\]/, "[Lakeside Filters, Shared]")
          .replace(
            /^\[Mill Street Tools · Local\]/,
            "[Mill Street Tools, Local]",
          )
          .replace(/^\[Opening balanceNov/, "[Opening balance, Nov")
          .replace(
            /^\[(\D+)(Tue 8 Dec, 09:30)([−-]?)(\d+ ea) · (.*)\]$/,
            // A quantity carries its sign: what came in as well as what left.
            (_, kind, when, sign, amount, place) =>
              `[${kind}, ${sign ? "−" : "+"}${amount}, ${when}, ${place}]`,
          ),
      )
    : lines;

/**
 * What is shown and which storeroom are fields that say their answer. A date
 * nobody chose says any day will do, not that it is unavailable.
 */
const movementFilters: Move = (lines, name) => {
  if (!/^(moves|opening):/.test(name)) return lines;
  const view = lines.includes("[From, Fri 11 Sep 2026]")
    ? "Issues and returns"
    : lines.some((line) => /^\[Show|^No storeroom holds|^\[From/.test(line))
      ? "All movements"
      : "Activity";
  return lines
    .filter((line) => line !== "Storeroom")
    .map((line) =>
      line === "[Stock movements]"
        ? `[Stock movements, ${view}]`
        : line === "[Main store]"
          ? "[Storeroom, Main store]"
          : line.replace(/^\[(From|Through), Unavailable\]/, "[$1, Any day]"),
    );
};

/** A sheet's Save stands beside its title, and what went wrong under it. */
const vendorEditor: Move = (lines, name) => {
  const save = lines.findIndex((line) => /^\[Save\]/.test(line));
  if (!name.startsWith("vendors:") || save < 0) return lines;
  const title = lines.findIndex((line) => /^# (Edit|Add|Link)/.test(line));
  const wrong = lines.filter((line) => /requires a connection/.test(line));
  return [
    ...lines.slice(0, title + 1),
    "[Save]",
    ...wrong,
    ...lines
      .slice(title + 1)
      .filter((line) => line !== "[Save]" && !wrong.includes(line)),
  ];
};

/** `Spare parts` is a heading with its count; its sheet reads as Add part's. */
const fit: Move = (lines, name) => {
  if (!name.startsWith("fit:")) return lines;
  if (lines[0] === "Add spare part") {
    const [title, ...rest] = lines;
    const wrong = rest.filter((line) => /^Choose a part/.test(line));
    return [
      `# ${title}`,
      "[Link part]",
      ...wrong,
      ...rest
        .filter((line) => line !== "[Link part]" && !wrong.includes(line))
        .map((line) =>
          line.replace(
            /^\[(\D+)(P-\d+) · (\w+) · (-?\d+ available) · (\w+)\]$/,
            "[$1, $2, $3, $4, $5]",
          ),
        ),
    ];
  }
  const at = lines.indexOf("Spare parts");
  if (at < 0) return lines;
  const count = /^\d+$/.test(lines[at + 1] ?? "") ? lines[at + 1] : null;
  return [
    ...lines.slice(0, at),
    count === null ? "# Spare parts" : `# Spare parts · ${count}`,
    // The grey rows that stand in for the list say what is loading.
    ...(name === "fit: loading" ? ["Loading spare parts"] : []),
    ...lines.slice(at + (count === null ? 1 : 2)),
  ];
};

const moves: Move[] = [
  search,
  // The grey rows that stand in for the list say what is loading.
  (lines, name) =>
    name === "stock: loading" ? [...lines, "Loading stock"] : lines,
  // An empty list's title is a heading, as on every other list.
  (lines, name) =>
    name.startsWith("stock:")
      ? say("No parts yet", "# No parts yet")(lines, name, "")
      : lines,
  addPart,
  dueBins,
  // A bin to count first carries a mark; the row that opens it now says so.
  (lines, name) =>
    name.startsWith("counts:")
      ? say(
          "[Oil filter, Main store, A-02]",
          "[Oil filter, Main store, A-02, Priority bin]",
        )(lines, name, "")
      : lines,
  partHead,
  figures,
  partHeadings,
  targets,
  changeTargets,
  addBin,
  // The levels a few months suggest are facts, as the targets themselves.
  (lines) =>
    lines.map((line) => line.replace(/^(Suggested m\w+) (\d+ ea)$/, "$1, $2")),
  facts,
  rowNames,
  movementFilters,
  vendorEditor,
  fit,
];

export const moved = (name: string, before: Lines, platform: string): Lines =>
  moves.reduce((lines, move) => move(lines, name, platform), before);
