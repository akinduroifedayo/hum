import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import {
  newReportChart,
  type SavedReport,
  type SavedReportDraft,
} from "@hum/session";
import {
  createReportAuthor,
  type ReportAuthorApi,
} from "../src/reports/builder/report-author.ts";

const SITE = randomUUID();
const REPORT = randomUUID();
const DRAFT = randomUUID();
const definition = { charts: [newReportChart(randomUUID(), "backlog_count")] };
const published: SavedReport = {
  id: REPORT,
  name: "Published example",
  definition,
  revision: 2,
  access: "owner",
};
const original: SavedReportDraft = {
  id: DRAFT,
  report_id: REPORT,
  name: "Original draft",
  definition,
  base: published.revision,
  revision: 1,
};

const okay = <T>(value: T) => ({ ok: true, value }) as const;
const refused = (error: string) => ({ ok: false, error: { error } }) as const;

function authorWith(over: Partial<ReportAuthorApi>) {
  const api: ReportAuthorApi = {
    drafts: async () => okay([original]),
    open: async () => okay(published),
    ask: async () => refused("server_error"),
    saveDraft: async () => refused("server_error"),
    discardDraft: async () => refused("server_error"),
    publish: async () => refused("server_error"),
    start: async () => refused("server_error"),
    run: async () => refused("server_error"),
    cancel: async () => refused("server_error"),
    ...over,
  };
  return createReportAuthor({
    site: SITE,
    start: {
      report_id: REPORT,
      published,
      draft: original,
      content: { name: original.name, definition },
    },
    api,
    // Drive the save and retry explicitly, independently of the autosave timer.
    wait: () => new Promise<void>(() => {}),
  });
}

it("keeps local changes unconfirmed when a lost publish request is followed by a different publication", async () => {
  const differentlyPublished = {
    ...published,
    name: "Different content published elsewhere",
    revision: published.revision + 1,
  };
  let remotePublished = false;
  const author = authorWith({
    drafts: async () => okay(remotePublished ? [] : [original]),
    open: async () => okay(remotePublished ? differentlyPublished : published),
    async publish() {
      if (remotePublished) return refused("changed");
      // The request never arrives. The other tab publishes its own edit.
      remotePublished = true;
      return refused("no_connection");
    },
  });

  try {
    assert.equal(await author.publish(), null);
    assert.equal(author.current().problem, "no_connection");

    assert.equal(await author.publish(), null);
    assert.equal(author.current().changed, true);
    assert.equal(author.current().draft.edits.present.name, original.name);
  } finally {
    author.close();
  }
});

it("keeps a restore that was saved after the first tab saw a save conflict", async () => {
  let remote = {
    ...original,
    name: "Second-tab change",
    revision: original.revision + 1,
  };
  const author = authorWith({
    drafts: async () => okay([remote]),
    async saveDraft(_site, id, input) {
      assert.equal(id, remote.id);
      if (input.revision !== remote.revision) return refused("changed");
      remote = { ...input, id, revision: input.revision + 1 };
      return okay(remote);
    },
  });

  try {
    author.session.change({ name: "First-tab edit", definition });
    assert.equal(await author.publish(), null);
    assert.equal(author.current().problem, "changed");

    const restored = {
      ...remote,
      name: "Restored earlier version",
      revision: remote.revision + 1,
    };
    remote = restored;

    await author.settle("mine");
    assert.deepEqual(remote, restored);
    assert.equal(author.current().draft.edits.present.name, "First-tab edit");
  } finally {
    author.close();
  }
});
