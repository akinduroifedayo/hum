import assert from "node:assert/strict";
import { test } from "node:test";
import { untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { type AccountEmail, accountEmail } from "../src/mail-templates.ts";

// Account emails (#413, Foundation rule 1): an invite or reset link a site
// with mail sends instead of the Admin copying it. Sample: Northfield Foods,
// Dallas Plant 02, and a fake link that opens nothing.

const FAKE_URL = "https://hum.example.test/invite/AAAA-BBBB-CCCC-DDDD";

const invite: AccountEmail = {
  kind: "invite",
  organisationName: "Northfield Foods",
  siteName: "Dallas Plant 02",
  actorName: "Ada Admin",
  linkUrl: FAKE_URL,
};

test("an invite says who invited them where, the link, and that it works once for 7 days", () => {
  const mail = accountEmail(invite);
  assert.equal(mail.subject, "Join Northfield Foods on Hum");
  assert.equal(
    mail.text,
    [
      "Dallas Plant 02 · Northfield Foods",
      "",
      "Join Northfield Foods on Hum",
      "Ada Admin invited you to Hum at Dallas Plant 02.",
      "",
      `Set your password: ${FAKE_URL}`,
      "",
      "This link works once, for 7 days.",
      "If you weren’t expecting this, you can ignore it.",
      "",
    ].join("\n"),
  );
  for (const words of [
    "Dallas Plant 02 · Northfield Foods",
    "Ada Admin invited you to Hum at Dallas Plant 02.",
    `href="${FAKE_URL}"`,
    ">Set your password</a>",
    "This link works once, for 7 days.",
  ])
    assert.ok(mail.html.includes(words), words);
  assert.doesNotMatch(mail.html, /<img|<link|url\(|@import|<script/i);
});

test("a reset link says it works once for 24 hours", () => {
  const url = "https://hum.example.test/reset/AAAA-BBBB-CCCC-DDDD";
  const mail = accountEmail({ ...invite, kind: "reset", linkUrl: url });
  assert.equal(mail.subject, "Reset your Hum password");
  assert.ok(
    mail.text.includes(
      "Ada Admin sent you a link to set a new password for Hum.",
    ),
  );
  assert.ok(mail.text.includes(`Set a new password: ${url}`));
  assert.ok(mail.text.includes("This link works once, for 24 hours."));
  assert.ok(mail.html.includes(">Set a new password</a>"));
});

test("names are escaped in the HTML and only web links are allowed", () => {
  const mail = accountEmail({
    ...invite,
    organisationName: '"Foods" & Co',
    actorName: "<script>alert(1)</script>",
  });
  assert.doesNotMatch(mail.html, /<script/);
  assert.ok(mail.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.throws(() =>
    accountEmail({ ...invite, linkUrl: "javascript:alert(1)" }),
  );
});

test("every word Hum writes in an account email comes from the catalog", async () => {
  for (const kind of ["invite", "reset"] as const) {
    const mail = await forReader("pseudo", () =>
      accountEmail({
        kind,
        organisationName: "⟦Northfield⟧",
        siteName: "⟦Plant⟧",
        actorName: "⟦Ada⟧",
        linkUrl: "https://hum.example.test/",
      }),
    );
    const words = `${mail.subject}\n${mail.text}`.replaceAll(
      "https://hum.example.test/",
      " ",
    );
    assert.deepEqual(untranslatedWords(words), []);
  }
});
