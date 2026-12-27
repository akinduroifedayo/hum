import type { ImportSupply, ImportSupplyProblem } from "@hum/session";
import type { ImportApi } from "./import-api.ts";

/** A file as the picker gave it. Its path tells two of one name apart. */
export interface PickedFile {
  path: string;
  zip: boolean;
  file: Blob;
}

export type SupplyProblem = ImportSupplyProblem | "no_connection" | "failed";

export interface SupplyState {
  /** What a preview or an import sends with the files. Only what Hum holds. */
  attachments: ImportSupply | undefined;
  /** Grows with every change to what Hum holds, so the preview is asked again. */
  revision: number;
  total: number;
  sent: number;
  sending: boolean;
  failed: number;
  /** Why the first of the failed ones wasn't sent. */
  problem: SupplyProblem | null;
}

export const noSupply: SupplyState = {
  attachments: undefined,
  revision: 0,
  total: 0,
  sent: 0,
  sending: false,
  failed: 0,
  problem: null,
};

interface Item extends PickedFile {
  state: "waiting" | "sending" | "sent" | SupplyProblem;
}

const settled: readonly string[] = ["waiting", "sending", "sent"];
const keyOf = ({ path, zip }: Pick<PickedFile, "path" | "zip">) =>
  JSON.stringify([zip, path]);
const atOnce = 4;

/** The photos and documents beside one import, from the first pick until it runs. */
export type Supply = ReturnType<typeof createSupply>;

export function createSupply(
  api: Pick<ImportApi, "attach" | "detach">,
  siteId: string,
  onLost: (error: string) => void,
) {
  let id = crypto.randomUUID() as string;
  let items = new Map<string, Item>();
  let stop = new AbortController();
  const running = new Set<string>();
  /** The site's limit, once Hum has said it: a larger file sends only its size. */
  let limit = Number.POSITIVE_INFINITY;
  let state = noSupply;
  const listeners = new Set<() => void>();

  function changed(held = false) {
    const all = [...items.values()];
    const sent = all.filter((i) => i.state === "sent").length;
    const failed = all.filter((i) => !settled.includes(i.state));
    state = {
      attachments: sent > 0 ? { id, files: sent } : undefined,
      revision: state.revision + (held ? 1 : 0),
      total: all.length,
      sent,
      sending: sent + failed.length < all.length,
      failed: failed.length,
      problem: (failed[0]?.state as SupplyProblem | undefined) ?? null,
    };
    for (const listener of listeners) listener();
  }

  async function put(item: Item, signal: AbortSignal): Promise<Item["state"]> {
    const stage = id;
    const send = (sized: boolean) =>
      api.attach(siteId, stage, item, sized, signal);
    const sized = !item.zip && item.file.size > limit;
    let result = await send(sized);
    if (signal.aborted) return "failed";
    // The first file over the limit finds it out by being refused.
    if (
      !item.zip &&
      !sized &&
      !result.ok &&
      result.error.error === "attachments" &&
      result.error.problem === "too_large"
    ) {
      result = await send(true);
      if (signal.aborted) return "failed";
    }
    if (result.ok) {
      limit = result.value.max_file_bytes;
      // The limit went up since: Hum wants the bytes after all.
      if (result.value.send) result = await send(false);
    }
    if (result.ok) return result.value.send ? "failed" : "sent";
    const { error } = result;
    if (error.error === "attachments") return error.problem;
    if (error.error === "no_connection") return "no_connection";
    if (!signal.aborted) onLost(error.error);
    return "failed";
  }

  function work() {
    const { signal } = stop;
    for (const [key, item] of items) {
      if (running.size >= atOnce) return;
      if (item.state !== "waiting") continue;
      // A replacement must reach the stage after the previous bytes.
      if (running.has(key)) continue;
      item.state = "sending";
      running.add(key);
      void put(item, signal).then((next) => {
        if (signal.aborted) return;
        running.delete(key);
        // Hum let the others go as well.
        if (next === "gone") return gone();
        // Replaced by a later pick, which waits its turn.
        if (items.get(key) === item) {
          item.state = next;
          changed(next === "sent");
        }
        work();
      });
    }
  }

  function restart() {
    stop.abort();
    stop = new AbortController();
    running.clear();
    id = crypto.randomUUID();
  }

  /** Hum no longer holds them. The files are still here, to send again. */
  function gone() {
    restart();
    for (const item of items.values()) item.state = "gone";
    changed(true);
  }

  function clear() {
    restart();
    items = new Map();
    changed(true);
  }

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    add(files: readonly PickedFile[]) {
      for (const file of files)
        items.set(keyOf(file), { ...file, state: "waiting" });
      if (files.length === 0) return;
      changed();
      work();
    },
    retry() {
      for (const item of items.values())
        if (!settled.includes(item.state)) item.state = "waiting";
      changed();
      work();
    },
    /** Goes on without the files that weren't sent. */
    leaveOut() {
      const left = [...items].filter(([, i]) => !settled.includes(i.state));
      const drop = () => {
        for (const [key, item] of left)
          if (items.get(key) === item) items.delete(key);
        changed(true);
      };
      if (!left.length) return;
      if (!state.attachments) {
        // A lost reply can leave bytes on Hum. Retire the stage locally
        // even offline, and send any unfinished companions on a fresh one.
        const old = id;
        restart();
        for (const item of items.values())
          if (item.state === "sending") item.state = "waiting";
        drop();
        void api.detach(siteId, old);
        work();
        return;
      }
      const { signal } = stop;
      // Hum may hold one whose answer was lost, or an earlier file of its path.
      void api
        .detach(
          siteId,
          id,
          left.map(([, { path, zip }]) => ({ path, zip })),
        )
        .then((result) => {
          if (signal.aborted) return;
          if (result.ok) drop();
          else if (result.error.error === "attachments") gone();
        });
    },
    gone,
    /** Drops everything, here and in Hum. */
    cancel() {
      if (items.size === 0) return;
      void api.detach(siteId, id);
      clear();
    },
    /** An import took them. */
    clear,
  };
}

/** What a folder's picker gives, with each file's place in the folder. */
export const pickedFolder = (files: readonly File[]): PickedFile[] =>
  files.map((file) => ({
    path: file.webkitRelativePath || file.name,
    zip: false,
    file,
  }));

export const pickedZips = (files: readonly File[]): PickedFile[] =>
  files.map((file) => ({ path: file.name, zip: true, file }));
