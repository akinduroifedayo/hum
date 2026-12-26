# Proof for #1475

Taken on a running Hum (verify-hum, web and server) at `67cc2583197c9fda49f7515cedf34e5b85218536`, with invented sample data. Each name ends in the browser width, 1440 or 390.

The final head, `32937234f4968774317a2bee696a8bbc4e378957`, adds only a test stand-in (`apps/mobile/test/proposals-1352.ts`), so the app shown is the same.

| Shot | What it shows |
|---|---|
| `01-preview` | A request an integration proposed, with Confirm, Edit and Reject |
| `02-editing` | Edit open on What's wrong |
| `03-refused-confirm` | Confirm refused while requests are paused for the asset. The proposal stays. |
| `04-toast` | Confirmed: `Request sent to triage` with `Open request`, no Undo |
| `05-request-confirmed` | The request it opens: who raised it and who confirmed it |
| `06-grant-off`, `07-grant-on` | The `Raise requests` switch, off then on |
| `08-triage-rows` | Triage rows: a person's request, a confirmed one and one sent under the grant |
| `09-request-under-grant` | The request sent under the grant, with no confirming person |
| `10-work-order` | The work order approved from the confirmed request, naming the program under its words |

The phone app was not run on a device. Its rows and lines are covered by tests.

## Titles that quote a program's request

Taken on a running Hum built from `cecd9dd10bd43d4612ebec61bfdf8a6eafa959b4`, with invented data, at 1440 and 390
(`titles/`). "Line Watch" is an integration with the Raise requests grant.
WO-0005 keeps the title Hum filled in, cut at 80 characters. WO-0006 is
renamed by a person between shots 04 and 05.

| Shot | Shows |
| --- | --- |
| 02-notification | Two assignments, each with the glyph and name |
| 03-list | List rows: the title is cut, the name isn't |
| 04-page-kept | Badge and name by the title, and "Raised by" under the description |
| 05-page-changed | A person's title: no mark on it; the description keeps its own |
| 06-needs-review | Needs review rows and the open clash |
| 07-audit | Audit page. At 390, taken after the rename: WO-0006 has lost its mark |
| 08-notification-after-change | The same notifications: WO-0006 has lost its mark |

Hum prints no work order titles (only labels, by code), so there is no print shot.

The final head, `b0fa3744b80e1a30bf35303c2ee0da6f3940f656`, changes one line of data after these shots: a person's
row in Schedule changes has no empty program field. Nothing drawn changes.
