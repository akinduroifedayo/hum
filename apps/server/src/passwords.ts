import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import { passwordProblem, type SetupProblem } from "@hum/session";

/**
 * Password hashing with node:crypto scrypt. A hash names its own parameters
 * (`scrypt$N$r$p$<salt>$<key>`, base64), so they can be raised later: a
 * sign-in with an older hash rehashes it.
 *
 * Every function here takes the password in its NFKC form
 * (`normalisePassword`, applied once where a request is parsed), so the rules
 * and the hash see the same string.
 */

interface Params {
  N: number;
  r: number;
  p: number;
}

/** OWASP's scrypt recommendation. */
const CURRENT: Params = { N: 2 ** 15, r: 8, p: 3 };
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const MAX_MEMORY = 128 * 1024 * 1024;
const MAX_PARALLEL = 4;
const HASH =
  /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/;

/** Verified when no login has the typed email, so timing shows nothing. */
export const DUMMY_HASH =
  "scrypt$32768$8$3$VjrdHYof+o4kv/uxlXVVLQ==$vb2okIVU8NZ4Bl6odDHXJ0VXi9DcMoTKTfOMv/07c+M=";

let running = 0;
const waiting: Array<() => void> = [];

/** At most MAX_PARALLEL hashes at once, so a burst of sign-ins can't exhaust memory. */
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (running < MAX_PARALLEL) running++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function derive(
  password: string,
  salt: Buffer,
  length: number,
  { N, r, p }: Params,
): Promise<Buffer> {
  return limited(
    () =>
      new Promise((resolve, reject) =>
        scrypt(
          password,
          salt,
          length,
          { N, r, p, maxmem: MAX_MEMORY },
          (err, key) => (err ? reject(err) : resolve(key)),
        ),
      ),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(password, salt, KEY_LENGTH, CURRENT);
  const { N, r, p } = CURRENT;
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

/** `rehash` is true when the password matched a hash made with weaker parameters. */
export async function verifyPassword(
  password: string,
  stored: string,
): Promise<{ ok: boolean; rehash: boolean }> {
  const match = HASH.exec(stored);
  if (!match) return { ok: false, rehash: false };
  const [, N, r, p, salt, key] = match;
  const params = { N: Number(N), r: Number(r), p: Number(p) };
  const expected = Buffer.from(key ?? "", "base64");
  const actual = await derive(
    password,
    Buffer.from(salt ?? "", "base64"),
    expected.length,
    params,
  );
  const ok = timingSafeEqual(actual, expected);
  const weaker =
    params.N < CURRENT.N ||
    params.r < CURRENT.r ||
    params.p < CURRENT.p ||
    expected.length < KEY_LENGTH;
  return { ok, rehash: ok && weaker };
}

let leaked: Set<string> | undefined;

function leakedPasswords(): Set<string> {
  if (!leaked) {
    const lines = fs
      .readFileSync(
        new URL("../data/leaked-passwords.txt", import.meta.url),
        "utf8",
      )
      .split("\n");
    const firstEntry = lines.findIndex((line) => !line.startsWith("#"));
    leaked = new Set(lines.slice(firstEntry).filter(Boolean));
  }
  return leaked;
}

/** True when the password is on the bundled leaked-password list (NFKC, lower-cased). */
export function isLeakedPassword(password: string): boolean {
  return leakedPasswords().has(password.toLowerCase());
}

/**
 * The first problem with a new password (Foundation rule 1): at least 12
 * characters and not on the leaked-password list. First run calls it, and so
 * will invites and resets.
 */
export function newPasswordProblem(password: string): SetupProblem | null {
  return (
    passwordProblem(password) ??
    (isLeakedPassword(password) ? "password_leaked" : null)
  );
}
