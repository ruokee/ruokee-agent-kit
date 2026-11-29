# workloop

Decision owner: Ruokee
Decision writer: OMP GPT-6.2 Sol
Reverses: [workloop](../../../archived/2026/10/22-r3-workloop.md)

English | [中文](./22-workloop.zh.md)

## Motivation

Remove workloop from Kit's active distribution.

The Skill and its OMP prompts form one instruction component. Fleet can preserve the complete component for reference without making it part of Kit's extension and tool catalog or the local Harness installation.

## Decision

Fleet keeps the bilingual Skill and its matching OMP prompts under `plugins/workloop/` as reference material. Kit removes the component, its installation entry, and its dedicated check mapping. Fleet must have the complete copy before Kit removes its source.

The move preserves the instructions, language identities, and prompt bindings. It leaves existing Harness installations and Task materials unchanged. The earlier contracts remain in the linked decision archive. The [last Kit version](https://github.com/ruokee/ruokee-agent-kit/tree/a8b3ccc8a4b4228f9059932076fe155e65641263/projects/workloop) retains the source and installation instructions for that version.

## Alternatives considered

Keeping an active Kit copy would preserve its current installation entry. It would also leave two locations responsible for the same component after Fleet received the source.

## Consequences

Kit readers no longer get a workloop install entry from the current catalog. Fleet retains the full bilingual component without registering it with OMP or any other Harness.
