import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionView } from "@hum/session";
import { authApi } from "../src/auth/api.ts";
import {
  type CheckEvent,
  nextCheck,
  RECHECK_MS,
  type SessionCheck,
} from "../src/auth/session-check.ts";

const SERVER = "https://hum.example.test";
const view: SessionView = {
  person: { id: "p-1", name: "Dana Reyes", email: "dana@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods", units: "us" },
  company_role: "Admin",
  sites: [],
};

/**
 * The signed-in shell's session check, as SignedIn.tsx runs it: `due` asks
 * GET /api/session through the real client, and foreground and timer events
 * come from the test.
 */
function shell(answer: () => Response | Error) {
  const sh = {
    check: "due" as SessionCheck,
    asked: 0,
    lost: null as string | null,
    async settle() {
      while (sh.check === "due") {
        sh.asked++;
        const reply = await authApi(SERVER, {
          fetch: async () => {
            const next = answer();
            if (next instanceof Error) throw next;
            return next;
          },
        }).session("t-1");
        if (reply.kind === "refused") sh.lost = reply.error.error;
        sh.check = nextCheck(sh.check, { type: "answer", answer: reply });
      }
    },
    async on(type: Exclude<CheckEvent["type"], "answer">) {
      sh.check = nextCheck(sh.check, { type });
      await sh.settle();
    },
  };
  return sh;
}

describe("re-checking a session the phone opened offline", () => {
  it("asks again on foreground and on the timer, and shows Session ended on 401", async () => {
    let online = false;
    const sh = shell(() =>
      online
        ? Response.json({ error: "session_ended" }, { status: 401 })
        : new TypeError("offline"),
    );
    await sh.settle();
    assert.equal(sh.asked, 1);
    assert.equal(sh.check, "failing");

    await sh.on("tick");
    assert.equal(sh.asked, 2);
    online = true;
    await sh.on("foreground");
    assert.equal(sh.asked, 3);
    assert.equal(sh.lost, "session_ended");
  });

  it("stops asking once the server answers", async () => {
    let online = false;
    const sh = shell(() =>
      online ? Response.json(view) : new TypeError("offline"),
    );
    await sh.settle();
    online = true;
    await sh.on("tick");
    assert.equal(sh.asked, 2);
    await sh.on("tick");
    await sh.on("foreground");
    assert.equal(sh.asked, 2);
    assert.equal(sh.check, "done");
  });

  it("never asks on foreground or the timer when the first check was answered", async () => {
    const sh = shell(() => Response.json(view));
    await sh.settle();
    await sh.on("foreground");
    await sh.on("tick");
    assert.equal(sh.asked, 1);
  });

  it("does not stack a second ask on one still waiting", () => {
    assert.equal(nextCheck("due", { type: "foreground" }), "due");
    assert.equal(nextCheck("due", { type: "tick" }), "due");
  });

  it("tries again every minute while failing", () => {
    assert.equal(RECHECK_MS, 60_000);
  });
});
