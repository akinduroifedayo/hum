import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionView } from "@hum/session";
import { authApi } from "../src/auth/api.ts";
import { initialState, reduce } from "../src/auth/machine.ts";
import { newProfile, type Profile } from "../src/auth/profile.ts";
import { phoneStorage, type SavedToken } from "../src/auth/saved.ts";

const SERVER = "https://hum.example.test";

const viewOf = (id: string, name: string): SessionView => ({
  person: { id, name, email: `${id}@example.test` },
  organisation: { id: "o-1", name: "Northfield Foods", units: "us" },
  company_role: "Technician",
  sites: [
    {
      id: "s-1",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      currency: "USD",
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
  it("uses the same secure device id for sign-in after a restore and restart (#1487)", async () => {
    const phone = memoryPhone();
    const ids: string[] = [];
    const api = authApi(SERVER, {
      fetch: async (_url, init) => {
        ids.push(JSON.parse(String(init.body)).device_id);
        return Response.json({ ...dana.view, token: `sign-in-${ids.length}` });
      },
    });
    async function signIn() {
      const storage = phone.open();
      const answer = await api.signIn({
        email: dana.view.person.email,
        password: "Example orchard phrase",
        client: "phone",
        device_id: await storage.deviceId(),
      });
      assert.ok(answer.kind === "ok");
      await storage.saveSignIn(
        newProfile(SERVER, answer.value.session),
        answer.value.token,
      );
      return storage;
    }
    const first = await signIn();
    await first.forgetToken();
    first.saveProfile({ ...dana, ended: "restored" });
    assert.equal((await phone.boot()).kind, "session-ended");
    await signIn();
    assert.ok(ids[0]);
    assert.deepEqual(ids, [ids[0], ids[0]]);
    assert.equal((await phone.open().load()).token?.token, "sign-in-2");
  });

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

describe("signing out with no connection", () => {
  /** A fake network for `authApi`: offline until `online` is set, then answers `status`. */
  function network(status = 204) {
    const net = {
      online: false,
      sent: [] as { url: string; authorization: unknown }[],
      apiFor: (server: string) =>
        authApi(server, {
          fetch: async (url, init) => {
            if (!net.online) throw new TypeError("offline");
            net.sent.push({
              url,
              authorization: (init.headers as Record<string, string>)
                .authorization,
            });
            return status === 204
              ? new Response(null, { status })
              : Response.json({ error: "signed_out" }, { status });
          },
        }),
    };
    return net;
  }

  async function signedOutOffline(net: ReturnType<typeof network>) {
    const phone = memoryPhone();
    const storage = phone.open();
    await storage.saveSignIn(dana, "t-dana");
    await storage.holdSignOut(dana, "t-dana");
    storage.saveProfile({ ...dana, ended: "signed_out" });
    await storage.sendPendingSignOut(net.apiFor);
    assert.deepEqual(net.sent, []);
    return phone;
  }

  it("sends the sign-out on the next launch, once, and never signs in with it", async () => {
    const net = network();
    const phone = await signedOutOffline(net);

    const state = await phone.boot();
    assert.equal(state.kind, "sign-in");
    net.online = true;
    await phone.open().sendPendingSignOut(net.apiFor);
    assert.deepEqual(net.sent, [
      {
        url: `${SERVER}/api/auth/sign-out`,
        authorization: "Bearer t-dana",
      },
    ]);

    await phone.open().sendPendingSignOut(net.apiFor);
    assert.equal(net.sent.length, 1);
    assert.equal((await phone.boot()).kind, "sign-in");
  });

  it("forgets the sign-out once the server answers, even with a 401", async () => {
    const net = network(401);
    const phone = await signedOutOffline(net);
    net.online = true;
    await phone.open().sendPendingSignOut(net.apiFor);
    await phone.open().sendPendingSignOut(net.apiFor);
    assert.equal(net.sent.length, 1);
  });

  it("keeps the sign-out while the server gives no usable answer", async () => {
    const net = network(503);
    const phone = await signedOutOffline(net);
    net.online = true;
    await phone.open().sendPendingSignOut(net.apiFor);
    await phone.open().sendPendingSignOut(net.apiFor);
    assert.equal(net.sent.length, 2);
  });
});
