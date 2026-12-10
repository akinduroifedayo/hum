import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseRequestReadView,
  type RequestReadView,
} from "../src/request-view.ts";

// The read-only request page (#706): what a site reader who doesn't triage
// reads about one request. Nothing Planner-only and never an email address.

const REQUEST = "6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b";
const SITE = "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b";
const ASSET = "2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c";
const PHOTO = "7a1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b";
const ORDER = "8b2d3c9f-4b5e-4f60-8b1c-2d3e4f5a6b7c";
const OTHER = "9c3e4d0a-5c6f-4071-9c2d-3e4f5a6b7c8d";

const sent = {
  id: REQUEST,
  site_id: SITE,
  state: "sent",
  created_at: "2026-12-03T06:38:00.000Z",
  description: "Squealing from the drive end. Housing is hot.",
  source: { kind: "qr", target: "M-304", signed_in: false },
  asset: {
    id: ASSET,
    name: "Drive Motor M-304",
    code: "M-304",
    place: { name: "Line 3", path: ["Packaging Hall"] },
    criticality: "A",
    condition: "stopped",
    main_photo: { kind: "media", id: PHOTO },
    drawing: "07",
  },
  place: null,
  email: "none",
  photos: [
    { id: PHOTO, ready: true },
    { id: ORDER, ready: false },
  ],
  planners: ["Lena Okafor", "Priya Nair"],
  open_work: [
    { id: OTHER, code: "WO-1042", title: "Bearing check", may_open: true },
  ],
  decided: null,
  viewer: { may_comment: true, triages: false },
};

const approved = {
  ...sent,
  state: "approved",
  decided: {
    by_name: "Priya Nair",
    at: "2026-12-03T06:52:00.000Z",
    work_order: {
      id: ORDER,
      code: "WO-1053",
      title: "Replace drive-end bearing",
      may_open: true,
    },
    reason: null,
    carries: { photos: false, comments: true },
  },
};

describe("the read-only request view (#706)", () => {
  it("reads a waiting request on an asset", () => {
    const view: RequestReadView = parseRequestReadView(sent);
    assert.deepEqual(view, sent);
  });

  it("reads a place request, with no asset and the place's path", () => {
    const place = {
      ...sent,
      source: { kind: "qr", target: "Line 3", signed_in: true },
      asset: null,
      place: { name: "Line 3", path: ["Dallas", "Packaging Hall"] },
    };
    assert.deepEqual(parseRequestReadView(place), place);
  });

  it("reads approved, merged and rejected requests", () => {
    assert.deepEqual(parseRequestReadView(approved), approved);
    const merged = {
      ...approved,
      state: "merged",
      decided: {
        ...approved.decided,
        work_order: { id: OTHER, code: null, title: "Bearing check", may_open: false },
      },
    };
    assert.deepEqual(parseRequestReadView(merged), merged);
    const rejected = {
      ...sent,
      state: "rejected",
      decided: {
        by_name: "Priya Nair",
        at: "2026-12-03T06:55:00.000Z",
        work_order: null,
        reason: "Guard rubbing, not the motor.",
        carries: { photos: false, comments: false },
      },
    };
    assert.deepEqual(parseRequestReadView(rejected), rejected);
  });

  it("reads every email line and refuses any other", () => {
    for (const email of ["on", "off", "none", "no_mail_service"])
      assert.equal(parseRequestReadView({ ...sent, email }).email, email);
    assert.throws(() =>
      parseRequestReadView({ ...sent, email: "ada@example.test" }),
    );
  });

  it("keeps only the view's own fields, so nothing else reaches the page", () => {
    const view = parseRequestReadView({
      ...sent,
      requester_email: "rita@example.test",
      suggestion: { title: "Replace bearing" },
      likely_duplicate: OTHER,
      asset: { ...sent.asset, criticality_answers: { safety: 5 } },
    });
    assert.deepEqual(view, sent);
    assert.doesNotMatch(JSON.stringify(view), /@|suggestion|duplicate/);
  });

  it("refuses a decision that doesn't match the state", () => {
    assert.throws(() => parseRequestReadView({ ...sent, decided: approved.decided }));
    assert.throws(() => parseRequestReadView({ ...approved, decided: null }));
    assert.throws(() =>
      parseRequestReadView({
        ...approved,
        decided: { ...approved.decided, work_order: null },
      }),
    );
    assert.throws(() =>
      parseRequestReadView({
        ...approved,
        state: "rejected",
        decided: { ...approved.decided, reason: "No" },
      }),
      "a rejected request has no receiving work order",
    );
    assert.throws(() =>
      parseRequestReadView({
        ...approved,
        state: "rejected",
        decided: { ...approved.decided, work_order: null, reason: null },
      }),
      "a rejected request keeps the reason the requester sees",
    );
  });

  it("refuses an asset and a place together, or neither", () => {
    assert.throws(() =>
      parseRequestReadView({ ...sent, place: { name: "Line 3", path: [] } }),
    );
    assert.throws(() => parseRequestReadView({ ...sent, asset: null }));
  });

  it("refuses wrong shapes", () => {
    for (const bad of [
      null,
      [],
      { ...sent, id: "nope" },
      { ...sent, state: "lost" },
      { ...sent, created_at: "yesterday" },
      { ...sent, source: { kind: "app", target: "M-304", signed_in: true } },
      { ...sent, photos: [{ id: PHOTO, ready: "yes" }] },
      { ...sent, planners: [3] },
      { ...sent, open_work: [{ id: OTHER, code: "WO-1", title: "x" }] },
      { ...sent, viewer: { may_comment: true } },
      { ...sent, asset: { ...sent.asset, criticality: "E" } },
      { ...sent, asset: { ...sent.asset, condition: "warning" } },
      { ...sent, asset: { ...sent.asset, place: { name: "Line 3" } } },
    ])
      assert.throws(() => parseRequestReadView(bad), JSON.stringify(bad));
  });
});
