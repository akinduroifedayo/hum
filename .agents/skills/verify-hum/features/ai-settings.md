# AI settings

Site Admins can inspect the active provider and see which data each AI feature would send. The self-hosted fixture starts with AI off.

## Sub-features

Read the site mode, inspect per-feature data use, enable or disable a feature when a provider is configured, and choose provider setup.

## How to get to it (user POV)

Web only: Ada opens `Settings` → `AI settings` at D02. The iPhone and Pixel site sheets have no AI settings screen.

## Driving it with the browser

Preconditions: Ada signed in to the fresh self-hosted fixture. The default-off journey requires no provider, token or external service.

1. Verify `AI is off for this site`, the off state of `AI at this site`, and `Provider in use`. Open `Structured close-out`. Verify the disabled `Use AI for structured close-out` switch and the message `Sends nothing while AI is off at this site.`
2. Return, open `Provider setup` and verify the Off mode is selected. Reopen the settings page and compare its mode against `GET /api/sites/:siteId/ai`. Capture both the scoped UI and the mode.
3. To verify a feature change, first supply a configured, approved disposable provider through the installation’s supported setup. With the site enabled, change the Structured close-out switch, choose `Save feature setting`, reopen it, verify the flag in the same GET, then restore it.

## Gotchas

The default-off check exercises site settings only. A provider-change or egress test needs its own configured destination and observed traffic. Record a missing provider as an unmet prerequisite for those journeys.
