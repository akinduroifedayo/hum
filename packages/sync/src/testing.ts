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
  requests: number;
  blockedOffline: number;
  injected503s: number;
  droppedReplies: number;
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

export class FaultInjectingTransport implements Transport {
  readonly stats: FaultStats = {
    requests: 0,
    blockedOffline: 0,
    injected503s: 0,
    droppedReplies: 0,
  };
  private readonly random: () => number;
  private readonly inner: Transport;
  private profile: FaultProfile;

  constructor(inner: Transport, profile: FaultProfile = {}, seed = 1337) {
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

  private gate(): void {
    this.stats.requests += 1;
    if (this.profile.offline) {
      this.stats.blockedOffline += 1;
      throw new TransportError("offline");
    }
    if (this.random() < (this.profile.serverErrorRate ?? 0)) {
      this.stats.injected503s += 1;
      throw new TransportError("injected 503", 503);
    }
  }
}
