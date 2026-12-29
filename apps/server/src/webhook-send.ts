import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net, { isIP } from "node:net";
import { addAbortSignal } from "node:stream";
import tls from "node:tls";
import {
  checkWebhookAddress,
  type ResolveHost,
  type WebhookAddressNeeds,
  type WebhookAddressPolicy,
  type WebhookAddressRefusal,
  type WebhookTarget,
} from "./webhook-address.ts";
import { signWebhook, type WebhookSecrets } from "./webhook-signature.ts";

/** How long one send may take, its lookup and its answer included. */
export const DEADLINE_MS = 15_000;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_ANSWER_HEADER_BYTES = 16 * 1024;
const MAX_ANSWER_BYTES = 64 * 1024;

export interface WebhookDelivery {
  address: string;
  policy: WebhookAddressPolicy;
  /** The signing secret, and the one it replaced while that still works. */
  secrets: WebhookSecrets;
  /** The same for every try, so a receiver can drop repeats. */
  id: string;
  event: {
    type: string;
    version: number;
    /** When it happened, not when it is sent. */
    occurredAt: Date;
    /** Already cut down to what the webhook's role may see. */
    data: unknown;
  };
}

/** Nothing was sent. */
interface AddressRefused {
  outcome: "refused";
  reason: WebhookAddressRefusal;
}

export type WebhookCertificateRefused = {
  outcome: "refused";
  reason: "certificate";
} & (
  | {
      problem: "expired";
      /** Left out when Hum can't tell, or when it is the issuer's that expired. */
      expiredAt?: Date;
    }
  | {
      problem: "not_yet_valid" | "wrong_name" | "untrusted";
      expiredAt?: never;
    }
);

interface NoAnswer {
  outcome: "no_answer";
}

/**
 * How one try ended. It never holds the address, the body, a secret or an
 * error's own text, so it is safe to log.
 */
export type WebhookSendResult =
  | { outcome: "accepted" | "not_accepted"; status: number }
  | AddressRefused
  | { outcome: "refused"; reason: "too_large" }
  | WebhookCertificateRefused
  /** The other side may still have received it. */
  | NoAnswer;

/** What a save learns about an address. It is as safe to log as a send's. */
export type WebhookSaveCheckResult =
  | { outcome: "ok"; needs: WebhookAddressNeeds }
  | AddressRefused
  | WebhookCertificateRefused
  | NoAnswer;

type Connect = (target: { host: string; port: number }) => net.Socket;

export interface WebhookConnectionOptions {
  resolve?: ResolveHost;
  connect?: Connect;
  /** Covers the lookup, the connection and the answer together. */
  deadlineMs?: number;
}

const resolveHost: ResolveHost = async (hostname) =>
  (await lookup(hostname, { all: true })).map(({ address }) => address);

/**
 * POSTs a body that is already signed to an address checked at that moment
 * (Webhook rules 3 and 7, #1490). It connects only to the IP address the check
 * returned and never follows a redirect.
 */
export function createWebhookPoster({
  resolve = resolveHost,
  connect = net.connect,
  deadlineMs = DEADLINE_MS,
}: WebhookConnectionOptions = {}): (request: {
  address: string;
  policy: WebhookAddressPolicy;
  body: Buffer;
  headers: ReturnType<typeof signWebhook>;
}) => Promise<WebhookSendResult> {
  return async ({ address, policy, body, headers }) => {
    if (body.length > MAX_BODY_BYTES)
      return { outcome: "refused", reason: "too_large" };

    const deadline = AbortSignal.timeout(deadlineMs);
    const target = await lookUp(address, policy, resolve, deadline);
    if ("outcome" in target) return target;
    return post(target, headers, body, connect, deadline);
  };
}

/**
 * Signs one webhook delivery and sends it (Webhook rule 4). It rejects only
 * for a delivery Hum itself built wrong.
 */
export function createWebhookSender(
  options: WebhookConnectionOptions = {},
): (delivery: WebhookDelivery) => Promise<WebhookSendResult> {
  const send = createWebhookPoster(options);
  return async ({ address, policy, secrets, id, event }) => {
    const body = Buffer.from(
      JSON.stringify({
        type: event.type,
        version: event.version,
        timestamp: event.occurredAt.toISOString(),
        data: event.data,
      }),
    );
    const headers = signWebhook(secrets, id, new Date(), body);
    return send({ address, policy, body, headers });
  };
}

/**
 * Checks an address as it is saved: what a send checks, and then for https the
 * same strict handshake, closed before anything is sent (#1490).
 */
export function createWebhookSaveCheck({
  resolve = resolveHost,
  connect = net.connect,
  deadlineMs = DEADLINE_MS,
}: WebhookConnectionOptions = {}): (
  address: string,
  policy: WebhookAddressPolicy,
) => Promise<WebhookSaveCheckResult> {
  return async (address, policy) => {
    const deadline = AbortSignal.timeout(deadlineMs);
    const target = await lookUp(address, policy, resolve, deadline);
    if ("outcome" in target) return target;
    const { needs } = target;
    if (target.url.protocol !== "https:") return { outcome: "ok", needs };

    return new Promise((resolve) => {
      let result: WebhookSaveCheckResult = { outcome: "no_answer" };
      const socket = openTls(target, connect, (refused) => {
        result = refused;
      });
      addAbortSignal(deadline, socket);
      socket.on("secureConnect", () => {
        result = { outcome: "ok", needs };
        socket.destroySoon();
      });
      socket.on("close", () => resolve(result));
    });
  };
}

async function lookUp(
  address: string,
  policy: WebhookAddressPolicy,
  resolve: ResolveHost,
  deadline: AbortSignal,
): Promise<WebhookTarget | AddressRefused | NoAnswer> {
  const target = await Promise.race([
    checkWebhookAddress(address, policy, resolve),
    new Promise<never>((_, reject) => {
      deadline.addEventListener("abort", () => reject(deadline.reason));
    }),
  ]).catch(() => null);
  if (!target) return { outcome: "no_answer" };
  return "refused" in target
    ? { outcome: "refused", reason: target.refused }
    : target;
}

function dial({ url, ip }: WebhookTarget, connect: Connect): net.Socket {
  const port = Number(url.port) || (url.protocol === "https:" ? 443 : 80);
  return connect({ host: ip, port });
}

function openTls(
  target: WebhookTarget,
  connect: Connect,
  onRefused: (refused: WebhookCertificateRefused) => void,
): tls.TLSSocket {
  const { hostname } = target;
  const socket = tls.connect({
    socket: dial(target, connect),
    host: hostname,
    ...(isIP(hostname) ? {} : { servername: hostname }),
    // Stated so NODE_TLS_REJECT_UNAUTHORIZED can't switch it off.
    rejectUnauthorized: true,
  });
  let leafEndsAt: Date | undefined;
  // Node lets go of a certificate as it refuses it. This event comes before
  // that but isn't documented for a TLSSocket, so only the optional date may
  // rest on it. getPeerX509Certificate() here would leave Node's own check
  // without a certificate, and it would refuse every valid one.
  socket.prependListener("secure", () => {
    try {
      leafEndsAt = new Date(socket.getPeerCertificate().valid_to);
    } catch {}
  });
  socket.on("error", (error: NodeJS.ErrnoException) => {
    if (socket.authorizationError)
      onRefused(certificateRefused(error.code, leafEndsAt));
  });
  return socket;
}

function certificateRefused(
  code: string | undefined,
  leafEndsAt: Date | undefined,
): WebhookCertificateRefused {
  const refused = { outcome: "refused", reason: "certificate" } as const;
  switch (code) {
    case "CERT_HAS_EXPIRED":
      // An issuer's certificate can be the one that expired.
      return leafEndsAt && leafEndsAt.getTime() < Date.now()
        ? { ...refused, problem: "expired", expiredAt: leafEndsAt }
        : { ...refused, problem: "expired" };
    case "CERT_NOT_YET_VALID":
      return { ...refused, problem: "not_yet_valid" };
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return { ...refused, problem: "wrong_name" };
    default:
      return { ...refused, problem: "untrusted" };
  }
}

function post(
  target: WebhookTarget,
  headers: ReturnType<typeof signWebhook>,
  body: Buffer,
  connect: Connect,
  signal: AbortSignal,
): Promise<WebhookSendResult> {
  const { url } = target;
  const secure = url.protocol === "https:";
  return new Promise((resolve) => {
    let result: WebhookSendResult = { outcome: "no_answer" };
    const request = (secure ? https : http).request({
      method: "POST",
      path: `${url.pathname}${url.search}`,
      headers: {
        host: url.host,
        "content-type": "application/json",
        "content-length": body.length,
        "user-agent": "Hum-Webhooks",
        ...headers,
      },
      maxHeaderSize: MAX_ANSWER_HEADER_BYTES,
      createConnection: () =>
        secure
          ? openTls(target, connect, (refused) => {
              result = refused;
            })
          : dial(target, connect),
      signal,
    });
    request.on("response", (response) => {
      const status = response.statusCode ?? 0;
      const accepted = status >= 200 && status < 300;
      result = { outcome: accepted ? "accepted" : "not_accepted", status };
      // Some receivers stop working when the connection drops mid-answer, so
      // read it out, up to a limit.
      let read = 0;
      response.on("data", (chunk: Buffer) => {
        read += chunk.length;
        if (read > MAX_ANSWER_BYTES) response.destroy();
      });
      response.on("error", () => {});
    });
    request.on("error", () => {});
    request.on("close", () => resolve(result));
    request.end(body);
  });
}
