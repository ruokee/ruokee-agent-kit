# Skill behavior

[简体中文](./skill.zh.md)

This page guides Agents using tk under its required behavior. The runtime enforces metadata, path, lifecycle, relationship, Git, and persistence rules. Skill does not duplicate these rules. The component README and design pages retain the complete behavior and acceptance requirements; this component guidance remains independently usable.

## When to use tk

Use tk when the user explicitly mentions a Task ID, Task name, Task path, Task branch, or tk operation.

In permissive projects, an Agent may also create a Task for work that clearly deserves persistence across multiple steps or sessions. Quick questions, ordinary TODOs, minor one-off changes, and casual ideas do not need a Task.

## Installed Skill identities

tk provides two independent, self-contained Skills: English `tk-cli` and Chinese `tk-cli-zh`.

Both use the public `tk` CLI for every Task operation and contain the complete current command reference. They have equivalent semantic coverage and require no other repository component.

Each source tree contains `SKILL.md`, its references, and any Agent metadata. Assembly copies the complete tree. Every source and installed file reference resolves within the same Skill. Missing Markdown targets stop the build.

## Lifecycle semantics

- `planning` preserves ideas, investigations, or plans that are still taking shape.
- `open` means active work is underway.
- `closed` means the effort has ended, whether completed, abandoned, infeasible, or superseded.

Status describes facts, not priority.

## Resolving a Task

Each new session starts with no Task bound by default.

1. When the user provides a full ID, exact name, path, directory name, or branch, first search or read.
2. If a full reference is unique, read its summary directly.
3. For a name, UUID prefix, text, or material path, first search, then use the full reference returned.
4. If the user's information cannot uniquely identify one of several candidates, show the candidates and ask.
5. An ongoing conversation may retain the resolved Task for the current session, but must not write that binding into the Task.

A normal catchup is read-only: read the summary, the `TASK.md` entry point, and any necessary materials; report the current goal, status, dependencies, established conclusions, blockers, and next steps; then stop. Continue working only if the user also asks to proceed.

## Creating Tasks

The [creation authorization](./data-model.md#creation-authorization) rules decide when creation is allowed. This section covers how an Agent acts on them.

### Names

When the user does not specify a name, choose one that expresses the Task's overall intended outcome, not only its first preparatory step. Prefer avoiding preparatory terms such as analysis, evaluation, or planning. This is a naming preference, not a ban, and does not override user-specified names.

Keep explicitly research-only work within its stated scope. Use the existing lifecycle rules to select `planning`; do not infer status from words in a name.

### strict

An Agent must not treat "this issue may be important" as confirmation.

### permissive

When the work is worth preserving, the Agent creates the Task and selects the status based on context:

- Use planning when the content is still taking shape and the user explicitly wants to preserve early materials.
- Use open when active work has already begun.

After creation, report the Task name, status, and path in the same response.

### Child Tasks

Do not create a child Task under a closed parent Task or implicitly reopen the parent Task.

Use batch creation only for independent, genuine work units under the same parent Task, not to import an entire backlog.

## Task file contents

`TASK.md` stores concise current facts and important entry points:

- Goals.
- Scope and constraints.
- Stable adopted decisions.
- Links to important materials.
- Blockers that remain active.

It does not store step-by-step chat transcripts, command logs, long-form research, or superseded plans. Write detailed materials as ordinary files in the Task directory and link to them from `TASK.md`.

An Agent may edit the `TASK.md` body and ordinary materials. Managed metadata must be changed through tk operations.

An Agent may create or update ordinary text files. Per-file confirmation is unnecessary. Ask before overwriting unclear existing content, deleting or moving materials, writing large or binary artifacts, or crossing the assignment boundary.

Headings are ordinary body content, independent of the managed name and directory. A level-one heading is optional, may differ from both, and is not subject to the name's 32-column display-width limit. Within existing body-edit permissions, edit headings directly without requiring `rename`, metadata changes, or directory moves. Rename does not synchronize body headings, and closed Tasks retain their existing read-only boundary.

Prefer spaces between words in headings for readability. This is optional: preserve user-specified wording and meaningful identifiers rather than mechanically replacing `-` or `_`. The runtime still generates `# <normalized-name>` as the initial body; this preference does not require an extra post-creation write.

## Logging

As soon as a fact becomes a persistent decision, correction, recoverable milestone, validation result, collaboration result, or blocker, write it to WAL before starting the next branch of work.

Each log entry must use a non-empty, single-line summary, with details in the Markdown body. For actor, use the most specific model or Harness information currently available. actor indicates attribution only, not identity or authorization.

Do not log routine reads, temporary plans, tool execution traces, or speculation that is still taking shape.

## State changes

Read the current Task before updating it. Change relationships, extra, and lifecycle through tk update.

Before closing, confirm that:

- The work has actually ended.
- Descendants and dependencies satisfy the normal closing rules.
- `TASK.md` retains only current results and entry points.
- Any validation results or decisions that must be preserved have been recorded.

Both close and reopen require a non-empty reason and explicit confirmation from the current user. A closed Task is read-only by default except for rename and repair. New work should normally use a related Task. Reopen the original Task only when the user explicitly confirms that the new work still belongs to it.

## Manually repairing Task metadata

Always use public tk operations for routine changes.

When `tk.toml` is damaged and tk cannot express the repair:

1. State exactly which fields will change and their final contents.
2. Obtain explicit authorization in the current conversation.
3. Make only the minimal edits described.
4. Run `tk check`.
5. After the Task is usable again, record the manual repair event in WAL.

Do not manually edit metadata, cleanup manifests, or Harness configuration to bypass a runtime rejection.

## Error handling

First read the stable error code, category, details, and the completed and incomplete items. If necessary, read or check the current state again before deciding whether to retry.

After a multi-target operation fails, do not assume that the runtime will roll back or resume. Issue a new, complete command based on the current canonical state and the user's goal.

When user input is genuinely required, explain the effect of each choice clearly. Do not ask the user for information that can be determined from tools, project files, or existing materials.

## Material patterns

Four patterns organize ordinary Task materials. They are optional, and a Task may combine any of them or use none. Project instructions may extend or override their default paths.

The Skill names all four Task material patterns in its discovery description and links each name from its entry to the corresponding section in `references/patterns.md`. It also routes requests to organize Task materials, or cases in which those materials are hard to browse, to shared guidance in that reference.

The guidance reduces browsing effort. Judge what belongs in the Task by its actual use at completion and when revisiting it three months later. These prompts set no retention deadline. Prefer documents that explain the work and outcome, with the evidence readers need. Keep rerun materials only when a rerun is needed. Follow project rules for placement, tracking, and cleanup as separate decisions. A separate custodian decides where an original belongs and whether to keep it. The Task keeps the source reference or permitted excerpt it needs.

Design the complete target tree from material purpose, scope, and Task relationships. Use the existing layout to inventory materials and relationships. Keep important Task-wide documents at the root. At most one verification report may be at the root, and it must cover the whole Task. Keep reports dedicated to one unit with that unit when it has a dedicated directory or needs a managed subtask. Group multiple reports without a unit directory in one ordinary verification directory. This includes multiple Task-wide reports. A report alone does not justify a new unit directory. Use ordinary directories for evidence groups that have no independent deliverable.

Units with their own specification, execution, and acceptance use managed subtasks. Keep unit-specific materials in the corresponding subtask. Keep one intact original of each shared document at an appropriate location under the nearest common Task. Each subtask's `TASK.md` links by role directly to its sections and any recorded adoption decision. Keep existing links to whole documents and adoption decisions. The existing [child Task rules](#child-tasks) still apply.

Check whether names and nesting in the target tree lead readers to the overall results and to each unit's dedicated materials. From each unit's entry, check the links to its sections in any shared originals. For a proposed managed subtask, follow the [creation and placement guidance](../../skills/tk-cli/references/subtask.md) to check its name and generated directory suffix while drafting the tree. Consider the number of entries and levels without prescribing a general root item limit. `TASK.md` links supplement the tree for materials already visible there. After settling the layout, assess WAL references and paths still in use, and apply existing authorizations to any migration.

- Records: suggest when substantive investigation, implementation, validation, or decision work has occurred on a second local calendar date. Default materials: `records/YYYY-MM-DD-topic.md`.
- Deep research: suggest when work needs collecting, retaining, or cross-checking external sources, or a source list and source materials already exist. Put the Task-wide report at the root as `research-report.md` by default. Put supporting material in `research/` as needed, with an index only if it helps readers navigate.
- Iterative design: suggest when two or more major redesigns have replaced earlier approaches, an earlier design was discarded as a whole, or the main boundaries keep changing. Use `revision_<N>.md` for a single design document by default. Use `revision_<N>/` only when several materials specific to that revision need to stay together.
- Scratchpad: suggest when unfinished fragments, notes, output, small scripts, or other temporary files need a persistent place. Default materials: files and subdirectories under `scratchpad/`.

Each signal also has its counterexamples: same-day tasks and plans to continue later do not call for Records; reading one known document or answering an ordinary API question does not call for Deep research; incremental additions, wording changes, and ordinary review corrections do not create a new revision; and a brief exchange that needs no retention does not call for a Scratchpad.

Before suggesting a pattern, confirm that its signal has appeared and explain which materials it adds and what maintenance it requires. After the user adopts it, state the choice briefly in the `TASK.md` body and link the existing entry materials; an explicit request to use a pattern is adoption authorization itself. Create materials for work that has already happened: do not prebuild empty directories, invent past activity, create future-dated records, or migrate existing Tasks to match an example.

Maintenance keeps the patterns useful:

- Records keep the context, actions, evidence links, and conclusions held on a date with substantive activity. Preserve earlier judgments, put later corrections in subsequent materials, and keep `TASK.md` pointed at the conclusions that still apply. Records do not replace WAL or a formal decision record.
- Deep research keeps source provenance and access dates, the evidence behind key claims, conflicts between sources, unverified points, and the limits of its conclusions. `TASK.md` links the report directly.
- Iterative design tracks replacements of the same design. Independently delivered units use managed subtasks. Keep shared goals and stable specifications visible at the Task root and link to them from the revisions that rely on them. Keep each revision understandable and preserve superseded revisions as they stood. Create the next higher-numbered sibling only for a new major redesign, and edit the current revision for ordinary corrections. The highest-numbered sibling revision is the latest design. Record acceptance separately. `TASK.md` links only the current revision as the design entry point.
- Scratchpad content moves into suitable ordinary materials once it stabilizes, and obsolete content stays distinguishable from current facts.

Patterns organize ordinary files only and add no runtime state, metadata, schema fields, or commands. Adopting one grants no permission to delete or move materials, create a Task, or change its lifecycle. Formal decisions follow the project's designated mechanism and location.
