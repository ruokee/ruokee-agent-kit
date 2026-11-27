# Record missing compaction usage

[中文](./usage.zh.md)

Some OMP releases omit compaction requests from the session journal. Smart Context can fill missing records with reported token counts and available Provider costs. It also shows usage for the current session window.

## Enable

`compactionUsageEnabled` defaults to `true`. Set it through [native configuration](../README.md#configuration) and restart OMP after changes. No separate telemetry setup is required.

If the installed host exposes native `compactionRequestUsage`, compensation stops automatically with `host-records-usage` to avoid double counting. This check uses the installed capability, not a version number.

OMP `19.0.0` and `19.2.1` write soft and Handoff usage through a different native path. Keep `compactionUsageEnabled=false` on those releases to avoid duplicate entries.

## Recorded requests

A completed request with reported tokens adds one `model_usage` entry to its owning session branch. The four recorded purposes are:

- `compaction:summary`: soft summary.
- `compaction:short-summary`: soft short summary.
- `compaction:turn-prefix`: soft turn-prefix summary.
- `compaction:handoff`: Handoff document generation.

Entries retain the actual API, Provider, model, reported token counts, stop reason, and supplied per-component costs. Existing entries remain when compensation is disabled or removed.

## Check the result

Run `/smart-context` to see whether compensation is enabled and how many entries it has written. Its `activeUsage` line shows total tokens and recorded cost in USD for the current session window. The total includes live assistant and `task` result usage and applicable `model_usage` entries. It counts late entries by the parent where the request started, including when another turn finished first. Usage before the current window and usage belonging only to other branches stay out of this total.

The line is available with compensation disabled. It reads the current session without changing the journal or native OMP statistics. In OMP `19.0.0`, the native statistics may show a smaller total because they skip late entries outside the active path.

- `host-records-usage`: the host records usage natively, so compensation is inactive.
- `costMissing`: an entry lacked supplied Provider cost. It records zero cost, not an estimated price.
- `unrecorded=api-unresolved`: request identity could not be resolved reliably, so no entry was written.

Session changes follow the current session journal. Requests still naming a departed session are skipped instead of being written into a new one.

## Limits

Zero-token requests write nothing. A failed attempt that reports billed tokens is recorded. Native V2 compaction, branch summaries, evaluation requests, Skill descriptions, image questions, and other purposes are not added. Attempts hidden by a host-internal retry cannot be recovered from the final usage event.

Missing sessions, ambiguous Provider/model identity, or missing host interfaces can prevent recording. The extension does not guess identities, APIs, or prices. It stores no request body, summary, Handoff document, or separate ledger.

User telemetry and callbacks retain their behavior, including child-session inheritance. When no telemetry was configured, compensation enables the host's request instrumentation with a tracer that exports nothing. This adds instrumentation work, but no content export. Ordinary-turn telemetry stays unchanged.

To stop Smart Context from writing new entries, set `compactionUsageEnabled=false` and restart OMP. Native recording, other capabilities, and historical usage remain unchanged.

## Native replacement

[PR #15034](https://github.com/can1357/oh-my-pi/pull/15034) tracks the original recording proposal. Automatic shutdown depends on the native export described above. When verified native recording replaces compensation across supported hosts, the writer can be removed. The read-only report and existing entries are independent of the writer.
