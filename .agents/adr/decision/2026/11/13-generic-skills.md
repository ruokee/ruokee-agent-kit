# Generic Skills

Decision owner: Ruokee
Decision writer: OMP GPT-6.2 Sol
Reverses: [Generic Skills](../../../archived/2026/11/13-r2-generic-skills.md)

English | [中文](./13-generic-skills.zh.md)

## Motivation

End Kit's repository-level distribution of standalone Skills.

The former installer now serves only older checkouts. [rstack](https://github.com/ruokee/rstack) provides standalone Skills. Keeping the installer in Kit would present an installation path for packages that the current repository does not ship.

## Decision

Direct readers seeking standalone Skills to [rstack](https://github.com/ruokee/rstack) from both Kit homepages. Retire Kit's repository-wide Skill installer, its documentation, and its lifecycle checks. The documentation rules continue to use `wellsaid` from rstack.

Kit components may distribute their own Skills through their existing interfaces. `tk` keeps its embedded English and Chinese CLI Skills and manages them through `tk install` and `tk uninstall`. Internal maintenance Skills stay in `.agents/skills/` under the repository's internal maintenance rules.

## Alternatives considered

Retaining the installer would let users manage packages from old checkouts using the current Kit tree. It would require keeping and checking a second distribution mechanism without any current standalone Skill sources.

## Consequences

Standalone Skill updates ship through rstack. Kit no longer maintains the repository-level lifecycle tooling. Users working with an older Kit checkout can consult its [installation guide](https://github.com/ruokee/ruokee-agent-kit/blob/a8b3ccc8a4b4228f9059932076fe155e65641263/docs/installation.md). Components continue to document their own install and removal interfaces.
