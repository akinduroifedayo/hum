// Loaded into the server with `--import`: swaps in the counted development fake.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) =>
    specifier.endsWith("/apps/server/dev/fake-nameplate.ts") &&
    context.parentURL?.endsWith("/apps/server/src/index.ts")
      ? next(new URL("./counted-fake.mjs", import.meta.url).href, context)
      : next(specifier, context),
});

// The settings page asks whether the provider answers, past the fake. Its
// address is invented, so that question is answered here and never sent.
const real = globalThis.fetch;
globalThis.fetch = (url, init) =>
  String(url?.url ?? url).startsWith("https://fake-ai.invalid/")
    ? Promise.resolve(Response.json({ ok: true }))
    : real(url, init);
