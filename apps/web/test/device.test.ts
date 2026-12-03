import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionView } from "@hum/session";
import {
  deviceId,
  firstName,
  type KeyValueStore,
  memoryStore,
  readLastSite,
  readRemembered,
  rememberedFrom,
  saveLastSite,
  saveRemembered,
} from "../src/device.ts";

const uuid = "6f1c8f4e-2b7a-4c1e-9d3a-1f2e3d4c5b6a";

describe("this browser's memory", () => {
  it("makes a device id once and keeps it", () => {
    const store = memoryStore();
    let made = 0;
    const newId = () => {
      made += 1;
      return uuid;
    };
    assert.equal(deviceId(store, newId), uuid);
    assert.equal(deviceId(store, newId), uuid);
    assert.equal(made, 1);
  });

  it("replaces a kept device id that isn't a uuid", () => {
    const store = memoryStore();
    store.setItem("hum.device_id", "not-a-uuid");
    assert.equal(
      deviceId(store, () => uuid),
      uuid,
    );
  });

  it("remembers the organisation, email and name of the last sign-in", () => {
    const view: SessionView = {
      person: {
        id: "p1",
        name: "Dana Reyes",
        email: "dana@northfieldfoods.example",
      },
      organisation: { id: "o1", name: "Northfield Foods", units: "us" },
      company_role: null,
      sites: [],
    };
    const store = memoryStore();
    assert.equal(readRemembered(store), null);
    saveRemembered(store, rememberedFrom(view));
    assert.deepEqual(readRemembered(store), {
      organisation: "Northfield Foods",
      email: "dana@northfieldfoods.example",
      name: "Dana Reyes",
    });
  });

  it("forgets what it can't read, and works when storage refuses", () => {
    const store = memoryStore();
    store.setItem("hum.last_sign_in", "{not json");
    assert.equal(readRemembered(store), null);
    store.setItem("hum.last_sign_in", JSON.stringify({ organisation: 1 }));
    assert.equal(readRemembered(store), null);

    const refusing: KeyValueStore = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    assert.equal(readRemembered(refusing), null);
    assert.equal(
      deviceId(refusing, () => uuid),
      uuid,
    );
  });

  it("remembers the last site it opened, and forgets nothing when storage refuses", () => {
    const store = memoryStore();
    assert.equal(readLastSite(store), null);
    saveLastSite(store, "site-2");
    assert.equal(readLastSite(store), "site-2");
    const refusing: KeyValueStore = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    saveLastSite(refusing, "site-2");
    assert.equal(readLastSite(refusing), null);
  });

  it("finds a first name", () => {
    assert.equal(firstName("  Dana   Reyes "), "Dana");
    assert.equal(firstName("Marcus"), "Marcus");
  });
});
