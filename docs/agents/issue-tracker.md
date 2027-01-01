# GitHub Issues

Track approved specs, ticket splits, blockers and progress in [Hum Issues](https://github.com/akinduroifedayo/hum/issues). Keep local drafts in `.scratch/` until approved. GitHub is the source of truth after publication. Check open and closed issues before creating anything. The repository is public. Follow the publication rules in AGENTS.md.

## Conventions

- Verify the target with `gh repo view --json nameWithOwner,visibility`. Use `gh issue list --state all --search 'in:title …'` and `gh issue view NUMBER --comments` to check existing scope and decisions.
- Publish one issue per approved vertical slice in dependency order. Include the outcome, acceptance checks and relevant decisions. Use the existing parent when available. Use `gh issue create --parent NUMBER --title TITLE --body-file FILE --label LABEL` with `--blocked-by N,M` for direct prerequisites only. Omit the flag for independent work. Record release conditions separately.
- Use `gh issue edit NUMBER --add-blocked-by BLOCKER` to update native dependencies. If unavailable, list linked blockers in the body. Check open blockers with `gh api repos/{owner}/{repo}/issues/NUMBER --jq .issue_dependencies_summary.blocked_by`.
- Apply the [triage vocabulary](triage-labels.md). Check scope approval, open blockers and existing ownership before starting. Keep independent tickets independently closable. Record evidence and link the implementing PR.
- **PRs as a request surface: no.**

## Wayfinding operations

Use a single `wayfinder:map` issue with the destination, context, decisions and outstanding questions. Link children as sub-issues and apply the relevant `wayfinder:grilling`, `wayfinder:research`, `wayfinder:prototype` or `wayfinder:task` label. List children with `gh api --paginate repos/{owner}/{repo}/issues/NUMBER/sub_issues`. Claim unassigned, authorized work with no open blockers. Record the resolution and evidence on the child, close it when complete and link the decision from the map.
