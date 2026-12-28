import { sha256Hex } from "@hum/sync";
import { newDeviceId as newGeneration } from "../auth/device-id.ts";
import { type PeopleList, parsePeopleList } from "./api.ts";

export interface SavedPeople {
  view: PeopleList;
  at: number;
}

interface Scope {
  server: string;
  personId: string;
  organisationId: string;
  deviceId: string;
}

interface File {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): void;
  getAllKeysSync(): string[];
}

interface Authority {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

// SecureStore keys have a restricted alphabet and can be visible in preferences.
const slot = (key: string) =>
  `hum.people.${sha256Hex(new TextEncoder().encode(key))}`;

export interface PeopleCache {
  current(siteId: string): boolean;
  retain(sites: string[]): void;
  suspend(siteId: string): (() => void) | null;
  forget(siteId: string): void;
  read(siteId: string): SavedPeople | null;
  save(siteId: string, list: SavedPeople): void;
}

const prefix = (server: string, personId: string) =>
  `people:${JSON.stringify([server, personId])}:`;

/** Only parsed list fields go to disk. Detail pages and links stay in memory. */
export function peopleShelf(open: () => File, authority: Authority) {
  const cleared = new Map<string, number>();
  const pending = new Set<string>();

  function remove(key: string) {
    try {
      open().removeItemSync(key);
    } catch {
      // A fenced row can be cleaned up on the next read.
    }
  }

  function publish(key: string, value: string) {
    const address = slot(key);
    authority.set(address, value);
    // A normal return alone doesn't even establish same-process visibility.
    if (authority.get(address) !== value)
      throw new Error("SecureStore mismatch");
    pending.delete(key);
  }

  function deny(key: string) {
    // Do this synchronously before cleanup or notifying any screen. If both
    // stores fail, keep refusing reads and retry while this process lives.
    pending.add(key);
    try {
      publish(key, "denied");
    } catch {
      // A failed DELETE need not prevent replacing the data with an empty value.
      try {
        open().setItemSync(key, "");
      } catch {
        // Still try deletion independently.
      }
    }
    remove(key);
  }

  function prune(owner: string, keep: Set<string>) {
    try {
      const file = open();
      for (const key of file.getAllKeysSync()) {
        if (key.startsWith(owner) && !keep.has(key)) deny(key);
      }
    } catch {
      // A storage failure must never prevent sign-out.
    }
  }
  return {
    clear(server: string, personId: string) {
      const owner = prefix(server, personId);
      cleared.set(owner, (cleared.get(owner) ?? 0) + 1);
      prune(owner, new Set());
    },
    cache({ server, personId, organisationId, deviceId }: Scope): PeopleCache {
      const owner = prefix(server, personId);
      const generation = cleared.get(owner);
      const key = (siteId: string) =>
        owner + JSON.stringify([organisationId, deviceId, siteId]);
      let allowed: Set<string> | undefined;
      const current = (siteId: string) =>
        generation === cleared.get(owner) &&
        (allowed === undefined || allowed.has(siteId));
      return {
        current,
        retain(sites) {
          if (generation !== cleared.get(owner)) return;
          allowed = new Set(sites);
          prune(owner, new Set(sites.map(key)));
        },
        // Replace the grant-bearing row before dispatch. If both stores stop
        // accepting writes after a refusal, nothing can record that new fact.
        // A crash while waiting therefore costs just this site's offline list.
        suspend(siteId) {
          if (!current(siteId)) return null;
          const name = key(siteId);
          try {
            const file = open();
            const previous = file.getItemSync(name);
            const marker = `checking:${newGeneration()}`;
            file.setItemSync(name, marker);
            if (file.getItemSync(name) !== marker) return null;
            return () => {
              if (!current(siteId) || pending.has(name)) return;
              try {
                if (file.getItemSync(name) !== marker) return;
                if (previous && !previous.startsWith("checking:"))
                  file.setItemSync(name, previous);
                else remove(name);
              } catch {
                // Leave the interrupted check closed.
              }
            };
          } catch {
            return null;
          }
        },
        forget(siteId) {
          if (!current(siteId)) return;
          deny(key(siteId));
        },
        read(siteId) {
          if (!current(siteId)) return null;
          const name = key(siteId);
          if (pending.has(name)) {
            deny(name);
            return null;
          }
          try {
            const text = open().getItemSync(name);
            if (!text) return null;
            if (text.startsWith("checking:")) {
              remove(name);
              return null;
            }
            const grant = authority.get(slot(name));
            if (grant === "denied") {
              remove(name);
              return null;
            }
            if (!grant) return null;
            const body = JSON.parse(text);
            if (
              body.key !== name ||
              body.grant !== grant ||
              typeof body.at !== "number"
            )
              return null;
            return { at: body.at, view: parsePeopleList(body.view) };
          } catch {
            return null;
          }
        },
        save(siteId, { view, at }) {
          if (!current(siteId)) return;
          try {
            const clean = parsePeopleList(view);
            for (const person of clean.people) person.link = null;
            // Publish only after the replacement is on disk. An interrupted
            // save can leave a cache miss but cannot authorize the old row.
            const name = key(siteId);
            const grant = newGeneration();
            open().setItemSync(
              name,
              JSON.stringify({ key: name, grant, at, view: clean }),
            );
            publish(name, grant);
          } catch {
            this.forget(siteId);
          }
        },
      };
    },
  };
}
