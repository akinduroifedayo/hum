// Timing probe for the review only (#1693). Same file in both builds.
let t0: number | null = null;
let out: Record<string, number> = {};
export const DRAFT = "Palletizer gripper drops cartons";
export const start = () => {
  t0 = performance.now();
  out = {};
};
/** The time, from the press, of the second frame after this commit. */
export const mark = (name: string, then?: () => void) =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (t0 !== null && !(name in out)) out[name] = performance.now() - t0;
      then?.();
    }),
  );
export const send = (build: string) => {
  void fetch("http://127.0.0.1:41768/__t", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ build, ...out }),
  });
  t0 = null;
};
