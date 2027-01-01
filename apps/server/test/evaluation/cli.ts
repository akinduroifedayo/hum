import { developmentCases } from "./cases.ts";
import { type Options, readOptions } from "./options.ts";
import { print, replay, roleOf } from "./replay.ts";
import { openEvaluationSite, resetEvaluationSite } from "./site.ts";
import { PASSWORD, people, personKeys } from "./world.ts";

/** The reviewer's command (#1808). `docs/evaluation-site.md` says how to use it. */
const USAGE = `Usage: pnpm eval:site <command> [--profile small|multi-year]
  reset      make the evaluation site new again
  people     who can sign in
  questions  the development questions
  replay     ask them [--case KEY] [--as PERSON] [--client web|phone]
  verify     reset twice, compare, and replay`;

async function reset({ target, profile }: Options) {
  const result = await resetEvaluationSite(target, profile);
  console.log(
    `Reset ${target.name} in ${result.seconds.toFixed(1)} s.\nDigest ${result.digest}`,
  );
  console.log(result.counts);
  return result;
}

async function ask({ target, key, as, client }: Options): Promise<boolean> {
  const cases = developmentCases.filter((each) => !key || each.key === key);
  if (cases.length === 0) throw new Error(`No development question ${key}`);
  const site = await openEvaluationSite(target);
  try {
    const results = await replay(site, cases, { as, client });
    console.log(print(results));
    return results.every(({ verdict }) => verdict !== "fail");
  } finally {
    await site.close();
  }
}

async function main(): Promise<boolean> {
  const options = readOptions(process.argv.slice(2));
  switch (options.command) {
    case "reset":
      await reset(options);
      return true;
    case "people":
      for (const key of personKeys)
        console.log(
          `${key.padEnd(12)} ${people[key].email.padEnd(34)} ${roleOf(key)}`,
        );
      console.log(`Everyone's password: ${PASSWORD}`);
      return true;
    case "questions":
      for (const { key, question } of developmentCases)
        console.log(`${key.padEnd(26)} ${question}`);
      return true;
    case "replay":
      return ask(options);
    case "verify": {
      const first = await reset(options);
      const second = await reset(options);
      const same = first.digest === second.digest;
      console.log(same ? "Both digests match.\n" : "THE DIGESTS DIFFER.\n");
      return (await ask(options)) && same;
    }
    default:
      console.error(USAGE);
      return false;
  }
}

process.exitCode = (await main()) ? 0 : 1;
