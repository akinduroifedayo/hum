// What reads differently on purpose after the redesign (#1356). Everything
// else in `today` must still be said, in the same order.
//
// One change has no line here, for no sample in `today` shows it: under Stock
// movements `4.000` reads as `4`, the way the same stock reads on Details.
// `phone-parts-1356-look.test.ts` holds it.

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
          : line.replace(
              /^\[(From|Through), Unavailable\]/,
              "[$1, Choose a day]",
            ),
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

/**
 * Counting a bin: the field says its unit itself. Closing it while it saves
 * still does nothing, but the button is not grey.
 */
const count: Move = (lines, name) => {
  if (!/^counts?:/.test(name)) return lines;
  return lines
    .filter((line) => line !== "Counted quantity · ea")
    .map((line) =>
      line
        .replace(/^Counted quantity = /, "Counted quantity, ea = ")
        .replace("[Cancel] dimmed", "[Cancel]"),
    );
};

/**
 * Spares with a number: a row says its number, its job and its state in one
 * stop, a fact is one stop, and an answer that may have arrived is plain text
 * in place of two dimmed buttons.
 */
const spares: Move = (lines, name) => {
  if (!name.startsWith("spares:")) return lines;
  const after: Lines = [];
  for (const line of lines) {
    const last = after.at(-1) ?? "";
    if (line === "Serialised spares") after.push(`# ${line}`);
    else if (/^\[MS-\d+\]$/.test(last))
      after[after.length - 1] =
        `[${last.slice(1, -1)}, ${line.replace(" · ", ", ")}]`;
    else if (last === "Return bin" || last === "Projected available")
      after[after.length - 1] = `${last}, ${line}`;
    else if (line === "[Fail] dimmed")
      after.splice(-2, 2, "Inspection result, Pass");
    else after.push(line);
  }
  return after;
};

/**
 * A repair job's numbered spares: a row says the part, its number, its state
 * and its cost in one stop, and the sheet's title is a heading. The shared
 * sheet's Cancel stays as it is while saving, and does nothing then.
 */
const repair: Move = (lines, name) => {
  if (!name.startsWith("repair:")) return lines;
  const after: Lines = [];
  for (const [i, line] of lines.entries()) {
    const last = after.at(-1) ?? "";
    if (i === 0 && /^(Record removal|Link repair cost)$/.test(line))
      after.push(`# ${line}`);
    else if (/^(MS|DB)-\d+$/.test(line))
      after[after.length - 1] = `${last}, ${line}`;
    else if (/^(Pending|Removed for repair|Could not load)/.test(line))
      after[after.length - 1] = `${last}, ${line.replaceAll(" · ", ", ")}`;
    else after.push(line.replace("[Cancel] dimmed", "[Cancel]"));
  }
  return after;
};

/**
 * A transfer: its title and the names of its parts are headings, a field says
 * its name and its unit itself, and a fact is one stop. The shipment's day is
 * written out.
 */
const transfer: Move = (lines, name) => {
  if (!/^(transfers|notice):/.test(name)) return lines;
  const labels = [
    "Transfer stock",
    "From",
    "To",
    "Receiving site",
    "Destination bin",
    "Shipment date",
    "Quantity",
    "On hand",
    "Source on hand",
    "In transit",
    "Destination on hand stays unchanged",
  ];
  const after: Lines = [];
  for (const line of lines) {
    const said = line
      .replaceAll(" → ", " to ")
      .replace("2026-12-09", "9 Dec 2026");
    const last = after.at(-1) ?? "";
    if (/^(Transfer history|Serial numbers)$/.test(line))
      after.push(`# ${line}`);
    else if (line === "Transfer stock" && !after.includes("# Transfer stock"))
      after.push("# Transfer stock");
    else if (!labels.includes(last))
      after.push(
        said.startsWith("[")
          ? said.replaceAll(" · ", ", ")
          : said.replace(/^Quantity = /, "Quantity, ea = "),
      );
    // The button under a name says the name too.
    else
      after[after.length - 1] = line.startsWith("[")
        ? line
        : `${last}, ${said}`;
  }
  return after;
};

// Issuing and bringing back. An issue is one row, read in one stop, and its
// two buttons share a line, so what the history opens stands under both. The
// sheet is the one every form uses: its title is a heading, each fact is read
// with its name, and the quantity carries its unit and stands before the
// buttons for one less and one more.
const issuing: Move = (lines, name) => {
  if (!/^(issues|issue|return):/.test(name)) return lines;
  const facts = ["Issued", "Already returned", "Remaining to return"];
  const named =
    /^(Charge to|Picked for job|On hand|Stays charged|Credit|Dec 9, 2026.*|Oil filter|Gasket paper) · (?!P-)/;
  const unit = name.includes("no bins") ? "kg" : "ea";
  const after: Lines = [];
  let history: Lines | null = null;
  for (const [i, line] of lines.entries()) {
    const last = after.at(-1) ?? "";
    if (/^(Issue part|Return unused)$/.test(line)) after.push(`# ${line}`);
    else if (/^Issued \w+ \d+, /.test(line) && name.startsWith("issues:"))
      after.push([...after.splice(-2), line].join(", "));
    else if (
      /, Issued \w+ \d+, /.test(last) &&
      /^(No cost|Pending|Count variance offset)/.test(line)
    )
      after[after.length - 1] = `${last}, ${line.replace(" · ", ", ")}`;
    else if (facts.includes(last)) after[after.length - 1] = `${last}, ${line}`;
    else if (line === "Feed pump 2") after.push(`Asset, ${line}`);
    else if (line === "Quantity") continue;
    else if (line.startsWith("Quantity = "))
      after.splice(-1, 0, line.replace("Quantity", `Quantity, ${unit}`));
    else if (line === "[Clear]") after.splice(-1, 0, "[Clear search]");
    else if (line === "[Return history]" && lines[i + 1]?.startsWith("Dec 9"))
      history = [line];
    else if (history && line === "[Return unused]") {
      after.push(history[0] ?? "", line, ...history.slice(1));
      history = null;
    } else {
      const said = named.test(line)
        ? line.replaceAll(" · ", ", ").replace(" → ", " to ")
        : /^\[.* · P-\d+\]$/.test(line)
          ? line.replace(" · ", ", ")
          : line;
      if (history) history.push(said);
      else after.push(said);
    }
  }
  return after;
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
  // The list's warning has words beside its colour, and the row says them too.
  (lines, name) =>
    name.startsWith("stock:")
      ? lines.map((line) =>
          line.replace(/^(\[.*, (?:0|-\d+) \w+ available)/, "$1, None free"),
        )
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
  count,
  spares,
  repair,
  transfer,
  issuing,
];

export const moved = (name: string, before: Lines, platform: string): Lines =>
  moves.reduce((lines, move) => move(lines, name, platform), before);
