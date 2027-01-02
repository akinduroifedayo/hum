import assert from "node:assert/strict";
import { test } from "node:test";
import { writtenText } from "../src/approvals/copy.ts";
import {
  at,
  brief,
  decided,
  evidence,
  item,
  later,
  lines,
  listed,
  off,
  phone,
  screen,
  settle,
  unlaboured,
  work,
} from "./approvals-scene.ts";
import {
  button,
  inside,
  isTarget,
  pressable,
  screen as read,
  tap,
  words,
} from "./inbox-screen.ts";

// Similar past work and the AI brief beside an approval on the phone (#1524).

const evidenceCopy = (value: unknown) =>
  JSON.stringify(value, (key, field) =>
    key === "fetched_at" ? undefined : field,
  );

test("the labour check ignores fetch times and still sees amounts in costs and brief text", () => {
  const fetched_at = "2027-01-02T02:41:43.412Z";
  assert.doesNotMatch(
    evidenceCopy({ fetched_at, brief: { fetched_at } }),
    /412/,
  );
  assert.match(evidenceCopy({ fetched_at, past: { cost: "412.00" } }), /412/);
  assert.match(
    evidenceCopy({ fetched_at, brief: { lines: [{ text: "Total: $412" }] } }),
    /412/,
  );
});

test("the facts, then similar work, can be read and decided before anything slower answers", async () => {
  const { store, server, calls, asked } = phone();
  const similar = later();
  const written = later();
  server.evidence = () => similar.promise;
  server.brief = (id) => (id === "a" ? written.promise : off);
  await store.queue();
  store.open("a");
  await settle();
  const show = screen(store);
  words(show(), "The seal drips.");
  button(show(), "Approve");
  assert.equal(listed(store.state()), "loading");
  similar.resolve(evidence("a", { similar: [work(1)] }));
  await settle();
  assert.deepEqual(listed(store.state()), ["WO-1"]);
  assert.equal(lines(store.state()), "awaited");
  server.post = async () =>
    Response.json({
      decided: { ...decided, decision: "approved", reason: null },
    });
  tap(button(show(), "Approve"));
  await settle();
  assert.equal(calls.filter((c) => c.body).length, 1);
  assert.equal(store.state().id, "b");
  assert.deepEqual(asked.slice(0, 3), [
    "GET similar-fixes a",
    "GET brief a",
    "POST brief a",
  ]);
  written.resolve(brief("a"));
  await settle();
  assert.equal(lines(store.state()), null);
});

test("answers for the approval before never reach the one that is open", async () => {
  const { store, server } = phone();
  const first = later();
  const written = later();
  server.evidence = (id) =>
    id === "a" ? first.promise : evidence(id, { similar: [work(2)] });
  server.brief = (id, facts) =>
    id === "b" ? written.promise : brief(id, facts);
  store.open("a");
  await settle();
  store.open("b");
  await settle();
  first.resolve(evidence("a", { similar: [work(1)] }));
  await settle();
  assert.deepEqual(listed(store.state()), ["WO-2"]);
  store.open("a");
  written.resolve(brief("b"));
  await settle();
  assert.equal(store.state().item?.approval_id, "a");
  const shown = store.state().evidence?.brief;
  assert.ok(shown && shown !== "awaited");
  assert.equal(shown.facts_version, "facts-a");
});

test("changed facts take the similar work and the brief with them in the same step", async () => {
  const { store, server } = phone();
  store.open("a");
  await settle();
  assert.equal(lines(store.state()), 3);
  const seen: [string | undefined, unknown][] = [];
  store.subscribe(() => {
    const { item, evidence } = store.state();
    const drawn = evidence?.brief;
    if (drawn && drawn !== "awaited")
      seen.push([item?.facts_version, drawn.facts_version]);
  });
  server.get = () => ({ ...item(), facts_version: "new" });
  server.evidence = () => evidence("a", { similar: [work(2)] });
  server.brief = () => brief("a", "new", evidence("a", { similar: [work(2)] }));
  await store.load();
  assert.equal(listed(store.state()), "loading");
  assert.equal(lines(store.state()), null);
  await settle();
  assert.deepEqual(listed(store.state()), ["WO-2"]);
  assert.ok(seen.length > 0);
  for (const [facts, written] of seen) assert.equal(written, facts);
});

test("a cached brief must match both the facts and the exact role-visible list", async () => {
  for (const found of [
    brief("a"),
    brief("a", "new"),
    brief("a", "facts-a", evidence("a", { similar: [work(2)] })),
  ]) {
    const { store, server, asked } = phone();
    server.peek = () => found;
    store.open("a");
    await settle();
    assert.equal(
      lines(store.state()),
      found.brief?.facts_version === "facts-a" &&
        found.brief.past.fixes[0]?.code === "WO-1"
        ? 3
        : null,
    );
    assert.deepEqual(asked, ["GET similar-fixes a", "GET brief a"]);
  }
});

test("a brief that takes over three seconds never comes in, and isn't asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { store, server, asked } = phone();
  const slow = later();
  server.brief = () => slow.promise;
  store.open("a");
  await settle();
  t.mock.timers.tick(2999);
  assert.equal(lines(store.state()), "awaited");
  t.mock.timers.tick(1);
  assert.equal(lines(store.state()), null);
  slow.resolve(brief("a"));
  await settle();
  await store.load();
  await settle();
  assert.equal(lines(store.state()), null);
  assert.deepEqual(listed(store.state()), ["WO-1"]);
  assert.equal(asked.filter((a) => a.includes("brief")).length, 2);
});

test("with AI off or its provider down the page is the same without the brief", async () => {
  const pages = [];
  for (const how of ["off", "down", "unwritten"]) {
    const { store, server, asked } = phone();
    if (how === "off") server.peek = () => off;
    server.brief = () =>
      how === "down"
        ? new Response(null, { status: 503 })
        : { ai_on: true, ready: true, brief: null };
    store.open("a");
    await settle();
    assert.equal(
      asked.some((a) => a.includes("POST brief")),
      how !== "off",
    );
    const page = screen(store)();
    button(page, "Approve");
    pages.push(read(page));
  }
  assert.ok(pages[0]?.includes("Similar past fixes 1"));
  assert.ok(!pages[0]?.some((line) => line === "Brief" || line === "AI"));
  assert.deepEqual(pages[1], pages[0]);
  assert.deepEqual(pages[2], pages[0]);
});

test("AI switched off takes the brief on screen and every one this phone kept", async () => {
  for (const by of ["evidence", "brief"]) {
    const { store, server } = phone();
    await store.queue();
    for (const id of ["a", "b"]) {
      store.open(id);
      await settle();
    }
    assert.equal(lines(store.state()), 3);
    if (by === "evidence")
      server.evidence = (id) => evidence(id, { similar: [work(2)] });
    server.peek = () => off;
    await store.load();
    await settle();
    assert.equal(lines(store.state()), null);
    store.connect(false);
    store.open("a");
    assert.deepEqual(listed(store.state()), ["WO-1"]);
    assert.equal(lines(store.state()), null);
  }
});

test("labour cost that closes to this person leaves the screen, the brief and what was kept", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2027-01-02T02:41:43.412Z"),
  });
  const { store, server } = phone();
  await store.queue();
  for (const id of ["a", "b"]) {
    store.open(id);
    await settle();
  }
  words(screen(store)(), "3 h 20 min, $412 in all");
  const written = later();
  server.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
  server.brief = () => written.promise;
  await store.load();
  await settle();
  assert.equal(lines(store.state()), "awaited");
  words(screen(store)(), "3 h 20 min, $186 in parts");
  assert.doesNotMatch(evidenceCopy(store.state().evidence), /412/);
  store.connect(false);
  store.open("a");
  assert.equal(listed(store.state()), "missing");
  assert.doesNotMatch(evidenceCopy(store.state().evidence), /412/);
});

test("a lost role, lost access and a closed session each clear it, and nothing late returns", async () => {
  for (const how of ["role", "access", "refused cursor", "session"]) {
    const { store, server, close } = phone();
    store.open("a");
    await settle();
    assert.equal(lines(store.state()), 3);
    const slow = later();
    server.evidence = () => slow.promise;
    await store.load();
    server.get = () =>
      Response.json({ error: "role_refused" }, { status: 403 });
    if (how === "role") store.setRoles(["Viewer"]);
    else if (how === "access") await store.load();
    else if (how === "refused cursor") store.refusedCursors(["site"]);
    else close();
    assert.equal(store.state().evidence, null, how);
    slow.resolve(evidence("a", { similar: [work(1)] }));
    await settle();
    assert.equal(store.state().evidence, null, how);
    if (how === "session") store.activate();
    store.connect(false);
    store.open("a");
    assert.equal(store.state().evidence, null, how);
  }
});

test("a similar work outage fails in its own panel", async () => {
  const { store, server } = phone();
  server.evidence = () => new Response(null, { status: 503 });
  store.open("a");
  await settle();
  await settle();
  const page = screen(store)();
  words(page, "Couldn’t look for similar work");
  button(page, "Approve");
});

test("a failed refresh keeps what was read", async () => {
  const { store, server } = phone();
  store.open("a");
  await settle();
  server.evidence = () => new Response(null, { status: 503 });
  await store.load();
  await settle();
  assert.deepEqual(listed(store.state()), ["WO-1"]);
  assert.equal(lines(store.state()), 3);
});

test("with no signal only what this phone fetched shows, with when", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(at) });
  const { store, server, asked } = phone();
  await store.queue();
  store.open("a");
  await settle();
  const written = later();
  server.brief = () => written.promise;
  store.open("b");
  await settle();
  t.mock.timers.tick(5 * 60_000);
  store.connect(false);
  const sent = asked.length;
  written.resolve(brief("b"));
  await settle();
  assert.deepEqual(listed(store.state()), ["WO-1"]);
  assert.equal(lines(store.state()), null);
  store.open("a");
  await settle();
  const page = read(screen(store)());
  assert.ok(page.includes("Written and fetched today, 13:30"), page.join("\n"));
  assert.ok(page.includes("Fetched today, 13:30"));
  assert.ok(!page.includes("[Approve]"));
  assert.equal(asked.length, sent);

  store.connect(true);
  server.brief = (id, facts) => brief(id, facts);
  await store.load();
  await settle();
  assert.equal(lines(store.state()), 3);
  assert.ok(read(screen(store)()).includes("Written today, 13:30"));
});

test("with no signal and nothing fetched it says so, never that none exists", async () => {
  const { store, server } = phone();
  await store.queue();
  const slow = later();
  server.evidence = () => slow.promise;
  store.open("a");
  await settle();
  store.connect(false);
  const page = screen(store)();
  words(
    page,
    "No similar work was fetched to this phone. Hum looks again when you’re back.",
  );
  assert.ok(!read(page).includes("No similar work finished yet"));
  store.connect(true);
  server.evidence = (id) => evidence(id, { asset_type: "Pump" });
  await store.load();
  await settle();
  const back = screen(store, "ios", [], [], { typeName: () => "Pump" })();
  words(back, "No similar work finished yet");
  words(
    back,
    "Nothing complete or closed on this pump, or on another of its type at this site.",
  );
});

for (const platform of ["ios", "android"] as const)
  for (const scale of [1, 2, 3.1])
    test(`${platform} at ${scale * 100}%: the brief on top with its sources, similar work last`, async () => {
      const { store } = phone();
      await store.queue();
      store.open("a");
      await settle();
      const orders: unknown[] = [];
      const show = screen(
        store,
        platform,
        [],
        [],
        {
          onOrder: (...order: unknown[]) => orders.push(order),
        },
        scale,
      );
      const page = show();
      inside(page);
      const order = read(page);
      const places = [
        "AI",
        "Brief",
        "“The seal drips.”",
        "From",
        "Estimated cost",
        "The seal drips.",
        "Before it can start",
        "Similar past fixes 1",
      ].map((line) => order.indexOf(line));
      assert.ok(!places.includes(-1), order.join("\n"));
      assert.deepEqual(
        places,
        places.toSorted((a, b) => a - b),
      );
      for (const name of ["WO-30", "WO-1"]) {
        isTarget(button(page, name), platform);
        assert.equal(button(page, name).props.role, "link");
        tap(button(page, name));
      }
      const fix = pressable(page).find((p) =>
        String(p.props.label).startsWith(
          "Seal leak 1. WO-1. This asset. 12 Aug 2026.",
        ),
      );
      assert.ok(fix);
      isTarget(fix, platform);
      tap(fix);
      const { id } = work(1);
      assert.deepEqual(orders, [
        ["job-a", "WO-30"],
        [id, "WO-1"],
        [id, "WO-1"],
      ]);
      assert.equal(store.state().id, "a");
    });

test("selected observations share one heading and only contributors link from the brief", async () => {
  const { store, server } = phone();
  const past = evidence("a", {
    similar: [
      work(1, { cost: null }),
      work(2, { worked_ms: 0 }),
      work(3, { worked_ms: 59_999, cost: null }),
    ],
  });
  const answer = brief("a", "facts-a", past);
  assert.ok(answer.brief);
  answer.brief.lines.splice(2, 0, {
    source: "description",
    text: "It stopped the line twice.",
  });
  server.evidence = () => past;
  server.peek = () => answer;
  store.open("a");
  await settle();
  const page = screen(store)();
  const text = read(page);
  const quotes = text.slice(0, text.indexOf("From"));
  assert.deepEqual(
    quotes.filter((line) => line === "Why it’s needed" || line.startsWith("“")),
    [
      "“Repair pump a”",
      "Why it’s needed",
      "“The seal drips.”",
      "“It stopped the line twice.”",
    ],
  );
  assert.deepEqual(
    pressable(page)
      .filter((p) => p.props.role === "link")
      .map((p) => p.props.label),
    ["WO-30", "WO-1", "WO-2"],
  );
  words(page, "Similar past fixes 3");
});

test("a decided approval keeps its similar work and drops the brief", async () => {
  const { store, server } = phone();
  store.open("a");
  await settle();
  server.get = () => ({
    ...item(),
    state: "rejected",
    decided,
    waits_for_me: false,
  });
  await store.load();
  await settle();
  const page = read(screen(store)());
  assert.ok(page.includes("Similar past fixes 1"));
  assert.ok(!page.includes("Brief"));
});

test("no cost is invented and zero does not disappear", async () => {
  const { store, server } = phone();
  server.evidence = (id) =>
    evidence(id, {
      similar: [work(1, { cost: null }), work(2, { cost: "0", worked_ms: 0 })],
    });
  store.open("a");
  await settle();
  const page = screen(store)();
  words(page, "3 h 20 min");
  words(page, "$0 in all");
  assert.equal(lines(store.state()), null);
});

test("offline says when the brief was written and when it was fetched, if they differ", () => {
  const { brief: written } = brief("a");
  assert.ok(written);
  const kept = {
    ...written,
    written_at: "2026-12-01T18:00:00.000Z",
    fetched_at: "2026-12-02T09:05:00.000Z",
  };
  const now = new Date("2026-12-02T12:00:00.000Z");
  assert.equal(
    writtenText(kept, "UTC", false, now),
    "Written on Tue 1 Dec, 18:00. Fetched today, 09:05",
  );
  assert.equal(
    writtenText(kept, "UTC", true, now),
    "Written on Tue 1 Dec, 18:00",
  );
});

test("a restricted brief cannot bring labour back, and attributed quotes keep their mark", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2027-01-02T02:41:43.412Z"),
  });
  const { store, server } = phone();
  const past = evidence("a", { similar: [unlaboured(1)] });
  server.evidence = () => past;
  store.open("a");
  await settle();
  assert.equal(lines(store.state()), null);
  assert.doesNotMatch(evidenceCopy(store.state().evidence), /412/);
  const answer = brief("a", "facts-a", past);
  assert.ok(answer.brief?.lines[0]);
  answer.brief.lines[0].by = { kind: "integration", agent_name: "Pump Watch" };
  server.peek = () => answer;
  store.open("a");
  await settle();
  assert.ok(store.state().evidence?.brief);
  assert.doesNotMatch(evidenceCopy(store.state().evidence), /412/);
  const page = screen(store)();
  words(page, "Pump Watch");
  words(page, "3 h 20 min, $186 in parts");
});

test("a refused background read clears evidence without losing a decision already sent", async () => {
  const { store, server } = phone();
  const pending = later();
  server.peek = () => pending.promise;
  const decision = Promise.withResolvers<Response>();
  server.post = () => decision.promise;
  store.open("a");
  await settle();
  const current = store.state().item;
  assert.ok(current);
  const sending = store.send(current, { kind: "approve" });
  pending.resolve(Response.json({ error: "role_refused" }, { status: 403 }));
  await settle();
  assert.equal(store.state().evidence, null);
  decision.resolve(
    Response.json({
      decided: { ...decided, decision: "approved", reason: null },
    }),
  );
  assert.equal(await sending, true);
  assert.equal(store.state().item?.state, "approved");
});
