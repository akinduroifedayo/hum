import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { updateRecord, withActor } from "@hum/db";
import {
  type ImportFact,
  type ImportProposalsAnswer,
  importTable,
  parseImportAsk,
  splitRows,
} from "@hum/session";
import { readSources } from "../../src/import-sources.ts";
import { asked, csv, type startImportAi } from "../import-ai-harness.ts";
import { takingSuggestions } from "../import-answers.ts";
import type { Adapter } from "./adapter.ts";
import {
  type Family,
  families,
  readSheet,
  uploadOf,
} from "./corpus/registry.ts";
import {
  firstRun,
  openDecisions,
  questions,
  type ReviewFile,
  renamedInHum,
  secondRun,
} from "./corpus/review.ts";
import type { FailureKind } from "./failures.ts";
import { type OfferedColumn, offeredIn } from "./guard.ts";
import { type Packet, SUMMARY_REQUEST } from "./packets.ts";

type Hum = Awaited<ReturnType<typeof startImportAi>>;

/** What Hum shows for one answer, in the words the model uses. */
export interface Shown {
  request: string;
  trial: number;
  /** What Hum shows a person of the answer, by target. */
  placed: Map<string, readonly string[]>;
  /** What Hum's rules made of each sheet. None for a list of categories. */
  sheets: {
    id: string;
    split: { column: number; values: Record<string, string> } | null;
    rows: Record<string, string>;
    schedule: (string | null)[] | null;
  }[];
  /** Hum's counts beside the chosen categories. Null for a matching request. */
  facts: ImportFact[] | null;
  /** The categories it had to choose from, when Hum shows every one that isn't zero. */
  every_fact_of: string[] | null;
  /** Hum couldn't use the reply at all, so it showed nothing of it. */
  refused: boolean;
}

const SAYS: Record<string, string> = {
  "part.stock_unit": "unit",
  "meter.meter_kind": "count",
  "pm.mode": "schedule",
  "pm.interval_days": "days",
};
const isPm = (word: string) => word === "pm" || word.startsWith("pm.");

/** Hum's answer to a matching request. Its own PM rule adds `pm` words, which no model said. */
async function shownMatches(
  family: Family,
  packet: Packet,
  answer: ImportProposalsAnswer,
): Promise<Pick<Shown, "placed" | "sheets">> {
  const { columns, types } = offeredIn(packet.bytes);
  const offered = new Map<string, OfferedColumn>(
    columns.map((column) => [column.id, column]),
  );
  const placed: Shown["placed"] = new Map();
  const place = (target: string, values: readonly string[]) => {
    if (values.length > 0) placed.set(target, [...values].sort());
  };
  const sheets: Shown["sheets"] = [];
  for (const [at, file] of answer.files.entries()) {
    if (file.system) place(file.id, [file.system.name]);
    const source = family.files[at];
    assert.ok(source);
    const read = await readSources(uploadOf(source, at));
    assert.ok("sources" in read);
    for (const [position, sheet] of file.sheets.entries()) {
      const look = (proposal: { group: string } | null) =>
        proposal && "values" in proposal ? (proposal.values as string[]) : [];
      const only = (words: string[]) => words.filter((word) => !isPm(word));
      place(sheet.id, only(look(sheet.kinds)));
      if (sheet.parents)
        place(`${sheet.id}:parents`, [
          `${sheet.id}c${sheet.parents.column + 1}`,
        ]);
      const schedule = sheet.columns.map(
        ({ proposal }) => look(proposal).find((word) => isPm(word)) ?? null,
      );
      for (const { id, proposal, values } of sheet.columns) {
        place(id, only(look(proposal)));
        const words = new Map<string, string[]>();
        for (const { field, from, to } of values) {
          const spelled = from[0]?.toLowerCase() ?? "";
          words.set(spelled, [
            ...(words.get(spelled) ?? []),
            `${SAYS[field]}:${to}`,
          ]);
        }
        for (const [word, said] of words) {
          const nth = offered.get(id)?.values?.indexOf(word) ?? -1;
          assert.ok(nth >= 0, `${id} has a value that was never offered`);
          place(`${id}v${nth + 1}`, said);
        }
      }
      const table = importTable(
        read.sources[position]?.rows ?? [],
        readSheet(source.sheets[position] ?? "").header_row,
      );
      assert.ok(!("problem" in table));
      const rows: Record<string, string> = {};
      const { split } = sheet;
      if (split) {
        const kindOf = (cells: readonly string[]) =>
          cells[split.column]?.trim() ?? "";
        const blank = table.rows.some(({ cells }) => kindOf(cells) === "");
        const groups = splitRows(table, {
          column: split.column,
          // Hum asks a person about blank rows. Leaving them out lets the rest split.
          choices: [
            ...split.choices,
            ...(blank ? [{ value: "", kind: "left_out" as const }] : []),
          ],
        });
        for (const [kind, held] of groups ?? [])
          for (const { row, cells } of held)
            if (kindOf(cells) !== "") rows[`${sheet.id}r${row}`] = kind;
      }
      sheets.push({
        id: sheet.id,
        split: split && {
          column: split.column,
          values: Object.fromEntries(
            split.choices.map(({ value, kind }) => [value, kind]),
          ),
        },
        rows,
        schedule: schedule.some(Boolean) ? schedule : null,
      });
    }
  }
  for (const { contains, type } of answer.types) {
    const number = types
      .find((name) => name.slice(3) === type.name)
      ?.slice(0, 2);
    assert.ok(number, "Hum showed a type it never offered");
    place(`word:${contains}`, [`asset_type:${number}`]);
  }
  return { placed, sheets };
}

/** One request's way through the real routes. */
export interface Route {
  packet: Packet;
  /** Sends it once and reads what Hum shows. Null when Hum has no answer for a reason of its own. */
  ask(): Promise<Omit<Shown, "request" | "trial"> | null>;
}

const NOTHING = {
  placed: new Map(),
  sheets: [],
  facts: null,
  every_fact_of: null,
  refused: true,
};

export async function matchingRoute(
  t: Hum,
  family: Family,
  packet: Packet,
): Promise<Route> {
  const site = await t.newSite();
  const files = await Promise.all(
    family.files.map((source, at) =>
      asked(
        uploadOf(source, at),
        ...source.sheets.map((text) => ({
          header_row: readSheet(text).header_row,
        })),
      ),
    ),
  );
  return {
    packet,
    async ask() {
      const { status, body } = await t.ask(site, files);
      if (status !== 200) return null;
      if (body.outcome === "proposals")
        return {
          ...(await shownMatches(family, packet, body)),
          facts: null,
          every_fact_of: null,
          refused: false,
        };
      return body.why === "unreadable_reply" ? NOTHING : null;
    },
  };
}

/**
 * A new site with the first run imported. People belong to the whole company,
 * so `mailbox` keeps the second run's new person new at each site.
 */
async function reviewSite(t: Hum, mailbox: string) {
  const site = await t.newSite({ matching: false });
  for (const feature of ["ask_hum", "import_matching"] as const) {
    const on = await t.ai.setFeature(t.sam, site, feature, true);
    assert.ok(!("error" in on), JSON.stringify(on));
  }
  const disclosure = await t.told(site);
  const path = `/api/sites/${site}/imports`;
  const requestFor = (files: readonly ReviewFile[], before?: string) => ({
    files: files.map(({ text, mapping, left_out }, at) => ({
      ...csv(`export-${at + 1}.csv`, text.replace("@", `+${mailbox}@`)),
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [mapping],
          ...(mapping.kind === "person"
            ? { people: { confirmed: true, merges: [] } }
            : before && {
                continues: before,
                continues_file: `export-${at + 1}.csv`,
              }),
          ...(left_out && {
            placements: left_out.map((row) => ({ row, target: "left_out" })),
          }),
        },
      ],
    })),
  });
  const answers = takingSuggestions((body) =>
    t.call("POST", `${path}/preview`, body),
  );
  const preview = async (body: ReturnType<typeof requestFor>) => {
    const seen = await answers.preview(body);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const { digest } = seen.body as { digest: string };
    return { digest, sent: answers.sent(body) as typeof body };
  };
  const run = async (body: ReturnType<typeof requestFor>) => {
    const { digest, sent } = await preview(body);
    const id = randomUUID();
    const done = await t.call("POST", path, { ...sent, id, digest });
    assert.equal(done.status, 201, JSON.stringify(done.body));
    return id;
  };

  const first = await run(requestFor(firstRun));
  await withActor(t.h.pool, t.sam, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM asset WHERE site_id = $1 AND name = $2",
      [site, renamedInHum.from],
    );
    await updateRecord(tx, "asset", rows[0]?.id ?? "", {
      name: renamedInHum.to,
    });
  });
  const second = requestFor(secondRun, first);
  return { path, disclosure, second, preview, run };
}

/** The questions need an import still to run and the summary a finished one, so each has its own site. */
export async function askRoutes(
  t: Hum,
  packets: readonly Packet[],
): Promise<Route[]> {
  const route = (id: string, ask: (packet: Packet) => Route["ask"]) =>
    packets
      .filter((packet) => packet.id === id)
      .map((packet): Route => ({ packet, ask: ask(packet) }));
  const done = await reviewSite(t, "done");
  const imported = await done.run(done.second);
  const open = await reviewSite(t, "open");
  const { digest, sent } = await open.preview(open.second);
  return [
    ...questions.flatMap(({ id, text }) =>
      route(
        id,
        (packet) => async () =>
          readAsk(
            packet,
            await t.call("POST", `${open.path}/ask`, {
              question: text,
              disclosure: open.disclosure,
              files: sent.files.map(({ file_name, file }) => ({
                file_name,
                file,
                sources: [{ sheet: null, header_row: 1 }],
              })),
              open: openDecisions,
              plan: { digest, sources: sent.files.map((f) => f.sources) },
            }),
          ),
      ),
    ),
    ...route(
      SUMMARY_REQUEST,
      (packet) => async () =>
        readAsk(
          packet,
          await t.call("POST", `${done.path}/${imported}/summary`, {
            disclosure: done.disclosure,
          }),
        ),
    ),
  ];
}

function readAsk(
  packet: Packet,
  { status, body }: { status: number; body: unknown },
): Awaited<ReturnType<Route["ask"]>> {
  if (status !== 200) return null;
  const answer = parseImportAsk(body);
  if (answer.outcome === "answered")
    return {
      placed: new Map([["chosen", answer.facts.map(({ id }) => id).sort()]]),
      sheets: [],
      facts: [...answer.facts, ...answer.not_chosen],
      every_fact_of: JSON.parse(packet.bytes).data.sources.map(
        (text: string) => JSON.parse(text).id,
      ),
      refused: false,
    };
  if (answer.outcome === "unsupported")
    return {
      placed: new Map(),
      sheets: [],
      facts: answer.show,
      every_fact_of: null,
      refused: false,
    };
  return answer.outcome === "try_again" && answer.why === "unreadable_reply"
    ? NOTHING
    : null;
}

export interface RunResult {
  shown: Shown[];
  /** What failed outside the adapter. */
  failures: FailureKind[];
}

/**
 * Every request once a trial, in rounds, so a repeat never runs beside its
 * twin. The very first goes alone: a wrong version then costs one request.
 */
export async function runTrials({
  routes,
  adapter,
  trials,
  concurrency,
}: {
  routes: readonly Route[];
  adapter: Adapter;
  trials: number;
  concurrency: number;
}): Promise<RunResult> {
  const shown: Shown[] = [];
  const failures = new Set<FailureKind>();
  const failed = () => adapter.stopped || failures.size > 0;
  const one = async (route: Route, trial: number) => {
    const request = route.packet.id;
    adapter.begin(request, trial);
    const before = adapter.dispatches.length;
    const answer = await route.ask();
    const dispatched = adapter.dispatches
      .slice(before)
      .some((d) => d.request === request && d.trial === trial);
    if (!dispatched && !adapter.stopped) failures.add("not_dispatched");
    else if (answer) shown.push({ request, trial, ...answer });
    else if (!adapter.stopped) failures.add("hum_gave_no_answer");
  };
  for (let trial = 1; trial <= trials; trial++) {
    const left = [...routes];
    const first = trial === 1 ? left.shift() : undefined;
    if (first) await one(first, trial);
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        for (let next = left.shift(); next && !failed(); next = left.shift())
          await one(next, trial);
      }),
    );
    if (failed()) break;
  }
  return { shown, failures: [...failures] };
}

/** A route for every packet, in their order. */
export async function everyRoute(
  t: Hum,
  packets: readonly Packet[],
): Promise<Route[]> {
  const routes: Route[] = [];
  for (const packet of packets) {
    const family = families.find(({ id }) => id === packet.id);
    if (family) routes.push(await matchingRoute(t, family, packet));
  }
  return [...routes, ...(await askRoutes(t, packets))];
}
