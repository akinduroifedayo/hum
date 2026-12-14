import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const src = new URL("../src/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, src), "utf8");

describe("the planner's placement dialog (#1075)", () => {
  it("renders through the shared Modal frame", () => {
    const page = read("planner/PlannerWeekPage.tsx");
    assert.match(
      page,
      /import \{ Modal \} from "\.\.\/asset-types\/TypeDialogs\.tsx";/,
    );
    assert.match(
      page,
      /\{placement && placementOrder \? \(\s*<Modal\s+width=\{480\}[\s\S]*?onClose=\{closePlacement\}\s+onSubmit=\{handleConfirmSchedule\}/,
    );
  });

  it("no web source uses a hum-dialog class", () => {
    const offenders = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => /\.tsx?$/.test(path))
      .filter((path) => /\bhum-dialog/.test(read(path)));
    assert.deepEqual(offenders, []);
  });
});
