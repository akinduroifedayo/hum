import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roles } from "@hum/session";
import { heldList, mayCreateSite, mayEditSite } from "../src/access.ts";

// The spec's role table gives "Create and edit sites" to Admin alone, and
// Foundation rule 7 keeps creating to a company-level Admin.
describe("site permissions (Foundation rules 7 and 10)", () => {
  it("a company-level Admin may create and edit; no other company role may", () => {
    for (const role of roles) {
      const held = { company: role, site: [] };
      assert.equal(mayCreateSite(held), role === "Admin", `create: ${role}`);
      assert.equal(mayEditSite(held), role === "Admin", `edit: ${role}`);
    }
  });

  it("a site-level Admin may edit that site and may not create", () => {
    for (const role of roles) {
      const held = { company: null, site: [role] };
      assert.equal(mayCreateSite(held), false, `create: ${role}`);
      assert.equal(mayEditSite(held), role === "Admin", `edit: ${role}`);
    }
  });

  it("roles combine: any held Admin edits, only the company one creates", () => {
    const siteAdmin = { company: "Viewer" as const, site: ["Admin" as const] };
    assert.equal(mayEditSite(siteAdmin), true);
    assert.equal(mayCreateSite(siteAdmin), false);
    const companyAdmin = {
      company: "Admin" as const,
      site: ["Viewer" as const],
    };
    assert.equal(mayEditSite(companyAdmin), true);
    assert.equal(mayCreateSite(companyAdmin), true);
    const none = { company: null, site: [] };
    assert.equal(mayEditSite(none), false);
    assert.equal(mayCreateSite(none), false);
  });

  it("lists every held role once, the company role included", () => {
    assert.deepEqual(
      heldList({ company: "Admin", site: ["Planner", "Admin"] }),
      ["Planner", "Admin"],
    );
    assert.deepEqual(heldList({ company: null, site: [] }), []);
  });
});
