# Generic Skills

Decision owner: Ruokee
Decision writer: OMP GPT-6.2 Sol
Reverses: [Generic Skills](./13-r1-generic-skills.md)
Archived: 2026-11-29
Reversed by: [Generic Skills](../../../decision/2026/11/13-generic-skills.md)

English | [中文](./13-r2-generic-skills.zh.md)

## Motivation

Remove `grill-me` and `msgspec` from this repository.

The previous decision kept both Skills for work in this repository. The repository keeps its existing division of responsibility: maintaining separate copies of general-purpose guidance would duplicate work and could lead to differences between installed versions.

## Decision

This repository does not distribute `architect`, `code-quality`, `deep-research`, `well-said`, `grill-me`, or `msgspec` in either language. `skills/` and `variants/zh/skills/` keep the Skills used with this repository's own work.

General-purpose Skills are maintained in [rstack](https://github.com/ruokee/rstack). The repository README points readers there. The documentation cleanup rule uses the `wellsaid` Skill from rstack in place of the removed `well-said` Skill.

The component decisions for `architect`, `deep-research`, `well-said`, and [`grill-me`](../../../decision/2026/09/06-grill-me.md) are reversed by their successors. `code-quality` and `msgspec` had no separate component decisions.

## Alternatives considered

None

## Consequences

Readers who need architecture, code review, research, or writing guidance install it from rstack. This repository's capability index, installation examples, and Skill checks cover only the remaining Skills.

The six Skills are outside this repository's release and validation scope. Updates to the architecture, code review, research, and writing guidance ship through rstack.

## Changes

### 2026-11-29 Python engineering

[rstack](https://github.com/ruokee/rstack) maintains the English and Chinese `python-engineering` packages in its experimental Skill catalog. Kit drops both copies. The change leaves Kit components under `projects/` in place.
