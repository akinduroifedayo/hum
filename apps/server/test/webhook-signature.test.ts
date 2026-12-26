import assert from "node:assert/strict";
import { test } from "node:test";
import { signWebhook } from "../src/webhook-signature.ts";

// Webhook rule 4 (#1490). The secret, message and signature are the published
// example in the Standard Webhooks reference library's own "sign" test.

const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const ID = "msg_p5jXN8AQM9LWM0D4loKWxJek";
const SENT_AT = new Date(1614265330_000);
const BODY = Buffer.from('{"test": 2432232314}');

test("matches the Standard Webhooks reference signature", () => {
  assert.deepEqual(signWebhook([SECRET], ID, SENT_AT, BODY), {
    "webhook-id": ID,
    "webhook-timestamp": "1614265330",
    "webhook-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
  });
});

test("refuses an ID or a secret outside the specification, without repeating it", () => {
  for (const id of ["", "msg.1", "msg 1", "msg\r\nx: y"])
    assert.throws(() => signWebhook([SECRET], id, SENT_AT, BODY), {
      message: "a webhook delivery ID is letters, digits, _ and - only",
    });
  for (const secret of [
    "",
    SECRET.slice("whsec_".length),
    `whsec_${Buffer.alloc(23, 7).toString("base64")}`,
    `whsec_${Buffer.alloc(65, 7).toString("base64")}`,
    `${SECRET}\n`,
    `whsec_!${SECRET.slice("whsec_".length)}`,
  ])
    assert.throws(() => signWebhook([secret], ID, SENT_AT, BODY), {
      message:
        "a webhook signing secret is whsec_ and 24 to 64 bytes in base64",
    });
});
