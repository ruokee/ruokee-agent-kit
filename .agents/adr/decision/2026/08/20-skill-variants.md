# Skill language variants

Decision owner: Ruokee
Decision writer: OMP GPT-6.2 Sol
Reverses: [Skill language variants](../../../archived/2026/08/20-r3-skill-variants.md)

English | [中文](./20-skill-variants.zh.md)

## Motivation

Keep each distributed Skill and its language variants within its owning component.

Kit no longer has a repository-wide Skill installation interface. Component ownership keeps source layout separate from the installed identity and lets each component preserve its own discovery rules.

## Decision

Only component-owned Skills are distributed from Kit. The [standalone Skill decision](../11/13-generic-skills.md) covers the repository-wide distribution boundary. A component chooses its Skill source layout and describes its installation details in its own documentation. It may give language variants separate discoverable identities.

Each language variant is complete and self-contained. Keep corresponding files, subject matter, observable instructions, and versions aligned in the same change. Imports preserve the meaning of the body and distinguish path adaptations from editorial changes. Language-specific explanations may differ where translation requires it. A variant must preserve every required instruction and observable capability.

Install the selected variant at its normal host Skill path without source-only layout prefixes. File references are relative to the containing document and resolve inside the distributed component. Written paths, imports, package dependencies, and runtime reads do not grant access to files of other components or repository support files.

A Skill tree contains only the `SKILL.md` entry and supporting material needed to discover, understand, and use it. Keep Plugin manifests, marketplace metadata, `meta.toml`, host-specific Agent definitions, package changelogs, and package-level README files outside the Skill tree.

Each Skill explains its own domain, terms, and operating rules. It may mention another component, tool, or Skill by name. State actual prerequisites explicitly and use their names or public interfaces, including Skill loading interfaces. A prerequisite does not grant cross-component file access.

## Alternatives considered

A fixed source subdirectory would make Skill locations predictable. It would also make a source-only move change repository policy even when the public installation and discovery interfaces stay the same.

## Consequences

Source layout may change without changing the installed identity. Validate each selected variant's internal references as they appear after installation. Consumers use the owning component's maintained build or installation interface rather than relying on an internal source path.
