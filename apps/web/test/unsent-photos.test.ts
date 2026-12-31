import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createUnsentPhotos,
  type UnsentPhoto,
} from "../src/guest/unsent-photos.ts";
import type { DraftPhoto } from "../src/requests-model.ts";

type Answer = Awaited<
  ReturnType<Parameters<typeof createUnsentPhotos>[0]["send"]>
>;
const DOWN: Answer = { ok: false, error: { error: "no_connection" } };
const settle = () => new Promise((done) => setImmediate(done));

function store() {
  let shown: readonly UnsentPhoto[] = [];
  const sent: { id: string; answer: (got: Answer) => Promise<void> }[] = [];
  const photos = createUnsentPhotos({
    now: () => 1,
    prepare: async (file, id) => ({ id, name: file.name }) as DraftPhoto,
    send: (_, __, { id }) =>
      new Promise((done) =>
        sent.push({
          id,
          answer: async (got) => {
            done(got);
            await settle();
          },
        }),
      ),
    show: (next) => {
      shown = next;
    },
  });
  const pick = async (name: string, job = "a") => {
    const { id } = photos.add("site", job, new File([], name));
    await settle();
    return id;
  };
  const names = () =>
    shown.map(
      (p) =>
        `${p.file.name}${p.busy ? " busy" : ""}${p.failed ? " failed" : ""}${p.sent ? " sent" : ""}`,
    );
  return { photos, sent, pick, names };
}

// The page holds the button while one is on its way, so a job has one at a
// time. Were there more, no answer may touch another's photo.
describe("a guest's unsent photos", () => {
  it("keeps an older photo that fails beside a newer one", async () => {
    const { sent, pick, names, photos } = store();
    const old = await pick("old");
    await pick("new");
    await sent[0]?.answer(DOWN);
    assert.deepEqual(names(), ["old failed", "new busy"]);
    await sent[1]?.answer({ ok: true });
    assert.deepEqual(names(), ["old failed", "new sent"]);
    photos.retry(old);
    await settle();
    await sent[2]?.answer({ ok: true });
    assert.deepEqual(names(), ["old sent", "new sent"]);
    // Both wait for a read, and can't be sent again.
    assert.equal(await photos.retry(old).outcome, null);
    assert.equal(sent.length, 3);
    assert.deepEqual(photos.standing("a", [sent[0]?.id ?? ""]), [old]);
    assert.deepEqual(names(), ["new sent"]);
  });

  it("clears an older photo that is stored and leaves the newer one", async () => {
    const { sent, pick, names } = store();
    await pick("old");
    await pick("new");
    await sent[1]?.answer(DOWN);
    await sent[0]?.answer({ ok: true });
    assert.deepEqual(names(), ["old sent", "new failed"]);
  });

  it("doesn't bring back a photo that is gone, or send one twice", async () => {
    const { sent, pick, names, photos } = store();
    const id = await pick("one");
    assert.equal(await photos.retry(id).outcome, null);
    assert.equal(sent.length, 1);
    photos.standing("a", [sent[0]?.id ?? ""]);
    assert.deepEqual(names(), []);
    await sent[0]?.answer(DOWN);
    assert.deepEqual(names(), []);
    assert.equal(await photos.retry(id).outcome, null);
    assert.equal(sent.length, 1);
  });

  it("still says it was sent when a read found it in Hum first", async () => {
    const { sent, photos, names } = store();
    const { outcome } = photos.add("site", "a", new File([], "one"));
    await settle();
    photos.standing("a", [sent[0]?.id ?? ""]);
    await sent[0]?.answer({ ok: true });
    assert.equal(await outcome, "sent");
    assert.deepEqual(names(), []);
  });

  it("ends them all with the sign-in", async () => {
    const { sent, pick, names, photos } = store();
    await pick("one");
    photos.end();
    await sent[0]?.answer(DOWN);
    assert.deepEqual(names(), []);
  });
});
