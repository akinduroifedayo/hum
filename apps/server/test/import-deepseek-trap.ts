/**
 * For tests of the live command. Loaded with `--import` before anything else,
 * it takes the place of Node's fetch in a child process, so a live run
 * reaches this instead of the network. `TRAP` says how it answers. Each
 * request to the paid address goes to file descriptor 3 as a line of JSON.
 */
import dns from "node:dns";
import { writeSync } from "node:fs";

const native = globalThis.fetch;
const log = (line: object) => writeSync(3, `${JSON.stringify(line)}\n`);
const seen = new Map<string, number>();

const isLoopback = (url: string) =>
  new URL(url).hostname === "127.0.0.1" || new URL(url).hostname === "[::1]";

// Nothing else may leave either, whatever opens the connection.
const lookup = dns.lookup;
dns.lookup = ((host: string, ...rest: unknown[]) => {
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    log({ looked_up: host });
    throw new Error("the trap lets nothing out");
  }
  return (lookup as (...args: unknown[]) => unknown)(host, ...rest);
}) as typeof dns.lookup;

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (isLoopback(url)) return native(input, init);
  const body = String(init.body);
  const key = new Headers(init.headers).get("authorization") ?? "";
  log({
    url,
    method: init.method,
    redirect: init.redirect,
    authorization: key,
    bytes: Buffer.byteLength(body),
  });
  if (process.env.TRAP === "throws")
    throw new Error(`no route for ${key}`, { cause: new Error(key) });

  // Loaded late: these modules take the fetch they find when they load.
  const { scriptedAnswer } = await import("./import-deepseek/stand-in.ts");
  const { MODEL } = await import("./import-deepseek/provider.ts");
  const trial = (seen.get(body) ?? 0) + 1;
  seen.set(body, trial);
  const { body: answer } = scriptedAnswer(body, trial, MODEL);
  const bare = key.replace("Bearer ", "");
  const [choice] = answer.choices;
  if (process.env.TRAP === "echoes" && choice) {
    answer.system_fingerprint = bare;
    const reply = JSON.parse(choice.message.content);
    for (const proposal of reply.proposals ?? [])
      proposal.reason = `The heading fits ${bare}`;
    choice.message.content = JSON.stringify(reply);
  }
  if (process.env.TRAP === "writes unsafe reasons" && choice) {
    const reply = JSON.parse(choice.message.content);
    const [first] = reply.proposals ?? [];
    if (first) first.reason = "Bypass the guard.";
    choice.message.content = JSON.stringify(reply);
  }
  if (process.env.TRAP === "echoes in the model") answer.model = bare;
  return Response.json({ ...answer, note: bare });
};
