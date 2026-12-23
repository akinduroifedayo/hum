import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { type MailColorName, mailColors } from "@hum/tokens";
import {
  accountEmail,
  type NotificationEmail,
  notificationEmail,
  type RequesterEmailPlace,
  requesterDecisionEmail,
  requesterMessageEmail,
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

const place: RequesterEmailPlace = {
  organisationName: "Northfield Foods",
  siteName: "Dallas Plant 02",
  about: "Line 3",
  statusUrl: "https://hum.example.test/r/7Kq2-Hx9P_abcdefghijkl",
  stopUrl: "https://hum.example.test/r/7Kq2-Hx9P_abcdefghijkl#stop-emails",
};

test("a requester's decision email names the place, says the state and links to the status page and its stop card", () => {
  const mail = requesterDecisionEmail({
    ...place,
    state: "rejected",
    code: "LOC-0003",
    quote: "Guard rubbing, not the motor.",
  });
  assert.equal(mail.subject, "Your request about Line 3 was rejected");
  assert.equal(
    mail.text,
    [
      "Northfield Foods · Dallas Plant 02",
      "",
      "Rejected",
      "The maintenance team won’t act on your request. Here’s why.",
      "",
      "A planner rejected your request, with this reason:",
      "“Guard rubbing, not the motor.”",
      "",
      "Still happening after that? Scan the label on Line 3 and report it again.",
      "",
      `See your request: ${place.statusUrl}`,
      "",
      "You get this because you left your email when you sent a request at Dallas Plant 02. Hum emails you only when your request changes.",
      `Stop emails about this request: ${place.stopUrl}`,
      "",
    ].join("\n"),
  );
  for (const words of [
    'width="600"',
    `href="${place.statusUrl}"`,
    `href="${place.stopUrl}"`,
    'name="color-scheme" content="light dark"',
    "prefers-color-scheme: dark",
    `border-left:3px solid ${mailColors.light["text-secondary"]}`,
    "A planner rejected your request, with this reason:",
    "“Guard rubbing, not the motor.”",
  ])
    assert.ok(mail.html.includes(words), words);
  assert.doesNotMatch(mail.html, /<img|<link|url\(|@import|<script/i);
  assert.doesNotMatch(mail.html, /Your request about<\/p>|LOC-0003/);
});

test("an Approved or Merged email matches 146-35: a dotted pill, then the asset and its mono code, then the request in quotes, links in the link colour", () => {
  const mail = requesterDecisionEmail({
    ...place,
    about: "Drive Motor M-304",
    code: "AST-0471",
    state: "approved",
    quote: "Squeal from the drive end\nHousing is hot",
  });
  assert.ok(
    mail.text.includes(
      [
        "Approved",
        "The maintenance team made your request a work order.",
        "",
        "Your request about",
        "Drive Motor M-304 AST-0471",
        "“Squeal from the drive end\nHousing is hot”",
        "",
      ].join("\n"),
    ),
    mail.text,
  );
  const light = (name: MailColorName) => mailColors.light[name];
  const html = mail.html;
  assert.match(
    html,
    new RegExp(
      `hum-dot-approved" style="[^"]*background:${light("signal-clear-text")}[^"]*"></span>Approved</span>`,
    ),
  );
  const label = html.indexOf(">Your request about</p>");
  const name = html.indexOf(">Drive Motor M-304 <span");
  const quote = html.indexOf("“Squeal from the drive end<br>");
  assert.ok(label > 0 && label < name && name < quote, html);
  assert.match(
    html,
    /font:500 13px\/18px [^"]*JetBrains[^"]*">AST-0471<\/span>/,
  );
  assert.ok(
    html.includes(
      `color:${light("text-primary")}">Northfield Foods · Dallas Plant 02</td>`,
    ),
  );
  for (const url of [place.statusUrl, place.stopUrl])
    assert.ok(
      html.includes(
        `class="hum-link" href="${url}" style="color:${light("signal-focus")};`,
      ),
      url,
    );
  assert.ok(
    html.includes(
      `.hum-link{color:${mailColors.dark["signal-focus"]}!important}`,
    ),
  );
  const merged = requesterDecisionEmail({
    ...place,
    code: "LOC-0003",
    state: "merged",
    quote: "Leak under the line",
  });
  assert.ok(
    merged.text.includes(
      "Your request about\nLine 3 LOC-0003\n“Leak under the line”",
    ),
  );
  assert.ok(merged.html.includes("></span>Merged</span>"));
});

test("a requester's message email keeps the words exactly in text, escaped with their line breaks in HTML, and caps the subject", () => {
  const body = "Line one <b>bold</b> & more\n\n  Line three";
  const mail = requesterMessageEmail({
    ...place,
    about: `<i>Pump</i>\r\nBcc: x@example.test ${"P".repeat(300)}`,
    state: "approved",
    authorName: "Priya Nair",
    authorRole: "Planner",
    body,
  });
  assert.ok(mail.text.includes(`\n${body}\n`));
  assert.doesNotMatch(mail.text + mail.html, /[“”]/);
  assert.ok(
    mail.html.includes(
      "Line one &lt;b&gt;bold&lt;/b&gt; &amp; more<br>\n<br>\n  Line three",
    ),
  );
  assert.doesNotMatch(mail.html, /<b>bold|<i>Pump/);
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.ok(mail.subject.length <= 200);
  assert.ok(mail.text.includes("Priya Nair, Planner, wrote:"));
  assert.ok(mail.text.includes("Status: Approved"));
  const noRole = requesterMessageEmail({
    ...place,
    state: "sent",
    authorName: "Priya Nair",
    authorRole: null,
    body: "Hi",
  });
  assert.ok(noRole.text.includes("Priya Nair wrote:"));
  assert.throws(() =>
    requesterMessageEmail({
      ...place,
      statusUrl: "javascript:alert(1)",
      state: "sent",
      authorName: "Priya Nair",
      authorRole: null,
      body: "Hi",
    }),
  );
});

test("every word Hum writes in a requester's email comes from the catalog", async () => {
  const typed = {
    organisationName: "⟦Northfield⟧",
    siteName: "⟦Plant⟧",
    about: "⟦about⟧",
    code: "⟦AST-1⟧",
    statusUrl: "https://hum.example.test/",
    stopUrl: "https://hum.example.test/",
  };
  for (const make of [
    () => requesterDecisionEmail({ ...typed, state: "approved", quote: "⟦q⟧" }),
    () => requesterDecisionEmail({ ...typed, state: "merged", quote: "⟦q⟧" }),
    () => requesterDecisionEmail({ ...typed, state: "rejected", quote: "⟦q⟧" }),
    () =>
      requesterMessageEmail({
        ...typed,
        state: "sent",
        authorName: "⟦who⟧",
        authorRole: "⟦role⟧",
        body: "⟦body⟧",
      }),
  ]) {
    const mail = await forReader("pseudo", make);
    const words = `${mail.subject}\n${mail.text}`.replaceAll(
      "https://hum.example.test/",
      " ",
    );
    assert.deepEqual(untranslatedWords(words), []);
  }
});

test("each email renders exactly its pinned page, so a change to the app's colours never reaches an email", () => {
  const decision = {
    ...place,
    code: "LOC-0003",
    quote: "Guard rubbing, not the motor.",
  };
  const rendered = {
    staff: notificationEmail(sample),
    invite: accountEmail({
      kind: "invite",
      organisationName: "Northfield Foods",
      siteName: "Dallas Plant 02",
      actorName: "Priya Nair",
      linkUrl: "https://hum.example.test/invite/7Kq2",
    }),
    "requester-approved": requesterDecisionEmail({
      ...decision,
      state: "approved",
    }),
    "requester-merged": requesterDecisionEmail({
      ...decision,
      state: "merged",
    }),
    "requester-rejected": requesterDecisionEmail({
      ...decision,
      state: "rejected",
    }),
    "message-sent": requesterMessageEmail({
      ...place,
      state: "sent",
      authorName: "Priya Nair",
      authorRole: "Planner",
      body: "Line one\nLine two",
    }),
  };
  for (const [name, { html }] of Object.entries(rendered))
    assert.equal(
      html,
      readFileSync(
        new URL(`fixtures/mail/${name}.html`, import.meta.url),
        "utf8",
      ),
      name,
    );
});
