# Skill hints

Decision owner: Ruokee
Decision writer: OMP GPT-6.3 Astra

Archived: 2026-12-30
Reversed by: [Skill hints](../../../decision/2026/12/30-skill-hints.md)

English | [中文](./30-r1-skill-hints.zh.md)

## Motivation

Offer keyword-based Skill suggestions in Smart Context.

A user may know a precise term absent from the Skill description, especially in another language. The glossary becomes visible only after the agent opens the package. Authors can select a few phrases worth surfacing before that choice.

## Decision

Keep [Skill hints](../../../../../projects/omp-smart-context/docs/skill-hints.md) independently switchable and off by default under the [Smart Context contract](../../../decision/2026/10/12-smart-cache.md). The host supplies available Skills. Authors publish optional literal terms in the `keywords` list of `keywords.yaml` beside the entry. The extension handles matching and current-context suppression. The agent decides whether to read the Skill.

Each eligible user submission can add one transient hint grouped by Skill, retaining the matching words. Preserve discovery exclusions and skip complete entries still visible. Keep the user's message intact. An invalid list affects that list alone. Status shows state and counts without prompt or file content.

Show the final recommendations immediately in the interactive UI by default. A switch controls display independently of model delivery. Save a separate, display-only transcript row when the host can exclude it from model context, including on replay. Otherwise use an immediate notification. Keep history and rendering under host control.

## Alternatives considered

Indexing every glossary term would also recommend Skills for common words used in unrelated requests. Putting lists into descriptions would load the terms on every task. A separate extension would have its own installation and settings for another context operation.

## Consequences

Authors can support different input languages independently of instruction language. They maintain a small vocabulary alongside each participating Skill. Literal terms can miss paraphrases or suggest a method when the user is discussing the term itself. Normal semantic discovery and the agent's judgment remain necessary.
