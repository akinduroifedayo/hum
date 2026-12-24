import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionViewError } from "../src/auth.ts";
import { DEFAULT_SITE_MEDIA } from "../src/media.ts";
import { DEFAULT_SITE_REQUESTS } from "../src/requests.ts";
import {
  normaliseSite,
  parseSiteDetails,
  parseSiteError,
  parseSitesView,
  type SiteDetails,
  type SitesView,
  siteClock,
  siteDateTimeInput,
  siteDay,
  siteDayTime,
  siteInstantOf,
  siteProblem,
  siteStepTime,
} from "../src/sites.ts";

const site: SiteDetails = {
  id: "s-1",
  code: "T01",
  name: "Tulsa Plant 01",
  time_zone: "America/Chicago",
  currency: "USD",
  people: 3,
  created_at: "2026-12-02T15:04:05.000Z",
  created_by: "Dana Reyes",
  roles: ["Admin"],
  may_edit: true,
  media: DEFAULT_SITE_MEDIA,
  requests: DEFAULT_SITE_REQUESTS,
  requesters: 0,
};

const input = {
  name: "Tulsa Plant 01",
  code: "t01",
  time_zone: "America/Chicago",
  currency: "usd",
};

describe("site form", () => {
  it("accepts a good site, with case and spaces normalised later", () => {
    assert.equal(siteProblem(input), null);
    assert.deepEqual(
      normaliseSite({
        name: " Tulsa Plant 01 ",
        code: " t-1 ",
        time_zone: " America/Chicago ",
        currency: " usd ",
      }),
      {
        name: "Tulsa Plant 01",
        code: "T-1",
        time_zone: "America/Chicago",
        currency: "USD",
      },
    );
  });

  it("names the first problem in form order", () => {
    const cases: Array<[Partial<typeof input>, string, string]> = [
      [{ name: "  " }, "name", "blank"],
      [{ name: "x".repeat(201) }, "name", "too_long"],
      [{ code: "" }, "code", "blank"],
      [{ code: "T" }, "code", "bad_code"],
      [{ code: "T0123" }, "code", "bad_code"],
      [{ code: "T 1" }, "code", "bad_code"],
      [{ code: "T_1" }, "code", "bad_code"],
      [{ time_zone: " " }, "time_zone", "blank"],
      [{ currency: "" }, "currency", "blank"],
      [{ currency: "dollars" }, "currency", "bad_currency"],
      [{ currency: "U5D" }, "currency", "bad_currency"],
    ];
    for (const [change, field, problem] of cases)
      assert.deepEqual(siteProblem({ ...input, ...change }), {
        field,
        problem,
      });
    assert.deepEqual(siteProblem({ ...input, name: "", code: "" }), {
      field: "name",
      problem: "blank",
    });
  });

  it("checks only the fields given, so an edit can send one", () => {
    assert.equal(siteProblem({}), null);
    assert.equal(siteProblem({ currency: "eur" }), null);
    assert.deepEqual(siteProblem({ code: "TOOLONG" }), {
      field: "code",
      problem: "bad_code",
    });
    assert.deepEqual(normaliseSite({ code: "d02" }), { code: "D02" });
  });
});

describe("sites view", () => {
  const view: SitesView = {
    sites: [site, { ...site, id: "s-2", created_by: null, may_edit: false }],
    may_create: true,
  };

  it("round-trips through JSON", () => {
    assert.deepEqual(parseSitesView(JSON.parse(JSON.stringify(view))), view);
    assert.deepEqual(parseSiteDetails(JSON.parse(JSON.stringify(site))), site);
  });

  it("refuses a site with a wrong field", () => {
    const bad: Array<Record<string, unknown>> = [
      { ...site, people: "3" },
      { ...site, people: -1 },
      { ...site, people: 1.5 },
      { ...site, may_edit: "yes" },
      { ...site, roles: ["Owner"] },
      { ...site, roles: "Admin" },
      { ...site, currency: undefined },
      { ...site, created_by: 7 },
    ];
    for (const body of bad)
      assert.throws(() => parseSiteDetails(body), SessionViewError);
    assert.throws(
      () => parseSitesView({ sites: [site], may_create: "no" }),
      SessionViewError,
    );
    assert.throws(() => parseSitesView({ sites: {} }), SessionViewError);
    assert.throws(() => parseSitesView([site]), SessionViewError);
  });
});

describe("site errors", () => {
  it("reads the codes the API answers and nothing else", () => {
    for (const error of [
      "not_allowed",
      "not_found",
      "bad_request",
      "signed_out",
      "session_ended",
    ])
      assert.deepEqual(parseSiteError({ error }), { error });
    assert.deepEqual(
      parseSiteError({ error: "invalid", field: "code", problem: "bad_code" }),
      { error: "invalid", field: "code", problem: "bad_code" },
    );
    assert.deepEqual(
      parseSiteError({ error: "code_taken", taken_by: "Tulsa Plant 01" }),
      { error: "code_taken", taken_by: "Tulsa Plant 01" },
    );
    assert.deepEqual(parseSiteError({ error: "code_taken", taken_by: null }), {
      error: "code_taken",
      taken_by: null,
    });
    assert.equal(
      parseSiteError({ error: "invalid", field: "site.code", problem: "x" }),
      null,
    );
    assert.equal(parseSiteError({ error: "code_taken" }), null);
    assert.equal(parseSiteError({ error: "teapot" }), null);
    assert.equal(parseSiteError("nope"), null);
  });

  it("requires a positive integer count with the shutdown refusal", () => {
    const error = "requester_confirmation_required";
    assert.deepEqual(parseSiteError({ error, requesters: 2 }), {
      error,
      requesters: 2,
    });
    for (const requesters of [undefined, "2", 0, -1, 1.5])
      assert.equal(parseSiteError({ error, requesters }), null);
  });
});

describe("site day", () => {
  const now = new Date("2026-12-03T15:00:00Z");

  it("says today for an instant on the site's today", () => {
    assert.deepEqual(siteDay("2026-12-03T14:00:00Z", "America/Chicago", now), {
      kind: "today",
    });
  });

  it("counts days at the site, not in UTC", () => {
    const lateEvening = "2026-12-03T03:00:00Z";
    assert.deepEqual(siteDay(lateEvening, "UTC", now), { kind: "today" });
    assert.deepEqual(siteDay(lateEvening, "America/Chicago", now), {
      kind: "date",
      text: "2 Dec 2026",
    });
    const chicagoEvening = new Date("2026-12-04T02:00:00Z");
    assert.deepEqual(
      siteDay("2026-12-03T15:00:00Z", "America/Chicago", chicagoEvening),
      { kind: "today" },
    );
    assert.deepEqual(siteDay("2026-12-03T15:00:00Z", "UTC", chicagoEvening), {
      kind: "date",
      text: "3 Dec 2026",
    });
  });

  it("writes the day, short month and year", () => {
    assert.deepEqual(siteDay(new Date("2026-09-07T12:00:00Z"), "UTC", now), {
      kind: "date",
      text: "7 Sep 2026",
    });
    assert.deepEqual(siteDay("2025-12-03T12:00:00Z", "UTC", now), {
      kind: "date",
      text: "3 Dec 2025",
    });
  });
});

describe("siteClock", () => {
  it("is the site's time on a 24-hour clock, never the viewer's", () => {
    assert.equal(siteClock("2026-12-03T15:42:00Z", "America/Chicago"), "09:42");
    assert.equal(siteClock("2026-12-03T22:05:00Z", "America/Chicago"), "16:05");
    assert.equal(siteClock("2026-12-03T00:07:00Z", "UTC"), "00:07");
  });
});

describe("site-local time entry", () => {
  it("uses the site's midnight and keeps an interval ordered as the date changes", () => {
    const zone = "America/Chicago";
    const stop = siteInstantOf("2026-12-03T23:55", zone);
    const restart = siteInstantOf("2026-12-04T00:15", zone);
    assert.equal(stop, "2026-12-04T05:55:00.000Z");
    assert.equal(restart, "2026-12-04T06:15:00.000Z");
    assert.equal(siteDateTimeInput(restart ?? "", zone), "2026-12-04T00:15");
  });

  it("refuses a missing or repeated clock minute and impossible calendar dates", () => {
    const zone = "America/Chicago";
    assert.equal(siteInstantOf("2026-03-08T02:15", zone), null);
    assert.equal(siteInstantOf("2026-11-01T01:15", zone), null);
    assert.equal(siteInstantOf("2026-02-30T10:00", zone), null);
  });
});

describe("formatters for a site's day and clock", () => {
  it("are built once for a time zone, however many times it is read", () => {
    const real = Intl.DateTimeFormat;
    const zones: (string | undefined)[] = [];
    Intl.DateTimeFormat = new Proxy(real, {
      construct(target, args: ConstructorParameters<typeof real>) {
        zones.push(args[1]?.timeZone);
        return new target(...args);
      },
    });
    try {
      const hours = Array.from({ length: 48 }, (_, hour) =>
        new Date(Date.UTC(2026, 11, 3, hour)).toISOString(),
      );
      const read = (zone: string) =>
        hours.map((at) => siteDateTimeInput(at, zone));
      assert.equal(read("Asia/Kolkata")[47], "2026-12-05T04:30");
      assert.equal(read("Asia/Kathmandu")[47], "2026-12-05T04:45");
      assert.equal(read("Asia/Kolkata")[0], "2026-12-03T05:30");
      // One for the day and one for the clock.
      assert.deepEqual(zones, [
        "Asia/Kolkata",
        "Asia/Kolkata",
        "Asia/Kathmandu",
        "Asia/Kathmandu",
      ]);
    } finally {
      Intl.DateTimeFormat = real;
    }
  });
});

describe("siteDayTime and siteStepTime", () => {
  // A work order event's time as the server sends it; London is on UTC in December.
  const at = "2026-12-05T07:51:23.456Z";

  it("read a status's start and a step's date the way the work order page shows them", () => {
    assert.equal(siteDayTime(at, "Europe/London"), "Sat 5 Dec, 07:51");
    assert.equal(siteStepTime(at, "Europe/London"), "5 Dec 07:51");
    assert.equal(
      siteDayTime("2026-12-03T15:12:00.000Z", "America/Chicago"),
      "Thu 3 Dec, 09:12",
    );
  });

  it("keep the time where formatToParts leaves out the hour and minute, as Hermes on iOS does", () => {
    const real = Intl.DateTimeFormat.prototype.formatToParts;
    Intl.DateTimeFormat.prototype.formatToParts = function (date) {
      return real
        .call(this, date)
        .filter((p) => p.type !== "hour" && p.type !== "minute");
    };
    try {
      assert.equal(siteDayTime(at, "Europe/London"), "Sat 5 Dec, 07:51");
      assert.equal(siteStepTime(at, "Europe/London"), "5 Dec 07:51");
    } finally {
      Intl.DateTimeFormat.prototype.formatToParts = real;
    }
  });
});
