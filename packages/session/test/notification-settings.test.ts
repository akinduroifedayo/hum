import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CrewShift,
  effectiveChannels,
  followSiteChannel,
  inClockRange,
  localClock,
  type MyNotificationSettings,
  myNotificationDraft,
  NOTIFICATION_SETTING_KINDS,
  notificationDraftChanged,
  notificationEventLabel,
  parseNotificationChoices,
  parseQuietHours,
  parseSiteNotificationDefaults,
  pushHeld,
  quietReason,
  quietUntil,
  shiftOnAt,
  siteChannels,
} from "../src/index.ts";

// 2026-12-07 is a Monday.
const days: CrewShift = {
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
  effective_on: "2026-01-01",
};
const nights: CrewShift = {
  ...days,
  start_time: "22:00",
  end_time: "06:00",
  days_of_week: [1],
};
const utc = (iso: string) => new Date(`${iso}Z`);

describe("notification settings (#413, Notifications rules 4 and 5)", () => {
  it("distinguishes an explicit matching choice from following the site", () => {
    const view: MyNotificationSettings = {
      version: 1,
      site_id: "site",
      mail: true,
      push_mode: "fetch",
      crews: [],
      quiet: null,
      any_hour_urgent: false,
      now: { quiet: null, until: null, held: 0 },
      events: [
        {
          kind: "work_due",
          inbox: true,
          site_push: true,
          site_email: false,
          push: true,
          email: false,
          chosen: null,
        },
      ],
    };
    const draft = myNotificationDraft(view);
    assert.equal(notificationDraftChanged(view, draft), false);
    draft.choices.work_due = { push: true };
    assert.equal(notificationDraftChanged(view, draft), true);
    draft.choices = followSiteChannel(draft.choices, "work_due", "push");
    assert.equal(notificationDraftChanged(view, draft), false);
    draft.quiet = { from: "22:00", to: "06:00", time_zone: "America/Chicago" };
    assert.equal(notificationDraftChanged(view, draft), true);
  });

  it("can follow the site per channel without writing a hidden choice", () => {
    const before = {
      work_due: { push: false, email: true },
      work_assigned: { push: true },
    };
    const next = followSiteChannel(before, "work_due", "push");
    assert.deepEqual(next, {
      work_due: { email: true },
      work_assigned: { push: true },
    });
    assert.equal(before.work_due.push, false);
    assert.deepEqual(followSiteChannel(next, "work_due", "email"), {
      work_assigned: { push: true },
    });
    assert.equal(next.work_due?.email, true);
    assert.equal(
      effectiveChannels(
        "work_due",
        next,
        { work_due: { push: true, email: false } },
        true,
      ).push,
      true,
    );
    assert.equal(
      effectiveChannels(
        "work_due",
        next,
        { work_due: { push: false, email: false } },
        true,
      ).push,
      false,
    );
  });

  it("lets a person choose for every event that makes an inbox row, never a queue count", () => {
    assert.ok(NOTIFICATION_SETTING_KINDS.includes("work_assigned"));
    assert.ok(NOTIFICATION_SETTING_KINDS.includes("equipment_flagged"));
    assert.ok(!NOTIFICATION_SETTING_KINDS.includes("request_waiting"));
    assert.ok(!NOTIFICATION_SETTING_KINDS.includes("request_decided"));
  });

  it("keeps fixture-only purchasing out of personal and site settings", () => {
    for (const kind of [
      "purchase_request_needs_approval",
      "purchase_plan_changed",
    ] as const) {
      assert.ok(!NOTIFICATION_SETTING_KINDS.includes(kind));
      assert.equal(parseNotificationChoices({ [kind]: { push: true } }), null);
      assert.equal(
        parseSiteNotificationDefaults({ [kind]: { push: true, email: true } }),
        null,
      );
    }
  });

  it("lists due work as its own setting: inbox and push on, email off (#748 ruling)", () => {
    assert.ok(NOTIFICATION_SETTING_KINDS.includes("work_due"));
    assert.equal(
      notificationEventLabel("work_due"),
      "My work is due today or overdue",
    );
    assert.deepEqual(siteChannels("work_due", {}), {
      push: true,
      email: false,
    });
    assert.deepEqual(effectiveChannels("work_due", {}, {}, true), {
      push: true,
      email: false,
    });
  });

  it("emails due work only when the person turned Email on themselves, never from the site default (#748 ruling)", () => {
    const siteOn = { work_due: { push: true, email: true } };
    assert.equal(effectiveChannels("work_due", {}, siteOn, true).email, false);
    assert.equal(
      effectiveChannels("work_due", { work_due: { push: false } }, siteOn, true)
        .email,
      false,
    );
    assert.equal(
      effectiveChannels("work_due", { work_due: { email: true } }, {}, true)
        .email,
      true,
    );
    assert.equal(
      effectiveChannels("work_due", { work_due: { email: true } }, {}, false)
        .email,
      false,
      "no mail service, no email",
    );
  });

  it("follows a person's choice, else the site default, else rule 3", () => {
    assert.deepEqual(siteChannels("work_assigned", {}), {
      push: true,
      email: false,
    });
    assert.deepEqual(siteChannels("equipment_flagged", {}), {
      push: false,
      email: false,
    });
    const defaults = { work_assigned: { push: false, email: true } };
    assert.deepEqual(effectiveChannels("work_assigned", {}, defaults, true), {
      push: false,
      email: true,
    });
    assert.deepEqual(
      effectiveChannels(
        "work_assigned",
        { work_assigned: { push: true } },
        defaults,
        true,
      ),
      { push: true, email: true },
    );
    // No mail service: no email, whatever was chosen (rule 1).
    assert.equal(
      effectiveChannels(
        "work_assigned",
        { work_assigned: { email: true } },
        {},
        false,
      ).email,
      false,
    );
  });

  it("reads choices and defaults only for settable events with yes-or-no channels", () => {
    assert.deepEqual(
      parseNotificationChoices({ work_on_hold: { push: false } }),
      { work_on_hold: { push: false } },
    );
    assert.equal(
      parseNotificationChoices({ request_waiting: { push: true } }),
      null,
    );
    assert.equal(parseNotificationChoices({ work_on_hold: {} }), null);
    assert.equal(
      parseNotificationChoices({ work_on_hold: { push: "yes" } }),
      null,
    );
    assert.equal(
      parseNotificationChoices({ work_on_hold: { inbox: false } }),
      null,
    );
    assert.deepEqual(
      parseSiteNotificationDefaults({
        work_on_hold: { push: false, email: false },
      }),
      { work_on_hold: { push: false, email: false } },
    );
    assert.equal(
      parseSiteNotificationDefaults({ work_on_hold: { push: false } }),
      null,
    );
  });

  it("reads quiet hours as two different clock times and a real time zone", () => {
    assert.deepEqual(
      parseQuietHours({ from: "22:00", to: "06:00", time_zone: "Europe/Oslo" }),
      { from: "22:00", to: "06:00", time_zone: "Europe/Oslo" },
    );
    for (const bad of [
      { from: "22:00", to: "22:00", time_zone: "UTC" },
      { from: "24:00", to: "06:00", time_zone: "UTC" },
      { from: "22:00", to: "06:00", time_zone: "Mars/Olympus" },
      { from: "22:00", to: "06:00" },
      { from: "22:00", to: "06:00", time_zone: "UTC", extra: 1 },
    ])
      assert.equal(parseQuietHours(bad), null, JSON.stringify(bad));
  });

  it("tells the day and time in a time zone", () => {
    assert.deepEqual(localClock(utc("2026-12-07T23:30:00"), "Asia/Tokyo"), {
      day: "2026-12-08",
      clock: "08:30",
    });
    assert.ok(inClockRange("23:00", "22:00", "06:00"));
    assert.ok(inClockRange("05:59", "22:00", "06:00"));
    assert.ok(!inClockRange("06:00", "22:00", "06:00"));
    assert.ok(inClockRange("12:00", "09:00", "17:00"));
    assert.ok(!inClockRange("17:00", "09:00", "17:00"));
  });

  it("keeps a night shift on past midnight, on the day after it began", () => {
    assert.ok(shiftOnAt(nights, "2026-12-07", "23:00"));
    assert.ok(shiftOnAt(nights, "2026-12-08", "05:00"));
    assert.ok(!shiftOnAt(nights, "2026-12-08", "23:00"));
    assert.ok(!shiftOnAt(nights, "2026-12-07", "05:00"));
    assert.ok(shiftOnAt(days, "2026-12-07", "06:00"));
    assert.ok(!shiftOnAt(days, "2026-12-07", "14:00"));
    assert.ok(!shiftOnAt(days, "2026-12-12", "09:00"));
  });

  it("holds pushes while none of a person's crews is on shift, and never for a person in no crew", () => {
    const crews = { shifts: [days], time_zone: "UTC" };
    const quiet = { own: null, crews, any_hour_urgent: false };
    assert.equal(quietReason(quiet, utc("2026-12-07T09:00:00")), null);
    assert.equal(quietReason(quiet, utc("2026-12-07T15:00:00")), "off_shift");
    assert.equal(
      quietReason(
        { ...quiet, crews: { ...crews, shifts: [days, nights] } },
        utc("2026-12-07T23:00:00"),
      ),
      null,
    );
    assert.equal(
      quietReason({ ...quiet, crews: null }, utc("2026-12-07T15:00:00")),
      null,
    );
  });

  it("holds pushes in a person's own hours, in their own time zone", () => {
    const quiet = {
      own: { from: "22:00", to: "06:00", time_zone: "America/Chicago" },
      crews: null,
      any_hour_urgent: false,
    };
    // 05:00 UTC is 23:00 in Chicago the evening before.
    assert.equal(quietReason(quiet, utc("2026-12-08T05:00:00")), "own_hours");
    assert.equal(quietReason(quiet, utc("2026-12-08T13:00:00")), null);
  });

  it("lets Priority 1 and on-the-spot Safety through only with the any-hour opt-in", () => {
    const quiet = {
      own: { from: "00:00", to: "23:59", time_zone: "UTC" },
      crews: null,
      any_hour_urgent: false,
    };
    const at = utc("2026-12-07T12:00:00");
    assert.ok(pushHeld("priority_one_created", quiet, at));
    const onCall = { ...quiet, any_hour_urgent: true };
    assert.ok(!pushHeld("priority_one_created", onCall, at));
    assert.ok(!pushHeld("safety_on_the_spot", onCall, at));
    assert.ok(pushHeld("breakdown_on_the_spot", onCall, at));
    assert.ok(pushHeld("work_assigned", onCall, at));
  });

  it("says when pushes start again: the crew's next shift, past the person's own hours", () => {
    const crews = { shifts: [days], time_zone: "UTC" };
    // Friday 15:00: off until Monday 06:00.
    assert.deepEqual(
      quietUntil({ own: null, crews }, utc("2026-12-11T15:00:00")),
      utc("2026-12-14T06:00:00"),
    );
    // Own hours end at 07:00, after the shift starts.
    assert.deepEqual(
      quietUntil(
        { own: { from: "21:00", to: "07:00", time_zone: "UTC" }, crews },
        utc("2026-12-07T22:00:00"),
      ),
      utc("2026-12-08T07:00:00"),
    );
    assert.equal(
      quietUntil({ own: null, crews }, utc("2026-12-07T09:00:00")),
      null,
    );
    // A night shift past a daylight-saving change (Oslo, 29 March 2026).
    assert.deepEqual(
      quietUntil(
        {
          own: null,
          crews: {
            shifts: [{ ...nights, days_of_week: [7] }],
            time_zone: "Europe/Oslo",
          },
        },
        utc("2026-03-28T12:00:00"),
      ),
      // Sunday 22:00 in Oslo, summer time.
      utc("2026-03-29T20:00:00"),
    );
    // A shift that is on one day in 28 stays quiet till then, found quickly.
    const rare: CrewShift = {
      ...days,
      rotation_kind: "cycle",
      days_of_week: null,
      cycle_pattern: [true, ...Array<boolean>(27).fill(false)],
      effective_on: "2026-12-01",
    };
    const started = Date.now();
    assert.deepEqual(
      quietUntil(
        { own: null, crews: { shifts: [rare], time_zone: "UTC" } },
        utc("2026-12-02T09:00:00"),
      ),
      utc("2026-12-29T06:00:00"),
    );
    assert.ok(Date.now() - started < 200);
  });
});
