/**
 * The one way out to the paid provider. The address is a constant and the
 * fetch is Node's own, taken as this module loads, so nothing in the bench
 * can point it elsewhere or stand in for it.
 */
export const LIVE_URL = "https://api.deepseek.com/chat/completions";
const native = globalThis.fetch;

export const sendLive = (
  key: string,
  body: string,
  signal: AbortSignal,
): Promise<Response> =>
  native(LIVE_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body,
    redirect: "error",
    signal,
  });
