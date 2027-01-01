import type { GuestsApi } from "../guest-api.ts";
import type { DraftPhoto } from "../requests-model.ts";

/** A photo picked for a job, until a read of the job shows that Hum holds it. */
export interface UnsentPhoto {
  id: string;
  job: string;
  site: string;
  file: File;
  /** When the guest picked it, or tried it again. */
  at: number;
  /** What is sent, once prepared. It has its own id in Hum. */
  photo: DraftPhoto | null;
  /** Being prepared or sent, so it can't be sent again. */
  busy: boolean;
  /** It stopped once, so the guest may try it again. */
  failed: boolean;
  /** Hum took it, and no read has shown it yet. It is never sent again. */
  sent: boolean;
}

export type PhotoOutcome =
  | "sent"
  | "unreachable"
  /** Refused for want of access, which may come back. */
  | "no_access"
  /** The photo itself can't be used. */
  | "unreadable"
  | "too_large"
  | "refused";

/** Hum's reasons that are about the guest, not the photo. */
const NO_ACCESS = ["not_allowed", "not_a_member", "unknown_record"];

/**
 * The photos a signed-in guest picked and no read has shown yet. They are the
 * guest's own, so they outlast the job page they were picked on, and end with
 * the sign-in. An answer settles only the photo it is about. One leaves here
 * when a read settles it, or when the guest was told that it can't be used.
 */
export function createUnsentPhotos({
  now,
  prepare,
  send,
  show,
}: {
  now: () => number;
  prepare: (file: File, id: string) => Promise<DraftPhoto | null>;
  send: GuestsApi["addPhoto"];
  show: (photos: readonly UnsentPhoto[]) => void;
}) {
  let photos: readonly UnsentPhoto[] = [];
  /** Jobs the guest was last found to have lost. */
  const lost = new Set<string>();
  let signIn = 0;
  const set = (next: readonly UnsentPhoto[]) => {
    photos = next;
    show(next);
  };
  const find = (id: string) => photos.find((photo) => photo.id === id);
  const change = (id: string, to: Partial<UnsentPhoto>) =>
    set(photos.map((photo) => (photo.id === id ? { ...photo, ...to } : photo)));
  const drop = (id: string) => set(photos.filter((photo) => photo.id !== id));
  const stop = (id: string, to: Partial<UnsentPhoto> = {}) =>
    change(id, { busy: false, failed: true, ...to });

  /** Null when it was not sent, or its sign-in has ended. */
  const run = async (id: string): Promise<PhotoOutcome | null> => {
    const from = find(id);
    if (!from || from.busy || from.sent) return null;
    change(id, { busy: true, at: now() });
    const mine = signIn;
    const photo =
      from.photo ??
      (await prepare(from.file, crypto.randomUUID()).catch(() => null));
    if (!find(id)) return null;
    if (!photo) {
      stop(id);
      return "unreadable";
    }
    if (lost.has(from.job)) {
      stop(id, { photo });
      return null;
    }
    change(id, { photo });
    const got = await send(from.site, from.job, photo).catch(() => null);
    if (signIn !== mine) return null;
    if (got?.ok) {
      change(id, { busy: false, failed: false, sent: true });
      return "sent";
    }
    // A read already found it in Hum.
    if (!find(id)) return null;
    if (got?.error.error !== "refused") {
      stop(id);
      return "unreachable";
    }
    const { reason } = got.error;
    if (NO_ACCESS.includes(reason)) {
      // Hum repeats a refusal for the same id, even once access is back.
      stop(id, { photo: { ...photo, id: crypto.randomUUID() } });
      return "no_access";
    }
    stop(id);
    return reason === "file_too_large" ? "too_large" : "refused";
  };

  return {
    add(site: string, job: string, file: File) {
      const id: string = crypto.randomUUID();
      set([
        ...photos,
        {
          id,
          job,
          site,
          file,
          at: now(),
          photo: null,
          busy: false,
          failed: false,
          sent: false,
        },
      ]);
      return { id, outcome: run(id) };
    },
    retry: (id: string) => ({ id, outcome: run(id) }),
    drop,
    /**
     * A job page read its job, and Hum holds these photos; null: access is
     * lost. Answers with the ones that settles.
     */
    standing(job: string, held: readonly string[] | null): string[] {
      if (!held) {
        lost.add(job);
        return [];
      }
      lost.delete(job);
      const settled = photos.flatMap(({ id, photo }) =>
        photo && held.includes(photo.id) ? id : [],
      );
      if (settled.length > 0)
        set(photos.filter(({ id }) => !settled.includes(id)));
      return settled;
    },
    /** The sign-in ended. */
    end() {
      signIn += 1;
      lost.clear();
      if (photos.length > 0) set([]);
    },
  };
}
