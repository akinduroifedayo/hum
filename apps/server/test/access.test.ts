import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Role, roles } from "@hum/session";
import {
  heldAt,
  heldList,
  managesAnyone,
  mayActOn,
  mayCreateSite,
  mayEditSite,
  mayGiveCompanyRole,
  mayManagePeople,
  type PersonRoles,
} from "../src/access.ts";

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

function person(
  company: Role | null,
  sites: Record<string, Role[]> = {},
  ended = false,
): PersonRoles {
  return {
    company,
    sites: new Map(Object.entries(sites)),
    ended,
    stopSites: new Set(),
    guestSite: null,
  };
}

describe("people permissions (Foundation rule 10)", () => {
  it("only an Admin role, at the site or company level, manages people there", () => {
    for (const role of roles) {
      assert.equal(
        mayManagePeople({ company: null, site: [role] }),
        role === "Admin",
        `site ${role}`,
      );
      assert.equal(
        mayManagePeople({ company: role, site: [] }),
        role === "Admin",
        `company ${role}`,
      );
      assert.equal(
        mayGiveCompanyRole({ company: null, site: [role] }),
        false,
        `site ${role}`,
      );
      assert.equal(
        mayGiveCompanyRole({ company: role, site: [] }),
        role === "Admin",
        `company ${role}`,
      );
    }
  });

  it("an ended person keeps their roles on record and holds none of them", () => {
    const ended = person("Admin", { d02: ["Admin"] }, true);
    assert.deepEqual(heldAt(ended, "d02"), { company: null, site: [] });
    assert.equal(managesAnyone(ended), false);
    assert.equal(ended.sites.get("d02")?.[0], "Admin");
    assert.deepEqual(heldAt(person("Viewer", { d02: ["Planner"] }), "t01"), {
      company: "Viewer",
      site: [],
    });
  });

  it("a site Admin acts on people whose every role is at their sites", () => {
    const siteAdmin = person(null, {
      d02: ["Admin"],
      t01: ["Admin", "Viewer"],
    });
    assert.equal(managesAnyone(siteAdmin), true);
    assert.equal(
      mayActOn(siteAdmin, person(null, { d02: ["Technician"] })),
      true,
    );
    assert.equal(
      mayActOn(siteAdmin, person(null, { d02: ["Planner"], t01: ["Viewer"] })),
      true,
    );
    assert.equal(
      mayActOn(siteAdmin, person(null, { d02: ["Planner"], h03: ["Viewer"] })),
      false,
    );
    assert.equal(
      mayActOn(siteAdmin, person(null, { d02: ["Admin"] }, true)),
      true,
      "an ended person is judged on the roles they had",
    );
  });

  it("a site Admin never acts on someone with a company role or no role at all", () => {
    const siteAdmin = person(null, { d02: ["Admin"] });
    assert.equal(mayActOn(siteAdmin, person("Admin")), false);
    assert.equal(
      mayActOn(siteAdmin, person("Viewer", { d02: ["Technician"] })),
      false,
    );
    assert.equal(mayActOn(siteAdmin, person(null)), false);
    assert.equal(mayActOn(siteAdmin, siteAdmin), true, "themselves");
  });

  it("a company Admin acts on anyone; no other company role does", () => {
    const companyAdmin = person("Admin");
    for (const target of [
      person("Admin"),
      person(null),
      person("Manager", { d02: ["Admin"], t01: ["Viewer"] }),
    ])
      assert.equal(mayActOn(companyAdmin, target), true);
    assert.equal(
      mayActOn(
        person("Manager", { d02: ["Planner"] }),
        person(null, { d02: ["Viewer"] }),
      ),
      false,
    );
    assert.equal(managesAnyone(person("Manager", { d02: ["Planner"] })), false);
  });
});
