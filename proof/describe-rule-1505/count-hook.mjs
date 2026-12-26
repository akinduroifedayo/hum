// Loaded into the server with `--import`: swaps in the counted development fake.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) =>
    specifier.endsWith("/apps/server/dev/fake-nameplate.ts") &&
    context.parentURL?.endsWith("/apps/server/src/index.ts")
      ? next(new URL("./counted-fake.mjs", import.meta.url).href, context)
      : next(specifier, context),
});
