# omp-smart-context

[中文](./README.zh.md)

`@ruokee/omp-smart-context` provides independently switchable context capabilities. OMP keeps control of session history and compaction.

## Guides

- [Align Remote compaction requests](./docs/remote.md).
- [Align Handoff requests](./docs/handoff.md).
- [Record missing compaction usage](./docs/usage.md).
- [Add model-specific instructions](./docs/model-prompts.md).
- [Suggest Skills by keyword](./docs/skill-hints.md).
- [Keep text across compaction with Pin](./docs/pin.md).
- [Configure the package](#configuration), [read status](./docs/status.md), [migrate existing settings](./docs/migration.md), or [check compatibility](#compatibility).
- [Changelog](./CHANGELOG.md).

## Install

From this component directory:

```bash
bun install --frozen-lockfile --production --omit peer
omp install . --scope user
```

OMP's native plugin manager loads the extension and its declared settings. No separate extension entry or settings file is needed. When replacing smart-cache, standalone Pin, or migrated QoL modules, follow [Migration](./docs/migration.md) before restarting.

## Configuration

```bash
omp plugin config list @ruokee/omp-smart-context
omp plugin config set @ruokee/omp-smart-context compactionCacheProviderFilter example-provider
omp plugin config set @ruokee/omp-smart-context compactionCacheEnabled true
omp plugin config set @ruokee/omp-smart-context handoffCacheEnabled true
omp plugin config set @ruokee/omp-smart-context modelPromptsEnabled true
omp plugin config set @ruokee/omp-smart-context skillHintsEnabled true
omp plugin config set @ruokee/omp-smart-context pinEnabled true
omp plugin config set @ruokee/omp-smart-context pinMaxBytes 4096
```

- `compactionCacheEnabled`: boolean, default `false`. Enable Remote alignment.
- `compactionCacheProviderFilter`: string, default `""`. Repair Remote only when this exactly matches the current model's Provider name. It does not select a model or route. An empty value leaves Remote alignment unavailable.
- `compactionCacheMode`: `standard` or `hooks`, default `hooks`. Choose how much completed request handling Remote can reuse. See [Modes](./docs/remote.md#modes).
- `handoffCacheEnabled`: boolean, default `false`. Enable Handoff alignment, independently of Remote settings.
- `compactionUsageEnabled`: boolean, default `true`. Fill missing soft/Handoff usage. Hosts that expose `compactionRequestUsage` stop compensation automatically. On OMP `19.0.0` and `19.2.1`, set this to `false` to use native records without duplicates.
- `modelPromptsEnabled`: boolean, default `false`. Append matching model instructions. When off, no rule files are read and no unused-file errors are reported.
- `skillHintsEnabled`: boolean, default `false`. Suggest visible Skills by matching terms in user submissions. Restart after editing a keyword list.
- `skillHintsDisplay`: boolean, default `true`. Show matching Skills and terms in interactive sessions. Set it to `false` for [model-only hints](./docs/skill-hints.md#display).
- `pinEnabled`: boolean, default `false`. Enable `/ctx-pin` and `ctx_pin`. Turning it off preserves existing records and history.
- `pinMaxBytes`: positive integer, default `16384`. Maximum UTF-8 bytes per Pin body and across active Pins on one branch.

### Configuration sources

OMP merges project overrides over user settings. Missing keys take their defaults. The package reads only its own settings and has no master switch.

### Apply changes

Restart OMP after changing settings or extension registrations. Navigating or creating a session does not reload them. Model-rule file edits are different: they take effect on the next covered ordinary turn without restart.

### Configuration errors

An invalid setting for one capability disables that capability alone. An unknown key, non-object settings root, or settings-reader failure rejects the whole package configuration. `/smart-context` reports a fixed reason without printing rejected values.

## Remote compaction alignment

OMP prepares Remote compaction differently from ordinary requests. Differences in prompts, tool definitions, or history can break the shared prefix and cause cache misses. Remote alignment restores eligible common content so compaction can reuse that prefix.

Enable Remote alignment and set its filter to the current model's exact Provider name. OMP must still select Remote on a model that supports it. Coverage is non-Codex `openai-responses` V2. The model and native route stay unchanged. See the [Remote guide](./docs/remote.md) for modes and limits.

## Handoff alignment

Handoff requests can omit system instructions present in ordinary requests and use different generation options. These differences can break the shared cached prefix. Handoff alignment restores supported common content and options.

It has its own default-off switch. Native generation, cancellation, and fallback remain with OMP. See the [Handoff guide](./docs/handoff.md#support) for current protocol and authentication support and their limits.

## Record missing compaction usage

Fill missing compaction usage records on hosts that need compensation. Run `/smart-context` to see token usage and recorded cost for the active session window. See the [usage guide](./docs/usage.md) for host-specific settings and the report's scope.

## Model prompt rules

Append system instructions for specified models. Each covered ordinary main or child turn matches its own current model; file edits take effect next turn. This does not add rules to all side requests. See [Model prompt rules](./docs/model-prompts.md) for directories, format, errors, and trust implications.

## Pin

Keep selected text in later ordinary requests on the current session branch, including after compaction. Enable Pin to use the `/ctx-pin` user command and `ctx_pin` Agent tool. `get` reads one complete body; `list` and `show` read every active body with metadata, preserving whitespace and long text. See the [Pin guide](./docs/pin.md) for confirmation, updates, capacity, resets, and persistence risks.

## Status

Run `/smart-context` to check each capability without starting a model turn. Remote and Handoff report separately. `awaiting-reference` means waiting for an eligible ordinary request; `already-aligned` and `rewritten` mean alignment succeeded; `rejected` means no rewrite was made and the native request still sends. The [status reference](./docs/status.md) explains all states and counters.

## Compatibility

The minimum maintained OMP version is `18.13.3`, without an upper maintenance bound. This is a maintenance commitment, not an installation or runtime gate. Missing interfaces disable their owning capability. Support above the floor does not mean every host version or extension combination has been exercised.

Host peers `@oh-my-pi/pi-agent-core`, `@oh-my-pi/pi-ai`, `@oh-my-pi/pi-coding-agent`, `@oh-my-pi/pi-tui`, and `@oh-my-pi/pi-utils` use `*`; development dependencies are locked to `18.13.3`. Provider cache availability and billing remain Provider-dependent, even when request alignment succeeds.

Request alignment supports native CLI/SDK main, task, and Eval sessions, including delayed extension loading and process restoration. It binds the active session and its actual sends. Manually constructed Agent instances and replaced private preparation functions are outside this support boundary.

Handoff's host adapter in `src/runtime.ts` uses `session/compaction/handoff` when present and tries `session/session-handoff` only if that module cannot be resolved. If neither module is available, Handoff alignment that needs the generation interface reports `handoff-module-missing` in `/smart-context`. If a host module fails to initialize, Handoff reports `handoff-module-load-failed` and OMP logs the error. The other capabilities keep their own settings.

## Development

```bash
bun install --frozen-lockfile
bun run typecheck
bun test
```

Record the candidate, host version, inputs, observations, and limits in validation material. Keep historical evidence under its original owner and conditions. Distinguish source inspection, controlled integration, real-host behavior, and Provider measurements.

## License

MIT.
