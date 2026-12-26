import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkWebhookAddress,
  type WebhookAddressPolicy,
} from "../src/webhook-address.ts";

// Webhook rule 7 (#1490). Every lookup is made up and nothing is dialled. The
// "public" addresses only have to be ordinary ones: Hum refuses the ranges
// kept for documentation.

const PUBLIC = "93.184.215.14";
const PUBLIC_V6 = "2606:2800:21f:cb07:6820:80da:af6b:8b2c";
const PRIVATE = "10.20.0.7";

const CLOUD: WebhookAddressPolicy = { install: "cloud" };
const UNSTATED: WebhookAddressPolicy = { install: "unstated" };
const selfHost = (
  privateAddresses: "refused" | "https" | "http",
): WebhookAddressPolicy => ({ install: "self_host", privateAddresses });
const EVERY_POLICY = [
  CLOUD,
  UNSTATED,
  selfHost("refused"),
  selfHost("https"),
  selfHost("http"),
];

async function check(
  policy: WebhookAddressPolicy,
  leadsTo: string[],
  address = "https://hooks.example.test/hum",
) {
  const result = await checkWebhookAddress(
    address,
    policy,
    async () => leadsTo,
  );
  return "refused" in result ? result.refused : result.ip;
}

test("a public https address is accepted under every policy", async () => {
  for (const policy of EVERY_POLICY) {
    assert.equal(await check(policy, [PUBLIC]), PUBLIC);
    assert.equal(await check(policy, [PUBLIC_V6]), PUBLIC_V6);
    assert.equal(await check(policy, [PUBLIC_V6, PUBLIC]), PUBLIC);
  }
});

test("a private address needs a self-host Admin's permission", async () => {
  for (const ip of [
    PRIVATE,
    "172.16.4.4",
    "172.31.255.255",
    "192.168.1.20",
    "100.64.0.9",
    "fd12:3456:789a::1",
  ]) {
    assert.equal(await check(CLOUD, [ip]), "private_address", ip);
    assert.equal(await check(UNSTATED, [ip]), "private_address", ip);
    assert.equal(await check(selfHost("refused"), [ip]), "private_address", ip);
    assert.equal(await check(selfHost("https"), [ip]), ip);
    assert.equal(await check(selfHost("http"), [ip]), ip);
  }
});

test("cloud-internal addresses are refused under every policy", async () => {
  for (const ip of [
    "0.0.0.0",
    "127.0.0.1",
    "127.8.8.8",
    "169.254.169.254",
    "169.254.42.42",
    "168.63.129.16",
    "100.100.100.200",
    "192.0.0.192",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "fe80::1",
    "fd00:ec2::254",
    "fd20:ce::254",
    "fd00:c1::a9fe:a9fe",
    "fd00:42::42",
    "fd00:a9fe:a9fe::1",
  ])
    for (const policy of EVERY_POLICY) {
      assert.equal(await check(policy, [ip]), "cloud_internal", ip);
      assert.equal(await check(policy, [PUBLIC, ip]), "cloud_internal", ip);
      assert.equal(await check(policy, [PRIVATE, ip]), "cloud_internal", ip);
    }
});

test("special, malformed and mixed answers are refused", async () => {
  for (const ip of [
    "192.0.2.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "255.255.255.255",
    "2001::1",
    "2001:db8::1",
    "2002:a9fe:a9fe::1",
    "64:ff9b::a9fe:a9fe",
    "ff02::1",
    "fe80::1%eth0",
    "not an address",
    "",
  ])
    for (const policy of EVERY_POLICY) {
      assert.equal(await check(policy, [ip]), "unexpected_address", ip);
      assert.equal(await check(policy, [PUBLIC, ip]), "unexpected_address", ip);
    }
  assert.equal(
    await check(selfHost("http"), [PUBLIC, PRIVATE]),
    "unexpected_address",
  );
  assert.equal(await check(CLOUD, [PUBLIC, PRIVATE]), "private_address");
});

test("plain http is only for private addresses an Admin allowed it for", async () => {
  const http = "http://hooks.example.test/hum";
  for (const policy of [CLOUD, selfHost("refused"), selfHost("https")])
    for (const ip of [PUBLIC, PRIVATE])
      assert.equal(await check(policy, [ip], http), "https_required");
  assert.equal(await check(selfHost("http"), [PRIVATE], http), PRIVATE);
  assert.equal(await check(selfHost("http"), [PUBLIC], http), "https_required");
});

test("an address written as an IP is checked without a lookup", async () => {
  const noLookup = async () => assert.fail("looked an IP address up");
  for (const [address, refused] of [
    ["https://127.0.0.1/", "cloud_internal"],
    ["https://2130706433/", "cloud_internal"],
    ["https://0xa9.254.0xa9fe/", "cloud_internal"],
    ["https://[::1]/", "cloud_internal"],
    ["https://[::ffff:a9fe:a9fe]/", "cloud_internal"],
    ["https://10.20.0.7/", "private_address"],
  ] as const)
    assert.deepEqual(
      await checkWebhookAddress(address, CLOUD, noLookup),
      { refused },
      address,
    );
});

test("what isn't a plain web address is refused before any lookup", async () => {
  const noLookup = async () => assert.fail("looked a refused address up");
  for (const address of [
    "",
    "hooks.example.test",
    "ftp://hooks.example.test/",
    "file:///etc/hosts",
    "https://user:word@hooks.example.test/",
    "https://token@hooks.example.test/",
    `https://hooks.example.test/${"a".repeat(2048)}`,
  ])
    for (const policy of EVERY_POLICY)
      assert.deepEqual(await checkWebhookAddress(address, policy, noLookup), {
        refused: "invalid_address",
      });
});

test("a name that doesn't exist is told apart from a lookup that broke", async () => {
  const failing = (code: string) => async () => {
    throw Object.assign(new Error("lookup failed"), { code });
  };
  const address = "https://hooks.example.test/hum";
  assert.deepEqual(
    await checkWebhookAddress(address, CLOUD, failing("ENOTFOUND")),
    { refused: "not_found" },
  );
  assert.equal(await check(CLOUD, []), "not_found");
  await assert.rejects(
    checkWebhookAddress(address, CLOUD, failing("EAI_AGAIN")),
  );
});
