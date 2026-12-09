import { isIP } from "node:net";
import { domainToASCII } from "node:url";

export type MailSecurity = "tls" | "starttls" | "none";

export interface MailSettings {
  host: string;
  port: number;
  security: MailSecurity;
  username: string | null;
  from_name: string;
  from_address: string;
}

type MailField = keyof MailSettings | "password";
type MailFieldErrors = Partial<Record<MailField, "invalid" | "required">>;

export type MailSetupInput = {
  settings: MailSettings;
  signIn:
    | { kind: "none" }
    | { kind: "keep" }
    | { kind: "replace"; password: string };
};

export type MailSetupInputError =
  | { error: "bad_request" }
  | { error: "invalid_mail_settings"; fields: MailFieldErrors };

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const ADDRESS =
  /^[^\s@<>,:;()[\]"\\]+@[^\s@<>,:;()[\]"\\]+\.[^\s@<>,:;()[\]"\\]+$/u;
const CONTROL = /\p{Cc}/u;

function parseHost(value: string): string {
  const host = value.trim().toLowerCase();
  if (isIP(host)) return host;
  // Only a host name is accepted, never a URL or a host with a port.
  if (/[\s:/?#@%\\]/u.test(host)) return "";
  const ascii = domainToASCII(host).replace(/\.$/, "");
  return ascii.length <= 253 &&
    ascii.split(".").every((part) => HOST_LABEL.test(part))
    ? ascii
    : "";
}

export function parseMailSetup(
  value: unknown,
  hasSavedPassword: boolean,
): MailSetupInput | MailSetupInputError {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { error: "bad_request" };

  const input: Record<string, unknown> = Object.fromEntries(
    Object.entries(value),
  );
  const { host, port, security, username, password, from_name, from_address } =
    input;
  if (
    Object.keys(input).some(
      (key) =>
        ![
          "host",
          "port",
          "security",
          "username",
          "password",
          "from_name",
          "from_address",
        ].includes(key),
    ) ||
    typeof host !== "string" ||
    typeof port !== "number" ||
    typeof from_name !== "string" ||
    typeof from_address !== "string" ||
    (username !== undefined && typeof username !== "string") ||
    (password !== undefined && typeof password !== "string")
  )
    return { error: "bad_request" };

  const parsedHost = parseHost(host);
  const user = username?.trim() || null;
  const name = from_name.trim();
  const address = from_address.trim();
  const fields: MailFieldErrors = {};
  if (!parsedHost || CONTROL.test(host)) fields.host = "invalid";
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    fields.port = "invalid";
  if (!name || name.length > 200 || CONTROL.test(from_name))
    fields.from_name = "invalid";
  if (
    address.length > 254 ||
    CONTROL.test(from_address) ||
    !ADDRESS.test(address)
  )
    fields.from_address = "invalid";
  if (user && (user.length > 320 || CONTROL.test(username ?? "")))
    fields.username = "invalid";
  if (password && (password.length > 4096 || CONTROL.test(password)))
    fields.password = "invalid";
  if (password && !user) fields.username = "required";
  if (!password && user && !hasSavedPassword) fields.password = "required";

  if (security !== "tls" && security !== "starttls" && security !== "none")
    return {
      error: "invalid_mail_settings",
      fields: { ...fields, security: "invalid" },
    };
  if (Object.keys(fields).length)
    return { error: "invalid_mail_settings", fields };

  return {
    settings: {
      host: parsedHost,
      port,
      security,
      username: user,
      from_name: name,
      from_address: address,
    },
    signIn: !user
      ? { kind: "none" }
      : password
        ? { kind: "replace", password }
        : { kind: "keep" },
  };
}
