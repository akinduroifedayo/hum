import assert from "node:assert/strict";
import { it } from "node:test";
import {
  createProposalGuard,
  focusProposalError,
} from "../src/proposal-press.ts";

function fixture() {
  let time = 0,
    calls = 0;
  const guard = createProposalGuard(() => time);
  const button = guard.button(() => calls++);
  const ownerDocument = new EventTarget();
  const currentTarget = { ownerDocument } as HTMLButtonElement;
  return {
    block: guard.block,
    at: (ms: number) => {
      time = ms;
    },
    down: (timeStamp = time) => {
      let prevented = false;
      button.onPointerDown({
        currentTarget,
        timeStamp,
        pointerId: 1,
        preventDefault: () => {
          prevented = true;
        },
      });
      return prevented;
    },
    release: (inside: boolean) => {
      const up = Object.assign(new Event("pointerup"), { pointerId: 1 });
      if (inside) up.composedPath = () => [currentTarget];
      ownerDocument.dispatchEvent(up);
    },
    cancel: () =>
      ownerDocument.dispatchEvent(
        Object.assign(new Event("pointercancel"), { pointerId: 1 }),
      ),
    click: (detail = 1) => {
      button.onClick({ currentTarget, detail });
      return calls;
    },
  };
}
it("rejects a press stamped at 300ms even if the handler runs at 700ms", () => {
  const f = fixture();
  f.block();
  f.at(700);
  const prevented = f.down(300);
  assert.equal(f.click(), 0);
  assert.ok(prevented);
});
it("allows a detail-one assistive click after releasing elsewhere", () => {
  const f = fixture();
  f.block();
  f.at(300);
  f.down();
  f.release(false);
  assert.equal(f.click(1), 1);
});
it("keeps the guarded start through release on the button after expiry", () => {
  const f = fixture();
  f.block();
  f.at(300);
  f.down();
  f.at(700);
  f.release(true);
  assert.equal(f.click(1), 0);
});
for (const ms of [0, 499, 500])
  it(`judges a held pointer at ${ms}ms by its start`, () => {
    const f = fixture();
    f.block();
    f.at(ms);
    assert.equal(f.down(), ms < 500);
    f.at(900);
    assert.equal(f.click(), ms === 500 ? 1 : 0);
  });
it("rejects a press already held before validation, and restarts on each block", () => {
  const f = fixture();
  assert.equal(f.down(), false);
  f.at(100);
  f.block();
  f.at(650);
  assert.equal(f.click(), 0);
  f.block();
  f.at(1100);
  f.block();
  f.at(1599);
  assert.ok(f.down());
  assert.equal(f.click(), 0);
  f.at(1600);
  assert.equal(f.down(), false);
  assert.equal(f.click(), 1);
  f.down();
  assert.equal(f.click(), 2);
});
it("clears cancelled and consumed presses and allows keyboard and assistive activation", () => {
  const f = fixture();
  f.block();
  f.down();
  f.cancel();
  assert.equal(f.click(), 1);
  f.down();
  assert.equal(f.click(0), 2);
  assert.equal(f.click(), 3);
  f.down();
  assert.equal(f.click(), 3);
  assert.equal(f.click(0), 4);
});
for (const hidden of ["none", "input", "label", "error"])
  it(`focuses with ${hidden} obscured and scrolls only if needed`, () => {
    let scrolls = 0,
      focused = 0;
    function target(name: string) {
      return {
        focus: ({ preventScroll }: { preventScroll: boolean }) => {
          assert.ok(preventScroll);
          focused++;
        },
        scrollIntoView: () => scrolls++,
        getBoundingClientRect: () => ({
          left: 10,
          width: 80,
          top: 10,
          bottom: 45,
        }),
        contains: () => hidden !== name,
        ownerDocument: { elementFromPoint: () => null },
      } as unknown as HTMLElement;
    }
    focusProposalError(
      target("input"),
      target("label"),
      target("error"),
      target("row"),
    );
    assert.equal(focused, 1);
    assert.equal(scrolls > 0, hidden !== "none");
  });
