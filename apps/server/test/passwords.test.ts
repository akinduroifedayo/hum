import assert from "node:assert/strict";
import { randomBytes, scryptSync } from "node:crypto";
import { describe, it } from "node:test";
import {
  DUMMY_HASH,
  hashPassword,
  isLeakedPassword,
  newPasswordProblem,
  verifyPassword,
} from "../src/passwords.ts";

function weakHash(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 32, { N: 2 ** 14, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString("base64")}$${key.toString("base64")}`;
}

describe("password hashing", () => {
  it("stores OWASP's scrypt parameters with a random salt in each hash", async () => {
    const a = await hashPassword("pump room seven key");
    const b = await hashPassword("pump room seven key");
    assert.match(
      a,
      /^scrypt\$32768\$8\$3\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/,
    );
    assert.notEqual(a, b);
  });

  it("verifies the right password and refuses a wrong one", async () => {
    const hash = await hashPassword("pump room seven key");
    assert.deepEqual(await verifyPassword("pump room seven key", hash), {
      ok: true,
      rehash: false,
    });
    assert.deepEqual(await verifyPassword("pump room seven kez", hash), {
      ok: false,
      rehash: false,
    });
    assert.deepEqual(await verifyPassword("anything", "not a hash"), {
      ok: false,
      rehash: false,
    });
  });

  it("asks for a rehash when a matching hash has weaker parameters", async () => {
    const hash = weakHash("pump room seven key");
    assert.deepEqual(await verifyPassword("pump room seven key", hash), {
      ok: true,
      rehash: true,
    });
    assert.deepEqual(await verifyPassword("wrong password!", hash), {
      ok: false,
      rehash: false,
    });
  });

  it("the dummy hash matches no ordinary password", async () => {
    assert.equal((await verifyPassword("", DUMMY_HASH)).ok, false);
    assert.equal((await verifyPassword("password1234", DUMMY_HASH)).ok, false);
  });

  it("many sign-ins at once all finish", async () => {
    const hash = await hashPassword("pump room seven key");
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        verifyPassword("pump room seven key", hash),
      ),
    );
    assert.ok(results.every((r) => r.ok));
  });
});

describe("new password rules (Foundation rule 1)", () => {
  it("needs 12 characters and nothing else", () => {
    assert.equal(newPasswordProblem("short pass1"), "password_too_short");
    assert.equal(newPasswordProblem("aaaa bbbb cc"), null);
  });

  it("refuses a password from the leaked list, whatever its case", () => {
    assert.equal(isLeakedPassword("qwertyuiop123"), true);
    assert.equal(isLeakedPassword("QwertyUIOP123"), true);
    assert.equal(newPasswordProblem("QwertyUIOP123"), "password_leaked");
    assert.equal(isLeakedPassword("pump room seven key"), false);
  });
});
