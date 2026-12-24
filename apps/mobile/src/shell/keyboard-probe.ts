// LOCAL MEASUREMENT ONLY. Never pushed, never merged.
import { Keyboard, TextInput } from "react-native";

type Mode = "asis" | "noanim" | "again";
export const probe: { mode: Mode } = { mode: "asis" };

export function say(what: string, data: object = {}): void {
  fetch("http://127.0.0.1:5398/", {
    method: "POST",
    body: JSON.stringify({ at: Math.round(performance.now()), what, ...data }),
  })
    .then((r) => r.text())
    .then((m) => {
      probe.mode = m.trim() as Mode;
    })
    .catch(() => {});
}
setInterval(() => say("mode"), 1000);

const n = (v: number) => Math.round(v * 10) / 10;
for (const name of [
  "keyboardWillShow",
  "keyboardDidShow",
  "keyboardWillHide",
] as const)
  Keyboard.addListener(name, (e) => {
    say(name, { top: n(e.endCoordinates.screenY), ms: e.duration });
    if (name === "keyboardDidShow")
      setTimeout(
        () =>
          TextInput.State.currentlyFocusedInput()?.measureInWindow(
            (_x, y, _w, h) =>
              say("field at rest, by its window", {
                from: n(y),
                to: n(y + h),
              }),
          ),
        700,
      );
  });

/** What a scroll view says about itself: these four come from UIScrollView. */
export function moved(
  where: string,
  e: {
    nativeEvent: {
      contentOffset: { y: number };
      layoutMeasurement: { height: number };
      contentSize: { height: number };
      contentInset: { bottom: number };
    };
  },
): void {
  const v = e.nativeEvent;
  say("scroll", {
    where,
    y: n(v.contentOffset.y),
    body: n(v.layoutMeasurement.height),
    content: n(v.contentSize.height),
    inset: n(v.contentInset.bottom),
    furthest: n(
      v.contentSize.height - v.layoutMeasurement.height + v.contentInset.bottom,
    ),
  });
}
