import assert from "node:assert/strict";
import { test } from "node:test";
import { platforms } from "./draw-part.ts";
import { read } from "./phone-ask-1362-draw.ts";
import { shows } from "./phone-ask-1362-samples.ts";
import { today } from "./phone-ask-1362-today.ts";

// Ask Hum in its new look says and offers what it did before, word for word
// and in the same order, on both phones and at the largest text too. A change
// to its words has to be made in phone-ask-1362-today.ts on purpose.

test("every state has its record", () => {
  assert.deepEqual(Object.keys(shows), Object.keys(today));
});

for (const [name, show] of Object.entries(shows))
  test(`Ask Hum says what it said: ${name}`, async () => {
    for (const platform of platforms)
      for (const fontScale of [1, 3.1]) {
        const on = await show({ platform, fontScale });
        assert.deepEqual(
          read(on.draw()),
          today[name],
          `${platform} at ${fontScale}`,
        );
      }
  });
