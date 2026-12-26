# Describe a rule on the web (#1505): remake the pictures

Text only. From the repo root, at this branch, with packages installed, PostgreSQL
running and `DATABASE_URL` set to a server where the role may create databases:

```sh
node proof/describe-rule-1505/capture.mjs /tmp/describe-rule-proof
```

It takes about two minutes and needs no network. It builds the web app here and at
the base commit (`c2cd18691`, from `git archive`, into the output folder), starts the
real server for each on one new database, seeds it with `scripts/dev-fixture.mjs`,
and drives both in Chromium through Playwright. The provider is Hum's own development
fake behind the real gateway, with each call written down. The database is dropped at
the end; sample data is invented.

- `before/` and `after/`: the same list and editor on both builds.
- `preview/`: states that are new, so they have no Before.
- `video/describe-a-rule.webm`: draft, reject, draft again, edit, Back, a lost answer,
  the retry, saved off, switched on.
- `report.json`: each check with what it saw, and every provider call.
  `accessible-tree.txt`: what a screen reader is given.

It exits with 1 if a check fails. Name scenes after the folder to run only those,
such as `retry,video`. The pictures stay on your machine: this repo is public.
