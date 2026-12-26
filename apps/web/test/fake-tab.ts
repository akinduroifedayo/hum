/**
 * A browser tab's session history: entries with an address and a cloned
 * state. A page that mounts again on the same tab has been reloaded.
 */
export function fakeTab({ navigation = true, start = "/" } = {}) {
  type Entry = { key: string; url: string; state: unknown };
  let keys = 0;
  const entry = (url: string, state: unknown): Entry => ({
    key: `k${keys++}`,
    url,
    state: structuredClone(state),
  });
  let entries = [entry(start, null)];
  let index = 0;
  let pops = 0;
  const now = () => entries[index] as Entry;
  const go = (delta: number) => {
    if (!entries[index + delta] || delta === 0) return;
    index += delta;
    pops += 1;
    page.dispatchEvent(
      Object.assign(new Event("popstate"), { state: now().state }),
    );
  };
  const history = {
    scrollRestoration: "auto",
    get state() {
      return now().state;
    },
    pushState(state: unknown, _: string, url?: string) {
      entries = [
        ...entries.slice(0, index + 1),
        entry(url ?? now().url, state),
      ];
      index += 1;
    },
    replaceState(state: unknown, _: string, url?: string) {
      Object.assign(now(), {
        state: structuredClone(state),
        url: url ?? now().url,
      });
    },
    back: () => go(-1),
  };
  const page = Object.assign(new EventTarget(), {
    innerWidth: 1280,
    history,
    location: {
      origin: "https://hum.example.test",
      hash: "",
      get search() {
        return new URL(now().url, "https://hum.example.test").search;
      },
    },
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    ...(navigation && {
      navigation: {
        get currentEntry() {
          return { index };
        },
        get canGoForward() {
          return index < entries.length - 1;
        },
        entries: () => entries,
        traverseTo(key: string) {
          queueMicrotask(() =>
            go(entries.findIndex((e) => e.key === key) - index),
          );
          return { committed: Promise.resolve(), finished: Promise.resolve() };
        },
      },
    }),
  });
  Object.assign(globalThis, { window: page, history });
  return {
    go,
    get pops() {
      return pops;
    },
    /** Every entry's address, with the tab's own marked. */
    get urls() {
      return entries.map(({ url }, i) => (i === index ? `>${url}` : url));
    },
  };
}
