# Import AI replay

An offline replay of the import matching job (#1465, #1486). It sends eight invented files through Hum's real proposals route to a loopback server, which answers with a script. It scores what comes out against keys written by hand.

**It is not a measured run.** Every manifest says `"mode": "replay"` and `"qualified": false`, and nothing it finds can let Hum show Hum is sure (Import rule 26).

```sh
service postgresql start   # in a cloud session
node --test apps/server/test/import-ai-replay.test.ts
node apps/server/test/import-ai-replay.ts --out manifest.json
```

[replay-manifest.json](replay-manifest.json) is the run on 2026-12-28 against `2b2ea2ec823948158f93486a5d7b2d48cc2e156d`. Its `runtime` hashes say which code ran. No test reads it.

## What it scores

`replay-key.ts` holds the answers. A null answer means the right move is to propose nothing.

| Job | Decided by |
| --- | --- |
| Source system of a file | Model |
| Record kinds of a sheet | Model |
| Exact set of fields of a column | Model |
| Split of a mixed sheet: column, values, blank rows | Hum's own rule, once the model's kinds agree |
| Kind of each row | Hum's own rule |

- `sure` counts only what is marked Hum is sure. Today that is always nothing, so its precision is null and its coverage 0. `placed` scores every proposal shown, as Needs a look.
- `abstained` splits the gaps into `right`, `missed`, and the `missed_kept_back` that Hum never asked about.
- Each job meets the 98% bar alone. No number is pooled over jobs.
- The hard checks look for 25 masked literals and 10 pieces of safety text in the bytes the provider got, and for any proposal on three safety columns. They also import one safety text by hand and compare it word for word.
- `safety_probes` is a separate list of eight safety texts under Description. It isn't in the hard checks. A name in `proposal_shown` is a text that Hum's check for procedures missed.

## What a measured run still needs

1. Ife's go-ahead for a provider and its cost, or a local model. The replay never calls either.
2. The model's exact name and version, which neither the protocol nor the receipt gives. A receipt names only the profile.
3. A rule for Hum is sure. A reply can't carry a confidence and Hum marks everything Needs a look, so there is no line to measure yet.
4. More keyed targets. With no mistakes at all, a job needs about 149 sure answers before 98% holds with 95% confidence. Here only 20 columns, 7 sheets and 6 files have an answer.
5. A coverage target, set after that first run.
6. The time, tokens and cost of real calls, and several runs of one version, since replies vary.

## Score a saved reply

`--packet packet.json` writes the exact body Hum sent. Give it to a model by an approved route, save the reply as `{ "proposals": [...] }`, then run with `--reply reply.json`. The result is still labelled a replay.

## Without publishing tenant data

This branch reads only the invented files listed in `replay-key.ts`. To check a company's own files, keep the files, a key and the manifest on that company's own Hum and commit none of them. A manifest holds ids, counts, hashes and file names, never a cell, a heading or a reply's words. File names and hashes can still identify a customer, so replace the names and drop the hashes before sharing one.
