import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { notificationsCopy as words } from "../src/notifications-copy.ts";
import { assertNoBannedTerms } from "./glossary.ts";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return [];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

describe("notification copy (DESIGN.md Notifications (#409))", () => {
  it("uses the board's words for the states", () => {
    assert.equal(words.emptyTitle, "You’re up to date");
    assert.equal(
      words.emptyBody,
      "Work assigned to you, mentions and changes to your work orders show here.",
    );
    assert.equal(
      words.emptyWaiting,
      "Requests and conflicts keep their counts in Waiting for you.",
    );
    assert.equal(words.loadFailed, "Notifications didn’t load");
    assert.equal(words.loadFailedBody, "Hum couldn’t reach the list.");
    assert.equal(words.tryAgain, "Try again");
    assert.equal(words.openFullList, "Open full list");
    assert.equal(words.waiting, "Waiting for you");
  });

  it("counts with the right plural", () => {
    assert.equal(words.updates(1), "1 update");
    assert.equal(words.updates(3), "3 updates");
    assert.equal(words.needReview(1), "1 needs review");
    assert.equal(words.needReview(2), "2 need review");
    assert.equal(words.waitingSub(4, "2 h"), "4 waiting · oldest 2 h");
  });

  it("labels the bell and the Unread chip with the count", () => {
    assert.equal(words.bellLabel("3"), "Notifications, 3 unread");
    assert.equal(words.bellLabel("50+"), "Notifications, 50+ unread");
    assert.equal(words.unreadCount("3"), "Unread · 3");
    assert.deepEqual(words.filters, {
      all: "All",
      unread: "Unread",
      mentions: "Mentions",
    });
  });

  it("names who with their role", () => {
    assert.equal(words.who("Priya Nair", "Planner"), "Priya Nair, Planner");
  });

  it("uses no banned terms", () => {
    assertNoBannedTerms(strings(words));
  });
});
