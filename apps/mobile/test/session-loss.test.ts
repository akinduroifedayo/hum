import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuthError, SessionView } from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import { reduce } from "../src/auth/machine.ts";
import { newProfile } from "../src/auth/profile.ts";
import { settledLoss } from "../src/auth/session-loss.ts";

const view: SessionView = {
  person: { id: "p-1", name: "Dana Reyes", email: "dana@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods", units: "us" },
  company_role: "Admin",
  sync_identity: "before",
  sites: [],
};
const profile = newProfile("https://hum.example.test", view);
const refused = (error: AuthError): Answer<SessionView> => ({
  kind: "refused",
  error,
});
const back = refused({ error: "session_ended", restored: true });

/** What the app settles on when Hum gives `answer` the second time. */
async function settle(
  error: Parameters<typeof settledLoss>[0],
  answer: Answer<SessionView>,
  who = profile,
) {
  let asked = 0;
  const loss = await settledLoss(error, who, "t-1", {
    async session(token, identity) {
      asked++;
      assert.deepEqual([token, identity], ["t-1", view.sync_identity]);
      return answer;
    },
  });
  const state = reduce(
    { kind: "signed-in", profile: who, token: "t-1", via: "boot" },
    { type: "session-lost", error: loss },
  );
  return { loss, asked, state };
}

describe("why a phone lost its session", () => {
  it("says Hum was restored when that comes between the two answers", async () => {
    for (const first of ["signed_out", "session_ended"] as const) {
      const { loss, state } = await settle(first, back);
      assert.equal(loss, "restored");
      assert.equal(state.kind, "session-ended");
    }
  });

  it("says a guest's access ended when Hum explains a plain 401", async () => {
    for (const first of ["signed_out", "session_ended"] as const) {
      const { loss, state } = await settle(
        first,
        refused({ error: "guest_access_ended", reason: "last_work_closed" }),
      );
      assert.deepEqual(loss, { guest_access_ended: "last_work_closed" });
      assert.equal(
        state.kind === "session-ended" && state.guest,
        "last_work_closed",
      );
    }
  });

  it("asks for a sign-in while Hum is still empty", async () => {
    for (const answer of [
      refused({ error: "signed_out" }),
      { kind: "unreachable" } as const,
    ]) {
      const { loss, state } = await settle("signed_out", answer);
      assert.equal(loss, "signed_out");
      assert.deepEqual(state, {
        kind: "sign-in",
        server: null,
        profile,
        email: view.person.email,
        notice: null,
      });
    }
  });

  it("asks no more about a guest, a known restore or a phone with no identity", async () => {
    const { sync_identity: _, ...early } = view;
    const guest = { guest_access_ended: "end_date" } as const;
    for (const [error, who] of [
      [guest, profile],
      ["restored", profile],
      ["signed_out", newProfile(profile.server, early)],
      ["session_ended", newProfile(profile.server, early)],
    ] as const) {
      const { loss, asked } = await settle(error, back, who);
      assert.deepEqual([loss, asked], [error, 0]);
    }
  });
});
