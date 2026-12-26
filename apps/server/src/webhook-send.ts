import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net, { isIP } from "node:net";
import tls from "node:tls";
import {
  checkWebhookAddress,
  type ResolveHost,
  type WebhookAddressPolicy,
  type WebhookAddressRefusal,
  type WebhookTarget,
} from "./webhook-address.ts";
import { signWebhook, type WebhookSecrets } from "./webhook-signature.ts";

const DEADLINE_MS = 15_000;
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

export type WebhookCertificateProblem =
  | "expired"
  | "not_yet_valid"
  | "wrong_name"
  | "untrusted";

/**
 * How one try ended. It never holds the address, the body, a secret or an
 * error's own text, so it is safe to log.
 */
export type WebhookSendResult =
  | { outcome: "accepted" | "not_accepted"; status: number }
  /** Nothing was sent. */
  | { outcome: "refused"; reason: WebhookAddressRefusal | "too_large" }
  | {
      outcome: "refused";
      reason: "certificate";
      problem: WebhookCertificateProblem;
    }
  /** The other side may still have received it. */
  | { outcome: "no_answer" };

const CERTIFICATE_PROBLEMS: Record<string, WebhookCertificateProblem> = {
  CERT_HAS_EXPIRED: "expired",
  CERT_NOT_YET_VALID: "not_yet_valid",
  ERR_TLS_CERT_ALTNAME_INVALID: "wrong_name",
};

const resolveHost: ResolveHost = async (hostname) =>
  (await lookup(hostname, { all: true })).map(({ address }) => address);

/**
 * Sends one webhook delivery: a signed POST to an address checked at that
 * moment (Webhook rules 3, 4 and 7, #1490). It connects only to the IP address
 * the check returned and never follows a redirect. It rejects only for a
 * delivery Hum itself built wrong.
 */
export function createWebhookSender({
  resolve = resolveHost,
  connect = net.connect,
  deadlineMs = DEADLINE_MS,
}: {
  resolve?: ResolveHost;
  connect?: (target: { host: string; port: number }) => net.Socket;
  deadlineMs?: number;
} = {}): (delivery: WebhookDelivery) => Promise<WebhookSendResult> {
  return async ({ address, policy, secrets, id, event }) => {
    const body = Buffer.from(
      JSON.stringify({
        type: event.type,
        version: event.version,
        timestamp: event.occurredAt.toISOString(),
        data: event.data,
      }),
    );
    if (body.length > MAX_BODY_BYTES)
      return { outcome: "refused", reason: "too_large" };

    const deadline = AbortSignal.timeout(deadlineMs);
    const target = await Promise.race([
      checkWebhookAddress(address, policy, resolve),
      new Promise<never>((_, reject) => {
        deadline.addEventListener("abort", () => reject(deadline.reason));
      }),
    ]).catch(() => null);
    if (!target) return { outcome: "no_answer" };
    if ("refused" in target)
      return { outcome: "refused", reason: target.refused };

    const headers = signWebhook(secrets, id, new Date(), body);
    return post(target, headers, body, connect, deadline);
  };
}

function post(
  { url, hostname, ip }: WebhookTarget,
  headers: Record<string, string>,
  body: Buffer,
  connect: (target: { host: string; port: number }) => net.Socket,
  signal: AbortSignal,
): Promise<WebhookSendResult> {
  const secure = url.protocol === "https:";
  const open = () => {
    const port = Number(url.port) || (secure ? 443 : 80);
    const socket = connect({ host: ip, port });
    if (!secure) return socket;
    return tls.connect({
      socket,
      host: hostname,
      ...(isIP(hostname) ? {} : { servername: hostname }),
      // Stated so NODE_TLS_REJECT_UNAUTHORIZED can't switch it off.
      rejectUnauthorized: true,
    });
  };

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
      createConnection: open,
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
    request.on("error", (error: NodeJS.ErrnoException) => {
      const { socket } = request;
      if (socket instanceof tls.TLSSocket && socket.authorizationError)
        result = {
          outcome: "refused",
          reason: "certificate",
          problem: CERTIFICATE_PROBLEMS[error.code ?? ""] ?? "untrusted",
        };
    });
    request.on("close", () => resolve(result));
    request.end(body);
  });
}
