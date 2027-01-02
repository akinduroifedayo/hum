import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DeviceTime, readDeviceTime, wholeTimeIn } from "../src/device-time.ts";
import { setAuditContext, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// A device's time from its text to the database (#1703).

describe("a device's time", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  before(async () => {
    db = await freshDatabase();
  });
  after(() => db?.close());

  const inDatabase = async (text: string) =>
    (
      await db.pool.query<{ at: string }>(
        `SELECT to_char($1::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at`,
        [text],
      )
    ).rows[0]?.at;

  it("is the moment PostgreSQL reads in the same text, to the microsecond", async () => {
    const fractions = ["", ".2", ".200", ".2009", ".200900", ".999999"];
    // Past six digits it rounds, a half to the even number.
    fractions.push(".2005001", ".2000005", ".2000015", ".0000005", ".1234565");
    fractions.push(".9999995", ".999999999", ".123456789012");
    for (const zone of ["Z", "+05:30", "-06:00"])
      for (const fraction of fractions) {
        const text = `2026-12-31T23:59:59${fraction}${zone}`;
        const read = readDeviceTime(text);
        assert.ok(read, text);
        assert.equal(
          await inDatabase(read.whole),
          await inDatabase(text),
          text,
        );
        assert.equal(
          read.getTime(),
          new Date(text).getTime(),
          "as Date has it",
        );
      }
  });

  it("is one moment in any time zone", () => {
    const [utc, india, chicago] = [
      "2026-12-20T10:00:00.200900Z",
      "2026-12-20T15:30:00.2009+05:30",
      "2026-12-20T04:00:00.200900-06:00",
    ].map((text) => readDeviceTime(text)?.whole);
    assert.equal(utc, "2026-12-20T10:00:00.200900Z");
    assert.deepEqual([india, chicago], [utc, utc]);
  });

  it("is what Date reads where PostgreSQL would read another moment or none", async () => {
    for (const text of [
      "2026-12-20T10:00:00.200900", // no offset: this process's zone
      "2026-12-20",
      "Sun, 20 Dec 2026 10:00:00 GMT",
      "Dec 20 2026 10:00:00.2009 GMT+0530 (IST)",
      "20 Dec 2026 10:00:00.2009 PM",
      "+002026-12-20T10:00:00.2009Z",
      "2026-12-20T24:00:00.000Z",
    ]) {
      const read = readDeviceTime(text);
      assert.ok(read, text);
      const kept = await inDatabase(read.whole);
      assert.equal(Date.parse(kept ?? ""), Date.parse(text), text);
      if (text.includes(".2009")) assert.match(kept ?? "", /\.200900Z$/, text);
    }
  });

  it("is nothing for text Date can't read or a year without four digits, which a field keeps as sent", () => {
    for (const text of [
      "",
      "soon",
      "2026-13-01T00:00:00Z",
      "+012026-01-01T00:00:00Z",
    ]) {
      assert.equal(readDeviceTime(text), null, text);
      assert.equal(wholeTimeIn(text), text);
    }
    const last = "9999-12-31T23:59:59.9999999Z";
    assert.equal(readDeviceTime(last)?.whole, "9999-12-31T23:59:59.999Z");
  });

  it("looks like any Date to who doesn't ask, so a stored fingerprint still matches", () => {
    const text = "2026-12-20T10:00:00.200900Z";
    const [read, plain] = [readDeviceTime(text), new Date(text)];
    assert.ok(read instanceof DeviceTime);
    assert.equal(JSON.stringify([read]), JSON.stringify([plain]));
    assert.equal(read.toISOString(), plain.toISOString());
    assert.equal(+read, +plain);
  });

  it("reaches what the database stamps whole, and a plain Date as before", async () => {
    const stamped = (madeAt: Date | null) =>
      withActor(db.pool, "system:test", async (tx) => {
        await setAuditContext(tx, {
          device: { id: "d", changeId: "c", madeAt },
        });
        return (
          await tx.client.query("SELECT current_setting('hum.made_at') AS at")
        ).rows[0].at;
      });
    const text = "2026-12-20T10:00:00.200900Z";
    assert.equal(await stamped(readDeviceTime(text)), text);
    assert.equal(await stamped(new Date(text)), "2026-12-20T10:00:00.200Z");
    assert.equal(await stamped(null), "");
  });
});
