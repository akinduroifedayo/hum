import { BlockList, isIP } from "node:net";

/**
 * What the install and the site's Admin allow (Webhook rule 7, #1490). It
 * comes from Hum's own settings, never from the address someone typed. Hum
 * Cloud has nothing to allow, so its policy has no such field.
 */
export type WebhookAddressPolicy =
  | { install: "cloud" }
  | {
      install: "self_host";
      /** "http" allows plain http as well as https, to private addresses only. */
      privateAddresses: "refused" | "https" | "http";
    };

export type WebhookAddressRefusal =
  | "invalid_address"
  | "https_required"
  | "cloud_internal"
  | "private_address"
  /** Kept for a special use, or public and private at once. */
  | "unexpected_address"
  | "not_found";

/** What the site must allow for this address; plain http is always private. */
export type WebhookAddressNeeds = "nothing" | "private" | "private_http";

export interface WebhookTarget {
  url: URL;
  /** The name to check the certificate against, without an IPv6's brackets. */
  hostname: string;
  /** The one address to connect to. Looking the name up again could change it. */
  ip: string;
  needs: WebhookAddressNeeds;
}

/** Every address a name leads to. */
export type ResolveHost = (hostname: string) => Promise<string[]>;

const MAX_ADDRESS_LENGTH = 2048;

function addressRanges(...ranges: string[]): BlockList {
  const list = new BlockList();
  for (const range of ranges) {
    const [network = "", bits] = range.split("/");
    list.addSubnet(
      network,
      Number(bits),
      isIP(network) === 6 ? "ipv6" : "ipv4",
    );
  }
  return list;
}

/** The machine itself, and what a cloud serves to it. Checked before PRIVATE. */
const CLOUD_INTERNAL = addressRanges(
  "0.0.0.0/8",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "168.63.129.16/32", // Azure
  "100.100.100.200/32", // Alibaba Cloud
  "192.0.0.192/32", // Oracle Cloud
  "::/127",
  "fe80::/10",
  "fd00:ec2::/32", // AWS
  "fd20:ce::/32", // Google Cloud
  "fd00:c1::/32", // Oracle Cloud
  "fd00:42::/32", // Scaleway
  "fd00:a9fe:a9fe::/48", // Akamai
);
const PRIVATE = addressRanges(
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "100.64.0.0/10",
  "fc00::/7",
);
/** Never an ordinary public address (the IANA special-purpose registries). */
const SPECIAL = addressRanges(
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
  "2001::/23",
  "2001:db8::/32",
  "2002::/16",
  "3fff::/20",
);
/** The only IPv6 range given out for public use. */
const PUBLIC_V6 = addressRanges("2000::/3");

function kindOf(
  ip: string,
): "cloud_internal" | "private" | "special" | "public" {
  const version = isIP(ip);
  if (!version || ip.includes("%")) return "special";
  const family = version === 6 ? "ipv6" : "ipv4";
  if (CLOUD_INTERNAL.check(ip, family)) return "cloud_internal";
  if (PRIVATE.check(ip, family)) return "private";
  if (SPECIAL.check(ip, family)) return "special";
  return version === 4 || PUBLIC_V6.check(ip, family) ? "public" : "special";
}

function refusalOf(
  ips: string[],
  secure: boolean,
  allowsPrivate: boolean,
): WebhookAddressRefusal | null {
  const kinds = new Set(ips.map(kindOf));
  if (kinds.size === 0) return "not_found";
  if (kinds.has("cloud_internal")) return "cloud_internal";
  if (kinds.has("special")) return "unexpected_address";
  if (kinds.has("private") && !allowsPrivate) return "private_address";
  if (kinds.size > 1) return "unexpected_address";
  if (!secure && kinds.has("public")) return "https_required";
  return null;
}

/**
 * Looks the address up once and says where to connect, or why Hum refuses it.
 * Every address the name leads to must be allowed, not only the one used.
 * Rejects when the lookup itself breaks, which says nothing about the address.
 */
export async function checkWebhookAddress(
  address: string,
  policy: WebhookAddressPolicy,
  resolve: ResolveHost,
): Promise<WebhookTarget | { refused: WebhookAddressRefusal }> {
  const url = URL.parse(address);
  if (
    !url ||
    address.length > MAX_ADDRESS_LENGTH ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password
  )
    return { refused: "invalid_address" };

  const allowed =
    policy.install === "self_host" ? policy.privateAddresses : "refused";
  const secure = url.protocol === "https:";
  if (!secure && allowed !== "http") return { refused: "https_required" };

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const ips = isIP(hostname)
    ? [hostname]
    : await resolve(hostname).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOTFOUND") return [];
        throw error;
      });
  const refused = refusalOf(
    ips,
    secure,
    allowed === "https" || allowed === "http",
  );
  if (refused) return { refused };
  // IPv4 first: a server without an IPv6 route could never reach the other.
  const ip = ips.find((candidate) => isIP(candidate) === 4) ?? ips[0];
  if (!ip) return { refused: "not_found" };
  const needs = !secure
    ? "private_http"
    : kindOf(ip) === "private"
      ? "private"
      : "nothing";
  return { url, hostname, ip, needs };
}
