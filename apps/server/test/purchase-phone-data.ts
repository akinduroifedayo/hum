import assert from "node:assert/strict";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { PurchasingPolicy } from "../src/purchasing.ts";
import { purchasingFixture } from "../src/purchasing-fixture.ts";
import { startSyncHarness } from "./sync-harness.ts";
export async function purchasePhoneData(
  now?: () => number,
  migrationDirectory?: string,
) {
  const { configure, policy: sitePolicy } = purchasingFixture();
  const policy: PurchasingPolicy = {
    ...sitePolicy,
    demand: () => ({ minimum: 5, maximum: 15, shortages: 0 }),
  };
  const h = await startSyncHarness({
    now,
    ...(migrationDirectory ? { migrationDirectory } : {}),
    purchasing: {
      policy,
      fixtureDispatch: true,
      now: () => new Date("2028-02-28T12:00:00Z"),
    },
  });
  try {
    const editor = await h.person("Example Purchasing Editor");
    const buyer = await h.person("Example Purchasing Buyer");
    const admin = await h.person("Example Site Admin");
    const backup = await h.person("Example Escalation Manager");
    const reviewer = await h.person("Example Purchasing Reviewer");
    const lead = await h.person("Example Job Lead");
    const outsider = await h.person("Example Other Site Buyer");
    const site = await h.createSite(
      "Example Valve Works",
      [buyer, editor],
      ["Storekeeper", "Manager"],
    );
    const other = await h.createSite(
      "Example Gasket Works",
      [outsider],
      ["Storekeeper"],
    );

    const fixture = await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: admin,
        roles: ["Admin"],
      });
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: backup,
        roles: ["Manager"],
      });
      const member = await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: reviewer,
        roles: ["Manager"],
      });
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: lead,
        roles: ["Technician"],
      });
      const room = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: "Seal Store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        name: "Seal Rack",
      });
      const part = await createRecord(tx, "part", {
        organisation_id: site.organisation_id,
        site_id: site.id,
        name: "Return Seal",
        stock_unit: "each",
      });
      const placement = await createRecord(tx, "part_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part.id,
        on_hand: 10,
        reserved: 7,
        on_order: 4,
      });
      async function offer(name: string) {
        const vendor = await createRecord(tx, "vendor", {
          site_id: site.id,
          organisation_id: site.organisation_id,
          name,
        });
        return createRecord(tx, "part_vendor", {
          site_id: site.id,
          part_id: part.id,
          vendor_id: vendor.id,
          pack_size: 12,
          whole_pack_only: true,
          last_price: "60.00",
          lead_time_days: 2,
        });
      }
      const first = await offer("Example Seal Trade");
      const second = await offer("Example Spares Supply");
      const place = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Seal Line",
      });
      const job = await createRecord(tx, "work_order", {
        site_id: site.id,
        location_id: place.id,
        title: "Check the return seal",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2028-02-28T12:00:00Z",
        finish_by: "2028-03-06T12:00:00Z",
      });
      await updateRecord(tx, "work_order", job.id, { lead_id: lead });
      return { member, part, room, placement, first, second, job };
    });

    const rules = { primary: reviewer, escalation: backup };
    assert.equal(await configure(h.pool, buyer, site.id, rules), false);
    assert.equal(await configure(h.pool, admin, other.id, rules), false);
    assert.equal(
      await configure(h.pool, admin, site.id, {
        ...rules,
        escalation: outsider,
      }),
      false,
    );
    assert.equal(await configure(h.pool, admin, site.id, rules), true);
    return {
      h,
      configure,
      policy,
      buyer,
      editor,
      admin,
      backup,
      reviewer,
      lead,
      outsider,
      site,
      other,
      fixture,
      rules,
    };
  } catch (error) {
    await h.close();
    throw error;
  }
}
