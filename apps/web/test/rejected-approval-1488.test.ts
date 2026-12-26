import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { decision } from "./approval-items.ts";
import { elements, mount, type Props, unmountAll } from "./drive-component.ts";
import { pressed } from "./drive-form.ts";

// What a rejected work order tells its planner to do next (#1488).
const { RejectedApproval } = await import(
  "../src/work-orders/RejectedApproval.tsx"
);
const { createWorkOrdersApi } = await import("../src/work-orders-api.ts");
afterEach(unmountAll);

const draw = (over: Props = {}) => {
  const pressedOn: string[] = [];
  const page = mount(RejectedApproval as never, {
    approval: {
      id: "a1",
      state: "rejected",
      started_before: false,
      rule: { id: "r1", name: "Big jobs" },
      decided: decision("a1", { decision: "rejected", reason: "Too much." }),
      submit_again: { allowed: true },
    },
    holds: true,
    mayEdit: true,
    mayCancel: true,
    online: true,
    busy: false,
    problem: null,
    timeZone: "America/Chicago",
    onCheck: null,
    onSubmitAgain: () => pressedOn.push("submit"),
    onCancel: () => pressedOn.push("cancel"),
    ...over,
  });
  const buttons = elements(page.tree()).filter(({ type }) => type === "button");
  return { buttons, pressedOn };
};

describe("a rejection on the work order", () => {
  it("submits again and cancels by two buttons of their own", () => {
    const { buttons, pressedOn } = draw();
    assert.equal(buttons.length, 2);
    buttons[0]?.props.onClick(pressed());
    buttons[1]?.props.onClick();
    assert.deepEqual(pressedOn, ["submit", "cancel"]);
  });

  it("keeps Submit again in reach, and still, until something changed", () => {
    const locked = draw({
      approval: {
        decided: decision("a1", { decision: "rejected", reason: "No." }),
        submit_again: { allowed: false },
      },
    });
    const [submit] = locked.buttons;
    assert.equal(submit?.props.disabled, false);
    assert.equal(submit?.props["aria-disabled"], true);
    assert.ok(submit?.props["aria-describedby"]);
    submit?.props.onClick(pressed());
    assert.deepEqual(locked.pressedOn, []);
  });

  it("has only Check again while Hum couldn't say what came of it", () => {
    let checks = 0;
    const { buttons, pressedOn } = draw({
      mayCancel: false,
      onCheck: () => checks++,
    });
    assert.deepEqual(
      buttons.map(({ props }) => props.children),
      ["Check again"],
    );
    buttons[0]?.props.onClick(pressed());
    assert.deepEqual([checks, pressedOn], [1, []]);
  });

  it("asks for nothing once the work had started", () => {
    assert.equal(draw({ holds: false }).buttons.length, 0);
  });

  it("reads a refused submission, and calls one it can't read unknown", async () => {
    const answer = (status: number, body: unknown) =>
      createWorkOrdersApi(
        (async () =>
          new Response(JSON.stringify(body), { status })) as typeof fetch,
      )
        .submitApproval("w1", "a1")
        .then((r) => (r.ok ? "ok" : r.error.error));
    assert.equal(
      await answer(409, { error: "approval_nothing_changed" }),
      "approval_nothing_changed",
    );
    assert.equal(await answer(403, { error: "person_only" }), "person_only");
    assert.equal(await answer(200, { outcome: "asked" }), "server_error");
  });
});
