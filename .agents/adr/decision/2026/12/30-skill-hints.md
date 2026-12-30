# Skill hints

Decision owner: Ruokee
Decision writer: OMP GPT-6.3 Astra
Reverses: [Skill hints](../../../archived/2026/12/30-r1-skill-hints.md)

English | [中文](./30-skill-hints.zh.md)

## Motivation

Keep each keyword-based Skill suggestion beside the user message that triggered it.

A user may know a precise term absent from the Skill description, especially in another language. The glossary becomes visible only after the agent opens the package. Authors can select a few phrases worth surfacing before that choice.

## Decision

Keep [Skill hints](../../../../../projects/omp-smart-context/docs/skill-hints.md) independently switchable and off by default under the [Smart Context contract](../10/12-smart-cache.md). The host supplies available Skills. Authors publish optional literal terms in the `keywords` list of `keywords.yaml` beside the entry. The extension handles matching and current-context suppression. The agent decides whether to read the Skill.

Each eligible user submission can add one hint grouped by Skill, retaining the matching words. Preserve discovery exclusions and skip complete entries still visible at submission. Keep the user's message intact. An invalid list affects that list alone. Status shows state and counts without prompt or file content.

Save the original suggestion on the session branch. In model requests, place it immediately after its source message for as long as that message remains in context. This includes queued messages, tool continuations and resumed sessions. Later reads and keyword changes affect new suggestions only.

Show the final recommendations immediately in the interactive UI by default. A switch controls display independently of model delivery. Save a separate, display-only transcript row when the host can exclude it from model context, including on replay. Otherwise use an immediate notification. Keep history and rendering under host control.

## Alternatives considered

A transient hint saves context space. An agent that finishes an earlier task before handling a new message can lose that hint after one tool call. Recomputing suggestions on each request can change earlier recommendations as the agent reads Skills.

Indexing every glossary term would also recommend Skills for common words used in unrelated requests. Putting lists into descriptions would load the terms on every task. A separate extension would have its own installation and settings for another context operation.

## Consequences

Each retained hint uses context space until its message leaves. Keeping it in place avoids changing that part of the request prefix between tool calls.

Authors can support different input languages independently of instruction language. They maintain a small vocabulary alongside each participating Skill. Literal terms can miss paraphrases or suggest a method when the user is discussing the term itself. Normal semantic discovery and the agent's judgment remain necessary.
