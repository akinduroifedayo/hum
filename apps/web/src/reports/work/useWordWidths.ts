import { useCallback, useEffect, useLayoutEffect, useState } from "react";

/** Words on the page, as the class they are drawn in and what they say. */
export type Words = readonly [className: string, text: string];
const keyOf = ([className, text]: Words) => `${className} ${text}`;

/**
 * How wide words are in `box`'s own font, measured before they are drawn.
 * It is 0 until they have been. They are measured again when words there change
 * size: by a text zoom or a setting, or once a font has loaded.
 */
export function useWordWidths(box: HTMLElement | null, words: Words[]) {
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(new Map());
  const wanted = [
    ...new Map(words.map((each) => [keyOf(each), each])).values(),
  ];
  useLayoutEffect(() => {
    const unknown = wanted.filter((each) => !widths.has(keyOf(each)));
    if (!box || unknown.length === 0) return;
    const probe = document.createElement("span");
    probe.style.visibility = "hidden";
    box.appendChild(probe);
    const found = new Map(widths);
    for (const each of unknown) {
      [probe.className, probe.textContent] = each;
      found.set(keyOf(each), probe.getBoundingClientRect().width);
    }
    box.removeChild(probe);
    setWidths(found);
  });
  useEffect(() => {
    const { fonts } = document;
    const again = () => setWidths(new Map());
    fonts?.addEventListener("loadingdone", again);
    return () => fonts?.removeEventListener("loadingdone", again);
  }, []);
  useEffect(() => {
    if (!box) return;
    // As small as any word there, so what makes words larger starts with it.
    const sample = document.createElement("span");
    sample.className = "wkr-sample";
    sample.textContent = "0".repeat(20);
    box.appendChild(sample);
    const width = () => sample.getBoundingClientRect().width;
    let was = width();
    const watch = new ResizeObserver(() => {
      if (width() === was) return;
      was = width();
      setWidths(new Map());
    });
    watch.observe(sample);
    return () => {
      watch.disconnect();
      box.removeChild(sample);
    };
  }, [box]);
  return useCallback(
    (...each: Words) => widths.get(keyOf(each)) ?? 0,
    [widths],
  );
}
