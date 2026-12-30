/** The least a toast needs (DESIGN.md), and the gap it keeps on each side. */
const LEAST = 44;
const GAP = 4;
/** A row of what scrolls that stays in view between a pinned head and foot. */
const ROW = 44;

/**
 * Finds a toast its place on an approval, for approvals.css. It lies over what
 * scrolls, between the head and the buttons, so it moves nothing and hides no
 * control. A toast's words can be any length, so it takes at most that room and
 * they scroll inside it. Where a window has no such room the head still stays
 * clear, and the page can scroll its buttons out from under the toast.
 *
 * What opens over the page has its own such place: Ask Hum between its head and
 * its question or, on a short window, over the note under that question. Never
 * past its end, where the tabs are: it scrolls the question clear instead. A
 * dialog has it above itself or, on a short window, under its Close.
 */
export function toastRoom(sheet: HTMLElement | null) {
  const shell = sheet?.closest<HTMLElement>(".shell");
  const page = shell?.querySelector<HTMLElement>(
    ":scope > .shell-toast-region",
  );
  if (!sheet || !shell || !page) return;
  const part = (name: string) => shell.querySelector<HTMLElement>(name);

  /** Where what is in front keeps its head and its buttons, down the window. */
  const between = () => {
    const area = sheet.getBoundingClientRect();
    const front = part("dialog[open]") ?? part(".ask-panel");
    if (front) {
      // It may still be sliding in, so its own offsets say where it will be.
      const frame = front.offsetParent as HTMLElement | null;
      const top = front.offsetTop + (frame?.offsetTop ?? 0);
      const dialog = front.matches("dialog");
      // A short Ask Hum may be scrolled.
      const from =
        front.getBoundingClientRect().top - (dialog ? 0 : front.scrollTop);
      const edge = (name: string, side: "top" | "bottom") => {
        const box = front.querySelector(name)?.getBoundingClientRect();
        return box && top + box[side] - from;
      };
      if (dialog && top >= LEAST + 2 * GAP)
        return { head: 0, foot: top, end: top, pinned: false };
      const end = dialog ? innerHeight : area.bottom;
      const head =
        edge(dialog ? ".site-form-close" : ".ask-head", "bottom") ?? top;
      const foot =
        (dialog
          ? edge(".at-dialog-head", "bottom")
          : edge(".ask-form", "top")) ?? end;
      const question = edge(".ask-composer", "bottom");
      if (question && foot - head < LEAST + 2 * GAP + ROW) {
        const low = Math.min(question + LEAST + GAP, end);
        return {
          head: low - LEAST - GAP,
          foot: low + GAP,
          end: low + GAP,
          pinned: false,
          scrolls: question + LEAST > low,
        };
      }
      return { head, foot, end, pinned: !!question };
    }
    const foot = part(".apv-foot");
    const dock = part(".apv-ask-dock");
    const bar = part(".ask-frame:not(.is-docked) > .ask-pill");
    const pinned = !!foot && getComputedStyle(foot).position === "sticky";
    // Unpinned, only its buttons count, from where they are at the page's end.
    const from = (pinned ? null : part(".apv-foot-actions")) ?? foot;
    const last = dock?.offsetHeight ? dock : foot;
    const under =
      from && last
        ? last.getBoundingClientRect().bottom - from.getBoundingClientRect().top
        : 0;
    // Ask Hum's bar floats over the page, beside its buttons or under them.
    const end = bar ? bar.getBoundingClientRect().top : area.bottom;
    return {
      head: area.top + (part(".inbox-pushed-head")?.offsetHeight ?? 0),
      foot: Math.min(area.bottom - under, end),
      end,
      pinned,
    };
  };

  const set = (name: string, px: number) =>
    shell.style.setProperty(name, `${Math.round(px)}px`);
  const names = [
    "--toast-room",
    "--toast-low",
    "--toast-most",
    "--toast-work",
    "--toast-end",
  ];
  /**
   * Puts an open Ask Hum back as it was before it scrolled for a toast, or its
   * head would stay out of view. Its answer scrolls by itself, and stays.
   */
  const settle = () => {
    const panel = part(".ask-panel");
    if (!panel) return;
    panel.scrollTop = 0;
    panel
      .querySelector(".ask-form :focus")
      ?.scrollIntoView({ block: "nearest" });
  };

  let shown = false;
  /** Where the room under the toast ends, down the window. */
  let limit = 0;
  const place = () => {
    const { head, foot, end, pinned, scrolls } = between();
    limit = end;
    const fits = foot - head >= LEAST + 2 * GAP;
    const low = (fits ? foot : end) - GAP;
    set("--toast-low", innerHeight - low);
    set("--toast-most", Math.max(LEAST, low - head - GAP - (pinned ? ROW : 0)));
    const height = page.offsetHeight;
    const room = height && height + 2 * GAP;
    set("--toast-room", height);
    set("--toast-work", pinned ? room : 0);
    set("--toast-end", fits && !scrolls ? 0 : room);
    if (shown && !height) settle();
    shown = height > 0;
    clear();
  };

  /** Scrolls keyboard focus out from under the toast, the nearest way. */
  const clear = () => {
    const panel = part(".ask-panel");
    const at = (panel ?? sheet).querySelector<HTMLElement>(":focus-visible");
    if (!at || !page.offsetHeight) return;
    const answer = panel && at.closest<HTMLElement>(".ask-body");
    const front = answer ?? panel ?? sheet;
    const box = at.getBoundingClientRect();
    const over = page.getBoundingClientRect();
    if (
      box.bottom <= over.top ||
      box.top >= over.bottom ||
      box.right <= over.left ||
      box.left >= over.right
    )
      return;
    // Half a question is enough to go on typing in, and its head stays put.
    if (panel && !answer && over.top - box.top > box.height / 2) return;
    const area = front.getBoundingClientRect();
    const head = panel ? null : part(".inbox-pushed-head");
    const top =
      area.top +
      (head &&
      !head.contains(at) &&
      getComputedStyle(head).position === "sticky"
        ? head.offsetHeight
        : 0);
    const up = box.bottom + GAP - over.top;
    const down = over.bottom + GAP - box.top;
    const below = over.bottom + GAP + box.height <= limit;
    if (box.top - up < top && below && down <= front.scrollTop)
      front.scrollTop -= down;
    else front.scrollTop += Math.min(up, box.top - top);
  };
  // The browser scrolls to a new focus itself first.
  let frame = 0;
  const onFocus = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(clear);
  };

  const resize = new ResizeObserver(place);
  // Ask Hum and a dialog open and close beside the page.
  const front = new MutationObserver(() => watch());
  const watch = () => {
    resize.disconnect();
    for (const node of [
      page,
      sheet,
      part(".apv-foot"),
      part("dialog[open]") ?? part(".ask-panel"),
      part(".ask-form"),
    ])
      if (node) resize.observe(node);
    place();
  };
  front.observe(shell, { childList: true });
  sheet.addEventListener("focusin", onFocus);
  watch();
  return () => {
    cancelAnimationFrame(frame);
    front.disconnect();
    resize.disconnect();
    sheet.removeEventListener("focusin", onFocus);
    for (const name of names) shell.style.removeProperty(name);
    settle();
  };
}
