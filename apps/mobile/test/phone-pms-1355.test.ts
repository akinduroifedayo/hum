import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { at, heard } from "./phone-pms-1355-draw.ts";
import { shows } from "./phone-pms-1355-samples.ts";
import { today } from "./phone-pms-1355-today.ts";
import { now } from "./pm-meter-519-samples.ts";

// The PM screens on phones (#1355). `today` was written from the screens
// before the redesign: a new look keeps every name, order, action and who
// sees it.

mock.timers.enable({ apis: ["Date"], now: new Date(now) });

const contents = "# PM contents";
const platforms = ["ios", "android"] as const;

/**
 * What moved with the redesign, and nothing else. A PM's state stands once,
 * under its name, so `Next due` no longer repeats it. A meter PM's points each
 * say `Next due` themselves instead of sharing a heading. A route's code
 * stands in the top bar, as a work order's does. The open work order's code
 * stands above its dates, so it is said first.
 */
function moved(lines: readonly string[]): string[] {
  let points = false;
  return lines.flatMap((line) => {
    if (line === "# Next due") {
      points = true;
      return [];
    }
    if (/^\[?Open work order/.test(line)) points = false;
    if (line === "PM-0040") return [];
    if (points) return [`Next due, ${line}`];
    return [
      line
        .replace(/^(Next due, .*), (On|Paused|Ended)$/, "$1")
        .replace(
          /^\[Open work order, (.+), (WO-\d+)\]$/,
          "[Open work order, $2, $1]",
        ),
    ];
  });
}

describe("PM screens keep what they said", () => {
  for (const [name, show] of Object.entries(shows))
    for (const platform of platforms)
      it(`${name} on ${platform}`, () => {
        // The code may stand in the top bar on one phone and under it on the other.
        const said = heard(show(at, { platform }), platform).filter(
          (line) => !line.startsWith("bar: "),
        );
        const was = moved(today[name] ?? []);
        const whole = was.includes(contents) || !name.startsWith("page");
        assert.deepEqual(
          whole ? said : said.slice(0, said.indexOf(contents)),
          was,
        );
        if (!whole) {
          const tail = today.pageDated ?? [];
          const last = tail.slice(tail.indexOf("[Work defaults]"));
          assert.deepEqual(said.slice(-last.length), last);
        }
      });
});
