import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { writeSignal } from "../src/api-call.ts";
import {
  EMPTY_TRAIL,
  pageRead,
  type TrailState,
  trailReducer,
} from "../src/audit-model.ts";
import {
  audit,
  CLEARED,
  comments,
  entry,
  GONE,
  held,
  hum,
  LOADED,
  open,
  type Reply,
  W1,
  W2,
} from "./activity-unavailable-rig.ts";
import { unmountAll } from "./drive-component.ts";

// A record that is no longer available takes its Activity with it (#1701): the
// entries, the count and the comments go, and stay gone until Hum gives them
// again. A read that only failed keeps them. Invented data.

describe("a record's Activity once Hum says the record isn't available", () => {
  const cases: [string, (a: ReturnType<typeof open>) => Promise<void>][] = [
    [
      "a comment or any other save",
      async (a) => {
        writeSignal.announce();
        await a.turn();
      },
    ],
    [
      "a connection that comes back",
      async (a) => {
        await a.turn({ online: false });
        await a.turn({ online: true });
      },
    ],
    [
      "another Kind",
      async (a) => {
        a.now().setKind("Status");
        await a.turn();
      },
    ],
    [
      "Try again",
      async (a) => {
        a.now().retry();
        await a.turn();
      },
    ],
  ];
  for (const [name, ask] of cases)
    it(`clears the entries, the count and the comments after ${name}`, async () => {
      const a = open();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
      hum.audit = GONE;
      hum.comments = GONE;
      await ask(a);
      assert.deepEqual(a.sees(), CLEARED);
    });

  it("says so on the first load, and never as a failed connection", async () => {
    hum.audit = GONE;
    hum.comments = GONE;
    const a = open();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
  });

  it("clears everything when an older page finds it out", async () => {
    hum.audit = [200, audit(["e1", "e2"], "older")];
    const a = open();
    await a.turn();
    hum.audit = GONE;
    a.now().loadMore();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
  });

  it("clears loaded comments with Comments chosen, whichever read says it", async () => {
    for (const says of ["comments", "entries"]) {
      hum.audit = [200, audit(["e1", "e2"])];
      hum.comments = [200, comments("Bearing is noisy")];
      const a = open();
      await a.turn();
      a.now().setKind("Comments");
      await a.turn();
      assert.deepEqual(a.sees().comments, ["Bearing is noisy"]);
      if (says === "comments") hum.comments = GONE;
      else hum.audit = GONE;
      writeSignal.announce();
      await a.turn();
      assert.deepEqual(a.sees(), CLEARED, says);
      unmountAll();
    }
  });

  it("keeps an asset's or a request's history when only its comments are gone", async () => {
    for (const table of ["asset", "request"]) {
      hum.audit = [200, audit(["e1", "e2"])];
      hum.comments = [200, comments("Bearing is noisy")];
      const a = open({ table });
      await a.turn();
      hum.comments = GONE;
      writeSignal.announce();
      await a.turn();
      assert.deepEqual(
        a.sees(),
        { entries: ["e1", "e2"], comments: [], total: 2, gone: false },
        table,
      );
      unmountAll();
    }
  });

  it("keeps every record type's Activity on the same rule", async () => {
    for (const table of ["asset", "location", "pm", "part", "person"]) {
      hum.audit = [200, audit(["e1", "e2"])];
      const a = open({ table });
      await a.turn();
      assert.deepEqual(a.sees().entries, ["e1", "e2"], table);
      hum.audit = GONE;
      a.now().readAgain();
      await a.turn();
      assert.deepEqual(a.sees().entries, [], table);
      assert.equal(a.sees().total, null, table);
      unmountAll();
    }
  });

  it("keeps what loaded when a read only fails", async () => {
    for (const reply of [
      "no answer",
      [500, { error: "server_error" }],
      [503, "down"],
      [200, { nonsense: true }],
      [404, "<html>"],
    ] as Reply[]) {
      hum.audit = [200, audit(["e1", "e2"])];
      hum.comments = [200, comments("Bearing is noisy")];
      const a = open();
      await a.turn();
      hum.audit = reply;
      hum.comments = reply;
      writeSignal.announce();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED, JSON.stringify(reply));
      unmountAll();
    }
  });

  it("keeps loaded rows when an older page only fails", async () => {
    hum.audit = [200, audit(["e1", "e2"], "older")];
    const a = open();
    await a.turn();
    hum.audit = [500, { error: "server_error" }];
    a.now().loadMore();
    await a.turn();
    assert.deepEqual(a.sees().entries, ["e1", "e2"]);
    assert.equal(a.now().state.more, "failed");
  });

  it("keeps an unsent comment for the record", async () => {
    const a = open();
    await a.turn();
    const draft = { id: "d1", body: "Not sent yet" };
    a.now().thread?.drafts.set("new", draft as never);
    hum.audit = GONE;
    hum.comments = GONE;
    writeSignal.announce();
    await a.turn();
    assert.equal(a.now().thread?.drafts.get("new")?.body, "Not sent yet");
  });

  it("loads again when the record is back, on Try again or on opening it again", async () => {
    for (const reopen of [false, true]) {
      hum.audit = GONE;
      hum.comments = GONE;
      const a = open();
      await a.turn();
      assert.equal(a.sees().gone, true);
      hum.audit = [200, audit(["e1", "e2"])];
      hum.comments = [200, comments("Bearing is noisy")];
      if (reopen) {
        await a.turn({ id: W2 });
        await a.turn({ id: W1 });
      } else a.now().retry();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
      unmountAll();
    }
  });
});

describe("answers that arrive late", () => {
  const later = async () => {
    const a = open();
    await a.turn();
    const waiting = held("audit");
    a.now().readAgain();
    await a.turn();
    a.now().readAgain();
    await a.turn();
    assert.equal(waiting.length, 2);
    const [older, newer] = waiting;
    assert.ok(older && newer);
    return { a, older, newer };
  };

  it("doesn't bring cleared entries back with an older success", async () => {
    const { a, older, newer } = await later();
    newer(GONE);
    await a.turn();
    assert.deepEqual(a.sees().entries, []);
    older([200, audit(["e1", "e2"])]);
    await a.turn();
    assert.deepEqual(a.sees().entries, []);
    assert.equal(a.sees().gone, true);
  });

  it("doesn't clear a newer success with an older refusal", async () => {
    const { a, older, newer } = await later();
    newer([200, audit(["e1", "e2", "e3"])]);
    await a.turn();
    older(GONE);
    await a.turn();
    assert.deepEqual(a.sees().entries, ["e1", "e2", "e3"]);
    assert.equal(a.sees().gone, false);
  });

  it("doesn't clear another record", async () => {
    const { a, older, newer } = await later();
    hum.audit = [200, audit(["other"])];
    await a.turn({ id: W2 });
    older(GONE);
    newer(GONE);
    await a.turn();
    assert.deepEqual(a.sees().entries, ["other"]);
  });
});

describe("the site's audit trail, which shares the reducer", () => {
  it("keeps its saved copy and its rows whatever fails", () => {
    const loaded: TrailState = {
      ...EMPTY_TRAIL,
      key: "site",
      status: "loaded",
      entries: [entry("e1")],
      total: 1,
      savedAt: "2026-12-01T10:00:00.000Z",
    };
    assert.equal(
      trailReducer(loaded, { type: "failed", key: "site", append: false }),
      loaded,
    );
  });
});

describe("a page that says itself that its record is gone", () => {
  const gone = { gone: 3, loaded: false, typing: false };
  it("reads the record once for each time its Activity finds it gone", () => {
    assert.deepEqual(pageRead(null, gone), { asked: 3, read: true });
    assert.deepEqual(pageRead(3, gone), { asked: 3, read: false });
    assert.deepEqual(pageRead(3, { ...gone, gone: 4 }), {
      asked: 4,
      read: true,
    });
  });
  it("waits while someone is typing on it", () => {
    assert.deepEqual(pageRead(null, { ...gone, typing: true }), {
      asked: null,
      read: false,
    });
  });
  it("reads it again once its Activity is back, and otherwise never", () => {
    const back = { gone: null, loaded: true, typing: false };
    assert.deepEqual(pageRead(3, back), { asked: null, read: true });
    assert.deepEqual(pageRead(null, back), { asked: null, read: false });
    assert.deepEqual(pageRead(3, { ...back, loaded: false }), {
      asked: 3,
      read: false,
    });
  });
});
