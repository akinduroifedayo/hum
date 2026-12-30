import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { HoldPlace } from "../src/planner/hold-place.ts";

// A column of blocks in a box that scrolls: just enough page to measure. The
// running page is checked in a browser (#1704).
class El {
  kids: El[] = [];
  parentElement: El | null = null;
  style: Record<string, string> = {};
  at = 0;
  readonly cls: string;
  own: number;
  constructor(cls: string, own = 0, kids: El[] = []) {
    this.cls = cls;
    this.own = own;
    for (const kid of kids) this.add(kid);
  }
  add(kid: El, at = this.kids.length) {
    kid.parentElement = this;
    this.kids.splice(at, 0, kid);
  }
  remove() {
    const { parentElement: up } = this;
    if (up) up.kids = up.kids.filter((kid) => kid !== this);
    this.parentElement = null;
    if (this.contains(page.activeElement)) page.activeElement = page.body;
  }
  get room() {
    return Number.parseFloat(this.style.marginBlockStart ?? "") || 0;
  }
  get height(): number {
    if (this.cls === "box") return VIEW;
    return this.own + this.kids.reduce((n, k) => n + k.room + k.height, 0);
  }
  get top(): number {
    const up = this.parentElement;
    if (!up) return 0;
    const before = up.kids.slice(0, up.kids.indexOf(this));
    const y = before.reduce((n, k) => n + k.room + k.height, 0) + this.room;
    return up.top + (up.cls === "box" ? 0 : up.own) + y - up.scrollTop;
  }
  get clientHeight() {
    return VIEW;
  }
  get scrollHeight() {
    const end = Number.parseFloat(this.style.paddingBottom ?? "") || 0;
    const all = this.kids.reduce((n, k) => n + k.room + k.height, 0) + end;
    return Math.max(VIEW, all);
  }
  get scrollTop(): number {
    return this.cls === "box"
      ? Math.max(0, Math.min(this.at, this.scrollHeight - VIEW))
      : 0;
  }
  set scrollTop(to: number) {
    this.at = Math.max(0, Math.min(to, this.scrollHeight - VIEW));
  }
  get isConnected(): boolean {
    return this === box || !!this.parentElement?.isConnected;
  }
  getBoundingClientRect() {
    const { top, height } = this;
    return { top, height, bottom: top + height };
  }
  getClientRects() {
    return this.isConnected ? [1] : [];
  }
  contains(el: El | null): boolean {
    return !!el && (el === this || this.contains(el.parentElement));
  }
  matches(what: string) {
    return what
      .split(",")
      .some((one) =>
        one.includes("> li")
          ? this.cls === "li"
          : one.trim() === `.${this.cls}` ||
            (one.trim() === "button" && /pw-tile$|link/.test(this.cls)),
      );
  }
  closest(what: string): El | null {
    return this.matches(what)
      ? this
      : (this.parentElement?.closest(what) ?? null);
  }
  all(): El[] {
    return this.kids.flatMap((kid) => [kid, ...kid.all()]);
  }
  querySelectorAll(what: string) {
    return this.all().filter((el) => el.matches(what));
  }
  querySelector(what: string) {
    return this.querySelectorAll(what)[0] ?? null;
  }
  focus() {
    page.activeElement = this;
    page.tell("focusin", { target: this });
  }
  scrollIntoView() {}
}
const VIEW = 300;
const heard = new Map<string, (event: unknown) => void>();
const page = {
  body: {} as El,
  activeElement: null as El | null,
  under: null as El | null,
  documentElement: { addEventListener() {}, removeEventListener() {} },
  addEventListener: (name: string, run: (event: unknown) => void) =>
    heard.set(name, run),
  removeEventListener: (name: string) => heard.delete(name),
  elementFromPoint: () => page.under,
  tell: (name: string, event: object) => heard.get(name)?.(event),
};
let box = new El("box");
Object.assign(globalThis, {
  document: page,
  HTMLElement: El,
  Node: El,
  getComputedStyle: (el: El) => ({
    overflowY: el.cls === "box" ? "auto" : "visible",
    paddingBottom: "0px",
    display: "block",
  }),
});

const conflict = () => {
  const link = new El("link", 20);
  return { li: new El("li", 60, [link]), link };
};
/** Two tiles of 100, each with conflicts of 80. */
function week(first: number, second: number) {
  const make = (n: number) => {
    const button = new El("pw-tile", 100);
    const conflicts = Array.from({ length: n }, conflict);
    const list = new El(
      "pw-conflicts",
      0,
      conflicts.map((c) => c.li),
    );
    const set = new El("pw-tile-set", 0, [button, list]);
    return { set, button, list, conflicts };
  };
  const a = make(first);
  const b = make(second);
  box = new El("box", 0, [a.set, b.set]);
  page.activeElement = page.body;
  page.under = null;
  const hold = new HoldPlace();
  stop = hold.watch();
  return { a, b, hold };
}
let stop = () => {};
afterEach(() => stop());
const root = () => box as unknown as HTMLElement;
/** What a redraw does: measure, change, put back. */
function redraw(hold: HoldPlace, change: () => void) {
  const place = hold.look(root());
  change();
  if (place) hold.keep(place);
}
const point = (el: El) => {
  page.under = el;
  page.tell("pointermove", {
    type: "pointermove",
    clientX: 5,
    clientY: 5,
    target: el,
  });
};
const some = <T>(of: T | undefined): T => {
  assert.ok(of);
  return of;
};

describe("what is aimed at stays put when conflicts change (#1704)", () => {
  it("holds the focused link when a conflict is added above it, then ends", () => {
    const { a, hold } = week(2, 2);
    const { link } = some(a.conflicts[1]);
    link.focus();
    const at = link.top;
    const added = conflict();
    redraw(hold, () => a.list.add(added.li, 0));
    assert.equal(link.top, at);
    redraw(hold, () => added.li.remove());
    assert.equal(link.top, at);
    assert.equal(page.activeElement, link);
  });

  it("holds the tile under the pointer when a clear tile above gets conflicts", () => {
    // Everything fits, so there is nothing to scroll until room is made.
    const { a, b, hold } = week(0, 0);
    point(b.button);
    const at = b.button.top;
    redraw(hold, () => {
      for (let i = 0; i < 3; i++) a.list.add(conflict().li);
    });
    assert.equal(b.button.top, at);
    redraw(hold, () => {
      for (const li of [...a.list.kids]) li.remove();
    });
    assert.equal(b.button.top, at);
  });

  it("makes room in front when a conflict ends and the page is at its top", () => {
    const { a, hold } = week(3, 3);
    const { link } = some(a.conflicts[1]);
    link.focus();
    const at = link.top;
    redraw(hold, () => some(a.conflicts[0]).li.remove());
    assert.equal(link.top, at);
    assert.equal(a.button.top, 0, "the tile above it doesn't move either");
  });

  it("holds whichever of the pointer and the focus moved last", () => {
    const { a, b, hold } = week(1, 1);
    const { link } = some(a.conflicts[0]);
    link.focus();
    point(b.button);
    const at = b.button.top;
    redraw(hold, () => a.list.add(conflict().li));
    assert.equal(b.button.top, at);
    link.focus();
    const linkAt = link.top;
    redraw(hold, () => a.list.add(conflict().li, 0));
    assert.equal(link.top, linkAt);
  });

  it("gives the focus back to a link that only changed places", () => {
    const { a, hold } = week(2, 1);
    const { li, link } = some(a.conflicts[1]);
    link.focus();
    const at = link.top;
    redraw(hold, () => {
      li.remove();
      page.activeElement = page.body;
      a.list.add(li, 0);
    });
    assert.equal(page.activeElement, link);
    assert.equal(link.top, at);
  });

  it("puts the focus on the tile when the focused conflict has ended", () => {
    const { a, hold } = week(2, 1);
    some(a.conflicts[0]).link.focus();
    const at = a.button.top;
    redraw(hold, () => some(a.conflicts[0]).li.remove());
    assert.equal(page.activeElement, a.button);
    assert.equal(a.button.top, at);
  });

  it("leaves a focus alone that was moved on purpose", () => {
    const { a, b, hold } = week(2, 1);
    some(a.conflicts[0]).link.focus();
    redraw(hold, () => {
      some(a.conflicts[0]).li.remove();
      b.button.focus();
    });
    assert.equal(page.activeElement, b.button);
  });

  it("gives the room back once nothing in the box is aimed at", () => {
    const { a, b, hold } = week(3, 1);
    point(b.button);
    box.scrollTop = 100;
    redraw(hold, () => {
      for (const c of a.conflicts) c.li.remove();
    });
    assert.ok(b.set.room > 0);
    const outside = new El("other");
    page.tell("pointermove", {
      type: "pointermove",
      clientX: 900,
      clientY: 5,
      target: outside,
    });
    assert.equal(b.set.room, 0);
    assert.equal(box.style.paddingBottom, "");
  });
});
