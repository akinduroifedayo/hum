# Describe a rule on the web (#1505): remake the pictures

Text only. From the repo root, at this branch, with packages installed, PostgreSQL
running and `DATABASE_URL` set to a server where the role may create databases:

```sh
node proof/describe-rule-1505/capture.mjs /tmp/describe-rule-proof
```

It takes about two minutes and needs no network. It builds the web app here and at two
old commits (from `git archive`, into the output folder), and drives them in Chromium
through Playwright. Four lanes run side by side, each with its own new database, seeded
with `scripts/dev-fixture.mjs`, and one real Hum server from this checkout. An old web
build stands in front of that same server. The provider is Hum's own development fake
behind the real gateway, with each call written down. The databases are dropped at the
end; sample data is invented.

- `before/` and `after/`: the same state, size and theme on both builds. Before is
  `c2cd18691` for the list, the editor and AI settings, and `36c4a58f8` for the rest.
- `preview/`: states that are new, so they have no Before.
- `video/describe-a-rule.webm`: draft, reject, draft again, edit, Back, a lost answer,
  the retry, saved off, switched on.
- `report.json`: each check with what it saw, and every provider call. `stubbed` lists
  every answer made up here, such as `draft_unsettled`, the 503s and AI settings asking
  whether the provider can be reached.
- `accessible-tree.txt`: what a screen reader is given. `keyboard.json`: where focus was
  after each key.

`zoom-200-*` is Chromium's own page zoom at 200%, and `text-24-*` its own font size
settings (default 32px, minimum 24px), each set in a new browser profile. Hum sizes its
words in px, so the minimum is what enlarges them. Neither stands for text scaling in
the operating system, other browsers or a screen magnifier.

The hour-old preview uses the browser page's clock; the server's clock isn't moved.

It exits with 1 if a check fails. Name scenes after the folder to run only those, such
as `retry,video`. Add `was` after them to drive the web at `36c4a58f8` instead, where
the checks for the new rules fail:

```sh
node proof/describe-rule-1505/capture.mjs /tmp/describe-rule-was rejects,choosing,stale was
```

The pictures stay on your machine: this repo is public.
