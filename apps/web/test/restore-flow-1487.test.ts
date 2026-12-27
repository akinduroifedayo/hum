import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Result } from "../src/api-call.ts";
import {
  createRestoreApi,
  type RestoreApi,
  type RestoreError,
  type RestoreExport,
  type RestoreProgress,
  type RestoreUpload,
} from "../src/restore-api.ts";
import { createRestoreFlow } from "../src/restore-flow.ts";

// First run › Restore from an export (#1487). DESIGN.md › Full export and
// restore (#1458), over a server that keeps its parts as the real one does.

type Answer<T> = Result<T, RestoreError>;
const PART = 4;
const refused = (error: RestoreError["error"], more = {}): Answer<never> => ({
  ok: false,
  error: { error, ...more },
});
const lost: Answer<never> = { ok: false, error: { error: "no_connection" } };
const broken: Answer<never> = {
  ok: false,
  error: { error: "server_error", status: 500 },
};

const found: RestoreExport = {
  organisation: "Alder Foods",
  sites: ["Alder Mill"],
  made_at: "2026-12-24T09:40:00Z",
  made_by: "Ines Vale",
  records: 512138,
  files: 8214,
  bytes: 10,
  version: "1.6",
  current_version: "1.6",
  older: false,
  admins: [
    { id: "a1", name: "Ines Vale", email: "ines@alder.example" },
    { id: "a2", name: "Omar Reed", email: "omar@alder.example" },
  ],
};

const bytes = (text: string) => new File([text], "alder-export.zip");
const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
};

/** One browser's upload, its cookie included, and what was asked of it. */
function server() {
  const calls: string[] = [];
  let live: { size: number; data: string; claimed: boolean } | null = null;
  let progress: RestoreProgress = { state: "idle" };
  const once: Record<string, ((real: () => unknown) => unknown)[]> = {};
  const shown = (): Answer<RestoreUpload> =>
    live
      ? {
          ok: true,
          value: {
            state: live.claimed
              ? "claimed"
              : live.data.length === live.size
                ? "finalized"
                : "accepting",
            size: live.size,
            partBytes: PART,
            received: live.data.length,
            expiresAt: "2026-12-25T09:40:00Z",
          },
        }
      : refused("unknown");
  async function answer<T>(name: string, real: () => Answer<T>) {
    calls.push(name);
    const special = once[name.split(" ")[0] ?? ""]?.shift();
    return (await (special ? special(real) : real())) as Answer<T>;
  }
  const api: RestoreApi = {
    prepare: () => answer("prepare", () => ({ ok: true, value: null })),
    start: (size) =>
      answer(`start ${size}`, () => {
        if (live && live.size !== size) return refused("conflict");
        live ??= { size, data: "", claimed: false };
        return shown();
      }),
    part: async (offset, part) => {
      const text = new TextDecoder().decode(part);
      return answer(`part ${offset}`, () => {
        if (!live) return refused("unknown");
        if (offset > live.data.length)
          return refused("offset", { received: live.data.length });
        if (offset < live.data.length)
          return live.data.slice(offset, offset + PART) === text
            ? shown()
            : refused("conflict");
        live.data += text;
        return shown();
      });
    },
    upload: () => answer("upload", shown),
    stop: () =>
      answer("stop", () => {
        live = null;
        return { ok: true, value: null };
      }),
    check: () => answer("check", () => ({ ok: true, value: found })),
    confirm: () =>
      answer("confirm", () => {
        progress = { state: "restoring", completed: 0, total: 100 };
        return { ok: true, value: null };
      }),
    progress: () => answer("progress", () => ({ ok: true, value: progress })),
    finish: () => answer("finish", () => ({ ok: true, value: null })),
  };
  return {
    api,
    calls,
    /** The next answer to this call: `real` still runs it when asked. */
    next: (name: string, give: (real: () => unknown) => unknown) => {
      once[name] = [...(once[name] ?? []), give];
    },
    holds: (data: string, size = data.length) => {
      live = { size, data, claimed: false };
    },
    says: (value: RestoreProgress) => {
      progress = value;
    },
    stored: () => live?.data ?? null,
  };
}

function start(on = server()) {
  let waiting: (() => void)[] = [];
  const over: boolean[] = [];
  const flow = createRestoreFlow({
    api: on.api,
    onOver: (mine) => over.push(mine),
    timers: {
      set: (run) => {
        waiting.push(run);
        return run;
      },
      clear: (run) => {
        waiting = waiting.filter((w) => w !== run);
      },
    },
  });
  return {
    ...on,
    flow,
    over,
    step: () => flow.snapshot().step,
    tick: async () => {
      const due = waiting;
      waiting = [];
      for (const run of due) run();
      await settle();
    },
  };
}

async function atConfirm(hum = start()) {
  hum.flow.choose(bytes("abcdefghij"));
  await settle();
  hum.flow.next();
  hum.flow.pickPerson("a1");
  hum.flow.typePassword("twelve letters");
  hum.flow.next();
  assert.equal(hum.step().at, "confirm");
  return hum;
}

describe("sending the file", () => {
  it("prepares, sends each part in order, then checks, and goes no further", async () => {
    const hum = start();
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(hum.calls, [
      "prepare",
      "start 10",
      "part 0",
      "part 4",
      "part 8",
      "check",
    ]);
    assert.equal(hum.stored(), "abcdefghij");
    assert.equal(hum.step().at, "checked");
    assert.equal(hum.flow.snapshot().fileName, "alder-export.zip");
  });

  it("asks where to go on after a part's answer is lost, and sends it once", async () => {
    const hum = start();
    hum.next("part", (real) => {
      real();
      return lost;
    });
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(hum.step(), {
      at: "uploading",
      received: 0,
      size: 10,
      trouble: "waiting",
    });
    hum.next("upload", () => lost);
    await hum.tick();
    assert.equal(hum.step().at, "uploading");
    await hum.tick();
    assert.equal(hum.stored(), "abcdefghij");
    assert.equal(hum.calls.filter((c) => c === "part 0").length, 1);
    assert.equal(hum.step().at, "checked");
  });

  it("goes on at once when the browser is back online", async () => {
    const hum = start();
    hum.next("part", () => lost);
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    hum.flow.wake();
    await settle();
    assert.equal(hum.step().at, "checked");
  });

  it("goes back to the offset the server names", async () => {
    const hum = start();
    hum.next("part", (real) => real());
    hum.next("part", (real) => real());
    hum.next("part", () => {
      hum.holds("abcd", 10);
      return refused("offset", { received: 4 });
    });
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(hum.calls.slice(2), [
      "part 0",
      "part 4",
      "part 8",
      "part 4",
      "part 8",
      "check",
    ]);
  });

  it("goes on with the same file after the page was opened again", async () => {
    const hum = start();
    hum.holds("abcdefgh", 10);
    assert.equal(await hum.flow.resume("new"), true);
    assert.equal(hum.step().at, "choose");
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(
      hum.calls.filter((c) => c.startsWith("part")),
      ["part 4", "part 8"],
    );
    assert.equal(hum.step().at, "checked");
  });

  it("starts again when another file of the same size is chosen", async () => {
    const hum = start();
    hum.holds("ABCDEFGH", 10);
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.equal(hum.stored(), "abcdefghij");
    assert.ok(hum.calls.includes("stop"));
  });

  it("starts again when a file of another size is chosen", async () => {
    const hum = start();
    hum.holds("ABCD", 30);
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.equal(hum.stored(), "abcdefghij");
  });

  it("says how much room the server lacks before it sends anything", async () => {
    const hum = start();
    hum.next("start", () =>
      refused("no_room", { needed_bytes: 9, free_bytes: 6 }),
    );
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(hum.step(), {
      at: "choose",
      problem: { kind: "no_room", needed: 9, free: 6 },
    });
  });

  it("stops at once, and nothing that was on its way brings it back", async () => {
    const hum = start();
    let answer = () => {};
    hum.next(
      "part",
      (real) =>
        new Promise((done) => {
          answer = () => done(real());
        }),
    );
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    hum.flow.discard();
    assert.deepEqual(hum.step(), { at: "choose", problem: null });
    answer();
    await settle();
    assert.equal(hum.step().at, "choose");
    assert.ok(!hum.calls.includes("check"));
  });

  it("deletes a stopped file first when that could not be said before", async () => {
    const hum = start();
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    hum.next("stop", () => lost);
    hum.flow.discard();
    await settle();
    hum.flow.choose(bytes("ABCDEFGHIJ"));
    await settle();
    assert.equal(hum.stored(), "ABCDEFGHIJ");
  });

  it("waits for a stop that is still on its way before the next file", async () => {
    const hum = start();
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    let arrive = () => {};
    hum.next(
      "stop",
      (real) =>
        new Promise((done) => {
          arrive = () => done(real());
        }),
    );
    hum.flow.discard();
    hum.flow.choose(bytes("ABCDEFGHIJ"));
    await settle();
    assert.equal(hum.calls.filter((c) => c === "start 10").length, 1);
    arrive();
    await settle();
    assert.equal(hum.calls.filter((c) => c === "stop").length, 1);
    assert.equal(hum.stored(), "ABCDEFGHIJ");
    assert.equal(hum.step().at, "checked");
  });

  it("sends a part again by itself when the server was busy", async () => {
    const hum = start();
    hum.next("part", (real) => real());
    hum.next("part", () => refused("unavailable"));
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(hum.step(), {
      at: "uploading",
      received: 4,
      size: 10,
      trouble: "waiting",
    });
    await hum.tick();
    assert.equal(hum.stored(), "abcdefghij");
    assert.equal(hum.step().at, "checked");
  });

  for (const [name, answer] of [
    ["lost", lost],
    ["busy", refused("unavailable")],
  ] as const)
    it(`never joins another file when the part that compares them is ${name}`, async () => {
      const hum = start();
      hum.holds("ABCDEFGH", 10);
      hum.next("part", () => answer);
      hum.flow.choose(bytes("abcdefghij"));
      await settle();
      await hum.tick();
      assert.equal(hum.stored(), "abcdefghij");
    });

  it("waits for a person when the server keeps failing, then goes on", async () => {
    const hum = start();
    hum.next("part", () => refused("failed"));
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(hum.step(), {
      at: "uploading",
      received: 0,
      size: 10,
      trouble: "server",
    });
    hum.flow.retry();
    await settle();
    assert.equal(hum.step().at, "checked");
  });

  it("says when this browser can no longer read the file", async () => {
    const hum = start();
    const file = bytes("abcdefghij");
    file.slice = () => {
      throw new DOMException("gone", "NotReadableError");
    };
    hum.flow.choose(file);
    await settle();
    assert.deepEqual(hum.step(), {
      at: "choose",
      problem: { kind: "unreadable" },
    });
  });

  it("refuses an empty file without asking the server", async () => {
    const hum = start();
    hum.flow.choose(bytes(""));
    await settle();
    assert.deepEqual(hum.calls, []);
    assert.deepEqual(hum.step(), {
      at: "refused",
      refusal: { error: "invalid" },
    });
  });
});

describe("checking it", () => {
  for (const error of ["damaged", "newer", "invalid", "limit"] as const)
    it(`refuses the whole export when it is ${error}`, async () => {
      const hum = start();
      hum.next("check", () => refused(error));
      hum.flow.choose(bytes("abcdefghij"));
      await settle();
      assert.deepEqual(hum.step(), { at: "refused", refusal: { error } });
      hum.flow.discard();
      await settle();
      assert.equal(hum.stored(), null);
      assert.equal(hum.step().at, "choose");
    });

  it("asks again when the connection drops during the check", async () => {
    const hum = start();
    hum.next("check", () => lost);
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.deepEqual(hum.step(), { at: "checking", trouble: "waiting" });
    await hum.tick();
    assert.equal(hum.step().at, "checked");
  });

  it("says it is checking again once the server can be reached, however long that takes", async () => {
    const hum = start();
    hum.next("check", () => ({
      ok: false,
      error: { error: "server_error", status: 504 },
    }));
    hum.next("check", () => new Promise(() => {}));
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    hum.next("upload", () => lost);
    await hum.tick();
    assert.deepEqual(hum.step(), { at: "checking", trouble: "waiting" });
    await hum.tick();
    assert.equal(hum.calls.filter((c) => c === "check").length, 2);
    assert.deepEqual(hum.step(), { at: "checking", trouble: null });
  });

  it("checks a whole file again after the page was opened again", async () => {
    const hum = start();
    hum.holds("abcdefghij");
    assert.equal(await hum.flow.resume("new"), true);
    await settle();
    assert.equal(hum.step().at, "checked");
    assert.equal(hum.flow.snapshot().fileName, null);
  });
});

describe("choosing the Admin", () => {
  it("chooses for the person only when there is one", async () => {
    const hum = start();
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.equal(hum.flow.snapshot().personId, "");
    const alone = start();
    alone.next("check", () => ({
      ok: true,
      value: { ...found, admins: found.admins.slice(0, 1) },
    }));
    alone.flow.choose(bytes("abcdefghij"));
    await settle();
    assert.equal(alone.flow.snapshot().personId, "a1");
  });

  it("names the first field that is wrong, and keeps both going Back", async () => {
    const hum = start();
    hum.flow.choose(bytes("abcdefghij"));
    await settle();
    hum.flow.next();
    hum.flow.next();
    assert.deepEqual(hum.step(), {
      at: "admin",
      problem: { field: "person", problem: "blank" },
    });
    hum.flow.pickPerson("a2");
    hum.flow.typePassword("short");
    hum.flow.next();
    assert.deepEqual(hum.step(), {
      at: "admin",
      problem: { field: "password", problem: "password_too_short" },
    });
    hum.flow.typePassword("twelve letters");
    hum.flow.next();
    hum.flow.back();
    hum.flow.back();
    assert.equal(hum.step().at, "checked");
    const { personId, password } = hum.flow.snapshot();
    assert.deepEqual([personId, password], ["a2", "twelve letters"]);
    assert.ok(!hum.calls.includes("confirm"));
  });

  it("says what the server found wrong with the password", async () => {
    const hum = await atConfirm();
    hum.next("confirm", () =>
      refused("invalid_password", { problem: "password_too_long" }),
    );
    hum.flow.next();
    await settle();
    assert.deepEqual(hum.step(), {
      at: "admin",
      problem: { field: "password", problem: "password_too_long" },
    });
  });

  it("reads only a problem a password can have", async () => {
    const read = async (problem: unknown) => {
      const api = createRestoreApi(async () =>
        Response.json({ error: "invalid_password", problem }, { status: 400 }),
      );
      const answer = await api.confirm({ person_id: "a1", password: "" });
      return answer.ok ? null : answer.error;
    };
    assert.deepEqual(await read("password_too_short"), {
      error: "invalid_password",
      problem: "password_too_short",
    });
    for (const other of ["bad_email", 7, undefined])
      assert.deepEqual(await read(other), { error: "invalid_password" });
  });

  it("goes back to the field the server refuses", async () => {
    const hum = await atConfirm();
    hum.next("confirm", () => refused("invalid_password"));
    hum.flow.next();
    await settle();
    assert.deepEqual(hum.step(), {
      at: "admin",
      problem: { field: "password", problem: "password_leaked" },
    });
    hum.flow.typePassword("another password");
    hum.flow.next();
    hum.next("confirm", () => refused("admin_not_eligible"));
    hum.flow.next();
    await settle();
    assert.deepEqual(hum.step(), {
      at: "admin",
      problem: { field: "person", problem: "not_eligible" },
    });
    assert.equal(hum.flow.snapshot().personId, "");
  });
});

describe("confirming", () => {
  it("restores once however often it is pressed", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    hum.flow.next();
    await settle();
    assert.equal(hum.calls.filter((c) => c === "confirm").length, 1);
    assert.equal(hum.step().at, "restoring");
  });

  it("finds out whether a lost confirmation arrived, and never sends it by itself", async () => {
    const hum = await atConfirm();
    hum.next("confirm", (real) => {
      real();
      return lost;
    });
    hum.next("progress", () => lost);
    hum.flow.next();
    await settle();
    assert.deepEqual(hum.step(), {
      at: "confirm",
      busy: true,
      trouble: "waiting",
    });
    await hum.tick();
    assert.equal(hum.step().at, "restoring");
    assert.equal(hum.calls.filter((c) => c === "confirm").length, 1);
  });

  it("lets the person press again when it never arrived", async () => {
    const hum = await atConfirm();
    hum.next("confirm", () => lost);
    hum.flow.next();
    await settle();
    assert.deepEqual(hum.step(), { at: "confirm", busy: false, trouble: null });
    hum.flow.next();
    await settle();
    assert.equal(hum.step().at, "restoring");
  });

  it("says when somebody else set the server up", async () => {
    const hum = await atConfirm();
    hum.next("confirm", () => refused("already_set_up"));
    hum.flow.next();
    await settle();
    assert.deepEqual(hum.step(), {
      at: "refused",
      refusal: { error: "already_set_up" },
    });
  });

  it("keeps everything typed when this server has no restore job", async () => {
    const hum = await atConfirm();
    hum.next("confirm", () => refused("unavailable"));
    hum.flow.next();
    await settle();
    assert.deepEqual(hum.step(), {
      at: "confirm",
      busy: false,
      trouble: "server",
    });
    assert.equal(hum.flow.snapshot().password, "twelve letters");
  });
});

describe("restoring", () => {
  it("keeps the last state while the connection is lost, and follows on", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says({ state: "restoring", completed: 40, total: 100 });
    await hum.tick();
    hum.next("progress", () => lost);
    await hum.tick();
    assert.deepEqual(hum.step(), {
      at: "restoring",
      progress: { state: "restoring", completed: 40, total: 100 },
      trouble: "waiting",
    });
    hum.says({ state: "restoring", completed: 60, total: 100 });
    hum.flow.wake();
    await settle();
    const step = hum.step();
    assert.equal(step.at === "restoring" && step.progress?.completed, 60);
  });

  it("signs in the browser that started it, once, only when it is complete", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    await hum.tick();
    assert.ok(!hum.calls.includes("finish"));
    hum.says({ state: "complete" });
    hum.next("finish", () => lost);
    await hum.tick();
    assert.deepEqual(hum.over, []);
    await hum.tick();
    assert.deepEqual(hum.over, [true]);
    assert.equal(hum.flow.snapshot().password, "");
    await hum.tick();
    assert.deepEqual(hum.over, [true]);
  });

  it("opens Full export only for a restore that completed", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says({ state: "idle" });
    await hum.tick();
    assert.deepEqual(hum.over, [false]);
    assert.ok(!hum.calls.includes("finish"));
  });

  it("leaves another browser to sign in as normal, without asking for ever", async () => {
    const hum = start();
    hum.says({ state: "restoring", completed: 1, total: 9 });
    assert.equal(await hum.flow.resume("new"), true);
    hum.says({ state: "complete" });
    hum.next("finish", () => refused("unknown"));
    await hum.tick();
    assert.deepEqual(hum.over, [false]);
    assert.equal(await hum.flow.resume("ready"), false);
  });

  it("goes back to step 3 when the server still has the file", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says({ state: "stopped", reason: "interrupted", can_retry: true });
    await hum.tick();
    assert.equal(hum.step().at, "stopped");
    hum.flow.retry();
    await settle();
    assert.deepEqual(hum.step(), { at: "confirm", busy: false, trouble: null });
  });

  it("goes back to step 1 when it doesn't", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says({ state: "stopped", reason: "no_room", can_retry: false });
    await hum.tick();
    hum.flow.retry();
    await settle();
    assert.deepEqual(hum.step(), { at: "choose", problem: null });
  });

  it("checks the kept file again when the page was opened after it stopped", async () => {
    const hum = start();
    hum.holds("abcdefghij");
    hum.says({ state: "stopped", reason: "failed", can_retry: true });
    assert.equal(await hum.flow.resume("new"), true);
    hum.flow.retry();
    await settle();
    assert.equal(hum.step().at, "checked");
  });
});

describe("a restore whose runner was away", () => {
  const away: RestoreProgress = {
    state: "stopped",
    reason: "interrupted",
    can_retry: true,
  };
  const rechecking: RestoreProgress = {
    state: "restoring",
    completed: 0,
    total: 0,
    details: { organisation: "", groups: [] },
  };

  it("follows it when Try again finds it going on, and orders no other", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says(away);
    await hum.tick();
    hum.says(rechecking);
    hum.flow.retry();
    await settle();
    assert.deepEqual(hum.step(), {
      at: "restoring",
      progress: rechecking,
      trouble: null,
    });
    assert.equal(hum.calls.filter((c) => c === "confirm").length, 1);
  });

  it("does so after the page was opened again, without another check", async () => {
    const hum = start();
    hum.holds("abcdefghij");
    hum.says(away);
    assert.equal(await hum.flow.resume("new"), true);
    assert.equal(hum.step().at, "stopped");
    hum.says(rechecking);
    hum.flow.retry();
    await settle();
    assert.equal(hum.step().at, "restoring");
    assert.ok(!hum.calls.includes("check"));
    hum.says({ state: "complete" });
    await hum.tick();
    assert.deepEqual(hum.over, [true]);
  });

  it("signs in when Try again finds it complete", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says(away);
    await hum.tick();
    hum.says({ state: "complete" });
    hum.flow.retry();
    await settle();
    assert.deepEqual(hum.over, [true]);
  });

  it("goes back to step 3 when it can't ask", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says(away);
    await hum.tick();
    hum.next("progress", () => lost);
    hum.flow.retry();
    await settle();
    assert.equal(hum.step().at, "confirm");
  });

  it("keeps following however long the recheck takes", async () => {
    const hum = await atConfirm();
    hum.flow.next();
    await settle();
    hum.says(rechecking);
    for (let i = 0; i < 300; i++) await hum.tick();
    assert.deepEqual(hum.step(), {
      at: "restoring",
      progress: rechecking,
      trouble: null,
    });
  });
});

describe("opening Hum", () => {
  it("leaves the choice to a browser that sent nothing", async () => {
    const hum = start();
    assert.equal(await hum.flow.resume("new"), false);
  });

  it("leaves the choice to a server with no restore yet", async () => {
    const hum = start();
    const missing = () => ({
      ok: false,
      error: { error: "server_error", status: 404 },
    });
    hum.next("progress", missing);
    hum.next("upload", missing);
    assert.equal(await hum.flow.resume("new"), false);
  });

  it("says it can't tell without a connection", async () => {
    const hum = start();
    hum.next("progress", () => lost);
    assert.equal(await hum.flow.resume("new"), "no_connection");
  });

  for (const [name, answer] of [
    ["with its own word", refused("failed")],
    ["with no word", broken],
  ] as const)
    it(`says it can't tell when the server fails ${name}, and offers no fresh start`, async () => {
      const hum = start();
      hum.says({ state: "restoring", completed: 3, total: 9 });
      hum.next("progress", () => answer);
      hum.next("upload", () => answer);
      assert.equal(await hum.flow.resume("new"), "server_error");
      assert.equal(await hum.flow.resume("new"), true);
      assert.equal(hum.step().at, "restoring");
    });

  it("says so as well when it can't ask for the file it sent", async () => {
    const hum = start();
    hum.holds("abcdefghij");
    hum.next("upload", () => refused("failed"));
    assert.equal(await hum.flow.resume("new"), "server_error");
    assert.equal(await hum.flow.resume("new"), true);
    await settle();
    assert.equal(hum.step().at, "checked");
  });

  /** The steps shown from here on. */
  function shown(hum: ReturnType<typeof start>) {
    const steps: string[] = [];
    hum.flow.subscribe(() => steps.push(hum.step().at));
    return steps;
  }

  it("signs in after a restore that ended while the page was closed, showing no restore", async () => {
    const hum = start();
    const steps = shown(hum);
    hum.says({ state: "complete" });
    assert.equal(await hum.flow.resume("ready"), "over");
    assert.deepEqual(hum.over, [true]);
    assert.deepEqual(steps, []);
  });

  it("leaves any other browser to sign in, showing no restore", async () => {
    const hum = start();
    const steps = shown(hum);
    hum.says({ state: "complete" });
    hum.next("finish", () => refused("already_set_up"));
    assert.equal(await hum.flow.resume("ready"), false);
    assert.deepEqual(hum.over, []);
    assert.deepEqual(steps, []);
  });

  it("opens Hum afresh when the restore ended after Hum said it was new", async () => {
    const hum = start();
    hum.says({ state: "complete" });
    hum.next("finish", () => refused("unknown"));
    assert.equal(await hum.flow.resume("new"), "over");
    assert.deepEqual(hum.over, [false]);
  });

  it("asks again when the answer to that sign-in is lost", async () => {
    const hum = start();
    hum.says({ state: "complete" });
    hum.next("finish", () => lost);
    const opening = hum.flow.resume("ready");
    await settle();
    await hum.tick();
    assert.equal(await opening, "over");
    assert.deepEqual(hum.over, [true]);
  });

  it("doesn't hold up sign-in when the server never answers it", async () => {
    const hum = start();
    hum.says({ state: "complete" });
    for (let i = 0; i < 9; i++) hum.next("finish", () => lost);
    const opening = hum.flow.resume("ready");
    for (let i = 0; i < 9; i++) await hum.tick();
    assert.equal(
      await Promise.race([opening, settle().then(() => "still waiting")]),
      "no_connection",
    );
  });
});
