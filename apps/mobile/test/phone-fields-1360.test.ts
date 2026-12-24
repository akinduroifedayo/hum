import assert from "node:assert/strict";
import { test } from "node:test";
import { platforms } from "./draw-part.ts";
import { read, states } from "./phone-fields-1360-states.ts";
import { today } from "./phone-fields-1360-today.ts";

// Close out's six boxes and the work list's search say, offer and send what
// they did before they became the shared field. phone-fields-1360-today.ts is
// what they said then.

test("every state has its record", () => {
  assert.deepEqual(Object.keys(states), Object.keys(today));
});

for (const [name, open] of Object.entries(states))
  test(`the same words, order and sends: ${name}`, () => {
    for (const platform of platforms)
      for (const fontScale of [1, 3.1])
        assert.deepEqual(
          read(open({ platform, fontScale })),
          today[name],
          `${platform} at ${fontScale}`,
        );
  });
