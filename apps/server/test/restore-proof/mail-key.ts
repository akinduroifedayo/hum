import { randomBytes } from "node:crypto";

/** One Hum has one mail key: it seals every site's password and every queued email. */
export const HUM_MAIL = {
  secretKey: randomBytes(32),
  publicUrl: "https://hum.example.test",
};
