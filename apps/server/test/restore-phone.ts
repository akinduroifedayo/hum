import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { type SessionView, SYNC_IDENTITY_HEADER } from "@hum/session";
import {
  DeviceStore,
  httpTransport,
  type ReadPart,
  SyncEngine,
} from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { authApi } from "../../mobile/src/auth/api.ts";
import {
  type AppState,
  initialState,
  reduce,
} from "../../mobile/src/auth/machine.ts";
import { newProfile } from "../../mobile/src/auth/profile.ts";
import { phoneStorage } from "../../mobile/src/auth/saved.ts";
import { settledLoss } from "../../mobile/src/auth/session-loss.ts";
import { documentsApi } from "../../mobile/src/documents/api.ts";
import {
  type NoteShelf,
  offlineDocumentNotes,
} from "../../mobile/src/documents/offline-notes.ts";
import { syncLane } from "../../mobile/src/sync/lane.ts";
import type { Restored } from "./restore-stack.ts";
import { PASSWORD } from "./sync-harness.ts";

type Send = (url: string, init: RequestInit) => Promise<Response>;
/** A Hum a phone reaches, in this process or at an address. */
export interface Hum {
  url: string;
  send: Send;
}

const readPart: ReadPart = async (path, offset, length) => {
  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(
      Buffer.alloc(length),
      0,
      length,
      offset,
    );
    return new Uint8Array(buffer.subarray(0, bytesRead));
  } finally {
    await file.close();
  }
};

interface Credentials {
  token: string;
  identity?: string | undefined;
}

/**
 * A person's phone: one device id and one store, whichever Hum it is signed in
 * to. As in the app, a sign-in hands the store that Hum's identity.
 */
export class Phone {
  readonly person: { id: string; email: string };
  readonly device_id = randomUUID();
  store: DeviceStore;
  engine: SyncEngine;
  /** Every path asked for since the last sign-in. */
  calls: string[] = [];
  credentials: Credentials = { token: "" };
  /** What Hum's address leads to now. */
  hum: Hum;
  private readonly path: string;

  constructor(dir: string, person: Phone["person"], hum: Hum) {
    this.person = person;
    this.hum = hum;
    this.path = join(dir, `${this.device_id}.sqlite`);
    this.store = DeviceStore.open(nodeSqliteDriver(this.path));
    this.engine = this.connect();
  }

  /** What the network does to a call; a throw is a lost connection. */
  wire = (_path: string, go: () => Promise<Response>) => go();

  private send = (path: string, init: RequestInit) => {
    const { hum } = this;
    this.calls.push(path);
    return this.wire(path, () => hum.send(`${hum.url}${path}`, init));
  };

  private connect() {
    const { token, identity } = this.credentials;
    const transport = httpTransport({
      baseUrl: "",
      token: () => token,
      fetch: this.send,
      ...(identity && { syncIdentity: identity }),
    });
    return new SyncEngine(this.store, transport, 50, { transport, readPart });
  }

  async ask(
    method: string,
    path: string,
    body?: unknown,
    { token, identity } = this.credentials,
  ) {
    const res = await this.send(path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token && { authorization: `Bearer ${token}` }),
        ...(token && identity && { [SYNC_IDENTITY_HEADER]: identity }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  /** Stops the app and opens it again. */
  reopen() {
    this.store.close();
    this.store = DeviceStore.open(nodeSqliteDriver(this.path));
    this.engine = this.connect();
  }

  /** A file as Hum serves it. */
  async download(path: string) {
    const res = await this.send(path, {
      headers: { authorization: `Bearer ${this.credentials.token}` },
    });
    assert.equal(res.status, 200);
    return Buffer.from(await res.arrayBuffer());
  }

  /** `old`: a phone app from before Hum gave out identities. */
  async signIn({ link, old }: { link?: string; old?: boolean } = {}) {
    const { status, body } = await this.ask(
      "POST",
      link ? `/api/links/${link}` : "/api/auth/sign-in",
      {
        ...(!link && { email: this.person.email }),
        password: PASSWORD,
        client: "phone",
        device_id: this.device_id,
      },
      { token: "" },
    );
    assert.equal(status, 200, JSON.stringify(body));
    const view = body as SessionView & { token: string };
    assert.equal(view.person.id, this.person.id);
    assert.ok(view.sync_identity);
    if (!old) this.store.beginSession(view.sync_identity);
    this.credentials = {
      token: view.token,
      identity: old ? undefined : view.sync_identity,
    };
    this.engine = this.connect();
    this.calls = [];
    const { token: _, ...session } = view;
    return session;
  }
}

/**
 * The app around a phone's store, run from the app's own modules as `App.tsx`
 * and `SignedIn.tsx` run them: what it keeps between launches, the screen it
 * shows, and its sync and queued document notes while someone is signed in.
 */
export function appOn(p: Phone, view: SessionView, files: NoteShelf) {
  const secure = new Map<string, string>([["hum.device-id", p.device_id]]);
  let saved: string | null = null;
  const storage = phoneStorage(
    {
      get: async (key) => secure.get(key) ?? null,
      set: async (key, value) => void secure.set(key, value),
      delete: async (key) => void secure.delete(key),
    },
    {
      get: () => saved,
      set: (text) => {
        saved = text;
      },
    },
  );
  const openNotes = () =>
    offlineDocumentNotes(
      files,
      view.person.id,
      () => p.store.access(),
      () => p.store.restorePending(),
    );
  const send: Send = (url, init) => {
    p.calls.push(new URL(url).pathname);
    return fetch(url, init);
  };
  return {
    storage,
    notes: openNotes,
    /** Signed in at `url` with the session the phone holds, as before a restore. */
    signedInAt: (url: string) =>
      storage.saveSignIn(newProfile(url, view), p.credentials.token),
    /** Opens the app and waits until it has shown a screen that stays. */
    async open(): Promise<AppState> {
      p.reopen();
      let state = reduce(initialState, {
        type: "booted",
        ...(await storage.load()),
        humCloud: "http://hum.test",
      });
      if (state.kind !== "signed-in") return state;
      const { profile, token } = state;
      const syncIdentity = profile.view.sync_identity;
      assert.ok(syncIdentity);
      const api = documentsApi(profile.server, token, {
        fetch: send,
        syncIdentity,
      });
      await openNotes().replay(api.note);
      const lost = await new Promise<Parameters<typeof settledLoss>[0]>(
        (onLost, reject) => {
          syncLane({
            syncIdentity,
            store: p.store,
            transport: httpTransport({
              baseUrl: profile.server,
              token: () => token,
              fetch: send,
              syncIdentity,
            }),
            readPart,
            linkUp: true,
            active: true,
            onStatus: () => {},
            onSynced: () => reject(new Error("the phone synced")),
            onLost: (error) =>
              error === "guest_access_ended"
                ? reject(new Error(error))
                : onLost(error),
          }).sync();
        },
      );
      const hum = authApi(profile.server, { fetch: send });
      const error = await settledLoss(lost, profile, token, hum);
      state = reduce(state, { type: "session-lost", error });
      assert.ok("profile" in state && state.profile);
      storage.saveProfile(state.profile);
      await storage.forgetToken();
      return state;
    },
  };
}

/**
 * Signs a phone in to a restored Hum. Only the restoring Admin has a password
 * there; anyone else gets a reset link from them.
 */
export async function signInAgain(p: Phone, { url, admin }: Restored) {
  const issued = await admin.send("POST", `people/${p.person.id}/link`);
  assert.equal(issued.status, 200, JSON.stringify(issued.body));
  const { link } = issued.body as { link: { token: string } };
  p.hum = { url, send: fetch };
  await p.signIn({ link: link.token });
}
