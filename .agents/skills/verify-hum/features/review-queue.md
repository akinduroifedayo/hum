# Review queue

A late change is held for a reviewer, who can accept it under the applicable record rules or reject it with a reason.

## Sub-features

Inspect the late edit and timeline, keep a note on a retired asset, reject with a reason, and show the decision to the author.

## How to get to it (user POV)

Web: Sam opens `Conflict Inbox` → `Review queue`, or follows `Open in review queue` on an affected record. iPhone and Pixel: Sam opens `Inbox` → the `Review queue` section. The author sees their entry under `Sent for review` on phone.

## Driving it with the native controls and browser

Preconditions: the fixture has no late entries. Use the seeded leaf asset `Dock Leveller DL-1` in Dock 1. Priya's phone must have downloaded its editable record. Use Ada online to retire it and Sam to review.

1. Disconnect Priya's phone from Hum. Edit the leaf asset’s Model to `Late inspection` and save. In Ada's web session retire that asset with the reason `Verification retirement`. Confirm Retired on web, then reconnect Priya.
2. As Sam open the late entry. Verify its author, proposed Model and the retirement in its timeline. Select `Keep as note (fields unchanged)` on web. After the Undo period, reopen the asset. Verify it stays Retired with the original Model, and its Activity records the decision. As the author, check the decision as well.

## Gotchas

The reviewer needs Supervisor, Manager or Admin and must be a different person from the author. An edit made after the phone has learned the asset is Retired cannot produce the required late entry. Retirement/restore changes asset state and history; run this journey only on the disposable fixture.
