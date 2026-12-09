import { peaksOf } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

/**
 * A recording's waveform from Hum (#282): its 48 peaks, or null when it has
 * none or this person may not play it (AI rule 9; pull never sends peaks).
 * The session token travels in the Authorization header. Each recording is
 * asked once per session: its peaks never change. The same server and token
 * get the same asker back, so a screen that renders again asks nothing new.
 */
export function peaksApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): (mediaId: string) => Promise<number[] | null> {
  const key = `${baseUrl}\n${token}`;
  if (latest?.key === key && !options.fetch) return latest.ask;
  const ask = newAsker(baseUrl, token, options);
  if (!options.fetch) latest = { key, ask };
  return ask;
}

let latest: {
  key: string;
  ask: (mediaId: string) => Promise<number[] | null>;
} | null = null;

function newAsker(
  baseUrl: string,
  token: string,
  options: ApiOptions,
): (mediaId: string) => Promise<number[] | null> {
  const call = apiCaller(baseUrl, () => null, options);
  const asked = new Map<string, Promise<number[] | null>>();
  return (mediaId) => {
    const known = asked.get(mediaId);
    if (known) return known;
    const answer = call(
      `/api/media/${encodeURIComponent(mediaId)}/peaks`,
      { method: "GET", secret: true, token },
      (body) =>
        peaksOf(
          body && typeof body === "object"
            ? (body as { peaks?: unknown }).peaks
            : null,
        ),
    ).then((result) => {
      // A connection problem may pass; ask again next time.
      if (result.kind === "unreachable") asked.delete(mediaId);
      return result.kind === "ok" ? result.value : null;
    });
    asked.set(mediaId, answer);
    return answer;
  };
}
