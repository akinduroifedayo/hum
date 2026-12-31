# Independent visual review

## Before building

The lane owner names the task a person should be able to finish, the affected platforms and the states that can change. Include interactions without a layout change, shared components and changes driven by server data. Check the merged DESIGN.md section, inspect the linked Paper boards and compare a shipped Hum screen using the same parts. Record the references. If no board exists, use the design and shipped precedent. Flag inaccessible boards and unresolved product or aesthetic choices for Ife. Keep the existing design approval rules.

## Run the review

1. Start a fresh reviewer who did not implement the change, separate from the engineering verifier. Use GPT-6.3 Astra or Claude Opus 5.6 on an existing subscription. Prefer the other model family. If neither is available, queue the PR, head and required platforms with the lane owner. Resume when capacity returns. Continue unrelated work.
2. Give the reviewer the task, design references, exact head, base and synthetic fixture. Use verify-hum on a running build. Prefer cloud for web. Use the shared Mac mini and its slot for native checks, one device at a time. In T3 use the device tools. Review each affected platform separately. A narrow browser cannot establish phone behavior.
3. Inspect matched Before and After screenshots at the same size, theme, record and state. Use a labeled Preview for a wholly new surface. Drive the interaction and watch a recording from entry through completion, Back or cancel, and recovery. Keep screenshots and recordings free of personal data, credentials and private links.
4. Check hierarchy, typography, spacing, density, alignment and consistency with Hum components. Follow focus and scroll position, keyboard and touch targets, feedback, motion, reduced motion, readable labels, contrast and assistive navigation. Can someone tell what changed, what to do next and how to recover?
5. Exercise light and dark themes, narrow layouts, enlarged text and long content. Cover applicable empty, loading, failure, offline, permission and recovery states. Record platform, build, viewport, theme, text size, steps and results. Explain any inapplicable state. Missing required coverage is BLOCKED.

## M6.5 phone accessibility

On each M6.5 PR, inspect the running app's accessibility tree on each affected phone platform. Check names, roles, values, states, order and reachable actions. Exercise the interaction, including dismissal, recovery and focus return. Record the tree and interaction results, distinguishing observed focus from expected announcements. Missing tree or interaction evidence blocks the PR. A known accessibility defect still fails review.

Test spoken navigation with VoiceOver on iOS and TalkBack on Android together at the milestone gate. For each affected PR, record the paths to replay, expected announcements and focus destinations in its description. A reviewer can pass the PR with those spoken checks outstanding if all other coverage passes. Never report a screen reader run based on a tree inspection.

Before M6.5 sign-off or release, the milestone owner collects those paths from merged PRs, combines duplicates and runs them on the integrated build with each relevant screen reader enabled. Record the build, device, reader, observed speech and focus, results and linked PRs in the milestone design review. Missing runs or failures block sign-off and release. Fix and recheck failures before clearing the gate.

## Report and ship

Keep the existing PR comparison first. Record the reviewer session, actual model, commit, references, state coverage and evidence. For each finding give severity, platform, exact steps, expected and observed behavior, annotated or clearly identified screenshot, recording time and recommended correction. Block on broken tasks, misleading states, inaccessible controls or material deviations. Track minor observations separately. Escalate unresolved preferences to Ife.

Use FAIL for blockers and BLOCKED for missing proof or capacity. Fix blockers, then have an independent reviewer recheck the affected states and adjacent transitions. Preserve earlier evidence for unchanged scope. A new head needs an explicit verdict on that head. Only issue PASS once every required check is covered.

Append one plain line per affected platform in the PR body. Replace each placeholder, using Web, iOS or Android, the full head SHA and the exact model name. Link distinct, accessible evidence. Keep the findings and reviewer identity alongside these lines.

    Visual review | Web | PASS | <head> | GPT-6.3 Astra | <https screenshot URL> | <https recording URL>

For changes with no visible or interactive impact, give a concrete reason instead. For example:

    Visual review | None | Adds an index without changing returned records

The Visual review workflow checks the declaration on PR edits and pushes. It cannot authenticate the reviewer or judge images. Before merging, the Shipping reviewer compares the diff with the declared scope, opens the evidence and checks the independent verdict for each platform. Reject unsupported exemptions, stale evidence and self-review even if CI is green. Keep the independent engineering verdict and milestone design review separate.
