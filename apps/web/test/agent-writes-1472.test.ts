import assert from "node:assert/strict";
import { it } from "node:test";
import { AGENT_WRITES_HEADER } from "@hum/session";
import { createAgentProposalsApi } from "../src/agent-proposals-api.ts";
import { createAgentsApi } from "../src/agents-api.ts";
import { createMetersApi } from "../src/meters-api.ts";
import { createNotificationsApi } from "../src/notifications-api.ts";
import { createPeopleApi } from "../src/people-api.ts";

const ID = "00000000-0000-4000-8000-00000000a601";

it("says which later writes it reads wherever a proposal, grant, count or reading comes back (#1472, #1473, #1475)", async () => {
  const sent: [string, string | null][] = [];
  const net: typeof fetch = async (input, init) => {
    sent.push([
      new URL(String(input), "https://hum.invalid").pathname,
      new Headers(init?.headers).get(AGENT_WRITES_HEADER),
    ]);
    return new Response(null, { status: 500 });
  };
  await createAgentProposalsApi(net).queue(ID);
  await createAgentsApi(net).detail(ID);
  await createPeopleApi(net).list(ID);
  await createMetersApi(net).detail(ID, ID);
  const notifications = createNotificationsApi(net);
  await notifications.transport.waiting?.(ID);
  await notifications.automatic.waiting?.(ID);
  assert.equal(sent.length, 6);
  for (const [path, kinds] of sent)
    assert.equal(
      kinds,
      "meter_reading,comment,comment_edit,comment_withdraw,status_move,request_create",
      path,
    );
});
