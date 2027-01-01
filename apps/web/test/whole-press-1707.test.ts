import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { PageChanges, watchPresses } from "../src/reports/whole-press.ts";

// A press that an answer lands in the middle of (#1707, #1786).

/** A control on the page: what it is, the dates it is for, if it is locked. */
class Control {
  name: string;
  dates: string | null;
  locked = false;
  constructor(name: string, dates: string | null = "1 Dec to 31 Dec") {
    this.name = name;
    this.dates = dates;
  }
  closest(what: string) {
    if (what !== "[data-of]") return this;
    return this.dates === null ? null : { dataset: { of: this.dates } };
  }
  matches() {
    return this.locked;
  }
}
/** Words, or blank space. */
const PLAIN = { closest: () => null };

/** The window. A test's own events are the browser's, as no `Event` can be. */
class Page extends EventTarget {
  private on = new Map<string, Set<(event: unknown) => void>>();
  override addEventListener(type: string, listener: unknown) {
    const all = this.on.get(type) ?? new Set();
    this.on.set(type, all.add(listener as (event: unknown) => void));
  }
  override removeEventListener(type: string, listener: unknown) {
    this.on.get(type)?.delete(listener as (event: unknown) => void);
  }
  tell(type: string, target: unknown, more: object) {
    let goesOn = true;
    const event = {
      type,
      target,
      isTrusted: true,
      timeStamp: new Event(type).timeStamp,
      defaultPrevented: false,
      preventDefault: () => {
        event.defaultPrevented = true;
      },
      stopImmediatePropagation: () => {
        goesOn = false;
      },
      ...more,
    };
    for (const listener of [...(this.on.get(type) ?? [])])
      if (goesOn) listener(event);
    return event.defaultPrevented;
  }
}
let page = new Page();
let stop = () => {};
/** What waits until the browser has done all it is doing. */
let tasks: (() => void)[] = [];
const nextTask = () => {
  for (const task of tasks.splice(0)) task();
};
beforeEach(() => {
  page = new Page();
  tasks = [];
  stop = watchPresses(page, null, (then) => tasks.push(then));
});
afterEach(() => stop());

/** Whether the control hears of it. */
function hears(type: string, target: unknown, more: object = {}): boolean {
  let heard = false;
  const listen = () => {
    heard = true;
  };
  page.addEventListener(type, listen);
  const prevented = page.tell(type, target, more);
  page.removeEventListener(type, listen);
  assert.equal(prevented, !heard, "the browser does as Hum does");
  return heard;
}
const down = (on: unknown, pointerId = 1, more = {}) =>
  hears("pointerdown", on, { pointerId, isPrimary: true, ...more });
/** A pointer's own click comes just after it lets go. */
const click = (on: unknown, ...whose: [(number | undefined)?, number?]) => {
  // An older browser leaves it out: `undefined` then, not left out here.
  const pointerId = whose.length > 0 ? whose[0] : 1;
  if (pointerId !== undefined && pointerId >= 0)
    hears("pointerup", on, { pointerId });
  return hears("click", on, { pointerId, detail: whose[1] ?? 1 });
};
const key = (on: unknown, code: string, repeat = false) =>
  hears("keydown", on, { code, repeat });
const keyUp = (on: unknown, code: string) => hears("keyup", on, { code });

describe("A press an answer lands in the middle of (#1707)", () => {
  const finished = new Control("Finished");
  const returned = new Control("Returned");
  afterEach(() => {
    finished.dates = "1 Dec to 31 Dec";
    finished.locked = false;
  });
  const change = () => {
    finished.dates = "28 Dec to 31 Dec";
  };

  describe("by mouse, touch or pen", () => {
    it("counts on the control it began on", () => {
      down(finished);
      assert.ok(hears("mousedown", finished));
      assert.ok(click(finished));
    });
    it("counts when only the figure on it changed", () => {
      down(finished);
      finished.name = "Finished, 12";
      assert.ok(click(finished));
    });
    it("does nothing on a control that is there by then, nor gives it focus", () => {
      down(finished);
      assert.equal(hears("mousedown", returned), false);
      assert.equal(click(returned), false);
      // The next press is a new one.
      down(returned);
      assert.ok(hears("mousedown", returned));
      assert.ok(click(returned));
    });
    it("does nothing where it began on no control", () => {
      down(PLAIN);
      assert.equal(click(returned), false);
    });
    it("does nothing once the same control is for other dates", () => {
      down(finished);
      change();
      assert.equal(click(finished), false);
      // That press is over: a script's or a screen reader's is none of it.
      assert.ok(click(finished, -1, 0));
      down(finished);
      assert.ok(click(finished));
    });
    it("does nothing where it began while the control was locked", () => {
      finished.locked = true;
      down(finished);
      finished.locked = false;
      assert.equal(click(finished), false);
    });
    it("leaves a press alone that lands on no control", () => {
      down(finished);
      assert.ok(hears("mousedown", PLAIN));
      assert.ok(click(PLAIN));
    });
    it("counts after one that was called off", () => {
      down(finished);
      hears("pointercancel", finished, { pointerId: 1 });
      assert.ok(click(returned, undefined));
    });
    it("lets a second finger be", () => {
      down(finished);
      down(returned, 2, { isPrimary: false });
      assert.ok(click(finished));
    });
  });

  describe("by a key", () => {
    for (const code of ["Enter", "NumpadEnter", "Space"])
      it(`counts on the control it began on, ${code}`, () => {
        assert.ok(key(finished, code));
        if (code === "Space") keyUp(finished, code);
        assert.ok(click(finished, -1, 0));
      });
    it("held, still presses the same control again", () => {
      key(finished, "Enter");
      assert.ok(click(finished, -1, 0));
      assert.ok(key(finished, "Enter", true));
      assert.ok(click(finished, -1, 0));
    });
    it("held, does nothing on what has focus by then", () => {
      key(finished, "Enter");
      click(finished, -1, 0);
      assert.equal(key(returned, "Enter", true), false);
      keyUp(returned, "Enter");
      assert.ok(key(returned, "Enter"));
    });
    it("held, does nothing once the same control is for other dates", () => {
      key(finished, "Enter");
      change();
      assert.equal(key(finished, "Enter", true), false);
    });
    it("held since another page, does nothing", () => {
      assert.equal(key(finished, "Enter", true), false);
    });
    it("of Space does nothing when its dates changed before it came up", () => {
      key(finished, "Space");
      change();
      keyUp(finished, "Space");
      assert.equal(click(finished, -1, 0), false);
    });
    it("leaves typing and every other key alone", () => {
      assert.ok(key(PLAIN, "Enter", true));
      assert.ok(key(returned, "ArrowDown", true));
      assert.ok(key(returned, "Tab", true));
    });
  });

  describe("with no beginning, as from a screen reader", () => {
    for (const [what, pointerId, detail] of [
      ["a plain one", -1, 0],
      ["one that counts as a press of the mouse", -1, 1],
      ["one that says nothing of a pointer", undefined, 1],
    ] as const)
      it(`counts, ${what}`, () => {
        assert.ok(click(returned, pointerId, detail));
        // Also after a press that let go elsewhere, or a key on another.
        if (pointerId === -1) {
          down(finished);
          assert.ok(click(returned, pointerId, detail));
        }
        key(finished, "Enter");
        click(finished, -1, 0);
        keyUp(finished, "Enter");
        change();
        assert.ok(click(finished, pointerId, detail));
      });
  });

  describe("that never became a click, and then a script's or a screen reader's", () => {
    const up = (on: unknown, more = {}) => {
      hears("pointerup", on, { pointerId: 1, pointerType: "mouse", ...more });
      nextTask();
    };
    const ends: [string, () => void][] = [
      [
        "let go elsewhere",
        () => {
          down(finished);
          up(returned);
        },
      ],
      [
        "let go elsewhere by a finger",
        () => {
          down(finished, 7, { pointerType: "touch" });
          up(finished, { pointerId: 7, pointerType: "touch" });
        },
      ],
      [
        "by the right button",
        () => {
          down(finished, 1, { button: 2 });
          hears("contextmenu", finished);
          up(finished, { button: 2 });
        },
      ],
      [
        "by the middle button",
        () => {
          down(finished, 1, { button: 1 });
          up(finished, { button: 1 });
        },
      ],
      [
        "that opened a menu",
        () => {
          down(finished);
          hears("contextmenu", finished);
        },
      ],
      [
        "that dragged",
        () => {
          down(finished);
          hears("dragstart", finished);
        },
      ],
      [
        "called off",
        () => {
          down(finished);
          hears("pointercancel", finished);
        },
      ],
      [
        "as they went to another window",
        () => {
          down(finished);
          key(finished, "Space");
          hears("blur", page);
        },
      ],
      [
        "of Space that came up elsewhere",
        () => {
          key(finished, "Space");
          keyUp(returned, "Space");
          nextTask();
        },
      ],
    ];
    for (const [what, end] of ends)
      it(`counts, after one ${what}`, () => {
        end();
        change();
        assert.ok(click(finished, -1, 0));
        assert.ok(click(finished, -1, 1));
        const isFinger = what.includes("finger");
        if (!isFinger) assert.ok(click(finished, undefined, 1));
      });
    it("still hears a finger's click that comes late", () => {
      down(finished, 7, { pointerType: "touch" });
      up(finished, { pointerId: 7, pointerType: "touch" });
      change();
      assert.equal(click(finished, 7), false);
    });
    // Nobody can list every way a press can end unheard, so none is waited
    // for (#1786): a script's click says it is one, and a pointer's own click
    // comes only once it has let go.
    const unheard: [string, () => void][] = [
      ["the mouse let go unheard", () => down(finished)],
      ["a finger lifted unheard", () => down(finished, 7, touch)],
      [
        "a second finger came",
        () => {
          down(finished, 7, touch);
          down(returned, 8, { ...touch, isPrimary: false });
          up(returned, { ...touch, pointerId: 8 });
          up(finished, { ...touch, pointerId: 7 });
        },
      ],
      ["Enter came up unheard", () => key(finished, "Enter")],
      ["Space came up unheard", () => key(finished, "Space")],
    ];
    const touch = { pointerType: "touch" };
    const byScript = { isTrusted: false };
    for (const [what, begins] of unheard) {
      for (const [whose, more] of [
        ["says no pointer", { detail: 1 }],
        ["counts no press", { detail: 0, pointerId: -1 }],
        ["says the same pointer", { detail: 1, pointerId: 1 }],
      ] as const)
        it(`counts a script's that ${whose}, after ${what}`, () => {
          begins();
          nextTask();
          change();
          for (const on of [returned, finished]) {
            assert.ok(hears("mousedown", on, { ...more, ...byScript }));
            assert.ok(hears("click", on, { ...more, ...byScript }));
          }
        });
      if (what !== "a second finger came")
        it(`counts a reader's, after ${what}`, () => {
          begins();
          nextTask();
          change();
          for (const on of [returned, finished])
            for (const detail of [0, 1])
              assert.ok(hears("click", on, { detail }));
        });
    }
    it("still hears a browser's own click that says no pointer", () => {
      for (const more of [{ pointerType: "mouse" }, touch]) {
        down(finished, 1, more);
        hears("pointerup", finished, { pointerId: 1, ...more });
        if (more === touch) nextTask();
        assert.equal(hears("click", returned, { detail: 1 }), false);
        down(finished, 1, more);
        hears("pointerup", finished, { pointerId: 1, ...more });
        assert.ok(hears("click", finished, { detail: 1 }));
      }
    });
    it("still hears the first button's click, with another still down", () => {
      down(finished);
      hears("mouseup", returned, { button: 0 });
      assert.equal(hears("click", returned, { detail: 1 }), false);
    });
    it("keeps a press whatever a script presses meanwhile", () => {
      down(finished);
      hears("pointerdown", returned, { pointerId: 1, ...byScript });
      hears("keydown", returned, { code: "Enter", ...byScript });
      hears("click", returned, { detail: 1, ...byScript });
      assert.equal(click(returned), false);
      down(finished);
      hears("click", returned, { detail: 1, ...byScript });
      assert.ok(click(finished));
    });
    it("counts where the reader's own pointer was somewhere else", () => {
      const at = { pointerType: "mouse", width: 0, height: 0 };
      down(returned, 1, at);
      assert.ok(click(finished, 1));
    });
  });

  it("leaves a key that says no name, as when a browser fills a field", () => {
    assert.ok(hears("keydown", finished));
    assert.ok(hears("keyup", finished));
  });
  it("hears nothing once the page has gone", () => {
    stop();
    down(finished);
    assert.ok(click(returned));
  });
});

describe("A press from before a change, heard after it (#1786)", () => {
  /** A control with a place on the screen. */
  class Placed extends Control {
    isConnected = true;
    top: number;
    constructor(name: string, top: number, dates?: string | null) {
      super(name, dates);
      this.top = top;
    }
    getBoundingClientRect() {
      const { top } = this;
      return { left: 0, top, width: 100, height: 30 };
    }
  }
  let on: Placed[] = [];
  let frames: (() => void)[] = [];
  let changes: PageChanges;
  let late = () => {};
  const week = () => new Placed("21 to 27 Dec", 100);
  beforeEach(() => {
    stop();
    [on, frames] = [[], []];
    const sheet = {
      querySelectorAll: () => on,
      contains: (control: Placed) => on.includes(control),
    };
    changes = new PageChanges(
      () => sheet as never,
      (then) => frames.push(then),
    );
    late = watchPresses(page, changes);
  });
  afterEach(() => late());

  const paint = () => {
    for (const frame of frames.splice(0)) frame();
  };
  const update = (to: () => void) => {
    changes.before();
    to();
    changes.after();
  };
  /** Pressed at `at`, and where: its middle unless it says so. */
  const press = (control: Placed, at: number, y = control.top + 15) => {
    const more = { clientX: 50, clientY: y };
    const event = { ...more, pointerId: 1, isPrimary: true };
    const heard = hearsAt("pointerdown", control, at, event);
    assert.equal(click(control), heard, "the click goes as its press did");
    return heard;
  };
  /** When the next events say they began. An event can't be told. */
  let nextTime: number | null = null;
  const hearsAt = (type: string, to: unknown, at: number, more: object) => {
    nextTime = at;
    return hears(type, to, more);
  };
  const real = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
  beforeEach(() => {
    nextTime = null;
    Object.defineProperty(Event.prototype, "timeStamp", {
      configurable: true,
      get() {
        return nextTime ?? performance.now();
      },
    });
  });
  afterEach(() => {
    if (real) Object.defineProperty(Event.prototype, "timeStamp", real);
  });

  it("does nothing on a row that came where another was", () => {
    const [old, day] = [week(), new Placed("30 Dec", 100)];
    on = [old];
    const began = performance.now();
    update(() => {
      on = [day];
    });
    assert.equal(press(day, began), false);
    paint();
    assert.equal(press(day, began), false, "nor told of later still");
    assert.ok(press(day, performance.now()), "one that saw it counts");
  });
  it("does nothing between the change and its paint", () => {
    const day = new Placed("30 Dec", 100);
    update(() => {
      on = [day];
    });
    assert.equal(press(day, performance.now()), false);
  });
  it("does nothing on a row that moved there", () => {
    const [above, below] = [week(), new Placed("14 to 20 Dec", 130)];
    on = [above, below];
    const began = performance.now();
    update(() => {
      above.top += 30;
      below.top += 30;
    });
    assert.equal(press(above, began), false);
    assert.ok(press(above, began, 130), "the edge was on it both times");
  });
  it("does nothing once the same control is for other dates", () => {
    const sum = week();
    on = [sum];
    const began = performance.now();
    update(() => {
      sum.dates = "28 Dec to 1 Jan";
    });
    assert.equal(press(sum, began), false);
    assert.equal(hearsAt("keydown", sum, began, { code: "Enter" }), false);
    paint();
    const now = performance.now();
    assert.ok(hearsAt("keydown", sum, now, { code: "Enter" }));
  });
  it("counts on what stayed, whatever its figure says by then", () => {
    const [sum, other] = [week(), new Placed("Filter", 10, null)];
    on = [sum, other];
    const began = performance.now();
    update(() => {
      sum.name = "12";
    });
    update(() => {
      sum.name = "13";
    });
    assert.ok(press(sum, began));
    assert.ok(press(other, began));
    assert.ok(hearsAt("keydown", sum, began, { code: "Enter" }));
  });
  it("counts where the person has scrolled since", () => {
    const sum = week();
    on = [sum];
    const began = performance.now();
    update(() => {});
    sum.top -= 60;
    assert.ok(press(sum, began));
  });
  it("adds up changes that come one after the other", () => {
    const row = week();
    on = [row];
    const before = performance.now();
    update(() => {
      row.top += 30;
    });
    paint();
    const between = performance.now();
    update(() => {
      row.top += 43;
    });
    assert.equal(press(row, between), false);
    update(() => {
      row.top -= 43;
    });
    assert.ok(press(row, between), "it is back where they saw it");
    assert.equal(press(row, before), false);
  });
  it("still knows a change once the next ones show too", () => {
    const row = week();
    const still = new Placed("Filter", 20, null);
    on = [still];
    const before = performance.now();
    update(() => on.push(row));
    for (let n = 0; n < 5; n++) {
      paint();
      update(() => {});
    }
    paint();
    // A browser can keep a touch until after more than one frame.
    assert.equal(press(row, before), false);
    assert.ok(press(still, before));
    assert.ok(press(row, performance.now()));
  });
  it("takes one change for one, in two parts of the page", () => {
    const row = week();
    on = [row];
    const began = performance.now();
    changes.before();
    changes.before();
    changes.after();
    row.top += 30;
    changes.after();
    assert.equal(press(row, began), false);
    assert.equal(frames.length, 1);
  });
  it("does nothing on a page that came under it", () => {
    const row = week();
    on = [row];
    const began = performance.now();
    changes.isNew();
    assert.equal(press(row, began), false);
  });
  it("takes a time that can't be from before now for now", () => {
    const day = new Placed("30 Dec", 100);
    update(() => {
      on = [day];
    });
    paint();
    for (const at of [0, -5, performance.now() + 1e6, Date.now()])
      assert.ok(press(day, at));
  });
  it("leaves the rest of Hum alone, and a press with no beginning", () => {
    const menu = new Placed("Reports", 100, null);
    const row = week();
    const began = performance.now();
    update(() => {
      on = [row];
    });
    assert.ok(press(menu, began));
    nextTime = began;
    assert.ok(click(row, -1, 0));
  });
});
