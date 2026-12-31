import assert from "node:assert/strict";
import { type Drawn, h, standInHooks } from "./render-bar.ts";

// An iPhone's windows as React Native 0.88 and UIKit keep them, for a scene
// that draws the app's own `Modal` (shell/window.tsx) over `NativeModal`.
//
// From React Native's source (Modal.js, RCTModalHostViewComponentView.mm):
// - A window is presented once, as its host view mounts or `visible` turns
//   true, from the window it is drawn in. A refused one is never asked again.
// - One that turns `visible: false` or unmounts is dismissed. It says
//   `onDismiss` once it has gone, but only to a `Modal` still mounted.
// - It says `onShow` once it is up. A refused one never says it.
//   Nor does it always come at once: UIKit's completion only queues it, and
//   the queue empties as the main run loop is about to sleep
//   (`AppleEventBeat`, `BeforeWaiting` alone). One queued after that waits for
//   the phone's next wake, and on the phone the last window's came seconds
//   late, or not at all (#1734). `last` says how a window that leaves nothing
//   over the app does it; the ones above it were prompt.
// - Within one commit what goes is dismissed, deepest first, before what
//   comes is presented.
// From UIKit's own log on the phone (#1734): a window that is presenting or
// dismissing another presents nothing. It is strict: on a real iPhone some of
// these commits come through.

type Props = Record<string, unknown>;
interface Win {
  name: string;
  up: Win | null;
  /** Presented from React Native's side, whatever UIKit said. */
  asked: boolean;
  at: "coming" | "up" | "going" | "gone";
  rendered: boolean;
  props: Props;
  mounted: boolean;
}

/** When the last window's `onDismiss` reaches JavaScript. */
export type LastDismiss = "prompt" | "held" | "never";

/**
 * A finger while a window is leaving the app. `"kept off"`: UIKit's own cover
 * stays over the app until it has gone, and takes the touch. Hum relies on that
 * for a job drawn in the app (`onJobLayer`), and no device has shown it yet.
 * `"let through"` is what would break if it isn't so.
 */
export type Touches = "kept off" | "let through";

export function iosWindows(
  nameOf: (path: string) => string,
  last: LastDismiss = "prompt",
  touches: Touches = "kept off",
) {
  /** Queued events, first in first out, until the phone wakes. */
  const queue: (() => void)[] = [];
  const known: Win[] = [];
  /** What the iPhone did, in order. */
  const log: string[] = [];
  /** What it refused to do, and left with nothing on it. */
  const refused: string[] = [];
  const kept = new WeakMap<object, Win>();
  const over = (win: Win | null) =>
    known.filter((w) => w.up === win && w.at !== "gone");

  function NativeModal(props: Props) {
    const [id] = standInHooks.useState(() => ({})) as [object];
    let win = kept.get(id);
    if (!win) {
      win = {
        name: "",
        up: null,
        asked: false,
        at: "gone",
        rendered: false,
        props,
        mounted: true,
      };
      kept.set(id, win);
      known.push(win);
    }
    // Hum's own: `Modal` keeps them, and React Native knows none of them.
    for (const own of ["window", "measured", "untilGone"])
      assert.ok(!(own in props), `React Native's window was handed ${own}`);
    win.props = props;
    if (props.visible !== false) win.rendered = true;
    return win.rendered
      ? h("View", { native: id, children: props.children })
      : null;
  }

  /** One commit: takes what React drew to the phone. */
  const commit = (drawn: Drawn) => {
    const now = drawn.parts
      .filter((part) => part.props.native)
      .map((part) => ({
        path: part.path,
        win: kept.get(part.props.native as object) as Win,
      }))
      .sort((a, b) => a.path.length - b.path.length);
    for (const win of known) {
      win.mounted = now.some((each) => each.win === win);
    }
    for (const win of [...known].sort((a, b) => depth(b) - depth(a))) {
      if (!win.asked || (win.mounted && win.props.visible !== false)) continue;
      win.asked = false;
      if (win.at === "gone") continue;
      // Told to go under one that is up, it only closes that one
      // (window.tsx). Under one already going, both go: they did in #1734.
      const [above] = over(win);
      if (above && above.at !== "going") {
        above.at = "going";
        refused.push(`${win.name} under ${above.name}`);
      } else win.at = "going";
    }
    for (const { path, win } of now) {
      if (win.asked || win.props.visible === false) continue;
      win.asked = true;
      win.name = nameOf(path);
      win.up =
        now
          .filter((each) => each.win !== win && path.startsWith(each.path))
          .at(-1)?.win ?? null;
      const [busy] = over(win.up);
      if (busy || (win.up && win.up.at !== "up")) {
        refused.push(`${win.name} over ${busy?.name ?? win.up?.name}`);
        continue;
      }
      win.at = "coming";
      log.push(`${win.name} presented`);
    }
  };

  const depth = (win: Win): number => (win.up ? depth(win.up) + 1 : 0);
  const named = (name: string) => {
    const win = known.filter((w) => w.name === name && w.mounted).at(-1);
    assert.ok(win, `no window called ${name}`);
    return win;
  };
  return {
    NativeModal,
    commit,
    log,
    refused,
    /** The windows on the phone now, lowest first, moving ones too. */
    up: () => known.filter((w) => w.at !== "gone").map((w) => w.name),
    /** The windows React Native thinks are up but that aren't there. */
    unseen: () =>
      known.filter((w) => w.mounted && w.asked && w.at === "gone").length,
    moving: () => known.some((w) => w.at === "coming" || w.at === "going"),
    /** The phone finishes one move, the highest window's first. */
    settle() {
      const [win] = known
        .filter((w) => w.at === "coming" || w.at === "going")
        .sort((a, b) => depth(b) - depth(a));
      assert.ok(win, "nothing is moving");
      if (win.at === "coming") {
        win.at = "up";
        if (win.mounted) (win.props.onShow as (() => void) | undefined)?.();
        return;
      }
      win.at = "gone";
      log.push(`${win.name} gone`);
      const dismissed = () => {
        if (!win.mounted) return;
        win.rendered = false;
        (win.props.onDismiss as (() => void) | undefined)?.();
      };
      if (last === "prompt" || over(null).length > 0) dismissed();
      else if (last === "held") queue.push(dismissed);
    },
    /** Something wakes the phone, as a finger does: what was queued goes first. */
    wake() {
      for (const event of queue.splice(0)) event();
    },
    /**
     * Whether a finger reaches what is drawn at `path`. One on the app itself
     * finds any window that is up, and one that is leaving too.
     */
    reaches: (path: string, drawn: Drawn) =>
      drawn.parts.some((p) => p.props.native && path.startsWith(p.path)) ||
      over(null).every((w) => w.at === "going" && touches === "let through"),
    /** A swipe down, which an iPhone only asks about (`onRequestClose`). */
    swipe: (name: string) => (named(name).props.onRequestClose as () => void)(),
  };
}
