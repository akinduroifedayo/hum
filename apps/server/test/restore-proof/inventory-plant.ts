import assert from "node:assert/strict";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { addDays, type Role, siteToday } from "@hum/session";
import { type SyncHarness, services } from "../sync-harness.ts";

export function done<T>(result: T): Exclude<T, { error: unknown }> {
  assert.ok(
    !(typeof result === "object" && result !== null && "error" in result),
    JSON.stringify(result),
  );
  return result as Exclude<T, { error: unknown }>;
}

/** A pump house and its depot abroad, with the people, equipment and stock places they share. */
export async function inventoryPlant(h: SyncHarness) {
  const svc = services(h.appPool);
  const people = {
    admin: await h.person("IP Site Admin"),
    keeper: await h.person("IP Storekeeper"),
    manager: await h.person("IP Manager"),
    deputy: await h.person("IP Deputy Manager"),
    planner: await h.person("IP Planner"),
    supervisor: await h.person("IP Supervisor"),
    tech: await h.person("IP Technician"),
  };
  const main = await h.createSite(
    "IP Marram Pump House",
    [people.keeper],
    ["Storekeeper"],
  );
  const depot = await h.createSite(
    "IP Fenwick Depot",
    [people.keeper],
    ["Storekeeper"],
  );

  const members: [string, string, Role][] = [
    [main.id, people.admin, "Admin"],
    [main.id, people.manager, "Manager"],
    [main.id, people.deputy, "Manager"],
    [main.id, people.planner, "Planner"],
    [main.id, people.supervisor, "Supervisor"],
    [main.id, people.tech, "Technician"],
    [depot.id, people.manager, "Manager"],
  ];
  const { hall, type, pump, cartridge } = await withActor(
    h.pool,
    h.admin,
    async (tx) => {
      await updateRecord(tx, "site", main.id, { code: "IPMAIN" });
      await updateRecord(tx, "site", depot.id, {
        code: "IPDEPOT",
        currency: "GBP",
      });
      for (const [site_id, person_id, role] of members)
        await createRecord(tx, "site_member", {
          site_id,
          person_id,
          roles: [role],
        });
      const hall = await createRecord(tx, "location", {
        site_id: main.id,
        name: "Pump hall",
      });
      const type = await createRecord(tx, "asset_type", {
        organisation_id: main.organisation_id,
        name: "IP Centrifugal pump",
      });
      const pump = await createRecord(tx, "asset", {
        site_id: main.id,
        location_id: hall.id,
        asset_type_id: type.id,
        name: "Transfer pump P-04",
      });
      // No service switches serial tracking on yet.
      const cartridge = await createRecord(tx, "part", {
        organisation_id: main.organisation_id,
        site_id: null,
        name: "IP Seal cartridge",
        stock_unit: "each",
        tracks_serial_spares: true,
      });
      return { hall, type, pump, cartridge };
    },
  );

  async function store(site: string, name: string) {
    const { storeroom } = done(
      await svc.parts.createStoreroom(people.keeper, site, { name }),
    );
    const { bin } = done(
      await svc.parts.createBin(people.keeper, site, storeroom.id, {
        name: "Rack 1",
      }),
    );
    return { room: storeroom.id, bin: bin.id };
  }

  async function part(
    name: string,
    scope: "local" | "shared",
    stock_unit = "each",
  ) {
    const made = done(
      await svc.parts.createPart(
        scope === "shared" ? h.admin : people.keeper,
        main.id,
        { scope, name, stock_unit },
      ),
    );
    return made.part.id;
  }

  async function place(site: string, partId: string, bin: string) {
    const placed = done(
      await svc.parts.placePartInBin(people.keeper, site, partId, bin),
    );
    return placed.placement.id;
  }

  const stores = {
    main: await store(main.id, "Main store"),
    depot: await store(depot.id, "Depot store"),
  };
  const parts = {
    bearing: await part("IP Ball bearing 6205", "shared"),
    seal: await part("Shaft seal kit", "local"),
    belt: await part("V-belt SPA 1180", "local"),
    grease: await part("Bearing grease", "local", "kg"),
    coupling: await part("Gear coupling", "local"),
    rewind: await part("Motor rewind", "local", "job"),
    cartridge: cartridge.id,
  };
  const bins = {
    bearing: await place(main.id, parts.bearing, stores.main.bin),
    seal: await place(main.id, parts.seal, stores.main.bin),
    belt: await place(main.id, parts.belt, stores.main.bin),
    grease: await place(main.id, parts.grease, stores.main.bin),
    cartridge: await place(main.id, parts.cartridge, stores.main.bin),
  };
  await place(depot.id, parts.bearing, stores.depot.bin);
  await place(depot.id, parts.cartridge, stores.depot.bin);

  done(
    await svc.parts.addAssetPart(people.planner, main.id, pump.id, {
      part_id: parts.seal,
      notes: "Fit both seals together",
    }),
  );
  done(
    await svc.parts.addAssetTypePart(h.admin, main.id, type.id, {
      part_id: parts.bearing,
      notes: "Drive end and non-drive end",
    }),
  );

  // Linked by mistake, and taken off again.
  done(
    await svc.parts.addAssetPart(people.planner, main.id, pump.id, {
      part_id: parts.coupling,
      notes: null,
    }),
  );
  done(
    await svc.parts.removeAssetPart(
      people.planner,
      main.id,
      pump.id,
      parts.coupling,
    ),
  );

  async function job(title: string) {
    const made = done(
      await svc.workOrders.create(people.planner, main.id, {
        asset_id: pump.id,
        location_id: hall.id,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      }),
    );
    return made.detail.work_order.id;
  }
  const jobs = {
    overhaul: await job("Overhaul the transfer pump"),
    alignment: await job("Realign the pump drive"),
    kit: await job("Replace the shaft seals"),
    repair: await job("Repair removed seal cartridges"),
    cancelled: await job("Swap the drive belt"),
  };

  // One lead to tell when a part that a job waits for fails or comes late.
  for (const id of [jobs.kit, jobs.alignment])
    done(
      await svc.workOrders.update(people.planner, id, {
        lead_id: people.planner,
      }),
    );

  // A PM at each urgency; the last names a part only once it is edited.
  const today = siteToday(new Date(), "Europe/Berlin");
  for (const [urgency, title] of [
    ["emergency", "Test the transfer pump trip"],
    ["high", "Check the pump seals"],
    ["low", "Wipe down the pump base"],
  ] as const) {
    const plan = {
      asset_id: pump.id,
      title,
      urgency,
      mode: urgency === "low" ? "floating" : "fixed",
      interval_days: 90,
      start_on: addDays(today, 60),
      lead_days: 7,
    };
    const { pm } = done(
      await svc.pms.save(people.planner, main.id, null, plan),
    );
    if (urgency === "low")
      done(
        await svc.pms.save(people.planner, main.id, pm.id, {
          ...plan,
          version: pm.version,
          parts: [{ part_id: parts.grease, quantity: 1 }],
        }),
      );
  }

  return {
    h,
    svc,
    people,
    main: main.id,
    depot: depot.id,
    pump: pump.id,
    stores,
    parts,
    bins,
    jobs,
  };
}

export type InventoryPlant = Awaited<ReturnType<typeof inventoryPlant>>;
