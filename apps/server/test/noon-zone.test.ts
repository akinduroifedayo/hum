import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dayIn } from "@hum/session";
import { noonZone } from "./sync-harness.ts";

// Cost fixtures start a rate "today" and add time a few minutes back. Their
// site zone must keep both on one site day whenever the suite runs (#608).
describe("noonZone (#608)", () => {
  const hourIn = (zone: string, at: Date) =>
    Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        hour: "2-digit",
        hourCycle: "h23",
      }).format(at),
    );

  it("keeps time added minutes back on the rate's day at Berlin midnight", () => {
    for (const at of [
      "2026-12-08T22:59:00Z", // 23:59 Berlin
      "2026-12-08T23:01:00Z", // 00:01 Berlin
      "2026-07-01T21:59:30Z", // 23:59:30 Berlin, summer time
    ]) {
      const now = new Date(at);
      const zone = noonZone(now);
      const before = new Date(now.getTime() - 3 * 60_000);
      assert.equal(dayIn(zone, before), dayIn(zone, now), `${at} in ${zone}`);
      // Berlin itself puts the two on different days at 00:01.
      if (at === "2026-12-08T23:01:00Z")
        assert.notEqual(
          dayIn("Europe/Berlin", before),
          dayIn("Europe/Berlin", now),
        );
    }
  });

  it("puts every hour of the UTC day at midday", () => {
    for (let hour = 0; hour < 24; hour++) {
      const now = new Date(Date.UTC(2026, 11, 8, hour, 30));
      assert.equal(hourIn(noonZone(now), now), 12, `UTC ${hour}:30`);
    }
  });
});
