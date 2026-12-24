# Notifications

Each person's feed of what changed for them, and the settings that choose which events also reach their phone or email.

## Sub-features

Read the feed, filter it, open the record behind an entry, mark entries read, and change delivery for one event. Admins set the site's defaults.

## How to get to it (user POV)

Web: `Notifications` in the sidebar opens a panel. `Open full list` and `Settings` are inside it. Ada sets site defaults in `Manage` → `Notifications`. iPhone and Pixel: `Inbox`, on the tab bar or under `More`, and the site sheet → `Settings`.

## Driving it with the browser and native controls

Preconditions: complete the [Flags](flags.md) journey first, so Dana has an unread `Your flag was handled` entry.

1. As Dana, note the unread count, open `Notifications` and select that entry. `Your flags` opens and the unread count falls by one. Reload and check that the entry stays read. Compare it with `GET /api/notifications`.
2. Open `Notifications` → `Settings`. Turn off `Push for Work assigned to me or my crew` and choose `Save changes`. In `GET /api/notification-settings`, the `work_assigned` event has `push: false` and `chosen: {"push": false}`.
3. Choose `Use site Push` for that event and save again. `push` returns to the site's value and `chosen` is `null`.

## Gotchas

A switch changes nothing until `Save changes`. Inbox is always on. The Email column is absent while the installation has no mail service. A saved push setting does not prove that a phone received a push; that needs a real device.
