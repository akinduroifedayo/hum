import { createServer, request } from "node:http";
import type { WorkMovesRead } from "@hum/session/work-report";
import {
  asked,
  movesBehind,
  movesOf,
  reportOf,
  unknownMoves,
  wire,
} from "./work-report-1707-samples.ts";

/**
 * Stands before a running Hum and answers only its Work report, so a phone can
 * be put in each state the boards show. Everything else goes to Hum.
 *
 *   node apps/mobile/test/work-report-1707-server.ts 4868 4867
 *   curl -X POST 127.0.0.1:4868/state/<name>
 *
 * The features guide of verify-hum says how a phone is pointed at it.
 */
const states = {
  /** The boards' month: 28 unfinished, up 10. */
  boards: "the boards’ figures",
  /** Hum's own answer. */
  real: "Hum’s own answer",
  /** Records start on Thu 3 Dec, inside the dates. */
  early: "records start inside the dates",
  /** Every list is 230 moves long. */
  long: "lists of 230 moves",
  /** A list's second page finds that work changed. */
  changed: "work changed between two pages",
  /** The figures change each time a list is asked for. */
  churn: "figures that never settle",
  /** Each answer takes eight seconds. */
  slow: "late answers",
  hold: "no answer",
  fail: "a failed answer",
  /** The report comes and its jobs don't. */
  nojobs: "a report whose jobs fail",
  gone: "a site the person can’t see",
} as const;
type State = keyof typeof states;

const [port = "4868", humPort = "4867"] = process.argv.slice(2);
let state: State = "boards";
let asks = 0;

function answer(path: string, query: string): [number, unknown] | null {
  const site = {
    ...(state === "early" && { recorded: "2026-12-03" }),
    ...(state === "churn" && {
      asOf: new Date(Date.UTC(2026, 11, 29, 13, 2, asks++)).toISOString(),
    }),
  };
  if (state === "hold") return null;
  if (state === "fail") return [503, { error: "unavailable" }];
  if (state === "gone") return [404, { error: "not_found" }];
  if (path.endsWith("/work-movement"))
    return [200, wire(reportOf(asked(query), site))];
  if (state === "nojobs") return [503, { error: "unavailable" }];
  const paged = new URLSearchParams(query).has("cursor");
  if (state === "changed" && paged) return [409, { error: "records_changed" }];
  if (state === "churn") return [409, { error: "figures_changed" }];
  const moves: WorkMovesRead =
    state === "long" || state === "changed"
      ? movesOf(query, 230)
      : state === "early" && asked(query).to < "2026-12-03"
        ? unknownMoves()
        : movesBehind(query, site);
  return [200, moves];
}

createServer((from, to) => {
  const { pathname, search } = new URL(from.url ?? "/", "http://localhost");
  const named = /^\/state\/(\w+)$/.exec(pathname)?.[1];
  if (named !== undefined) {
    if (named in states) state = named as State;
    to.end(`${state}: ${states[state]}\n`);
    return;
  }
  if (state !== "real" && /\/work-movement(\/moves)?$/.test(pathname)) {
    const said = answer(pathname, search.slice(1));
    console.log(state, pathname.split("/").at(-1), search, said?.[0] ?? "held");
    if (!said) return;
    const send = () => {
      to.writeHead(said[0], { "content-type": "application/json" });
      to.end(JSON.stringify(said[1]));
    };
    if (state === "slow") setTimeout(send, 8000);
    else send();
    return;
  }
  const hum = request(
    {
      host: "127.0.0.1",
      port: humPort,
      path: from.url,
      method: from.method,
      headers: from.headers,
    },
    (back) => {
      to.writeHead(back.statusCode ?? 502, back.headers);
      back.pipe(to);
    },
  );
  hum.on("error", () => to.destroy());
  from.pipe(hum);
}).listen(Number(port), "127.0.0.1", () =>
  console.log(
    `Work report states on 127.0.0.1:${port}, before Hum on ${humPort}`,
  ),
);
