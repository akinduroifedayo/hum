# Settings › Webhooks (#1490), screenshots

Taken from the real web app and server on a throwaway install, with the web code of `071718a` on `claude/cloud-worker-setup-xnsw3w` (unchanged since). Names, people and `example.test` addresses are invented. The signing secret's text was replaced with `whsec_EXAMPLE_NOT_A_SECRET` before each capture. Each state is there at 1280 and 390 wide.

| Files | State | Mocked in the browser |
| --- | --- | --- |
| `list-states-*` | Paused, off since a restore, switched off, on, and an account with no role left | Paused, switched off, skipped counts and last accepted (#1499) |
| `list-states-dark-*` | The same in dark | The same |
| `empty-*` | No webhooks yet | Nothing |
| `add-errors-*` | Saved with no name and no role | Nothing in the sheet |
| `add-address-*` | An address the server's check couldn't find (the check's answer is a test stand-in) | Nothing in the sheet |
| `secret-*` | The signing secret, the one time it shows | Only its text, as above |
| `edit-*` | Editing, events searched, a test event answered | The test event's answer (#1499) |
| `rotate-*` | Asking before a new signing secret | Nothing in the dialog |
| `private-*` | Private addresses on, with focus back on the row after the sheet closed | As in the list |
| `remove-*` | Asking before a webhook is removed | Nothing in the dialog |

## Test, pause and resume answers (review of `62dbe73`)

Taken with the web code of `d6c698a`, at 1440 and 390 wide. The answers of the three #1499 routes are mocked in the browser; the save in `test-not-sent-why-*` is the real server's, with the same test stand-in for the address check.

| Files | State |
| --- | --- |
| `test-not-sent-*` | Hum refused the address at send time (`not_accepted`, `status: null`) |
| `test-not-sent-why-*` | Then `Edit` and `Save webhook` with nothing changed |
| `test-lost-*` | A test whose answer was lost |
| `test-conflict-*` | The same test asked for again, answered `intent_conflict` |
| `test-after-conflict-*` | The next press, a new test, accepted |
| `pause-conflict-*` | A pause answered `intent_conflict` |
