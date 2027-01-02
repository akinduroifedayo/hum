import path from "node:path";
import { parseArgs } from "node:util";
import { cases } from "./cases.ts";
import {
  type Installation,
  readInstallation,
  readSize,
  sizes,
} from "./installation.ts";
import { printCases, printComparison, type Shown, toJson } from "./report.ts";
import { simulate } from "./simulate.ts";

/** The simulator's command (#1825). `docs/cost-simulation.md` says how to use it. */
const USAGE = `Usage: pnpm eval:costs <command> [--json]
  compare  small, medium and large side by side
           [--size small|medium|large]... [--fixture FILE]... picks others
  cases    what happens when something goes wrong [--case KEY]`;

const show = (label: string, installation: Installation): Shown => ({
  label,
  installation,
  result: simulate(installation),
});

/** pnpm runs this from the repo's root, so a file is found from where it was typed. */
const typedIn = process.env.INIT_CWD ?? process.cwd();

function compare(chosen: string[], files: string[]) {
  const wanted =
    chosen.length + files.length > 0 ? chosen : (sizes as readonly string[]);
  const named = wanted.map((name) => {
    const size = sizes.find((each) => each === name);
    if (!size) throw new Error(`--size: ${sizes.join(", ")}`);
    const installation = readSize(size);
    return show(installation.name, installation);
  });
  const edited = files.map((file) => {
    const installation = readInstallation(path.resolve(typedIn, file), file);
    return show(`${installation.name} (${path.basename(file)})`, installation);
  });
  return [...named, ...edited];
}

function runCases(key: string | undefined) {
  const wanted = cases.filter((each) => !key || each.key === key);
  if (wanted.length === 0)
    throw new Error(`--case: ${cases.map((each) => each.key).join(", ")}`);
  return wanted.map(({ key, what, edit }) => {
    const installation = readSize("small");
    edit(installation);
    return { ...show(key, installation), case: key, what };
  });
}

function main(): string {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      size: { type: "string", multiple: true, default: [] },
      fixture: { type: "string", multiple: true, default: [] },
      case: { type: "string" },
      json: { type: "boolean", default: false },
    },
  });
  const [command, ...extra] = positionals;
  if (extra.length === 0 && command === "compare" && !values.case) {
    const shown = compare(values.size, values.fixture);
    return values.json ? toJson(shown) : printComparison(shown);
  }
  if (
    extra.length === 0 &&
    command === "cases" &&
    values.size.length + values.fixture.length === 0
  ) {
    const shown = runCases(values.case);
    return values.json ? toJson(shown) : printCases(shown);
  }
  throw new Error(USAGE);
}

try {
  console.log(main());
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
