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

export interface PeopleCache {
  current(siteId: string): boolean;
  retain(sites: string[]): void;
  forget(siteId: string): void;
  read(siteId: string): SavedPeople | null;
  save(siteId: string, list: SavedPeople): void;
}

const prefix = (server: string, personId: string) =>
  `people:${JSON.stringify([server, personId])}:`;

/** Only parsed list fields go to disk. Detail pages and links stay in memory. */
export function peopleShelf(open: () => File) {
  const cleared = new Map<string, number>();
  function prune(owner: string, keep: Set<string>) {
    try {
      const file = open();
      for (const key of file.getAllKeysSync()) {
        if (key.startsWith(owner) && !keep.has(key)) file.removeItemSync(key);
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
        forget(siteId) {
          if (!current(siteId)) return;
          try {
            open().removeItemSync(key(siteId));
          } catch {
            // Access still ends when storage is unavailable.
          }
        },
        read(siteId) {
          if (!current(siteId)) return null;
          try {
            const text = open().getItemSync(key(siteId));
            if (!text) return null;
            const body = JSON.parse(text);
            if (body.key !== key(siteId) || typeof body.at !== "number")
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
            open().setItemSync(
              key(siteId),
              JSON.stringify({ key: key(siteId), at, view: clean }),
            );
          } catch {
            this.forget(siteId);
          }
        },
      };
    },
  };
}
