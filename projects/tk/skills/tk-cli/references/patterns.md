# Usage patterns

These patterns describe ways to organize ordinary materials inside a Task directory. They are not tk-managed formats and add no metadata, schema fields, `extra` conventions, runtime states, commands, or automatic directory generation. Create files for the work that exists; do not prebuild empty directories or placeholder documents to match an example.

## Adoption

A Task may combine any of these patterns or use none. Before suggesting one, confirm that its signal has appeared and explain which materials it adds and what maintenance it requires. After the user adopts it, state the choice briefly in the `TASK.md` body and link the existing entry materials. An explicit request to use a pattern is adoption authorization itself; do not ask for a separate confirmation.

Adopting a pattern does not authorize creating a Task or changing its lifecycle. Routine creation and editing of ordinary materials keep their existing permissions. Deleting or moving materials follows the applicable authorization rules, as does overwriting materials whose ownership or meaning is unclear; adopting a pattern grants no cleanup permission.

The default paths below are the usual organization. Project rules and existing material structures can replace them. Do not invent past activity, create a record dated in the future, or migrate an existing Task just to match an example.

`TASK.md` holds current facts, current decisions, and important entry links. Ordinary materials hold reusable detail. WAL, the Work Activity Log, holds concise durable event summaries appended through tk. Link between them instead of copying whole passages. Formal decisions follow the project's designated mechanism and location.

## Organize Task materials

Reduce the reader's effort to browse and find things. First ask who would use each material and for what when the Task ends. Ask again from the perspective of three months later. These are prompts for judging usefulness. They set no retention deadline. Keep inputs and evidence available while someone still depends on them.

Prefer documents that explain the analysis, key execution steps, failures and fixes, and the outcome. When a summary and a few pieces of evidence suffice, leave out the bulk working data. Uniqueness or difficulty of reconstruction alone does not justify keeping a material in the Task. Keep what is needed to rerun the work only when someone actually needs to rerun it. Decide where materials belong, what to track in version control, and what to clean up separately, following project rules. A file can stay in the Task directory without being tracked.

If an original has a separate custodian, they decide where it belongs and whether to keep it. Retain the source reference or permitted excerpt the Task needs.

Sketch the complete target tree before planning any moves. Use the existing tree to inventory materials and Task relationships. Decide where each material belongs by its purpose, scope, and owning Task.

- At the root, keep important Task-wide documents such as the research report, analysis summary, and shared specification. Leave at most one verification report at the root, and only if it covers the whole Task. Keep a report specific to one unit in its existing dedicated directory or in the managed subtask it needs. Group multiple reports without a unit directory, including multiple Task-wide reports, in one ordinary directory such as `verification/`. Do not create a unit directory just to hold a report.
- Use a managed subtask for a work unit with its own specification, execution, and acceptance, even when those materials share documents with other units. Keep materials specific to one unit in its subtask. Follow the [subtask creation and placement rules](./subtask.md) when choosing a proposed subtask's name and path in the target tree.
- Keep each genuinely shared document intact as a single original in an appropriate location under the nearest common Task. From each subtask's `TASK.md`, label the links by role and point directly to that unit's sections and any recorded adoption decision. Preserve existing links to whole documents and adoption decisions.
- Use ordinary directories to group supporting material, such as evidence from a batch with no independent deliverable.
- Keep small Tasks flat when their materials are easy to find. Add a level when it clarifies ownership or narrows the search. There is no general root item limit.

For example, a Task in split metadata mode has a shared spec, two overall verification reports, and an independently delivered importer change:

```text
Task/
├── TASK.md
├── tk.toml
├── spec.md
├── research-report.md
├── research/
│   └── source-checks.md
├── verification/
│   ├── integration.md
│   └── recheck.md
└── 01--migrate-importer/
    ├── TASK.md
    ├── tk.toml
    ├── spec.md
    ├── execution.md
    ├── verification.md
    └── acceptance.md
```

Review the whole target tree as a reader. Find the overall results at the root. From each subtask's directory, find its dedicated materials by name and use its `TASK.md` for direct links to its sections in shared originals. For materials visible in the tree, `TASK.md` links are a secondary route.

After settling the target tree, assess the migration separately. Check references in WAL and paths still used by readers, writers, links, or scripts. A reason to preserve an old path affects the migration plan, not the target layout. Apply the existing permissions to moves, deletions, and overwrites. Subtask creation and lifecycle changes retain their own authorization rules.

## Records

Suggest Records after substantive investigation, implementation, validation, or decision work has occurred on a second local calendar date. A same-day task, or a plan to continue later without further activity, does not meet that signal.

Default material: `records/YYYY-MM-DD-topic.md`, with the local date and topic in the file name.

Each record keeps the context, the actions taken, evidence links, and the conclusions held at that time. Maintain a record only for a date with real activity; do not open a page for a date without activity. Preserve earlier judgments as they were written, put later corrections in subsequent materials, and keep `TASK.md` pointed at the conclusions that still apply.

Records link to stable designs, reference material, and sources, which keep their own files. Records do not replace WAL or a formal decision record.

## Deep research

Suggest Deep research when the work needs collecting, retaining, or cross-checking external sources, or when a source list and source materials already exist. Reading one known document or answering an ordinary API usage question does not meet that signal.

Put the conclusions for the whole Task in a root report, `research-report.md` by default. Put supporting material such as sources, claim checks, and research notes in `research/` only as needed. Give `research/` an index only when readers need one to navigate the material. Create `research/sources/` only when Task-specific sources need local retention.

Maintain source provenance and access dates, the evidence behind key claims, conflicts between sources, the points that remain unverified, and the limits within which the conclusions hold. A source list alone does not show what the evidence supports, and unverified inferences stay distinguishable from facts. `TASK.md` links the report directly.

## Iterative design

Suggest Iterative design when two or more major redesigns have replaced earlier approaches, an earlier design was discarded as a whole, or the main boundaries keep changing. Incremental additions, wording changes, and ordinary review corrections do not call for a new revision.

Revisions are successive versions of the same design. Use managed subtasks for work units with independent deliverables. Keep shared Task-wide goals and stable specifications visible at the root. Link to them from the revisions that use them.

Use `revision_<N>.md` for a design in a single document. Use `revision_<N>/` only when several materials specific to a revision belong together. Keep each revision understandable on its own: explain its background, goals, and main design, and link any material it relies on. Project conventions and existing layouts may override the default names.

Create the next sibling revision with a higher number only for a new major redesign. Correct ordinary issues by editing the current revision. Keep superseded revisions as they stood. When a replacement needs an explanation, put it in the new revision. The highest-numbered sibling is the latest design. Record acceptance separately in the relevant review or decision. `TASK.md` links only the current revision as the design entry point.

## Scratchpad

Suggest Scratchpad when unfinished fragments, notes, command output, small scripts, or other temporary files need a persistent place. A brief exchange that needs no retention, or a conclusion that already belongs in an ordinary material, does not meet that signal.

Default material: `scratchpad/`, which may contain any files and subdirectories, without a prescribed name, format, or depth.

When useful content stabilizes, organize it into suitable ordinary materials and keep only the necessary current conclusions and entry links in `TASK.md`. Keep obsolete content distinguishable from current facts rather than letting an old guess read as current. Deleting or moving scratchpad content follows the applicable authorization rules.

## Material links

Ordinary materials may use any format and directory structure, but `TASK.md` should link the important entry points. Link text should name the material instead of saying only "see here."

For example, the entry names and the relative targets that `TASK.md` links:

| Entry | Target relative to `TASK.md` |
| --- | --- |
| Records | `./records/2026-09-11-usage-patterns.md` |
| Research report | `./research-report.md` |
| Current design | `./revision_2.md` |
| Scratchpad notes | `./scratchpad/probe-notes.md` |

Write each entry as a relative Markdown link in `TASK.md`.
