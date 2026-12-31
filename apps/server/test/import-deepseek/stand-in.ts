import http from "node:http";
import { offeredIn } from "./guard.ts";
import { sha256 } from "./packets.ts";
import { SCRIPTED_KEY } from "./transport.ts";

/**
 * A script, not a model. It answers from the request alone by a few crude
 * word rules, gets some wrong, leaves some out and changes some from one
 * trial to the next. Its scores only show that the scorer counts.
 */
export const STAND_IN_MODEL = "scripted-stand-in";

/** A number from 0 to 1 that only the text decides. */
const chance = (text: string) =>
  Number.parseInt(sha256(text).slice(0, 8), 16) / 2 ** 32;

const KIND_WORDS: readonly [RegExp, string][] = [
  [/employee|technician|person|full name|labou?r rate|hourly rate/, "person"],
  [/^part|^item|unit cost|unit price|^uom$/, "part"],
  [/^asset|^equipment|^machine|serial|install/, "asset"],
  [/location|room|building|area|site|zone|^line/, "location"],
];
const FIELD_WORDS: readonly [RegExp, string][] = [
  [/install|commission/, "installed_on"],
  [/serial/, "serial_number"],
  [/^(brand|make|mfr|manufacturer)$|make$/, "make"],
  [/^(brand|make|mfr|manufacturer)$/, "manufacturer"],
  [/^unit$|^units$|^uom$|unit of measure/, "stock_unit"],
  [/^qty$|quantity/, "quantity"],
  [/^cost$|unit cost|unit price/, "unit_cost"],
  [/rate$/, "rate"],
  [/^email/, "email"],
  [/parent/, "parent"],
  [/location|building|^area$/, "location"],
  [/name$|title$|^(asset|equipment|machine|part|item|employee)$/, "name"],
];

/** The words that name a kind in a column that says what each row is. */
const KIND_LISTS: readonly [string, readonly string[]][] = [
  ["location", ["location", "area", "building"]],
  ["asset", ["asset", "equipment", "machine"]],
  ["part", ["part"]],
  ["person", ["person", "people"]],
];

function matching(gatewayBytes: string, trial: number): unknown[] {
  const { columns, words, types, allowed } = offeredIn(gatewayBytes);
  const [system] = JSON.parse(gatewayBytes).data.systems ?? [];
  const proposals: { target: string; values: string[]; reason: string }[] = [];
  const say = (target: string, ...values: (string | undefined)[]) => {
    const known = allowed.get(target);
    if (!known) return;
    const luck = chance(target + gatewayBytes);
    // About one in twenty is left out, one in thirty comes and goes, and one in thirty is wrong.
    if (luck < 0.05 || (luck < 0.083 && trial % 2 === 0)) return;
    const [wrong] = known;
    const answer = (luck > 0.967 ? [wrong] : values).filter(
      (value) => value !== undefined && known.has(value),
    );
    if (answer.length > 0)
      proposals.push({
        target,
        values: answer as string[],
        reason: "The script's rule fits.",
      });
  };

  for (const sheet of new Set(columns.map((column) => column.sheet))) {
    const own = columns.filter((column) => column.sheet === sheet);
    const mixed = KIND_LISTS.filter(([, spellings]) =>
      own.some(
        ({ header, values = [] }) =>
          /^(kind|type|record (type|kind))$/.test(header) &&
          values.some((value) => spellings.includes(value)),
      ),
    ).map(([kind]) => kind);
    const single = KIND_WORDS.find(([rule]) =>
      own.some(({ header }) => rule.test(header)),
    )?.[1];
    const kinds = mixed.length > 1 ? mixed : [single];
    const [kind] = kinds;
    say(sheet, ...kinds);
    if (own[0]?.header === "id" && own.length > 8)
      say(sheet.replace(/s\d+$/, ""), system);
    const used = new Set<string>();
    for (const { id, header, values = [] } of own) {
      const field = FIELD_WORDS.find(
        ([rule, name]) =>
          rule.test(header) &&
          kinds.some((each) => allowed.get(id)?.has(`${each}.${name}`)),
      )?.[1];
      if (field && !used.has(field))
        say(id, ...kinds.map((each) => `${each}.${field}`));
      if (field) used.add(field);
      for (const [at, value] of values.entries()) {
        const target = `${id}v${at + 1}`;
        if (/^(daily|weekly)$/.test(value))
          say(target, value === "daily" ? "days:1" : "days:7");
        else if (value === "fixed" || value === "floating")
          say(target, `schedule:${value}`);
        else if (kind === "part")
          say(target, value === "pcs" ? "unit:each" : `unit:${value}`);
        else if (/unit/.test(header))
          say(target, /^h/.test(value) ? "count:hours" : "count:counter");
      }
    }
    say(
      `${sheet}:parents`,
      own.find(({ samples = [] }) => new Set(samples).size > 1)?.id,
    );
  }
  for (const word of words) {
    const type = types.find((name) => name.toLowerCase().includes(word));
    say(`word:${word}`, type && `asset_type:${type.slice(0, 2)}`);
  }
  return proposals;
}

function chosen(gatewayBytes: string, trial: number): string[] {
  const { data } = JSON.parse(gatewayBytes);
  const luck = chance(gatewayBytes);
  const sources: { id: string; required: boolean; reason?: string }[] =
    data.sources.map((text: string) => JSON.parse(text));
  // It forgets the reasons for some questions, and finds others unsupported now and then.
  if (luck < 0.05 || (luck < 0.15 && trial % 2 === 0)) return [];
  return sources
    .filter(({ required, reason }) => required || (reason && luck > 0.3))
    .map(({ id }) => id);
}

export interface Scripted {
  /** The chat/completions envelope, before a control breaks it. */
  body: {
    model: string;
    system_fingerprint: string;
    choices: {
      index: number;
      finish_reason: string;
      message: { role: string; content: string };
    }[];
    usage: Record<string, number>;
  };
  reply: Record<string, unknown[]>;
}

/** The script's whole answer to a chat body. `model` is the name it signs with. */
export function scriptedAnswer(
  chat: string,
  trial: number,
  model: string,
): Scripted {
  const { messages } = JSON.parse(chat);
  const gatewayBytes: string = messages.at(-1).content;
  const reply: Record<string, unknown[]> =
    JSON.parse(gatewayBytes).feature === "ask_hum"
      ? { facts: chosen(gatewayBytes, trial) }
      : { proposals: matching(gatewayBytes, trial) };
  const content = JSON.stringify(reply);
  const prompt = Math.ceil(chat.length / 4);
  const hit = trial > 1 ? Math.floor(prompt / 2) : 0;
  const output = Math.ceil(content.length / 4);
  return {
    reply,
    body: {
      model,
      system_fingerprint: "fp_script_1",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content },
        },
      ],
      usage: {
        prompt_tokens: prompt,
        prompt_cache_hit_tokens: hit,
        prompt_cache_miss_tokens: prompt - hit,
        completion_tokens: output,
        total_tokens: prompt + output,
      },
    },
  };
}

/** Changes the script's answer, or the HTTP answer around it, for a control. */
export interface Break {
  answer?: (scripted: Scripted, count: number) => object;
  status?: number;
  headers?: Record<string, string>;
}

/** A loopback server that speaks chat/completions. It counts a body it has had before as the next trial. */
export async function startStandIn() {
  const seen = new Map<string, number>();
  let requests = 0;
  let broken: Break = {};
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      requests++;
      const chat = Buffer.concat(chunks).toString("utf8");
      if (req.url !== "/chat/completions" || req.method !== "POST") {
        res.writeHead(404).end();
        return;
      }
      if (req.headers.authorization !== `Bearer ${SCRIPTED_KEY}`) {
        res.writeHead(401).end();
        return;
      }
      const trial = (seen.get(chat) ?? 0) + 1;
      seen.set(chat, trial);
      const scripted = scriptedAnswer(chat, trial, STAND_IN_MODEL);
      res.writeHead(broken.status ?? 200, {
        "content-type": "application/json",
        ...broken.headers,
      });
      res.end(
        JSON.stringify(broken.answer?.(scripted, requests) ?? scripted.body),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return {
    port: address.port,
    get requests() {
      return requests;
    },
    /** For the next requests. The count starts again. */
    break(how: Break = {}) {
      broken = how;
      requests = 0;
      seen.clear();
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
export type StandIn = Awaited<ReturnType<typeof startStandIn>>;
