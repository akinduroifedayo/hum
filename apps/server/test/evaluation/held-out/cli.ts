import { readOptions } from "../options.ts";
import { print, replay } from "../replay.ts";
import { openEvaluationSite } from "../site.ts";
import { heldOutCases } from "./cases.ts";

/**
 * The only command that loads the held-out questions. It prints their answers,
 * so run it to measure, not while changing what is measured.
 */
const { target, client } = readOptions(process.argv.slice(2));
const site = await openEvaluationSite(target);
try {
  const results = await replay(site, heldOutCases, { client });
  console.log(`HELD-OUT QUESTIONS\n${print(results)}`);
  if (results.some(({ verdict }) => verdict === "fail")) process.exitCode = 1;
} finally {
  await site.close();
}
