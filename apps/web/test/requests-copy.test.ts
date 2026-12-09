import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { requestLinksCopy } from "../src/request-links-copy.ts";
import { count, requestsCopy, uploadedText } from "../src/requests-copy.ts";
import { assertNoBannedTerms } from "./glossary.ts";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return [];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

describe("request copy", () => {
  it("reads every limit as this site's number and handles 1", () => {
    assert.equal(count(1, "photo"), "1 photo");
    assert.equal(count(5, "photo"), "5 photos");
    assert.equal(
      requestsCopy.tooLong(2000, 1500),
      "Use 2,000 characters or fewer. Remove 1,500 characters.",
    );
    assert.equal(
      requestsCopy.tooManyPhotos(5, 7, 5),
      "This site allows 5 photos per request. You picked 7, so Hum kept the first 5. Remove one to add another.",
    );
    assert.equal(
      requestsCopy.tooManyPhotos(1, 2, 1),
      "This site allows 1 photo per request. You picked 2, so Hum kept the first 1. Remove one to add another.",
    );
    assert.equal(
      requestsCopy.deviceLimitTitle(1),
      "This phone has sent 1 request in the last hour",
    );
    assert.equal(
      requestsCopy.deviceLimitTitle(5),
      "This phone has sent 5 requests in the last hour",
    );
    assert.match(
      requestsCopy.labelLimitBody(10, "10:41"),
      /It’s had 10 in the last hour\. That’s this site’s limit for one label right now\..*from 10:41\./,
    );
  });

  it("shows upload progress in MB", () => {
    assert.equal(uploadedText(1.3 * 1048576, 2.1 * 1048576), "1.3 / 2.1 MB");
    assert.equal(
      requestsCopy.uploading(1, 1.3 * 1048576, 2.1 * 1048576),
      "Uploading photo · 1.3 / 2.1 MB · Keep this page open",
    );
  });

  it("uses the four request states and calls Rejected a decision", () => {
    assert.deepEqual(Object.values(requestsCopy.states), [
      "Sent",
      "Approved",
      "Merged",
      "Rejected",
    ]);
  });

  it("names no site, record or code when the person has no access", () => {
    assert.equal(
      requestsCopy.noAccessTitle,
      "You don’t have access to this site",
    );
    assert.doesNotMatch(requestsCopy.noAccessBody, /Plant|AST-|LOC-/);
  });

  it("never claims a phone browser saved the draft", () => {
    assert.doesNotMatch(strings(requestsCopy).join(" "), /Saved on device/);
  });

  it("keeps banned words out", () => {
    assertNoBannedTerms(strings(requestsCopy));
    assertNoBannedTerms(strings(requestLinksCopy));
    assertNoBannedTerms([
      requestsCopy.pausedBody("Riverside Plant", "Filler 2"),
      requestLinksCopy.scope("Riverside Plant"),
    ]);
  });

  it("states what pausing a label does before it happens", () => {
    assert.match(requestLinksCopy.pauseBody, /can’t send a request/);
    assert.match(requestLinksCopy.pauseBody, /still opens the record/);
    assert.equal(requestLinksCopy.codeCounts(124, 3), "124 active · 3 paused");
  });

  it("asks before sign-in goes off, with the count and no names (#287)", () => {
    const c = requestLinksCopy;
    assert.equal(
      c.signInOffTitle("Dallas Plant 02"),
      "Turn off sign-in for requests at Dallas Plant 02?",
    );
    assert.equal(
      c.signInOffBody(1),
      "1 requester will stop signing in here. Their requests stay, and they can still follow them by link or email.",
    );
    assert.match(c.signInOffBody(1204), /^1,204 requesters will stop/);
    assert.equal(c.keepSignIn, "Keep sign-in");
    assert.equal(c.turnOffSignIn, "Turn off sign-in");
    assert.equal(
      c.signInOffFailed,
      "Couldn’t turn off sign-in. Nothing changed. Try again.",
    );
    assert.equal(
      c.signInOffToast("Dallas Plant 02", 1),
      "Sign-in is off at Dallas Plant 02. 1 requester role ended.",
    );
    assert.equal(
      c.signInOffToast("Dallas Plant 02", 3),
      "Sign-in is off at Dallas Plant 02. 3 requester roles ended.",
    );
    assert.equal(
      c.signInOffToast("Dallas Plant 02", 0),
      "Requests at Dallas Plant 02 no longer need sign-in.",
    );
  });
});
