// The development fake itself, with a line written for each call the gateway makes to it.
import { appendFileSync } from "node:fs";

const { createDevNameplateAi: real } = await import(
  `file://${process.env.PROOF_ROOT}/apps/server/dev/fake-nameplate.ts`
);
export function createDevNameplateAi(env) {
  const fake = real(env);
  return {
    config: fake.config,
    fetch: async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.feature)
        appendFileSync(
          process.env.PROOF_CALLS,
          `${JSON.stringify({ feature: body.feature, sends: Object.keys(body.data) })}\n`,
        );
      return fake.fetch(url, init);
    },
  };
}
