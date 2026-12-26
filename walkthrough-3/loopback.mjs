// Walkthrough only. Loaded into Hum's server at start with NODE_OPTIONS, and
// never part of Hum. Hum's own sender and save check run as they are, with
// their address rules and strict TLS. This gives them invented DNS answers
// for example.test names and dials the walkthrough's receiver on 127.0.0.1.
import { registerHooks } from "node:module";

const file = "/apps/server/src/webhook-send.ts";
const port = Number(process.env.WALKTHROUGH_RECEIVER_PORT);

registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    return found.url.endsWith(file) &&
      context.parentURL?.endsWith("/apps/server/src/index.ts")
      ? { ...found, url: `${found.url}?walkthrough` }
      : found;
  },
  load(url, context, next) {
    if (!url.endsWith(`${file}?walkthrough`)) return next(url, context);
    const real = JSON.stringify(url.replace("?walkthrough", ""));
    return {
      format: "module",
      shortCircuit: true,
      source: `
import net from "node:net";
import * as real from ${real};
export * from ${real};
const io = {
  resolve: async (host) => {
    if (host === "plant.example.test") return ["10.20.0.8"];
    if (host.endsWith(".example.test")) return ["93.184.216.34"];
    throw Object.assign(new Error("none"), { code: "ENOTFOUND" });
  },
  connect: () => net.connect({ host: "127.0.0.1", port: ${port} }),
  deadlineMs: 2500,
};
export const createWebhookPoster = () => real.createWebhookPoster(io);
export const createWebhookSaveCheck = () => real.createWebhookSaveCheck(io);
`,
    };
  },
});
