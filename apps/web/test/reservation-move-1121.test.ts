import assert from "node:assert/strict";
import { it } from "node:test";
import { ReservationEditor, type ReservationSource } from "@hum/session";
import {
  id,
  reservationFixture,
} from "../../../packages/session/test/reservation-fixture.ts";
import { partsBody } from "../../../packages/session/test/reservation-http.ts";
import { createCaller, observeWrites, writeSignal } from "../src/api-call.ts";
import { createPartsApi } from "../src/parts-api.ts";
import {
  rereadBehind,
  savingSignal,
} from "../src/work-orders/saving-signal.ts";

// useLiveReservations reloads on the write signal and aborts the source it
// replaces. Its own move must still open a review and read its answer (#1121).
async function liveMove(commits: number[]) {
  await anotherWrite(); // A signed-in session has already written something.
  const live = savingSignal(writeSignal);
  const host = reservationFixture();
  const posts: string[] = [];
  const fetchImpl = observeWrites(async (url, init) => {
    const path = new URL(String(url), "https://hum.invalid").pathname;
    if (path.endsWith("/parts")) return Response.json(partsBody(host));
    if (!init?.body) return Response.json({ reservations: host.source.lines });
    const body = JSON.parse(String(init.body));
    const preview = await host.source.preview(body);
    assert.ok(preview);
    if (path.endsWith("/preview")) {
      posts.push("preview");
      return Response.json({
        ...preview,
        review_token: (posts.length < 3 ? "a" : "b").repeat(64),
      });
    }
    posts.push(`commit ${body.review_token[0]}`);
    const answer = commits.shift();
    if (answer === 0) {
      await anotherWrite(); // Someone's write lands while the answer is lost.
      return new Response("{");
    }
    if (answer === 409)
      return Response.json(
        { error: "part_reservation_review_required" },
        { status: 409 },
      );
    const [from, to] = preview.work_orders;
    assert.ok(from && to);
    const moved = to.reservations.map((r) => ({ ...r, moved_from_id: id(4) }));
    return Response.json({
      work_orders: [from, { ...to, reservations: moved }],
    });
  });
  const load = createPartsApi(fetchImpl).reservations;
  assert.ok(load);
  let abort = new AbortController();
  let loads = 0;
  let rereads = 0;
  let source: ReservationSource | undefined;
  const put = async () => {
    loads++;
    const next = await load(id(2), id(1), abort.signal, () => {});
    source = {
      ...next,
      newId: () => id(7),
      accessibleOrders: host.source.accessibleOrders,
      commit: (command, token) =>
        live.save(
          () => next.commit(command, token),
          () => {
            rereads++;
          },
        ),
      refreshReview: put,
    };
  };
  let reloading = put();
  let seen = live.current();
  const leave = live.subscribe(() => {
    if (live.current() === seen) return;
    seen = live.current();
    abort.abort();
    abort = new AbortController();
    reloading = put();
  });
  await reloading;
  return {
    host: () => ({ ...host, source: source ?? host.source }),
    posts,
    loads: async () => {
      await reloading;
      await new Promise((settle) => setImmediate(settle));
      return loads;
    },
    rereads: () => rereads,
    leave,
  };
}

const anotherWrite = () =>
  createCaller(
    observeWrites(async () => Response.json({})),
    () => null,
  )("/api/x", { method: "POST" }, () => null);

it("a reviewed move opens, saves, and later writes still reload (#1121)", async () => {
  const move = await liveMove([200]);
  const before = writeSignal.current();
  const editor = new ReservationEditor(move.host(), id(4));
  editor.select(id(3));
  await editor.submit();
  assert.equal(editor.stale, false);
  assert.ok(editor.review);
  assert.equal((await editor.submit())?.reservation_id, id(7));
  assert.equal(writeSignal.current() - before, 1);
  assert.equal(await move.loads(), 1);
  assert.equal(move.rereads(), 0);
  await anotherWrite();
  assert.equal(await move.loads(), 2);
  move.leave();
});

it("a stock change on commit needs a fresh review before a new commit (#1121)", async () => {
  const move = await liveMove([409, 200]);
  const before = writeSignal.current();
  const first = new ReservationEditor(move.host(), id(4));
  first.select(id(3));
  await first.submit();
  assert.ok(first.review);
  await first.submit();
  assert.equal(first.stale, true);
  assert.equal(first.review, null);
  assert.equal(writeSignal.current() - before, 1);
  assert.equal(await move.loads(), 2);
  await first.submit();
  const fresh = first.recover(move.host());
  assert.ok(fresh);
  assert.equal(fresh.review, null);
  assert.equal(await move.loads(), 2);
  await fresh.submit();
  assert.ok(fresh.review);
  assert.equal((await fresh.submit())?.reservation_id, id(7));
  assert.deepEqual(move.posts, ["preview", "commit a", "preview", "commit b"]);
  move.leave();
});

it("a save with an unreadable answer reads the rows again and can still be checked (#1121)", async () => {
  const move = await liveMove([0]);
  const editor = new ReservationEditor(move.host(), id(4));
  editor.select(id(3));
  await editor.submit();
  await editor.submit();
  assert.equal(editor.uncertain, true);
  assert.equal(move.rereads(), 1);
  assert.equal(editor.host.source.current(), true);
  await anotherWrite();
  assert.equal(await move.loads(), 2);
  move.leave();
});

it("a reread keeps the open dialog, and a failed one never keeps old rows as current (#1121)", async () => {
  const { source } = reservationFixture();
  const shown: ReservationSource[] = [];
  const put = (next: ReservationSource) => void shown.push(next);
  const fresh = { ...source, revision: "fresh", lines: [] };
  await rereadBehind(source, async () => fresh, put);
  await rereadBehind(source, () => Promise.reject(Error("offline")), put);
  assert.deepEqual(
    shown.map((s) => [s.revision, s.failed ?? false, s.lines?.length]),
    [
      [source.revision, false, 0],
      [source.revision, true, source.lines?.length],
    ],
  );
});
