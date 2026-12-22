import {
  isDeviceId,
  type RequestReadMarks,
  requestReadMarks,
  type SessionView,
} from "@hum/session";

/** The part of `Storage` this browser's memory needs. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** What this browser keeps after a sign-in, for the next sign-in sheet. */
export interface Remembered {
  organisation: string;
  email: string;
  name: string;
}

const DEVICE_KEY = "hum.device_id";
const REMEMBERED_KEY = "hum.last_sign_in";
const LAST_SITE_KEY = "hum.last_site";

export function memoryStore(): KeyValueStore {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function read(store: KeyValueStore, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function write(store: KeyValueStore, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    // A browser that refuses storage still signs in; it just forgets.
  }
}

/** This browser's device id, made once and kept. */
export function deviceId(
  store: KeyValueStore,
  newId: () => string = () => crypto.randomUUID(),
): string {
  const kept = read(store, DEVICE_KEY);
  if (isDeviceId(kept)) return kept;
  const id = newId();
  write(store, DEVICE_KEY, id);
  return id;
}

export function readRemembered(store: KeyValueStore): Remembered | null {
  const raw = read(store, REMEMBERED_KEY);
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { organisation, email, name } = value as Record<string, unknown>;
    return typeof organisation === "string" &&
      typeof email === "string" &&
      typeof name === "string"
      ? { organisation, email, name }
      : null;
  } catch {
    return null;
  }
}

export function saveRemembered(
  store: KeyValueStore,
  remembered: Remembered,
): void {
  write(store, REMEMBERED_KEY, JSON.stringify(remembered));
}

export function readLastSite(store: KeyValueStore): string | null {
  return read(store, LAST_SITE_KEY);
}

export function saveLastSite(store: KeyValueStore, siteId: string): void {
  write(store, LAST_SITE_KEY, siteId);
}

/** Which updates to their own requests this person has seen in this browser (#1309). */
export function webRequestReadMarks(
  store: KeyValueStore,
  server: string,
  personId: string,
): RequestReadMarks {
  return requestReadMarks(
    {
      get: (key) => read(store, key),
      set: (key, value) => write(store, key, value),
    },
    server,
    personId,
  );
}

export function rememberedFrom(view: SessionView): Remembered {
  return {
    organisation: view.organisation.name,
    email: view.person.email,
    name: view.person.name,
  };
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}
