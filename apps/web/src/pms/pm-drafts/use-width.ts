import { useEffect, useState } from "react";

/** DESIGN.md, AI PM drafts › Responsive: `1280px` and up, `768` to `1279px`, below `768px`. */
export type PmDraftWidth = "wide" | "middle" | "narrow";

const NARROW = "(width < 768px)";
const MIDDLE = "(width < 1280px)";

function widthNow(): PmDraftWidth {
  if (typeof window === "undefined" || !window.matchMedia) return "wide";
  if (window.matchMedia(NARROW).matches) return "narrow";
  return window.matchMedia(MIDDLE).matches ? "middle" : "wide";
}

export function useWidth(): PmDraftWidth {
  const [width, setWidth] = useState(widthNow);
  useEffect(() => {
    if (!window.matchMedia) return;
    const queries = [window.matchMedia(NARROW), window.matchMedia(MIDDLE)];
    const sync = () => setWidth(widthNow());
    for (const mq of queries) mq.addEventListener("change", sync);
    return () => {
      for (const mq of queries) mq.removeEventListener("change", sync);
    };
  }, []);
  return width;
}
