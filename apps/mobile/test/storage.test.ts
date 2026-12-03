import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionView } from "@hum/session";
import { initialState, reduce } from "../src/auth/machine.ts";
import { newProfile, type Profile } from "../src/auth/profile.ts";
import { phoneStorage, type SavedToken } from "../src/auth/saved.ts";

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
const marcus: Profile = newProfile(SERVER, viewOf("p-marcus", "Marcus Hale"));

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
    open: () =>
      phoneStorage(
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
      ),
    /** Restarts the app and returns the screen it opens on. */
    async boot() {
      writesLeft = Number.POSITIVE_INFINITY;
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

describe("a token and a profile from different people", () => {
  const boot = (profile: Profile, token: SavedToken) =>
    reduce(initialState, {
      type: "booted",
      profile,
      token,
      humCloud: SERVER,
    });

  it("opens sign in, not Dana's store, with Dana's profile and Marcus's token", () => {
    const state = boot(
      { ...dana, ended: "signed_out" },
      { token: "t-marcus", personId: "p-marcus", server: SERVER },
    );
    assert.equal(state.kind, "sign-in");
    assert.equal(
      state.kind === "sign-in" && state.profile?.view.person.id,
      "p-dana",
    );
  });

  it("opens sign in when the token is the same person's on another server", () => {
    const state = boot(dana, {
      token: "t-dana",
      personId: "p-dana",
      server: "https://other.example.test",
    });
    assert.equal(state.kind, "sign-in");
  });

  it("never opens the last person's store when the app dies part way through a switch", async () => {
    for (let writes = 0; writes <= 3; writes++) {
      const phone = memoryPhone();
      const before = phone.open();
      await before.saveSignIn(dana, "t-dana");
      await before.forgetToken();
      before.saveProfile({ ...dana, ended: "signed_out" });

      phone.crashAfter(writes);
      await phone
        .open()
        .saveSignIn(marcus, "t-marcus")
        .catch(() => {});
      const state = await phone.boot();
      if (state.kind === "signed-in") {
        assert.equal(state.profile.view.person.id, "p-marcus");
        assert.equal(state.token, "t-marcus");
      } else assert.equal(state.kind, "sign-in", `after ${writes} writes`);
    }
  });

  it("opens sign in for a token an older build saved without its owner", async () => {
    const phone = memoryPhone();
    phone.open().saveProfile(dana);
    phone.secure.set("hum.token", "t-dana");
    assert.equal((await phone.boot()).kind, "sign-in");
  });
});
