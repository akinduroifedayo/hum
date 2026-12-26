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
