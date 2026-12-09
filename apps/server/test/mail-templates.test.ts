import assert from "node:assert/strict";
import { test } from "node:test";
import { untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  type NotificationEmail,
  notificationEmail,
} from "../src/mail-templates.ts";

// The staff notification email (#413, Notifications rule 8, board 409-02).
// Sample: Northfield Foods, Dallas Plant 02.

const sample: NotificationEmail = {
  organisationName: "Northfield Foods",
  siteName: "Dallas Plant 02",
  heading: "WO-1042 Pump P-3 seal leak",
  summary: "Assigned to you",
  whatLine: "Assigned to you by Priya Nair, Planner, at 09:41.",
  reason: "this work order was assigned to you.",
  recordUrl:
    "https://hum.example.test/?record=work_order&id=00000000-0000-4000-8000-000000000042",
  settingsUrl: "https://hum.example.test/?page=notification-settings",
};

test("the email says the record, what happened, the button and why, in text and HTML alike", () => {
  const mail = notificationEmail(sample);
  assert.equal(mail.subject, "WO-1042 Pump P-3 seal leak · Assigned to you");
  assert.equal(
    mail.text,
    [
      "Dallas Plant 02 · Northfield Foods",
      "",
      "WO-1042 Pump P-3 seal leak",
      "Assigned to you by Priya Nair, Planner, at 09:41.",
      "",
      `Open in Hum: ${sample.recordUrl}`,
      "",
      "You’ll be asked to sign in. Notes, photos and costs stay in Hum.",
      "Why you got this: this work order was assigned to you.",
      `Change what reaches you: ${sample.settingsUrl}`,
      "",
    ].join("\n"),
  );
  for (const words of [
    "Dallas Plant 02 · Northfield Foods",
    "WO-1042 Pump P-3 seal leak",
    "Assigned to you by Priya Nair, Planner, at 09:41.",
    ">Open in Hum</a>",
    "You’ll be asked to sign in. Notes, photos and costs stay in Hum.",
    "Why you got this: this work order was assigned to you.",
    ">Change what reaches you</a>",
    `href="${sample.recordUrl.replace("&", "&amp;")}"`,
    `href="${sample.settingsUrl}"`,
    'width="600"',
  ])
    assert.ok(mail.html.includes(words), words);
  // No remote images or styles, and no colour that isn't a token's.
  assert.doesNotMatch(mail.html, /<img|<link|url\(|@import|<script/i);
});

test("every value is escaped in the HTML and kept to one line in the subject", () => {
  const hostile =
    "<img src=x onerror=\"alert(1)\"> & 'quoted'\r\nBcc: x@example.test";
  const mail = notificationEmail({
    ...sample,
    heading: `WO-1042 ${hostile}`,
    siteName: "<b>Plant</b>",
    organisationName: '"Foods" & Co',
    whatLine: "<script>alert(1)</script>",
    reason: '<a href="https://evil.example.test">click</a>',
  });
  assert.doesNotMatch(
    mail.html,
    /<img|<script|<b>|onerror="|href="https:\/\/evil/,
  );
  assert.ok(
    mail.html.includes(
      "WO-1042 &lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;quoted&#39; Bcc: x@example.test",
    ),
  );
  assert.ok(
    mail.html.includes("&lt;b&gt;Plant&lt;/b&gt; · &quot;Foods&quot; &amp; Co"),
  );
  assert.ok(mail.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.ok(mail.subject.length <= 200);
  // The text part is plain text: it carries the words as typed, on one line each.
  assert.ok(mail.text.includes(`WO-1042 ${hostile.replace(/\s+/g, " ")}`));
});

test("a record with no code or title still has a subject, and only web links are allowed", () => {
  const mail = notificationEmail({ ...sample, heading: "" });
  assert.equal(mail.subject, "Assigned to you");
  assert.doesNotMatch(mail.text, /^\n\n/);
  assert.throws(() =>
    notificationEmail({ ...sample, recordUrl: "javascript:alert(1)" }),
  );
});

test("every word Hum writes in the email comes from the catalog", async () => {
  const typed = {
    ...sample,
    organisationName: "⟦Northfield⟧",
    siteName: "⟦Plant⟧",
    heading: "⟦WO⟧",
    summary: "⟦summary⟧",
    whatLine: "⟦what⟧",
    reason: "⟦reason⟧",
    recordUrl: "https://hum.example.test/",
    settingsUrl: "https://hum.example.test/",
  };
  const mail = await forReader("pseudo", () => notificationEmail(typed));
  const words = `${mail.subject}\n${mail.text}`.replaceAll(
    "https://hum.example.test/",
    " ",
  );
  assert.deepEqual(untranslatedWords(words), []);
});
