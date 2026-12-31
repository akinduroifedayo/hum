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
import { liveSource, savingSignal } from "../src/work-orders/saving-signal.ts";

// useLiveReservations reloads on the write signal and aborts the source it
// replaces. Its own move must still open a review and read its answer (#1121).
async function liveMove(
  commits: number[],
  during: () => Promise<unknown> = async () => {},
) {
  let offline = false;
  await anotherWrite(); // A signed-in session has already written something.
  const live = savingSignal(writeSignal);
  const host = reservationFixture();
  const posts: string[] = [];
  const fetchImpl = observeWrites(async (url, init) => {
    const path = new URL(String(url), "https://hum.invalid").pathname;
    if (path.endsWith("/parts")) return Response.json(partsBody(host));
    if (!init?.body) return Response.json({ reservations: host.source.lines });
    if (path.endsWith("/resolve"))
      return Response.json({ outcome: "not_saved" });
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
    await during();
    if (answer === 0) return new Response("{");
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
  let source: ReservationSource | undefined;
  const read = async () => {
    loads++;
    if (offline) throw Error("offline");
    const next = await load(id(2), id(1), abort.signal, () => {});
    return { ...next, revision: `load ${loads}`, newId: () => id(7) };
  };
  const put = (next: ReservationSource) => {
    source = {
      ...liveSource(next, { signal: live, read, put, reload }),
      accessibleOrders: host.source.accessibleOrders,
    };
  };
  const reload = () => {
    abort.abort();
    abort = new AbortController();
    reloading = read().then(put);
  };
  let reloading = read().then(put);
  let seen = live.current();
  const leave = live.subscribe(() => {
    if (live.current() === seen) return;
    seen = live.current();
    reload();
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
    setOffline: (value: boolean) => {
      offline = value;
    },
    openAnother: () => reload(),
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
  await editor.reviewChange();
  assert.equal(editor.stale, false);
  assert.ok(editor.review);
  assert.equal(
    (await editor.confirmReview(editor.review))?.reservation_id,
    id(7),
  );
  assert.equal(writeSignal.current() - before, 1);
  assert.equal(await move.loads(), 1);
  await anotherWrite();
  assert.equal(await move.loads(), 2);
  move.leave();
});

it("a stock change on commit needs a fresh review before a new commit (#1121)", async () => {
  const move = await liveMove([409, 200]);
  const before = writeSignal.current();
  const first = new ReservationEditor(move.host(), id(4));
  first.select(id(3));
  await first.reviewChange();
  assert.ok(first.review);
  await first.confirmReview(first.review);
  assert.equal(first.stale, true);
  assert.equal(first.review, null);
  assert.equal(writeSignal.current() - before, 1);
  assert.equal(await move.loads(), 2);
  await first.reviewChange();
  const fresh = first.recover(move.host());
  assert.ok(fresh);
  assert.equal(fresh.review, null);
  assert.equal(await move.loads(), 2);
  await fresh.reviewChange();
  assert.ok(fresh.review);
  assert.equal(
    (await fresh.confirmReview(fresh.review))?.reservation_id,
    id(7),
  );
  assert.deepEqual(move.posts, ["preview", "commit a", "preview", "commit b"]);
  move.leave();
});

async function reviewed(move: Awaited<ReturnType<typeof liveMove>>) {
  const editor = new ReservationEditor(move.host(), id(4));
  editor.select(id(3));
  await editor.reviewChange();
  assert.ok(editor.review);
  return editor;
}

it("an unreadable answer reads the rows again and can still be checked (#1121)", async () => {
  const move = await liveMove([0], anotherWrite);
  const editor = await reviewed(move);
  await editor.confirmReview(editor.review);
  assert.equal(editor.uncertain, true);
  assert.equal(await move.loads(), 2);
  assert.equal(editor.host.source.current(), true);
  assert.equal(move.host().source.revision, editor.host.source.revision);
  assert.equal(move.host().source.failed, undefined);
  await anotherWrite();
  assert.equal(await move.loads(), 3);
  move.leave();
});

for (const answer of [0, 409])
  it(`rows that cannot be read again after answer ${answer} show as failed (#1121)`, async () => {
    const move = await liveMove([answer], anotherWrite);
    const editor = await reviewed(move);
    move.setOffline(true);
    await editor.confirmReview(editor.review);
    assert.equal(await move.loads(), 2);
    assert.equal(move.host().source.failed, true);
    assert.equal(move.host().source.revision, editor.host.source.revision);
    if (answer === 409) {
      move.setOffline(false);
      await editor.refreshReview();
      assert.equal(move.host().source.failed, undefined);
      assert.ok(editor.recover(move.host()));
    }
    move.leave();
  });

it("another order opened during a save reloads when the save ends (#1121)", async () => {
  const move = await liveMove([200], async () => {
    move.openAnother();
    await move.loads();
    await anotherWrite();
  });
  const editor = await reviewed(move);
  await editor.confirmReview(editor.review);
  assert.equal(await move.loads(), 3);
  move.leave();
});
