import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import { pseudo, untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import { labelsPdf } from "@hum/labels/pdf";
import type { AuditPage } from "@hum/session";
import { PDFDocument } from "pdf-lib";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { createAuditService } from "../src/audit.ts";
import {
  type SignedIn,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Spec, "Ready for translation": text the server builds is checked by
// rendering it in a test language and finding no untranslated words. Each
// output here is rendered with `pseudo`, which marks every catalog word, so
// a word left outside the marks skipped the catalogs. Words people typed are
// data, stored and shown as typed: the fixtures type them inside ⟦⟧ so they
// read as marked, and the harness's own names and codes are taken out first.

const DATA = [
  /Ada Admin|Home Plant|Example Foods Ltd|HOME\b/g,
  /\b[A-Z]{2,5}-\d{3,}\b/g, // record codes such as LOC-0001
  /\b[\w.+-]+@example\.test\b/g,
];
const leftover = (rendered: string) =>
  untranslatedWords(DATA.reduce((s, re) => s.replace(re, " "), rendered));

describe("server output in a test language (#417)", () => {
  it("the QR label PDF", async () => {
    const fonts = await nodeLabelFonts();
    const input = {
      records: [
        {
          kind: "asset" as const,
          id: "00000000-0000-4000-8000-000000000001",
          code: "AST-0001",
          name: "⟦Pump⟧",
          copies: 1,
        },
      ],
      options: { size: "small", stock: "avery_5163", cut_guides: false },
      server: "https://hum.example.test",
      fonts,
    } as unknown as Parameters<typeof labelsPdf>[0];
    const english = await PDFDocument.load(await labelsPdf(input));
    const marked = await PDFDocument.load(
      await forReader("pseudo", () => labelsPdf(input)),
    );
    assert.equal(english.getTitle(), "Hum QR labels");
    assert.notEqual(marked.getTitle(), english.getTitle());
    assert.deepEqual(leftover(marked.getTitle() ?? ""), []);
  });

  describe("the audit trail and its CSV export", () => {
    let h: SyncHarness;
    let app: ReturnType<typeof createApp>;
    let admin: SignedIn;
    let site: string;

    const call = (path: string, init: RequestInit = {}) =>
      app.request(path, {
        ...init,
        headers: {
          ...h.bearer(admin.token),
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
      });

    before(async () => {
      h = await startSyncHarness();
      app = createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: {
          ...services(h.appPool),
          assetTypes: createAssetTypesService({ pool: h.appPool }),
          audit: createAuditService({ pool: h.appPool, backgroundAbove: 40 }),
        },
      });
      const found = await h.pool.query<{ id: string }>(
        "SELECT id FROM site WHERE code = 'HOME'",
      );
      site = found.rows[0]?.id as string;
      admin = await h.signIn(h.admin);
      const made = await call(`/api/sites/${site}/locations`, {
        method: "POST",
        body: JSON.stringify({
          name: "⟦Translation check pump⟧",
          parent_id: null,
        }),
      });
      assert.equal(made.status, 201, await made.clone().text());
      const { location } = (await made.json()) as {
        location: { id: string };
      };
      const renamed = await call(`/api/locations/${location.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: "⟦Translation check boiler⟧" }),
      });
      assert.ok(renamed.status < 300, await renamed.clone().text());
    });

    after(() => h?.close());

    it("every entry's words come from the catalogs", async () => {
      const page = await forReader("pseudo", async () => {
        const res = await call(
          `/api/sites/${site}/audit?q=Translation%20check`,
        );
        assert.equal(res.status, 200);
        return (await res.json()) as AuditPage;
      });
      assert.ok(page.entries.length >= 2);
      const code = page.entries
        .flatMap((entry) => entry.fields)
        .find((field) => field.name === pseudo("Code"));
      assert.equal(code?.format, "code");
      // kind, source and activityKind are codes; screens show them through
      // the session code-word lookups, which the clients' catalogs cover.
      const words = page.entries.flatMap((e) => [
        e.action,
        ...e.fields.flatMap((f) => [f.name, f.before ?? "", f.after ?? ""]),
      ]);
      assert.deepEqual(leftover(words.join("\n")), []);
    });

    it("every CSV header and Hum-written cell comes from the catalogs", async () => {
      const csv = await forReader("pseudo", async () => {
        const res = await call(`/api/sites/${site}/audit/exports`, {
          method: "POST",
          body: JSON.stringify({ q: "Translation check" }),
        });
        assert.equal(res.status, 200, await res.clone().text());
        return res.text();
      });
      const zone = await h.pool.query<{ time_zone: string }>(
        "SELECT time_zone FROM site WHERE id = $1",
        [site],
      );
      const timeZone = zone.rows[0]?.time_zone ?? "";
      assert.match(csv, /Translation check boiler/);
      assert.deepEqual(leftover(csv.replaceAll(timeZone, " ")), []);
    });

    it("keeps audit fields independent of the translated action label", async () => {
      const invitation = await call("/api/people", {
        method: "POST",
        body: JSON.stringify({
          name: "Translation check technician",
          email: "before@example.test",
          company_role: null,
          sites: [{ site_id: site, roles: ["Technician"] }],
        }),
      });
      assert.equal(invitation.status, 201, await invitation.clone().text());
      const { person } = (await invitation.json()) as {
        person: { id: string };
      };
      const login = await h.pool.query<{ id: string }>(
        "SELECT id FROM login WHERE person_id = $1",
        [person.id],
      );
      const loginId = login.rows[0]?.id;
      assert.ok(loginId);
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "login", loginId, {
          email: "after@example.test",
        }),
      );
      for (const action of ["end-access", "restore"]) {
        const res = await call(`/api/people/${person.id}/${action}`, {
          method: "POST",
          body: "{}",
        });
        assert.equal(res.status, 200, await res.clone().text());
      }
      const page = await forReader("pseudo", async () => {
        const res = await call(
          `/api/sites/${site}/audit?kind=People%20and%20roles`,
        );
        assert.equal(res.status, 200);
        return (await res.json()) as AuditPage;
      });
      const entry = (action: string) =>
        page.entries.find((e) => e.action === pseudo(action));
      assert.deepEqual(entry("Email changed")?.fields, [
        {
          name: pseudo("Email"),
          before: "before@example.test",
          after: "after@example.test",
        },
      ]);
      assert.deepEqual(entry("Access ended")?.fields, [
        {
          name: pseudo("Access"),
          before: pseudo("Active"),
          after: pseudo("Access ended"),
        },
      ]);
      assert.deepEqual(entry("Access restored")?.fields, [
        {
          name: pseudo("Access"),
          before: pseudo("Access ended"),
          after: pseudo("Active"),
        },
      ]);
    });
  });
});
