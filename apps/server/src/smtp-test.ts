import { isIP } from "node:net";
import { checkServerIdentity } from "node:tls";
import { t } from "@hum/i18n/server";
import nodemailer from "nodemailer";
import type {
  MailAttemptFailure,
  MailSendFailure,
  MailTestSender,
} from "./mail-setup.ts";
import type { MailSecurity, MailSettings } from "./mail-setup-input.ts";

const TIMEOUT_MS = 30_000;
/**
 * The longest one send may take, connection to last reply. The socket
 * timeouts above only measure silence, so a server that trickles bytes could
 * hold a send open far longer without this.
 */
export const MAIL_SEND_DEADLINE_MS = 2 * 60_000;
const CERTIFICATE_ERRORS = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);
const TLS_PROTOCOL_ERRORS = new Set([
  "ERR_SSL_WRONG_VERSION_NUMBER",
  "ERR_SSL_UNKNOWN_PROTOCOL",
  "ERR_SSL_PACKET_LENGTH_TOO_LONG",
]);

function failureOf(error: unknown, security: MailSecurity): MailSendFailure {
  if (!error || typeof error !== "object")
    return { reason: "send", code: null };
  const protocol =
    "code" in error && typeof error.code === "string" ? error.code : "";
  const original =
    "originalCode" in error && typeof error.originalCode === "string"
      ? error.originalCode
      : protocol;
  const command =
    "command" in error && typeof error.command === "string"
      ? error.command
      : "";
  const response = "responseCode" in error ? error.responseCode : null;
  const code =
    typeof response === "number" &&
    Number.isInteger(response) &&
    response >= 400 &&
    response <= 599
      ? response
      : null;
  if (CERTIFICATE_ERRORS.has(original)) return { reason: "certificate" };
  if (
    protocol === "ETIMEOUT" ||
    protocol === "EABORT" ||
    original === "ETIMEDOUT"
  )
    return { reason: "timeout" };
  if (protocol === "EAUTH" || command.startsWith("AUTH"))
    return { reason: "sign_in", code };
  if (
    command === "STARTTLS" ||
    (protocol === "ETLS" && security === "starttls")
  )
    return { reason: "starttls" };
  if (security === "tls" && TLS_PROTOCOL_ERRORS.has(original))
    return { reason: "tls" };
  if (command === "MAIL FROM") return { reason: "sender", code };
  if (code !== null) return { reason: "send", code };
  if (["EDNS", "ECONNECTION", "ESOCKET"].includes(protocol))
    return { reason: "connect" };
  return { reason: "send", code: null };
}

/**
 * After the stream, the only proof the server didn't take the message is a
 * complete 4xx or 5xx reply to the final dot (RFC 5321). Nodemailer raises
 * EMESSAGE for any complete non-2xx reply, a nonstandard 3xx included, and
 * ECONNECTION for a dropped connection, even one ending in an unterminated
 * "421 …"; neither of those proves anything.
 */
function refusedMessage(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, responseCode } = error as {
    code?: unknown;
    responseCode?: unknown;
  };
  return (
    code === "EMESSAGE" &&
    typeof responseCode === "number" &&
    responseCode >= 400 &&
    responseCode < 600
  );
}

export type MailSmtpSender = (message: {
  settings: MailSettings;
  password: string | null;
  recipient: string;
  subject: string;
  text: string;
  /** The same message as HTML; the text part stays for clients that show only text. */
  html?: string;
  /** Ends the whole send, connection included, when it aborts. */
  signal: AbortSignal;
}) => Promise<MailAttemptFailure | null>;

/**
 * The caller owns the installation's outbound network policy. Connect only to
 * its approved IP, so the transport cannot perform a second DNS lookup.
 */
export function createSmtpSender(
  resolveTarget: (host: string, port: number) => Promise<string | null>,
): MailSmtpSender {
  return async ({
    settings,
    password,
    recipient,
    subject,
    text,
    html,
    signal,
  }) => {
    const target = await Promise.race([
      resolveTarget(settings.host, settings.port),
      new Promise<never>((_, reject) => {
        signal.throwIfAborted();
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
    ]).catch(() => null);
    if (signal.aborted) return { reason: "timeout", mayHaveLeft: false };
    if (!target || !isIP(target))
      return { reason: "connect", mayHaveLeft: false };

    // The server can queue the message only once the whole stream, its
    // final dot included, is on the wire; Nodemailer logs that at the
    // stream's end. Reads only that marker; never keeps or prints a line,
    // which can hold the sign-in.
    let streamed = false;
    const watch = (entry: { tnx?: unknown }) => {
      streamed ||= entry.tnx === "message";
    };
    const ignore = () => {};

    const transport = nodemailer.createTransport({
      host: target,
      port: settings.port,
      secure: settings.security === "tls",
      requireTLS: settings.security === "starttls",
      ignoreTLS: settings.security === "none",
      name: "hum",
      tls: {
        rejectUnauthorized: true,
        ...(isIP(settings.host) ? {} : { servername: settings.host }),
        checkServerIdentity: (_, certificate) =>
          checkServerIdentity(settings.host, certificate),
      },
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
      socketCloseTimeout: 0,
      transactionLog: true,
      logger: {
        trace: ignore,
        debug: ignore,
        info: watch,
        warn: ignore,
        error: ignore,
        fatal: ignore,
      },
      disableFileAccess: true,
      disableUrlAccess: true,
      ...(settings.username && password
        ? { auth: { user: settings.username, pass: password } }
        : {}),
    });

    try {
      const result = await transport.sendMail({
        from: { name: settings.from_name, address: settings.from_address },
        to: { name: "", address: recipient },
        subject,
        text,
        ...(html === undefined ? {} : { html }),
        signal,
      });
      return result.accepted.length === 1
        ? null
        : { reason: "send", code: null, mayHaveLeft: streamed };
    } catch (error) {
      return {
        ...failureOf(error, settings.security),
        mayHaveLeft: streamed && !refusedMessage(error),
      };
    } finally {
      transport.close();
    }
  };
}

export function createSmtpTestSender(
  resolveTarget: (host: string, port: number) => Promise<string | null>,
): MailTestSender {
  const send = createSmtpSender(resolveTarget);
  return (message) =>
    send({
      ...message,
      subject: t("server.mailService.testSubject"),
      text: t("server.mailService.testBody"),
      signal: AbortSignal.timeout(MAIL_SEND_DEADLINE_MS),
    });
}
