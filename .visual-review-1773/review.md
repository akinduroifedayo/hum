# Visual review, Web: PR 1773, machine feeds

**FAIL** for head `764c328dbe681886db6b357463d0daef29e0ea95`, against base `93ab97a83ceb26b2695fed64fb212cb10d2b7ae9`. Reviewed 2026-12-30 on two running Hum installs (head and base) with invented data.

## Blocker

**Breadcrumb spills out of its bar on a narrow feed page.** Open Manage, Machine feeds, then a feed with a long name at 390 or 320 px. The breadcrumb wraps to several lines, loses its top line, covers the panel and sits over `Add signal` when scrolled. The base shortens the same long name on an integration's page.
`F1-breadcrumb-390.png`, `F1-breadcrumb-over-add-signal-390.png`, `crumb-*.png`, `base-crumb-agent-390.png`; `narrow-findings-390.mp4` 0:09 to 0:12.
Fix: give the breadcrumb list in `MachineFeedsPage.tsx` the `at-crumbs` class when a feed is open, as `AutomationRulesPage.tsx` does.

## Major

**Stacked Machine signals rows have no side padding.** Open an asset with signals, then Meters, at 768 px or narrower. Text touches the card's edge while the heading is indented.
`F2-asset-rows-no-padding-390.png`, `asset-320-dark-Dock.png`, `asset-768-dark-Dock.png`; `narrow-findings-390.mp4` 0:16 to 0:18.
Fix: in `machine-feeds.css`, give `.asset-page .mf-asset > .mf-table tbody tr` `padding-inline: var(--record-pad)` when stacked.

## Passed

Admin journey, isolated testing, malformed times, approval and mapping changes, asset reader permissions, keyboard and axe, and the empty, loading, failure, offline, sender and after-restore states.

## Not covered

A screen reader, a real export and restore, a sender with no role at the site, a person with a role only at another site, offline on first load, text-only enlargement, and motion side by side with reduced motion. 200% zoom was emulated with a 720 by 450 viewport.
