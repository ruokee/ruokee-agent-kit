# Changelog

[中文](./CHANGELOG.zh.md)

## 0.1.16

- Keep each Skill hint beside its user message across tool calls, later turns and session restores. This preserves suggestions for requests queued while the agent is busy.

## 0.1.15

- Skip repeated hints on OMP 19.8.15 while the full `SKILL.md` read by absolute path remains in context.

## 0.1.14

- Suggest Skills from optional `keywords.yaml` files with `skillHintsEnabled`. Off by default.
- Preview hints above the editor and save a display-only transcript row on hosts that support it. `skillHintsDisplay` controls visibility independently.

## 0.1.13

- Load Smart Context on OMP hosts with either Handoff module layout. Hosts without the required Handoff interface still load the other context capabilities.

## 0.1.12

- Configure the UTF-8 byte limit for each Pin body and the active total with `pinMaxBytes`. The default is 16 KiB. Existing pins restore unchanged.

## 0.1.11

- Use the host selector for `/ctx-pin` on OMP `19.2.1` and the maintained older host. Labels start with the Pin ID so identical bodies stay distinguishable.
- Document `compactionUsageEnabled=false` for native soft and Handoff usage recording on OMP `19.0.0` and `19.2.1`.

## 0.1.10

- Show active-window tokens and recorded cost in `/smart-context`. Include late compaction usage by its request's original parent. The report stays available when usage compensation is off.

## 0.1.9

- Bind OMP 19 background Handoff to its generation signal and native history snapshot. Only references confirmed before generation starts are eligible. Hosts with `isGeneratingHandoff` keep the existing binding.

## 0.1.8

- Discard rejected Pin user submissions so later ordinary messages with the same text stay ordinary. Preserve immediate pending feedback and newer submissions after a session switch.

## 0.1.7

- Install the shared fetch observer at the first model request, preserving proxy wrappers loaded during deferred startup. Keep signal ancestry observation active from session registration.
- Preserve permanent invalidation after an installed transport wrapper is replaced, direct Remote compaction without an ordinary reference, and independent session release.

## 0.1.6

- Set the maintenance lower bound and locked host development dependencies to OMP `18.13.3`, keeping unrestricted host peers.
- Confirm Pin journal persistence on that baseline. Unsaved new sessions can lose pins; explicit saving, an existing file, or an assistant reply allows the host to persist them.

## 0.1.5

- Bind request alignment to active native CLI/SDK sessions and actual sends, including delayed extension loading. Remove factory-time construction observation.
- Leave preinstalled Handoff method wrappers untouched. Disable only Handoff alignment while Remote remains available.
- Preserve canonical Eval snapshots on resume and keep unpersisted display snapshots separate from retained history.
- Support opaque compaction items without ids and known response-stream padding differences while preserving native bytes and options.
- Count aligned, rewritten, and rejected requests on every physical send, including retries.

## 0.1.4

- Return every active Pin body verbatim from `list`, with its metadata and branch usage. Preserve single-entry `get`, full-set `show`, and width-aware interactive labels.
- Mark truncated interactive Pin labels with an ellipsis while preserving their entry ids.

## 0.1.3

- Support Anthropic Handoff with native API-key and OAuth transport. Restore proved system prefixes while preserving native generation policy, identity, caching limits, and document adoption.
- Confirm references at final transport and reject stale responses or revoked retries. Keep caller-owned fetch implementations native.
- Keep reference status tied to the current ordinary dispatch, including no-tool and unverified caller-owned transport cases.
- Reject conflicting system cache TTLs and unknown tool-choice fields before projecting Anthropic requests.

## 0.1.2

- Clarify Pin retention guidance so short-lived information is not excluded solely because of its lifetime.

## 0.1.1

- Clarify when the Agent should proactively pin, update, delete, or leave information unchanged, according to its use for later action.
- Direct capacity refusals at the exceeded limit: shorten an oversized body or remove obsolete branch content, preserving valid information and reviewing the whole active set before retrying.

## 0.1.0

First release of `@ruokee/omp-smart-context`:

- Provide Remote and Handoff request alignment, missing compaction usage recording, optional model prompt rules, and optional Pin in one self-contained package.
- Keep independent switches and failure boundaries. Pin and model rules default off; usage recording defaults on.
- Use one native activation snapshot and `/smart-context` for read-only status. Preserve `/ctx-pin`, `ctx_pin`, existing rule files, and supported Pin journal records.
- Replace smart-cache, standalone context-pin, and QoL's migrated modules. Follow [Migration](./docs/migration.md), including moving `compactionCacheProvider` to `compactionCacheProviderFilter` at both configuration scopes. The filter does not select a model or route, and the old key is not an alias.
