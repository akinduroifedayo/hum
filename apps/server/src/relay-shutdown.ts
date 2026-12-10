// How the relay stops on SIGTERM or SIGINT (#414), apart from `relay.ts` so a
// test can drive it.

export type RelayShutdownParts = {
  /** Calls back once every open connection has ended. */
  server: { close(done: () => void): unknown };
  http2: { close(): void };
  pool: { end(): Promise<void> };
  /** Exits anyway this long after the signal. */
  deadlineMs: number;
  exit: (code: number) => void;
};

export function shutdownRelay({
  server,
  http2,
  pool,
  deadlineMs,
  exit,
}: RelayShutdownParts): void {
  let exited = false;
  const leave = () => {
    if (exited) return;
    exited = true;
    exit(0);
  };
  // Stop taking connections, let the wakes already in flight finish (they
  // still need APNs, FCM and the install table), then close what they used.
  server.close(() => {
    http2.close();
    pool.end().then(leave, leave);
  });
  // A client still uploading a body mustn't hold the relay open forever.
  setTimeout(leave, deadlineMs).unref();
}
