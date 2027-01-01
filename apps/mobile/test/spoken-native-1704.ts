import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { humTheme } from "@hum/tokens";
import { type Drawn, h, mount } from "./render-bar.ts";

// What a phone's own view says for a `Press`, as React Native 0.88.1 keeps it.
// It is a copy of the rules read in RN's source, not RN itself, and it knows
// nothing of when TalkBack or VoiceOver reads the view.

type Platform = "ios" | "android";
type State = Record<string, unknown>;
type Sent = { accessibilityLabel?: unknown; accessibilityState?: State };

/** Pressable.js and View.js: `disabled` wins, and every key is there. */
const pressable = (props: Record<string, unknown>): Sent => {
  const state = (props.accessibilityState ?? {}) as State;
  return {
    accessibilityLabel: props.accessibilityLabel,
    accessibilityState: {
      busy: state.busy,
      checked: state.checked,
      disabled: props.disabled ?? state.disabled,
      expanded: state.expanded,
      selected: state.selected,
    },
  };
};
/** JSIDynamic.cpp: a key that is `undefined` never leaves JavaScript. */
const crossing = (state: State = {}) =>
  Object.fromEntries(Object.entries(state).filter(([, v]) => v !== undefined));

/** BaseViewManager.java: the view keeps its words until something sets them. */
class AndroidView {
  words = "";
  enabled = true;
  private label: unknown;
  private state: State = {};
  private readonly order: (keyof Sent)[];
  /** Props are set in the map's own order, which no one promises. */
  constructor(order: (keyof Sent)[]) {
    this.order = order;
  }
  update(changed: Sent) {
    for (const key of this.order) {
      if (!(key in changed)) continue;
      if (key === "accessibilityLabel") {
        this.label = changed.accessibilityLabel;
        this.describe();
        continue;
      }
      this.state = crossing(changed.accessibilityState);
      this.enabled = this.state.disabled !== true;
      // Only these two write the description again.
      if ("busy" in this.state || "expanded" in this.state) this.describe();
    }
  }
  private describe() {
    this.words = [this.label, this.state.busy === true && "busy"]
      .filter(Boolean)
      .join(", ");
  }
}

/** RCTViewComponentView.mm: worked out from the props each time it is asked. */
class IosView {
  words = "";
  enabled = true;
  private now: Sent = {};
  update(changed: Sent) {
    this.now = { ...this.now, ...changed };
    const state = crossing(this.now.accessibilityState);
    this.enabled = state.disabled !== true;
    this.words = [
      this.now.accessibilityLabel,
      state.expanded === true && "expanded",
      state.busy === true && "busy",
    ]
      .filter(Boolean)
      .join(", ");
  }
}

/** One button on the phone, drawn by the shipped `Press` for as long as it is up. */
export function nativeButton(platform: Platform) {
  const press = mount(
    {
      platform,
      fontScale: 1,
      width: 375,
      sync: { kind: "synced", ago: "just-now" },
    },
    "shell/ui.tsx",
    "Press",
    {
      InertContext: { current: false },
      AnimatedPressable: ({ style: _, ...props }: Record<string, unknown>) =>
        h("Pressable", props),
      Animated: {
        Value: class {
          stopAnimation() {}
          setValue() {}
        },
      },
      useShell: () => ({ reduceMotion: true, colors: humTheme.light }),
    },
  );
  const views =
    platform === "ios"
      ? [new IosView()]
      : [
          new AndroidView(["accessibilityLabel", "accessibilityState"]),
          new AndroidView(["accessibilityState", "accessibilityLabel"]),
        ];
  let last: Sent = {};
  return {
    show(props: Record<string, unknown>) {
      const frames: Drawn[] = press.show(() => ({ ...props, children: null }));
      const host = frames.at(-1)?.parts.find((p) => p.type === "Pressable");
      assert.ok(host);
      const next = pressable(host.props);
      // React sends only what changed.
      const changed = Object.fromEntries(
        Object.entries(next).filter(
          ([key, value]) => !isDeepStrictEqual(value, last[key as keyof Sent]),
        ),
      );
      last = next;
      for (const view of views) view.update(changed);
      for (const frame of frames) frame.root.freeRecursive();
    },
    /** Its words, then `off` when it can't be pressed. Every order must agree. */
    says() {
      const said = views.map((v) => (v.enabled ? v.words : `${v.words} (off)`));
      assert.equal(new Set(said).size, 1, `by order set: ${said.join(" | ")}`);
      return said[0];
    },
    unmount: () => press.unmount(),
  };
}
