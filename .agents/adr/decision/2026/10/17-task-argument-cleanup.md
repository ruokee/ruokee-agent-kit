# Task argument cleanup

Decision owner: Ruokee
Decision writer: OMP GPT-6.1 Sol
Reverses: [Task argument cleanup](../../../archived/2026/10/17-r4-task-argument-cleanup.md)

English | [中文](./17-task-argument-cleanup.zh.md)

## Motivation

Clean ordinary task arguments according to host capability and the current task model-selection permission.

OMP 18.11.3 exposes both fields on every `task` item when the session advertises the `seance` agent, not only on items that select it. [`validateSeanceFields`](https://github.com/can1357/oh-my-pi/blob/v18.11.3/packages/coding-agent/src/task/seance.ts) rejects any present value when the resolved agent is not `seance`, because it compares against `undefined` rather than checking for a meaningful value. A model that treats optional fields as inputs can send `""`, `/dev/null`, or a model name and fail the whole call before dispatch. One session produced four such failures, with `sourceSession` values `""` and `/dev/null`, and `model` values `""` and `@ds-flash`. A retry that omitted both fields succeeded.

OMP `18.14.2` introduced ordinary per-call model selection. In [`18.16.0`](https://github.com/can1357/oh-my-pi/blob/v18.16.0/packages/coding-agent/src/task/seance.ts), ordinary items still reject `sourceSession`, while `model` follows the [native authorization policy](https://github.com/can1357/oh-my-pi/blob/v18.16.0/packages/coding-agent/src/task/model-approval.ts). Unconditionally deleting `model` discards valid choices when selection is enabled. In [`18.18.0`](https://github.com/can1357/oh-my-pi/blob/v18.18.0/packages/coding-agent/src/task/settings.ts), the default mode is `off`, while the advertised schema can still include `model`. LLMs can fill that optional field despite an operator intending to use the Agent's fixed model. Cleanup therefore ignores ordinary `model` when task selection is disabled and preserves native validation when it is enabled.

OMP [`18.22.0`](https://github.com/can1357/oh-my-pi/blob/v18.22.0/packages/coding-agent/src/task/settings.ts) retains ordinary model authorization after removing seance and `sourceSession`. Its [task schema](https://github.com/can1357/oh-my-pi/blob/v18.22.0/packages/coding-agent/src/task/types.ts) hides `model` when task selection is disabled. Ordinary cleanup must recognize the registered `task.perCallModel` capability independently of field visibility. The maintenance floor remains `18.13.3`, so older seance contracts stay supported.

The host validates the batch before dispatch. If speculative task launch is active, subagents already started from closed `tasks[]` items are discarded. An upstream fix for accidentally supplied seance-only fields remains outside this repository. QoL removes those fields at the extension seam while keeping the task schema and host dispatch path native.

## Analysis

### Host validation

When advertised, the task schema expands the two optional fields on every item. It also supplies the default agent when that agent matches the schema's identifier pattern, so a model that omits `agent` can still reach the event with a concrete non-seance value. The `tool_call` event normally receives the schema-validated arguments; a lenient fallback after a schema failure can preserve raw arguments. A handler's returned `input` replaces the arguments used for dispatch, display, persistence, and execution. The task tool's own `validateSeanceParams` runs inside `execute`, after the event, so a handler can remove the fields before the failing check without wrapping the tool.

The schema's normal validation removes `null` and the string `"null"` from optional fields. A lenient fallback after a schema failure can preserve raw arguments, so a cleanup rule that ignores values covers both paths.

The seance field and registered host capability identify the contract. Older schemas with an ordinary `model` selector and no `task.perCallModel` retain native selection. A schema exposing `sourceSession` keeps seance cleanup. A host registering `task.perCallModel` supports permission-based cleanup, including after seance is removed and while `model` is hidden.

### Speculative execution

Speculative execution is an OMP optimization that starts work before a tool call finishes streaming. For a batch `task` call, the host starts each item's subagent as soon as that item's JSON object closes, instead of waiting for the complete call. If the finished call fails validation, is blocked, or its arguments change, the host aborts the launched runs. [`task.speculativeLaunch`](https://github.com/can1357/oh-my-pi/blob/v18.11.3/packages/coding-agent/src/task/settings.ts) enables this behavior by default.

A separate experimental setting, `tools.speculativeExecution.enabled`, defaults to false. It allows validated local reads to start before normal dispatch. Network requests, provider completions, and filesystem writes are not included.

OMP denies both forms when an extension registers a `tool_call`, `tool_result`, or approval lifecycle handler, or when task approval is not auto-allowed. A handler could block the call or require approval, and a call that is not auto-allowed must not start early. Registering the cleanup handler therefore removes speculative launch from every session that enables the module, not only from calls that carry the two fields.

### Fit with the component

`@ruokee/omp-qol` carries independently switchable adjustments under one package and settings entry. The [OMP QoL decision](../09/20-omp-qol.md) owns that boundary. The [component README](../../../../../projects/omp-qol/README.md) contains required behavior and acceptance; its adjustment guide holds mechanics and evidence. The maintenance floor is OMP `18.13.3`, which exposes the required `tool_call` input replacement contract. Schemas without recognized cleanup capability stay unavailable.

## Decision

### Public configuration

The independently switchable `taskArgs` adjustment follows the [OMP QoL decision](../09/20-omp-qol.md). Its public contract is one native OMP setting, `taskArgsEnabled`, boolean, defaulting to `true`, subordinate to the component's master switch. It is rejected or reported by the existing settings rules and read in the same activation snapshot as every other key, so a change applies at the next OMP start.

On a schema exposing `sourceSession`, ordinary items lose that field and seance items retain their native arguments. Ordinary items lose `model` on older seance hosts or when native task selection is disabled, including `off` and `eval`. Enabled selection retains the original value for native validation and authorization. A host registering `task.perCallModel` enables ordinary model cleanup independently of schema field visibility. Older model-only schemas without that capability stay untouched.

### Where it attaches

The module registers one `tool_call` handler for the built-in task when its schema exposes `sourceSession`, or the host registers `task.perCallModel`. It reads the event input and returns revised input only when something changed. The host uses that input for display, persistence, and execution. The native tool remains in place.

The module does not replace the tool definition, the schema, the description, the approval policy, the dispatch path, the background lifecycle, or the result rendering. It adds no session entry of its own and does not rewrite earlier history. The host persists the revised arguments in the current assistant message, so later requests and the session file observe them.

### Rewrite rule

A flat call is one item; a `tasks` array is a batch. Each eligible item has an explicit non-empty string `agent`. On seance schemas, seance items stay native and ordinary items lose their own `sourceSession`. On other recognized schemas, all explicit agent names follow ordinary model rules and `sourceSession` stays untouched. Eligible items lose their own `model` when native task selection is disabled, or on older seance hosts without ordinary selection capability. Removed values do not affect cleanup. Retained values keep their structure. Items without a field to remove keep their identity and do not count as rewritten calls.

A batch call applies the rule to each `tasks[]` item and leaves the batch-level fields alone. The handler copies only changed objects. Every other argument, including `task`, `solutionSpace`, `tools`, `context`, `name`, and unknown fields, keeps its value and structure.

Items with missing, empty, whitespace, or non-string agents stay unchanged. The host owns default agent resolution and native validation.

### Module status

The tool must have built-in provenance and a recognized cleanup capability. A missing tool reports `unavailable` with `task-tool-absent`; a shadowed tool reports `incompatible` with `task-tool-shadowed`. Unrecognized schemas report `unavailable` with `task-tool-without-cleanup-fields` and register no handler. This includes older model-only schemas without `task.perCallModel`. Module and master switches report `disabled` when off. An invalid `taskArgsEnabled` disables only this module.

`/qol` reports the module status and the number of calls whose input changed during the current activation. A batch that changes several items counts as one rewritten call. The counter is diagnostic state, not a persisted metric.

### Speculative execution cost

Registering the handler disables speculative task launch and experimental read speculation for every task call in that session, including unchanged calls. This cost applies to seance schemas and hosts registering `task.perCallModel`, including schemas hiding `model`. The module leaves host settings unchanged. Turning it off restores native behavior at the next activation. Hosts with neither cleanup capability register no handler. This decision accepts the cost to preserve fixed Agent models when native task selection is disabled.

### Boundaries

The module does not repair every malformed task shape. It leaves calls with a missing or empty agent unchanged, so the host resolves the default agent and applies its native validation. Calls that put the fields at the batch level are also left for native validation. The module does not retry, intercept results, or add model-visible guidance. It is an input cleanup at the host's extension seam.

Activation follows exposed fields and registered capability without a version-number gate. The seance field and ordinary model authorization are independent signals.

The host's registration of `task.perCallModel` identifies ordinary model capability. Its current permission belongs to the calling session and is read for each call. Where the host separates operator grants from effective settings, both layers must permit task model selection. Otherwise use the effective mode. Both `off` and `eval` disable selection for task calls. Permission changes apply to later calls. A capable host whose settings cannot be read retains `model` for native handling. The host resolves selectors and authorizes retained model choices. QoL leaves these settings unchanged and preserves the OMP `18.13.3` maintenance floor without a version-number gate.

The module also does not make an otherwise invalid call valid. Other schema failures, approval decisions, and dispatch errors keep their native behavior. When several extensions return `input` for one call, the host uses the last result, so this revision can overwrite another extension's revision or be overwritten by one registered later.

### Upstream fix

Reassess each cleanup capability when the maintained host contract covers its goal. Removing seance alone leaves ordinary model cleanup useful. A task-specific pre-validation hook could preserve that cleanup with less speculation cost.

## Alternatives considered

- **Wrap the `task` tool through the extension tool API.** The extension API can delegate to the native implementation through `ctx.invokeTool`, so the wrapper does not have to reproduce dispatch, approval, or background lifecycle. It would still replace the tool definition, schema, description, and native rendering path, and would need to preserve them across host changes. The `tool_call` handler changes less and keeps the native tool intact.
- **Preserve `model` whenever ordinary capability exists.** The default `off` mode still rejects an LLM's accidental field before dispatch. Keeping the operator's fixed Agent model requires cleaning disabled choices at the execution boundary.
- **Always preserve `model`.** This would restore ordinary task failures on the maintained older hosts that reserve it for seance. Capability-based cleanup retains their existing behavior.

## Consequences

- **Accepted loss of speculative launch.** Registering the handler disables early batch launch and experimental read speculation throughout the session. This applies to hosts with native model authorization, including schemas hiding `model`, as well as seance schemas. It adds dispatch latency even for calls left unchanged.
- **Continued cost after an upstream fix.** A handler already registered in the process keeps its speculation cost until disabled or retired. Reassess each capability when the host changes field or authorization semantics.
- **Last-wins input revision.** When several extensions return `input` for one call, the host uses the last result. The qol revision can overwrite another extension's revision, or be overwritten by one registered later. Each handler sees the original input.
- **Dependence on host details.** Cleanup relies on input replacement, the `sourceSession` schema marker, built-in provenance, the shared settings registry, and the calling session's settings scope. A changed marker or a separate imported module instance can discard an enabled selector or keep a disabled one.
