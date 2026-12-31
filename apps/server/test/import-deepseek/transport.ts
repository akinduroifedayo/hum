import { sendLive } from "./live.ts";

/**
 * Where requests go. A rehearsal names only a port of this machine: it has no
 * place for an address or for the paid key.
 */
export type Transport =
  | { kind: "live"; key: string }
  | { kind: "offline"; port: number };

/** What a rehearsal sends in the key's place. The stand-in takes nothing else. */
export const SCRIPTED_KEY = "scripted-no-secret";

const sendOffline = (
  port: number,
  body: string,
  signal: AbortSignal,
): Promise<Response> => {
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error("a rehearsal needs a port of this machine");
  return fetch(`http://127.0.0.1:${port}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${SCRIPTED_KEY}`,
    },
    body,
    redirect: "error",
    signal,
  });
};

export const post = (
  to: Transport,
  body: string,
  signal: AbortSignal,
): Promise<Response> =>
  to.kind === "live"
    ? sendLive(to.key, body, signal)
    : sendOffline(to.port, body, signal);
