import assert from "node:assert/strict";
import { it } from "node:test";
import type { InboxAnswer, InboxTransport } from "@hum/session";
import { act, createElement } from "react";
import {
  type Notifications,
  useNotifications,
} from "../src/notifications/useNotifications.ts";
import { createNotificationsApi } from "../src/notifications-api.ts";
import { mount } from "./client-root.ts";

function row(title: string, kind = "mentioned", site = "A") {
  const hook = kind === "webhook_switched_off";
  const at =
    hook || title === "Earlier"
      ? "2026-12-08T09:00:00Z"
      : "2026-12-08T10:00:00Z";
  return {
    id: title,
    title,
    kind,
    site_id: site,
    at,
    first_at: at,
    record_table: hook ? "webhook" : "work_order",
    record_id: title,
    code: null,
    unread: true,
    update_count: 1,
    what: { kind, key: kind, params: {} },
  };
}

const job = row("Job");
const hook = row("Line board", "webhook_switched_off");
function page(
  notifications: ReturnType<typeof row>[],
  next: string | null = null,
): InboxAnswer {
  return { kind: "ok", body: { notifications, next } };
}

async function setup(list: InboxTransport["list"]) {
  const marks: unknown[] = [];
  const transport: InboxTransport = {
    list,
    async markRead(site, ids) {
      marks.push([site, ids]);
      return { kind: "ok", body: {} };
    },
  };
  const api = { ...createNotificationsApi(), transport, automatic: transport };
  let current: Notifications;
  let roles = "Admin";
  let siteId = "A";
  function Probe() {
    current = useNotifications({
      api,
      roles,
      siteId,
      personId: "reader",
      enabled: true,
      open: "page",
      online: false,
      onSignedOut: () => {},
    });
    return null;
  }
  const root = await mount(Probe);
  return {
    marks,
    read: () => current,
    titles: () => current.feed.rows.map((r) => r.title),
    change(role: string, site = "A") {
      roles = role;
      siteId = site;
      return act(async () => root.render(createElement(Probe)));
    },
    close: () => act(async () => root.unmount()),
  };
}

it("drops Admin history on demotion and keeps Technician pagination across refresh", async () => {
  let admin = true;
  const app = await setup(async (site, _, before) => {
    if (site === "B") return page([row("Other", "mentioned", site)]);
    if (admin) return before ? page([hook]) : page([job], "older");
    return before ? page([row("Earlier")]) : page([job], "older");
  });
  try {
    await act(async () => app.read().loadMore());
    assert.deepEqual(app.titles(), ["Job", "Line board"]);
    assert.equal(app.read().unread.more, true);
    admin = false;
    await app.change("Technician");
    await act(async () => app.read().refreshAutomatically());
    assert.deepEqual(app.titles(), ["Job"]);
    assert.equal(app.read().unread.count, 1);
    await act(async () => app.read().loadMore());
    await act(async () => app.read().refreshAutomatically());
    assert.deepEqual(app.titles(), ["Job", "Earlier"]);
    await app.change("Technician", "B");
    assert.deepEqual(app.titles(), ["Other"]);
  } finally {
    await app.close();
  }
});

it("rejects old requests and read actions even when the new role cannot refresh", async () => {
  let finish!: (answer: InboxAnswer) => void;
  const stale = new Promise<InboxAnswer>((resolve) => {
    finish = resolve;
  });
  let answer: InboxAnswer | Promise<InboxAnswer> = page([job, hook]);
  const app = await setup(async () => answer);
  try {
    const old = app.read();
    const notice = old.feed.rows[1];
    assert.ok(notice);
    answer = stale;
    await act(async () => old.refreshAutomatically());
    answer = { kind: "unreachable" };
    await app.change("Technician");
    await act(async () => {
      old.markRead(notice);
      old.markAllRead();
      finish(page([job, hook]));
    });
    assert.deepEqual(app.titles(), []);
    assert.equal(app.read().feed.load, "failed");
    assert.equal(app.read().unread.count, 0);
    assert.deepEqual(app.marks, []);
    answer = page([job]);
    await act(async () => app.read().retry());
    assert.deepEqual(app.titles(), ["Job"]);
  } finally {
    await app.close();
  }
});
