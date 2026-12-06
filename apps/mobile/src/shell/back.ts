/**
 * Who gets Android Back (#192, #246, #248). Each screen that answers Back
 * takes a place when it first renders: parents render before their children
 * and a screen opened later renders after the ones under it, so the highest
 * live place is the screen on top. Back goes there, whenever its handler was
 * last added. A screen that turns its handler off and on, or hands in a new
 * callback, keeps its place. With nothing live, Back is the system's.
 */
export type BackStack = {
  /** A new place, above every place taken before it. */
  place(): number;
  /** Answer Back at `place` with `onBack` until the returned remove runs. */
  open(place: number, onBack: () => void): () => void;
  /** Back was pressed: true when a screen took it, false for the system. */
  back(): boolean;
};

export function createBackStack(): BackStack {
  let next = 0;
  const live = new Map<object, { place: number; onBack: () => void }>();
  return {
    place: () => ++next,
    open(place, onBack) {
      const key = {};
      live.set(key, { place, onBack });
      return () => {
        live.delete(key);
      };
    },
    back() {
      let top: { place: number; onBack: () => void } | null = null;
      for (const entry of live.values())
        if (top === null || entry.place >= top.place) top = entry;
      if (top === null) return false;
      top.onBack();
      return true;
    },
  };
}
