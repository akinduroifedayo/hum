# Hum AI architecture review

**Choose candidate 2, Claude Sonnet 5.6.** Both reviewers favored its split between the Hum coordinator and provider protocols. It preserves the existing self-hosted endpoint and gives future maintainers one place to enforce policy. The [synthesized design](hum-ai-architecture.md) carries the decision forward.

Three independent designs used the same product brief, audit and baseline at `2d8ee72bb`. All finished. All kept authority in Hum, reused TypeScript and PostgreSQL, and deferred vendor selection. Claude Opus 5.6 judged independently. GPT-6.3 Astra scored the same designs and synthesized the result.

Each cell gives Astra / Opus scores. Each criterion has equal weight, from 0 for absent to 4 for testable with failure handling.

| Criterion | 1 · GPT-6.2 SOL | 2 · Sonnet 5.6 | 3 · Gemini 4 Neon |
| --- | --- | --- | --- |
| Provider substitution | 2 / 3 | 3 / 4 | 2 / 3 |
| Ownership and interfaces | 3 / 2 | 4 / 3 | 2 / 2 |
| Six product capabilities | 4 / 3 | 3 / 2 | 3 / 2 |
| Revocation, confirmation and safety | 4 / 3 | 4 / 3 | 3 / 2 |
| Cost, durability and self-hosting | 3 / 3 | 3 / 3 | 3 / 2 |
| Migration and code fit | 3 / 2 | 4 / 3 | 3 / 1 |
| Total out of 24 | 19 / 16 | 21 / 18 | 16 / 12 |

Astra discounted portability because different adapters doing different jobs cannot demonstrate a swap. Opus gave the boundary more credit and marked down missing operational detail. Both gaps matter.

- **From SOL** take versioned workloads with evidence and scoring rules, plus the lifecycle of corrections, offline drafts and dependent changes. Its design left the provider interface unspecified.
- **From Gemini** take explicit capabilities, nested disclosure checks, distinct failure cases and suppression of historical alerts. Reject adapter-owned investigations, a new shared package and automatic reclassification of existing grants. These would distribute authority or assume trust we cannot verify.
- **From Opus** take multi-exchange protocols, dispatch locking, uncertain charges, restore isolation and retention checks. Extend Sonnet's one-shot codecs while keeping transport in Hum. Require two incompatible protocols to pass the same jobs.

**Verification scope.** Static design review against the pinned gateway, route permissions, MCP filters and proposal lifecycle. The product acceptance cases and provider comparisons remain future engineering work. Scores assess designs only.

The standalone Architect contract passed strict TypeScript checking with ES2022 and DOM libraries. Both documents passed local link, table, code fence and whitespace checks. The pinned source contains 16 gateway send sites including optional close-out dispatch. No application or live provider tests ran in this review.
