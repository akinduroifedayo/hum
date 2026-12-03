import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionView } from "@hum/session";
import { initialState, reduce } from "../src/auth/machine.ts";
import { newProfile, type Profile } from "../src/auth/profile.ts";
import { phoneStorage } from "../src/auth/saved.ts";

const SERVER = "https://hum.example.test";

const viewOf = (id: string, name: string): SessionView => ({
  person: { id, name, email: `${id}@example.test` },
  organisation: { id: "o-1", name: "Northfield Foods" },
  company_role: "Technician",
  sites: [
    {
      id: "s-1",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      roles: ["Technician"],
    },
  ],
});
const dana: Profile = newProfile(SERVER, viewOf("p-dana", "Dana Reyes"));

/**
 * A phone's secure store and profile file in memory. They outlive each
 * `open()`, the way they outlive a restart. With `crashAfter` set, the app
 * dies after that many more writes: later writes throw and change nothing.
 */
function memoryPhone() {
  const secure = new Map<string, string>();
  let profileText: string | null = null;
  let writesLeft = Number.POSITIVE_INFINITY;
  const write = (apply: () => void) => {
    if (writesLeft <= 0) throw new Error("the app died");
    writesLeft--;
    apply();
  };
  const phone = {
    secure,
    crashAfter(writes: number) {
      writesLeft = writes;
    },
    open: () => {
      writesLeft = Number.POSITIVE_INFINITY;
      return phoneStorage(
        {
          get: async (key) => secure.get(key) ?? null,
          set: async (key, value) => write(() => secure.set(key, value)),
          delete: async (key) => write(() => secure.delete(key)),
        },
        {
          get: () => profileText,
          set: (text) =>
            write(() => {
              profileText = text;
            }),
        },
      );
    },
    /** Restarts the app and returns the screen it opens on. */
    async boot() {
      const saved = await phone.open().load();
      return reduce(initialState, {
        type: "booted",
        ...saved,
        humCloud: SERVER,
      });
    },
  };
  return phone;
}

describe("what the phone keeps between launches", () => {
  it("reopens signed in after a sign-in", async () => {
    const phone = memoryPhone();
    await phone.open().saveSignIn(dana, "t-dana");
    const state = await phone.boot();
    assert.equal(state.kind, "signed-in");
    assert.equal(state.kind === "signed-in" && state.token, "t-dana");
  });

  it("forgets a token left with no profile, as after a reinstall on iOS", async () => {
    const phone = memoryPhone();
    phone.secure.set("hum.token", "t-old");
    assert.equal((await phone.boot()).kind, "checking");
    assert.equal(phone.secure.has("hum.token"), false);
  });
});
