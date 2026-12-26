import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COMMENT_BODY_MAX,
  COMMENT_EDIT_MS,
  type CommentPhoto,
  type CommentRow,
  type CommentVersionRow,
  type CommentViewer,
  commentActivity,
  commentPhotoOf,
  commentProblem,
  commentProgramLine,
  commentRowOf,
  commentThread,
  commentVersionRowOf,
  mayComment,
  mayMessageRequester,
  mentionable,
  mentionSegments,
  moveCommentMentions,
  programInText,
  requesterReach,
  seesCommentHistory,
  trimCommentDraft,
  visibleVersions,
} from "../src/comments.ts";
import type { SiteCrew, SitePerson } from "../src/schedule.ts";

// Invented people, site and records only.
const SITE = "site-dal";
const DANA = "00000000-0000-4000-8000-000000000da0";
const SAM = "00000000-0000-4000-8000-0000000005a0";
const ALEX = "00000000-0000-4000-8000-0000000a1e00";
const GUEST = "00000000-0000-4000-8000-0000000c0a00";
const WO = "00000000-0000-4000-8000-00000000a001";
const REQ = "00000000-0000-4000-8000-00000000b001";
const CREW = "00000000-0000-4000-8000-00000000c001";

const T0 = Date.parse("2026-12-07T09:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

const dana: CommentViewer = {
  id: DANA,
  name: "Dana Reyes",
  roles: ["Technician"],
};
const sam: CommentViewer = { id: SAM, name: "Sam Kim", roles: ["Supervisor"] };
const guest: CommentViewer = {
  id: GUEST,
  name: "Casey Ortiz",
  roles: [],
  guest: true,
};

let n = 0;
const id = () =>
  `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, "0")}`;

function comment(over: Partial<CommentRow> = {}): CommentRow {
  return {
    id: id(),
    site_id: SITE,
    record: { table: "work_order", id: WO },
    to_requester: false,
    author_id: DANA,
    author_name: "Dana Reyes",
    author_role: "Technician",
    made_at: at(0),
    made_offline: false,
    created_at: at(0),
    body: null,
    mentions: [],
    ...over,
  };
}

function version(
  of: CommentRow,
  over: Partial<CommentVersionRow> = {},
): CommentVersionRow {
  return {
    id: id(),
    site_id: SITE,
    comment_id: of.id,
    number: 1,
    kind: "post",
    body: "Bearing noise at the drive end",
    mentions: [],
    author_id: of.author_id,
    author_name: of.author_name,
    made_at: of.made_at,
    made_offline: false,
    created_at: of.created_at,
    ...over,
  };
}

/** A comment Dana posted, then edited, then withdrew. */
function editedThenWithdrawn() {
  const c = comment();
  const versions = [
    version(c),
    version(c, {
      number: 2,
      kind: "edit",
      body: "Bearing noise, both ends",
      made_at: at(5),
    }),
    version(c, { number: 3, kind: "withdraw", body: null, made_at: at(30) }),
  ];
  return { c, versions };
}

test("a Technician sees only the current words; an edit shows Edited", () => {
  const c = comment();
  const versions = [
    version(c),
    version(c, {
      number: 2,
      kind: "edit",
      body: "Bearing noise, both ends",
      made_at: at(5),
    }),
  ];
  const [view] = commentThread({
    comments: [c],
    versions,
    media: [],
    viewer: sam,
    now: T0,
  });
  assert.equal(view?.body, "Bearing noise, both ends");
  assert.equal(view?.edited, true);
  assert.equal(view?.history?.length, 2);
  assert.deepEqual(
    view?.history?.map((h) => h.number),
    [2, 1],
  );

  const other: CommentViewer = {
    id: ALEX,
    name: "Alex Moreno",
    roles: ["Technician"],
  };
  const [plain] = commentThread({
    comments: [c],
    versions,
    media: [],
    viewer: other,
    now: T0,
  });
  assert.equal(plain?.body, "Bearing noise, both ends");
  assert.equal(plain?.edited, true);
  assert.equal(plain?.history, null);
});

test("a withdrawn comment shows no words to a viewer without history; a Supervisor sees them", () => {
  const { c, versions } = editedThenWithdrawn();
  const other: CommentViewer = {
    id: ALEX,
    name: "Alex Moreno",
    roles: ["Technician"],
  };
  const [plain] = commentThread({
    comments: [c],
    versions,
    media: [],
    viewer: other,
    now: T0,
  });
  assert.equal(plain?.body, null);
  assert.deepEqual(plain?.withdrawn, { name: "Dana Reyes", at: at(30) });
  assert.equal(plain?.edited, false);
  assert.equal(plain?.history, null);
  assert.equal(JSON.stringify(plain).includes("Bearing"), false);

  const [full] = commentThread({
    comments: [c],
    versions,
    media: [],
    viewer: sam,
    now: T0,
  });
  assert.equal(full?.body, null);
  assert.deepEqual(
    full?.history?.map((h) => [h.kind, h.body]),
    [
      ["withdraw", null],
      ["edit", "Bearing noise, both ends"],
      ["post", "Bearing noise at the drive end"],
    ],
  );
});

test("history follows the role: Supervisor, Manager and Admin; never a guest", () => {
  assert.equal(seesCommentHistory(dana), false);
  assert.equal(seesCommentHistory(sam), true);
  assert.equal(seesCommentHistory({ roles: ["Manager"] }), true);
  assert.equal(seesCommentHistory({ roles: ["Admin"] }), true);
  assert.equal(seesCommentHistory({ roles: ["Planner", "Team lead"] }), false);
  assert.equal(
    seesCommentHistory({ roles: ["Supervisor"], guest: true }),
    false,
  );
});

test("visibleVersions keeps every version with history, else the latest per comment", () => {
  const { c, versions } = editedThenWithdrawn();
  const d = comment();
  const queued = version(d, {
    number: null,
    kind: "edit",
    body: "Queued edit",
    made_at: at(2),
  });
  const all = [...versions, version(d), queued].reverse();
  assert.deepEqual(
    visibleVersions(all, true)
      .filter((v) => v.comment_id === c.id)
      .map((v) => v.number),
    [1, 2, 3],
  );
  const latest = visibleVersions(all, false);
  assert.equal(latest.length, 2);
  assert.equal(latest.find((v) => v.comment_id === c.id)?.kind, "withdraw");
  assert.equal(latest.find((v) => v.comment_id === d.id)?.body, "Queued edit");
});

test("edit time left counts from when the comment reached Hum, for its author only", () => {
  const c = comment({ made_at: at(-60), created_at: at(0) });
  const versions = [version(c)];
  const view = (viewer: CommentViewer, now: number) =>
    commentThread({ comments: [c], versions, media: [], viewer, now })[0];

  assert.equal(view(dana, T0 + 60_000)?.editLeftMs, COMMENT_EDIT_MS - 60_000);
  assert.equal(view(dana, T0 + 60_000)?.mayEdit, true);
  assert.equal(view(sam, T0 + 60_000)?.editLeftMs, null);
  assert.equal(view(sam, T0 + 60_000)?.mayEdit, false);
  assert.equal(view(sam, T0 + 60_000)?.mayWithdraw, false);
  assert.equal(view(dana, T0 + COMMENT_EDIT_MS)?.editLeftMs, null);
  assert.equal(view(dana, T0 + 16 * 60_000)?.mayEdit, false);
  assert.equal(view(dana, T0 + 16 * 60_000)?.mayWithdraw, true);

  const { c: gone, versions: goneVersions } = editedThenWithdrawn();
  const [withdrawn] = commentThread({
    comments: [gone],
    versions: goneVersions,
    media: [],
    viewer: dana,
    now: T0,
  });
  assert.equal(withdrawn?.editLeftMs, null);
  assert.equal(withdrawn?.mayWithdraw, false);
});

test("a comment still on the device is the viewer's, shows its words and stays editable", () => {
  const c = comment({
    author_id: "",
    author_name: "",
    author_role: null,
    created_at: null,
    made_offline: true,
    body: "@Sam Kim drive end is hot",
    mentions: [{ kind: "person", id: SAM, label: "Sam Kim", at: 0 }],
  });
  const [view] = commentThread({
    comments: [c],
    versions: [],
    media: [],
    viewer: dana,
    now: T0 + 3_600_000,
  });
  assert.equal(view?.author.id, DANA);
  assert.equal(view?.author.name, "Dana Reyes");
  assert.equal(view?.body, "@Sam Kim drive end is hot");
  assert.equal(view?.reachedAt, null);
  assert.equal(view?.madeOffline, true);
  assert.equal(view?.editLeftMs, null);
  assert.equal(view?.mayEdit, true);

  // A pulled comment whose version 1 hasn't arrived yet isn't shown.
  assert.deepEqual(
    commentThread({
      comments: [comment()],
      versions: [],
      media: [],
      viewer: dana,
      now: T0,
    }),
    [],
  );
});

test("the thread is newest first by device time, ties by id; photos and Uploading", () => {
  const early = comment({
    id: "00000000-0000-4000-8000-0000000000e1",
    made_at: at(1),
    created_at: at(20),
  });
  const late = comment({
    id: "00000000-0000-4000-8000-0000000000e2",
    made_at: at(10),
    created_at: at(11),
  });
  const tie = comment({
    id: "00000000-0000-4000-8000-0000000000e3",
    made_at: at(10),
    created_at: at(12),
  });
  const versions = [version(early), version(late), version(tie)];
  const photo = (over: Partial<CommentPhoto>): CommentPhoto => ({
    id: id(),
    comment_id: early.id,
    verified_at: null,
    deleted_at: null,
    purged_at: null,
    missing: null,
    ...over,
  });
  const media = [
    photo({ verified_at: at(21) }),
    photo({}),
    photo({ deleted_at: at(22) }),
    photo({ comment_id: null }),
    photo({
      comment_id: late.id,
      missing: {
        at: at(30),
        by: SAM,
        name: "Sam Kim",
        role: "Supervisor",
        reason: "Phone lost",
      },
    }),
  ];
  const views = commentThread({
    comments: [early, late, tie],
    versions,
    media,
    viewer: dana,
    now: T0,
  });
  assert.deepEqual(
    views.map((v) => v.id),
    [tie.id, late.id, early.id],
  );
  const first = views.find((v) => v.id === early.id);
  assert.deepEqual(
    first?.photos.map((p) => p.verified),
    [true, false],
  );
  assert.equal(first?.uploading, true);
  const marked = views.find((v) => v.id === late.id);
  assert.equal(marked?.photos.length, 1);
  assert.equal(marked?.uploading, false);
});

test("a purchase order comment shows a queued post and only its live photos", () => {
  const order = id();
  const post = commentRowOf({
    id: id(),
    site_id: SITE,
    purchase_order_id: order,
    made_at: at(3),
    made_offline: true,
    body: "Delivery docket attached",
  });
  assert.ok(post);
  assert.deepEqual(post.record, { table: "purchase_order", id: order });
  assert.equal(
    commentProblem("comment", {
      purchase_order_id: order,
      body: "Delivery docket attached",
    }),
    null,
  );

  const photo = { id: id(), comment_id: post.id, kind: "photo" };
  assert.equal(commentPhotoOf({ ...photo, comment_id: null }), null);
  assert.equal(commentPhotoOf({ ...photo, kind: "recording" }), null);
  const thread = (verified_at: string | null) =>
    commentThread({
      comments: [post],
      versions: [],
      media: [
        commentPhotoOf({ ...photo, verified_at }),
        commentPhotoOf({ ...photo, id: id(), comment_id: id() }),
        commentPhotoOf({ ...photo, id: id(), purged_at: at(5) }),
      ].filter((row) => row !== null),
      viewer: dana,
      now: T0,
    })[0];

  assert.equal(thread(null)?.madeOffline, true);
  assert.equal(thread(null)?.reachedAt, null);
  assert.deepEqual(thread(null)?.photos, [{ id: photo.id, verified: false }]);
  assert.equal(thread(null)?.uploading, true);
  assert.deepEqual(thread(at(4))?.photos, [{ id: photo.id, verified: true }]);
  assert.equal(thread(at(4))?.uploading, false);
});

test("mentionSegments cuts the body at valid mentions only", () => {
  const body = "@Dana Reyes and @Line 3 Day crew: check @Nobody";
  const segments = mentionSegments(body, [
    { kind: "crew", id: CREW, label: "Line 3 Day crew", at: 16 },
    { kind: "person", id: DANA, label: "Dana Reyes", at: 0 },
    { kind: "person", id: SAM, label: "Sam Kim", at: 40 },
    { kind: "person", id: ALEX, label: "Dana", at: 0 },
  ]);
  assert.deepEqual(
    segments.map((s) => [s.text, s.mention?.id ?? null]),
    [
      ["@Dana Reyes", DANA],
      [" and ", null],
      ["@Line 3 Day crew", CREW],
      [": check @Nobody", null],
    ],
  );
  assert.equal(segments.map((s) => s.text).join(""), body);
  assert.deepEqual(mentionSegments("", []), []);
});

test("commentActivity merges by device time and groups carried runs", () => {
  type Entry = { id: string; at: string };
  const carried = {
    request_id: REQ,
    place: "Drive Motor M-304",
    sent_at: "2026-12-03T07:38:00.000Z",
  };
  const onRequest = (made: number) =>
    comment({
      record: { table: "request", id: REQ },
      made_at: at(made),
      created_at: at(made),
    });
  const r1 = onRequest(1);
  const r2 = onRequest(2);
  const r3 = onRequest(8);
  const own = comment({ made_at: at(6) });
  const views = commentThread({
    comments: [r1, r2, r3, own],
    versions: [r1, r2, r3, own].map((c) => version(c)),
    media: [],
    viewer: dana,
    now: T0,
    carried: [carried],
  });
  assert.deepEqual(views.find((v) => v.id === r1.id)?.carriedFrom, carried);
  assert.equal(views.find((v) => v.id === own.id)?.carriedFrom, null);

  const approved: Entry = { id: "approved", at: at(5) };
  const created: Entry = { id: "created", at: at(6) };
  const items = commentActivity([approved, created], views, (e) => e.at);
  assert.deepEqual(
    items.map((item) =>
      item.kind === "entry"
        ? item.entry.id
        : item.kind === "comment"
          ? item.comment.id
          : [item.label, item.comments.map((c) => c.id)],
    ),
    [
      ["From request · Drive Motor M-304", [r3.id]],
      created.id,
      own.id,
      approved.id,
      ["From request · Drive Motor M-304", [r2.id, r1.id]],
    ],
  );
});

const person = (
  over: Partial<SitePerson> & { id: string; name: string },
): SitePerson => ({
  roles: ["Technician"],
  active: true,
  ...over,
});

test("mentionable offers only the record's readers and live crews", () => {
  const members = [
    person({ id: SAM, name: "Sam Kim", roles: ["Supervisor", "Planner"] }),
    person({ id: DANA, name: "Dana Reyes" }),
    person({ id: "req", name: "Robin Lee", roles: ["Requester"] }),
    person({ id: "view", name: "Val Park", roles: ["Viewer"] }),
    person({ id: "gone", name: "Gale Fox", active: false }),
  ];
  const guests = [
    person({ id: GUEST, name: "Casey Ortiz", roles: [], guest: true }),
  ];
  const crews: SiteCrew[] = [
    {
      id: CREW,
      site_id: SITE,
      name: "Line 3 Day crew",
      shift_id: null,
      member_ids: [DANA, SAM],
      archived_at: null,
      version: 1,
    },
    {
      id: "old",
      site_id: SITE,
      name: "Old crew",
      shift_id: null,
      member_ids: [],
      archived_at: at(0),
      version: 2,
    },
  ];

  const onAssigned = mentionable({
    members,
    guests,
    crews,
    record: { table: "work_order", id: WO, assignee_ids: [GUEST] },
  });
  assert.deepEqual(
    onAssigned.map((m) => [m.kind, m.name, m.detail]),
    [
      ["person", "Casey Ortiz", "Guest"],
      ["person", "Dana Reyes", "Technician"],
      ["person", "Sam Kim", "Planner, Supervisor"],
      ["person", "Val Park", "Viewer"],
      ["crew", "Line 3 Day crew", "2 people"],
    ],
  );

  const elsewhere = mentionable({
    members,
    guests,
    crews,
    record: { table: "work_order", id: WO, assignee_ids: [] },
  });
  assert.equal(
    elsewhere.some((m) => m.id === GUEST),
    false,
  );
  const onAsset = mentionable({
    members,
    guests,
    crews,
    record: { table: "asset", id: "a" },
  });
  assert.equal(
    onAsset.some((m) => m.id === GUEST || m.id === "req" || m.id === "gone"),
    false,
  );
});

test("who may comment and message the requester", () => {
  const assigned = {
    table: "work_order" as const,
    id: WO,
    assignee_ids: [GUEST],
  };
  assert.equal(mayComment(dana, assigned), true);
  assert.equal(mayComment(guest, assigned), true);
  assert.equal(mayComment(guest, { ...assigned, assignee_ids: [] }), false);
  assert.equal(mayComment(guest, { table: "asset", id: "a" }), false);
  assert.equal(
    mayComment({ id: "v", name: "Val Park", roles: ["Viewer"] }, assigned),
    false,
  );
  assert.equal(
    mayComment({ id: "r", name: "Robin Lee", roles: ["Requester"] }, assigned),
    false,
  );
  assert.equal(mayMessageRequester({ roles: ["Planner"] }), true);
  assert.equal(mayMessageRequester(dana), false);
  assert.equal(mayMessageRequester({ roles: ["Planner"], guest: true }), false);
  assert.equal(requesterReach({ id: REQ }), "status_page");
});

test("commentProblem names what is wrong with a post or a version", () => {
  const post = { work_order_id: WO, body: "Hot bearing", mentions: [] };
  assert.equal(commentProblem("comment", post), null);
  assert.equal(commentProblem("comment", { body: "x" }), "bad_record");
  assert.equal(
    commentProblem("comment", { ...post, asset_id: WO }),
    "bad_record",
  );
  assert.equal(
    commentProblem("comment", { ...post, to_requester: true }),
    "bad_to_requester",
  );
  assert.equal(
    commentProblem("comment", {
      request_id: REQ,
      body: "On it",
      to_requester: true,
    }),
    null,
  );
  assert.equal(
    commentProblem("comment", { ...post, body: "   " }),
    "body_blank",
  );
  assert.equal(
    commentProblem("comment", { ...post, body: " Hot" }),
    "body_untrimmed",
  );
  assert.equal(
    commentProblem("comment", { ...post, body: "x".repeat(COMMENT_BODY_MAX) }),
    null,
  );
  assert.equal(
    commentProblem("comment", {
      ...post,
      body: "x".repeat(COMMENT_BODY_MAX + 1),
    }),
    "body_too_long",
  );
  // Counted in characters as the database does: 4000 emoji are not too long.
  assert.equal(
    commentProblem("comment", { ...post, body: "🔧".repeat(COMMENT_BODY_MAX) }),
    null,
  );
  assert.equal(
    commentProblem("comment", { ...post, mentions: [{ kind: "team" }] }),
    "bad_mentions",
  );
  assert.equal(
    commentProblem("comment", {
      ...post,
      body: "@Sam Kim look",
      mentions: JSON.stringify([
        { kind: "person", id: SAM, label: "Sam Kim", at: 0 },
      ]),
    }),
    null,
  );
  assert.equal(
    commentProblem("comment", {
      ...post,
      body: "@Sam Kim look",
      mentions: [{ kind: "person", id: SAM, label: "Sam Kim", at: 1 }],
    }),
    "mention_misplaced",
  );
  assert.equal(
    commentProblem("comment", {
      ...post,
      body: "@Sam Kim look",
      mentions: [
        { kind: "person", id: SAM, label: "Sam Kim", at: 0 },
        { kind: "person", id: SAM, label: "Sam", at: 0 },
      ],
    }),
    "mention_misplaced",
  );

  const c = comment().id;
  assert.equal(
    commentProblem("comment_version", {
      comment_id: c,
      kind: "edit",
      body: "Both ends",
    }),
    null,
  );
  assert.equal(
    commentProblem("comment_version", { comment_id: c, kind: "withdraw" }),
    null,
  );
  assert.equal(
    commentProblem("comment_version", {
      comment_id: c,
      kind: "withdraw",
      body: "x",
    }),
    "withdraw_has_body",
  );
  assert.equal(
    commentProblem("comment_version", {
      comment_id: c,
      kind: "post",
      body: "x",
    }),
    "bad_kind",
  );
  assert.equal(
    commentProblem("comment_version", { kind: "edit", body: "x" }),
    "bad_comment",
  );
  assert.equal(
    commentProblem("comment_version", {
      comment_id: c,
      kind: "edit",
      body: "",
    }),
    "body_blank",
  );
});

test("rows parse from the database's shape and refuse malformed ones", () => {
  const row = {
    id: WO.replace("a001", "f001"),
    site_id: SITE,
    work_order_id: WO,
    request_id: null,
    asset_id: null,
    to_requester: false,
    created_by: DANA,
    author_name: "Dana Reyes",
    author_role: "Technician",
    made_at: new Date(T0),
    made_offline: true,
    created_at: new Date(T0 + 1000),
  };
  assert.deepEqual(commentRowOf(row), {
    id: row.id,
    site_id: SITE,
    record: { table: "work_order", id: WO },
    to_requester: false,
    author_id: DANA,
    author_name: "Dana Reyes",
    author_role: "Technician",
    made_at: at(0),
    made_offline: true,
    created_at: new Date(T0 + 1000).toISOString(),
    body: null,
    mentions: [],
  });
  assert.equal(commentRowOf({ ...row, asset_id: WO }), null);
  assert.equal(
    commentRowOf({ ...row, author_role: "Wizard" })?.author_role,
    null,
  );

  const v = {
    id: row.id,
    site_id: SITE,
    comment_id: row.id,
    number: 2,
    kind: "withdraw",
    body: null,
    mentions: [],
    created_by: DANA,
    author_name: "Dana Reyes",
    made_at: at(3),
    made_offline: false,
    created_at: at(3),
  };
  assert.equal(commentVersionRowOf(v)?.kind, "withdraw");
  assert.equal(commentVersionRowOf({ ...v, body: "words" }), null);
  assert.equal(commentVersionRowOf({ ...v, kind: "edit" }), null);
  assert.equal(commentVersionRowOf({ ...v, mentions: "not json" }), null);
});

test("keeps selected mentions when editing around them and trimming a draft", () => {
  const mention = {
    kind: "person" as const,
    id: "00000000-0000-4000-8000-000000000001",
    label: "Dana",
    at: 2,
  };
  const draft = trimCommentDraft("  @Dana please check  ", [mention]);
  assert.equal(draft.body, "@Dana please check");
  assert.equal(draft.mentions[0]?.at, 0);
  const shifted = moveCommentMentions(
    draft.body,
    "💬 @Dana please check",
    draft.mentions,
  );
  assert.equal(shifted[0]?.at, 3);
  assert.deepEqual(
    moveCommentMentions(
      "💬 @Dana please check",
      "💬 @Dara please check",
      shifted,
    ),
    [],
  );
});

test("a program's comment is its own, and names who confirmed the words now shown (#1473)", () => {
  const c = comment({
    author_id: ALEX,
    author_name: "Agent Plant Copilot",
    program: { name: "Plant Copilot", kind: "agent" },
  });
  const post = version(c, {
    confirmed: { by_name: "Dana Reyes", edited: true },
  });
  const edit = version(c, {
    number: 2,
    kind: "edit",
    body: "Bearing noise, both ends",
    made_at: at(5),
  });
  const shown = (versions: CommentVersionRow[]) => {
    const [view] = commentThread({
      comments: [c],
      versions,
      media: [],
      viewer: dana,
      now: T0,
    });
    assert.ok(view);
    return view;
  };
  const first = shown([post]);
  assert.equal(first.author.name, "Plant Copilot");
  assert.equal(first.mayEdit, false);
  assert.equal(first.mayWithdraw, false);
  assert.equal(commentProgramLine(first), "Edited and confirmed by Dana Reyes");
  assert.equal(commentProgramLine(shown([post, edit])), "Written under grant");
  const gone = version(c, { number: 3, kind: "withdraw", body: null });
  assert.equal(commentProgramLine(shown([post, edit, gone])), null);
  const [person] = commentThread({
    comments: [comment()],
    versions: [],
    media: [],
    viewer: dana,
    now: T0,
  });
  assert.equal(person?.program, undefined);
  assert.equal(
    programInText({ name: "Line Watch", kind: "integration" }),
    "Integration Line Watch",
  );
});
