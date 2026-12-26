import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  type ApprovalVisit,
  useApprovalVisit,
} from "../src/conflicts/useApprovalVisit.ts";
import { mount, unmountAll } from "./drive-component.ts";

afterEach(unmountAll);

function visit() {
  let hook!: ApprovalVisit;
  const page = mount(
    ({ siteId }) => {
      hook = useApprovalVisit(siteId);
      return null;
    },
    { siteId: "s1" },
  );
  return {
    now: () => {
      page.tree();
      return hook;
    },
    site: (siteId: string) => page.update({ siteId }),
  };
}

describe("the approval Back and Forward show in the Inbox (#1488)", () => {
  it("is the one the reader left it from", () => {
    const at = visit();
    at.now().open("a1");
    assert.deepEqual(at.now().opening, { id: "a1" });
    at.now().onOpened();
    at.now().leftFrom("a2");
    assert.deepEqual([at.now().opening, at.now().seen()], [null, "a2"]);
  });

  it("is none once the Inbox was opened another way", () => {
    const at = visit();
    at.now().open("a1");
    at.now().clear();
    assert.deepEqual([at.now().opening, at.now().seen()], [null, null]);
  });

  it("is none at another site, nor back at the first", () => {
    const at = visit();
    at.now().open("a1");
    at.site("s2");
    assert.deepEqual([at.now().seen(), at.now().opening], [null, null]);
    at.site("s1");
    at.now();
    assert.equal(at.now().seen(), null);
  });
});
