import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emailLink } from "../src/links.ts";
import { parseNotification } from "../src/notifications-api.ts";

const NOTE = "0b1e5c2a-4d3f-4a8b-9c1d-2e3f4a5b6c7d";
const COMMENT = "C0FFEE00-0000-4000-8000-000000000001";

describe("a request email's link (#706)", () => {
  it("opens the request page and lands on the mentioned comment", () => {
    assert.deepEqual(
      emailLink(`?notification=${NOTE}&record=request&comment=${COMMENT}`),
      {
        kind: "notification",
        id: NOTE,
        request: { commentId: COMMENT.toLowerCase() },
      },
    );
  });

  it("opens the request page with no landing when the email isn't a mention", () => {
    assert.deepEqual(emailLink(`?notification=${NOTE}&record=request`), {
      kind: "notification",
      id: NOTE,
      request: { commentId: null },
    });
  });

  it("lands nowhere for a comment that isn't an id", () => {
    assert.deepEqual(
      emailLink(`?notification=${NOTE}&record=request&comment=../api`),
      { kind: "notification", id: NOTE, request: { commentId: null } },
    );
  });

  it("keeps today's handling for a link without the request marker", () => {
    assert.deepEqual(emailLink(`?notification=${NOTE}&comment=${COMMENT}`), {
      kind: "notification",
      id: NOTE,
    });
    assert.deepEqual(emailLink(`?notification=${NOTE}&record=work_order`), {
      kind: "notification",
      id: NOTE,
    });
    assert.equal(emailLink("?notification=nope&record=request"), null);
  });
});

describe("a notification's mentioned comment (#706)", () => {
  const wire = {
    id: NOTE,
    site_id: null,
    kind: "mentioned",
    record_table: "request",
    record_id: "r1",
    code: null,
    title: "Leak by the north door",
    what: { kind: "mentioned", key: "mentioned", params: {} },
    actor: { name: "Dana Reyes", role: "Technician" },
    at: "2026-12-09T10:00:00.000Z",
    first_at: "2026-12-09T10:00:00.000Z",
    unread: true,
    update_count: 1,
    items: [
      {
        what: { kind: "mentioned", key: "mentioned", params: {} },
        actor: null,
        at: "2026-12-09T10:00:00.000Z",
        comment_id: COMMENT,
      },
    ],
  };

  it("reads the row's and each update's comment id", () => {
    const view = parseNotification({ ...wire, comment_id: COMMENT });
    assert.equal(view.comment_id, COMMENT.toLowerCase());
    assert.equal(view.items[0]?.comment_id, COMMENT.toLowerCase());
  });

  it("reads none from an older Hum or a value that isn't an id", () => {
    assert.equal(parseNotification(wire).comment_id, null);
    assert.equal(
      parseNotification({ ...wire, comment_id: 42 }).comment_id,
      null,
    );
    assert.equal(
      parseNotification({ ...wire, comment_id: "x" }).comment_id,
      null,
    );
  });
});
