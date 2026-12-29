# Audit trail

Record Activity and the site's audit ledger show who changed what and when. Managers and Admins can export the site's filtered ledger.

## Sub-features

Open a field edit, read its before/after values, filter the ledger by record or person, and export CSV.

## How to get to it (user POV)

Web: open a record → `Activity`, or use Ada's `Manage` → `Audit trail`. iPhone and Pixel: open the record’s `Activity`, or Ada's site sheet → `Manage` → `Audit trail`.

## Driving it with the browser and native controls

Preconditions: make a known [Model edit](assets.md) on the motor first. Keep its code, author, old/new values and time.

1. As Ada, use `Find by code or name` in the site ledger. Search the motor's code. Open the entry matching the author, time and `Model`. Verify `Was` and `Now` against the values captured at edit time. Reopen the motor’s Activity and locate the same edit.
2. Keep the filter, choose `Export CSV`, which appears once the rows load, and confirm the entry count on the dialog's `Export` button. Inspect the web download or the file shared by the phone. Check the matching record code, actor and change in the CSV. The authenticated site ledger at `GET /api/sites/:siteId/audit?table=asset&record=:id` supplies the immutable entry ID.
3. On a Hum brought back from a full export at first run, find `Restored from an export` in the site ledger. It is `Company-wide`, by the Admin who restored it, with `Went back to` and the time the export was made, on the site's clock. The time is never labelled `Now`, in the row, below 768px, in the entry or to a screen reader. The table never cuts the time: where it doesn't fit beside `Went back to`, it goes under it and that row grows. Every other row keeps its height. An export of a restored Hum brings the earlier entry back too, so each restore keeps its own Admin and time.

## Gotchas

A record reader can see permitted Activity without access to the site ledger. Querying by name searches record names and codes; choose the Person filter for an actor. A phone can show cached entries offline. Reconnect before comparing the latest edit or exporting.
