import type { MediaParts, MediaTransport } from "./device/media.ts";
import { type Transport, TransportError } from "./device/transport.ts";
import type {
  PullRequest,
  PullResponse,
  PushRequest,
  PushResponse,
} from "./protocol.ts";

export interface FaultProfile {
  offline?: boolean;
  serverErrorRate?: number;
  dropReplyRate?: number;
}

export interface FaultStats {
  injected503s: number;
  droppedReplies: number;
  /** Media parts cut off before Hum got them. */
  cutParts: number;
  /** Media parts Hum stored whose reply was lost. */
  lostPartReplies: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fails calls the way a weak signal does. With an inner media transport it
 * also cuts media parts off before Hum gets them (a 503, or a killed app),
 * and loses the reply after Hum stored one.
 */
export class FaultInjectingTransport implements Transport, MediaTransport {
  readonly stats: FaultStats = {
    injected503s: 0,
    droppedReplies: 0,
    cutParts: 0,
    lostPartReplies: 0,
  };
  private readonly random: () => number;
  private readonly inner: Transport & Partial<MediaTransport>;
  private profile: FaultProfile;

  constructor(
    inner: Transport & Partial<MediaTransport>,
    profile: FaultProfile = {},
    seed = 1337,
  ) {
    this.inner = inner;
    this.profile = profile;
    this.random = mulberry32(seed);
  }

  setProfile(next: FaultProfile): void {
    this.profile = { ...this.profile, ...next };
  }

  async push(request: PushRequest): Promise<PushResponse> {
    this.gate();
    const response = await this.inner.push(request);
    if (this.random() < (this.profile.dropReplyRate ?? 0)) {
      this.stats.droppedReplies += 1;
      throw new TransportError("reply lost after commit");
    }
    return response;
  }

  async pull(request: PullRequest): Promise<PullResponse> {
    this.gate();
    return this.inner.pull(request);
  }

  async mediaParts(mediaId: string): Promise<MediaParts> {
    if (!this.inner.mediaParts) throw new Error("no media transport inside");
    this.gate();
    return this.inner.mediaParts(mediaId);
  }

  async putMediaPart(
    mediaId: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<MediaParts> {
    if (!this.inner.putMediaPart) throw new Error("no media transport inside");
    try {
      this.gate();
    } catch (err) {
      this.stats.cutParts += 1;
      throw err;
    }
    const parts = await this.inner.putMediaPart(mediaId, index, bytes, sha256);
    if (this.random() < (this.profile.dropReplyRate ?? 0)) {
      this.stats.lostPartReplies += 1;
      throw new TransportError("part reply lost after commit");
    }
    return parts;
  }

  private gate(): void {
    if (this.profile.offline) throw new TransportError("offline");
    if (this.random() < (this.profile.serverErrorRate ?? 0)) {
      this.stats.injected503s += 1;
      throw new TransportError("injected 503", 503);
    }
  }
}
