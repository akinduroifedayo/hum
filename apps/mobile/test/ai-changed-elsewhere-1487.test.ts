import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AiSettingsView } from "@hum/session";
import { platforms } from "./draw-part.ts";
import { type Reply, sent } from "./phone-settings-1361-draw.ts";
import { AI, ai, showAi } from "./phone-settings-1361-samples.ts";

// An Admin's phone shows an outage while another Admin changes the setup
// (#1487). The next feature save says how AI stands now.

const NOT_REACHED = "AI provider couldn’t be reached";
const ON = "AI is on";
const OFF = "AI is off for this site";
const ok = (body: unknown): Reply => ({ body });

const SHED = { id: "shed", label: "Shed server" };
const saved = (last4: string) =>
  ({ mode: "local", profile: SHED, secret: { last4 } }) as const;
const ready = ai({
  mode: "local",
  status: { kind: "ready", provider: SHED },
  saved: saved("7Q2m"),
  catalog: { ...ai().catalog, local_servers: [SHED] },
});
const outage = ai({
  ...ready,
  status: { kind: "unavailable", reason: "unreachable", provider: SHED },
});
const later = { ...ready, version: ready.version + 2 };

const saves: Record<string, [AiSettingsView, string]> = {
  "the token was replaced": [{ ...later, saved: saved("9kLp") }, ON],
  "AI was turned off": [
    { ...later, mode: "off", status: { kind: "off" } },
    OFF,
  ],
  "only a feature changed": [later, NOT_REACHED],
};

describe("A feature save on the phone after an outage", () => {
  for (const platform of platforms)
    for (const [name, [next, title]] of Object.entries(saves))
      it(`${name}, ${platform}`, async () => {
        const screen = await showAi(
          { platform },
          { [`GET ${AI}`]: ok(outage), [`PATCH ${AI}/features`]: ok(next) },
        );
        assert.ok(screen.says().includes(NOT_REACHED));
        const says = (await screen.tap("Ask Hum")).says();
        assert.equal(sent.length, 1);
        for (const each of [NOT_REACHED, ON, OFF])
          assert.equal(says.includes(each), each === title, each);
        assert.equal(says.includes("[Try again]"), title === NOT_REACHED);
      });
});
