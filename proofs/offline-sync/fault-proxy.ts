export interface FaultProfile {
  offline?: boolean;
  /** Deterministic probability [0..1] of returning a synthetic 503 before hitting server */
  serverErrorRate?: number;
  /** Deterministic probability [0..1] of dropping the 200 OK *after* server committed */
  dropResponseAfterCommitRate?: number;
  /** Deterministic probability [0..1] of aborting a tus PATCH chunk mid-upload */
  tusChunkDropRate?: number;
  /** Seed for deterministic PRNG */
  seed?: number;
}

export interface FaultStats {
  totalRequests: number;
  blockedOffline: number;
  injected503s: number;
  dropped200AfterCommit: number;
  injectedTusDrops: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class FaultInjectingTransport {
  private readonly baseUrl: string;
  private profile: FaultProfile;
  private rand: () => number;
  public readonly stats: FaultStats = {
    totalRequests: 0,
    blockedOffline: 0,
    injected503s: 0,
    dropped200AfterCommit: 0,
    injectedTusDrops: 0,
  };

  constructor(baseUrl: string, profile: FaultProfile = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.profile = { ...profile };
    this.rand = mulberry32(profile.seed ?? 1337);
  }

  setProfile(next: Partial<FaultProfile>): void {
    this.profile = { ...this.profile, ...next };
  }

  getProfile(): FaultProfile {
    return { ...this.profile };
  }

  async request(
    method: string,
    pathname: string,
    options: {
      headers?: Record<string, string>;
      body?: string | Uint8Array;
      isPush?: boolean;
      isTusPatch?: boolean;
    } = {}
  ): Promise<{ status: number; headers: Headers; text: string }> {
    this.stats.totalRequests += 1;

    if (this.profile.offline) {
      this.stats.blockedOffline += 1;
      throw new Error("NETWORK_OFFLINE: airplane mode enabled");
    }

    if (
      options.isTusPatch &&
      (this.profile.tusChunkDropRate ?? 0) > 0 &&
      this.rand() < (this.profile.tusChunkDropRate ?? 0)
    ) {
      this.stats.injectedTusDrops += 1;
      throw new Error("NETWORK_RESET: tus chunk dropped mid-upload");
    }

    if (
      (this.profile.serverErrorRate ?? 0) > 0 &&
      this.rand() < (this.profile.serverErrorRate ?? 0)
    ) {
      this.stats.injected503s += 1;
      return {
        status: 503,
        headers: new Headers(),
        text: JSON.stringify({ error: "injected_503" }),
      };
    }

    const res = await fetch(`${this.baseUrl}${pathname}`, {
      method,
      headers: options.headers,
      body: options.body,
    });
    const text = await res.text();

    if (
      options.isPush &&
      res.status >= 200 &&
      res.status < 300 &&
      (this.profile.dropResponseAfterCommitRate ?? 0) > 0 &&
      this.rand() < (this.profile.dropResponseAfterCommitRate ?? 0)
    ) {
      this.stats.dropped200AfterCommit += 1;
      throw new Error("NETWORK_DROP_AFTER_COMMIT: 200 OK lost in transit");
    }

    return { status: res.status, headers: res.headers, text };
  }
}
