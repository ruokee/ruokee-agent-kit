/** Task argument cleanup behavior, guard, and activation tests. */

import { describe, expect, test } from "bun:test";
import type { ToolInfo } from "@oh-my-pi/pi-coding-agent";
import type { ModuleState } from "../src/extension.ts";
import { parseQolSettings, type ModuleId, type QolSettings } from "../src/settings.ts";
import { installTaskArgsModule, sanitizeTaskArgs } from "../src/task-args.ts";
import { createHarness, moduleContext, type Harness } from "./host.ts";

function settings(overrides: Record<string, unknown> = {}): QolSettings {
  const parsed = parseQolSettings(overrides);
  if (parsed.kind !== "loaded") throw new Error("expected loaded settings");
  return parsed.settings;
}

function tasksOf(next: Record<string, unknown> | undefined): unknown[] {
  if (next === undefined) throw new Error("expected a rewritten input");
  const tasks = next.tasks;
  if (!Array.isArray(tasks)) throw new Error("expected a tasks array");
  return tasks;
}

type TaskSchemaShape = "single" | "batch" | "model-only" | "json-schema" | "json-schema-model-only";

function taskTool(source = "builtin", shape: TaskSchemaShape = "single"): ToolInfo {
  const hasSeance = shape !== "model-only" && shape !== "json-schema-model-only";
  const properties = !hasSeance
    ? { model: { type: "string" } }
    : shape === "batch"
      ? {
          tasks: {
            type: "array",
            items: {
              type: "object",
              properties: { sourceSession: { type: "string" }, model: { type: "string" } },
            },
          },
        }
      : { sourceSession: { type: "string" }, model: { type: "string" } };
  const schema = { type: "object", properties };
  const parameters =
    shape === "json-schema" || shape === "json-schema-model-only" ? schema : { toJsonSchema: () => schema };
  return {
    name: "task",
    description: "task",
    parameters,
    sourceInfo: { path: "<builtin:task>", source, scope: "temporary", origin: "top-level" },
  } as unknown as ToolInfo;
}

function install(overrides: { tool?: ToolInfo | null; settings?: QolSettings }): {
  state: ModuleState;
  harness: Harness;
  statuses: Array<{ id: ModuleId; state: ModuleState }>;
  reports: string[];
} {
  const infos = overrides.tool === null ? [] : [overrides.tool ?? taskTool()];
  const harness = createHarness(infos);
  const statuses: Array<{ id: ModuleId; state: ModuleState }> = [];
  const reports: string[] = [];
  const context = moduleContext({
    pi: harness.pi,
    ctx: harness.context(),
    settings: overrides.settings ?? settings(),
    report: (key, message) => reports.push(`${key}: ${message}`),
    setStatus: (id, state) => statuses.push({ id, state }),
  });
  return { state: installTaskArgsModule(context), harness, statuses, reports };
}

describe("sanitizeTaskArgs", () => {
  test("removes both fields from a flat non-seance call and preserves other arguments", () => {
    const input = {
      agent: "worker",
      sourceSession: "",
      model: "@ds-flash",
      task: "do it",
      nested: { value: 1 },
    };
    const next = sanitizeTaskArgs(input, false, true);

    expect(next).toEqual({ agent: "worker", task: "do it", nested: { value: 1 } });
    expect(next).not.toBe(input);
    expect(input).toHaveProperty("sourceSession");
    expect(input).toHaveProperty("model");
  });

  test("cleans each batch item and keeps untouched items by identity", () => {
    const seance = { agent: "seance", sourceSession: "session", model: "model" };
    const untouched = { agent: "worker", task: "unchanged" };
    const changed = { agent: "worker", sourceSession: "", model: "", task: "changed" };
    const input = { tasks: [seance, untouched, changed], sourceSession: "batch-level" };

    const next = sanitizeTaskArgs(input, false, true);
    const tasks = tasksOf(next);

    expect(tasks).toHaveLength(3);
    expect(tasks[0]).toBe(seance);
    expect(tasks[1]).toBe(untouched);
    expect(tasks[2]).toEqual({ agent: "worker", task: "changed" });
    expect(next?.sourceSession).toBe("batch-level");
    expect(input.tasks[2]).toBe(changed);
  });

  test("trims the agent and keeps both fields on seance items", () => {
    expect(
      sanitizeTaskArgs({ agent: " seance ", sourceSession: "session", model: "model" }, false, true),
    ).toBeUndefined();
  });

  test("leaves a missing, empty, whitespace, non-string, or null agent unchanged", () => {
    const agents: unknown[] = [undefined, "", "   ", 7, null];
    for (const agent of agents) {
      const input = { agent, sourceSession: "", model: "" };
      expect(sanitizeTaskArgs(input, false, true)).toBeUndefined();
    }
  });

  test("returns undefined when the item has no target field", () => {
    expect(sanitizeTaskArgs({ agent: "worker", task: "do it" }, false, true)).toBeUndefined();
  });

  test("treats a non-array tasks value as a flat call", () => {
    expect(sanitizeTaskArgs({ agent: "worker", tasks: "not-an-array", sourceSession: "" }, false, true)).toEqual({
      agent: "worker",
      tasks: "not-an-array",
    });
  });

  test("skips non-object batch items and returns undefined when nothing changed", () => {
    const input = { tasks: [null, "text", { agent: "worker", sourceSession: "", model: "" }] };
    const next = sanitizeTaskArgs(input, false, true);
    const tasks = tasksOf(next);
    expect(tasks[0]).toBeNull();
    expect(tasks[1]).toBe("text");
    expect(tasks[2]).toEqual({ agent: "worker" });

    expect(
      sanitizeTaskArgs(
        { tasks: [null, "text", { agent: "seance", sourceSession: "session" }, { agent: "worker" }] },
        false,
        true,
      ),
    ).toBeUndefined();
  });

  test("leaves model values to capable hosts while removing sourceSession", () => {
    for (const model of ["@ds-flash", "", null, ["first", "second"]]) {
      const input = { agent: "worker", sourceSession: "/dev/null", model, task: "do it" };
      const next = sanitizeTaskArgs(input, true, true);
      expect(next).toEqual({ agent: "worker", model, task: "do it" });
      expect(next?.model).toBe(model);
      expect(input.sourceSession).toBe("/dev/null");
    }
  });

  test("does not rewrite a model-only call on a capable host", () => {
    const item = { agent: "worker", model: "selected" };
    expect(sanitizeTaskArgs(item, true, true)).toBeUndefined();
    expect(sanitizeTaskArgs({ tasks: [item] }, true, true)).toBeUndefined();
  });

  test("preserves seance and excluded items in a capable host batch", () => {
    const seance = { agent: " seance ", sourceSession: "session", model: "history-model" };
    const selected = { agent: "worker", model: ["first", "second"] };
    const excluded = [
      null,
      "text",
      ...[undefined, "", "   ", 7, null].map((agent) => ({ agent, sourceSession: "", model: "" })),
    ];
    const changed = { agent: " worker ", sourceSession: "", model: "selected", task: "do it" };
    const input = { tasks: [seance, selected, ...excluded, changed], sourceSession: "top", model: "top-model" };
    const next = sanitizeTaskArgs(input, true, true);
    const tasks = tasksOf(next);
    for (let index = 0; index < input.tasks.length - 1; index += 1) {
      expect(tasks[index]).toBe(input.tasks[index]);
    }
    expect(tasks.at(-1)).toEqual({ agent: " worker ", model: "selected", task: "do it" });
    expect(next?.sourceSession).toBe("top");
    expect(next?.model).toBe("top-model");
    expect(input.tasks.at(-1)).toBe(changed);
  });
});

describe("installTaskArgsModule", () => {
  test("registers for a built-in task tool and counts rewritten calls", async () => {
    const installed = install({});
    expect(installed.state).toEqual({ status: "enabled", detail: "rewrites=0" });
    expect(installed.harness.handlers.get("tool_call")).toHaveLength(1);

    const ctx = installed.harness.context();
    const first = await installed.harness.emit(
      "tool_call",
      {
        type: "tool_call",
        toolCallId: "1",
        toolName: "task",
        input: { agent: "worker", sourceSession: "", model: "" },
      },
      ctx,
    );
    expect(first).toEqual([{ input: { agent: "worker" } }]);
    expect(installed.statuses.at(-1)).toEqual({
      id: "taskArgs",
      state: { status: "enabled", detail: "rewrites=1" },
    });

    const other = await installed.harness.emit(
      "tool_call",
      { type: "tool_call", toolCallId: "2", toolName: "read", input: { file_path: "x" } },
      ctx,
    );
    expect(other).toEqual([undefined]);

    await installed.harness.emit(
      "tool_call",
      { type: "tool_call", toolCallId: "3", toolName: "task", input: { agent: "worker", model: "m" } },
      ctx,
    );
    expect(installed.statuses.at(-1)?.state.detail).toBe("rewrites=2");
  });

  test("does not return input when a task call needs no cleanup", async () => {
    const installed = install({});
    const result = await installed.harness.emit(
      "tool_call",
      { type: "tool_call", toolCallId: "1", toolName: "task", input: { agent: "worker" } },
      installed.harness.context(),
    );
    expect(result).toEqual([undefined]);
    expect(installed.statuses).toEqual([]);
  });

  test("finds the seance field in a batch task schema", () => {
    const installed = install({ tool: taskTool("builtin", "batch") });
    expect(installed.state).toEqual({ status: "enabled", detail: "rewrites=0" });
    expect(installed.harness.handlers.get("tool_call")).toHaveLength(1);
  });

  test("preserves an older model-only schema without per-call model capability", () => {
    const installed = install({ tool: taskTool("builtin", "model-only") });
    expect(installed.state).toEqual({ status: "unavailable", reason: "task-tool-without-cleanup-fields" });
    expect(installed.harness.handlers.get("tool_call")).toBeUndefined();
    expect(installed.reports.some((entry) => entry.startsWith("taskArgs:task-tool-without-cleanup-fields:"))).toBe(
      true,
    );
  });

  test("accepts a raw JSON schema that exposes the seance field", () => {
    const installed = install({ tool: taskTool("builtin", "json-schema") });
    expect(installed.state).toEqual({ status: "enabled", detail: "rewrites=0" });
  });

  test("stays unavailable for a raw JSON schema with only the model selector", () => {
    const installed = install({ tool: taskTool("builtin", "json-schema-model-only") });
    expect(installed.state).toEqual({ status: "unavailable", reason: "task-tool-without-cleanup-fields" });
    expect(installed.harness.handlers.get("tool_call")).toBeUndefined();
  });

  test("stays unavailable without a task tool", () => {
    const installed = install({ tool: null });
    expect(installed.state).toEqual({ status: "unavailable", reason: "task-tool-absent" });
    expect(installed.harness.handlers.get("tool_call")).toBeUndefined();
    expect(installed.reports.some((entry) => entry.startsWith("taskArgs:task-tool-absent:"))).toBe(true);
  });

  test("stays incompatible when another extension replaced the task tool", () => {
    const installed = install({ tool: taskTool("extension") });
    expect(installed.state).toEqual({ status: "incompatible", reason: "task-tool-shadowed" });
    expect(installed.harness.handlers.get("tool_call")).toBeUndefined();
    expect(installed.reports.some((entry) => entry.startsWith("taskArgs:task-tool-shadowed:"))).toBe(true);
  });

  test("stays disabled when its switch is off", () => {
    const installed = install({ settings: settings({ taskArgsEnabled: false }) });
    expect(installed.state).toEqual({ status: "disabled", reason: "taskArgs-disabled" });
    expect(installed.harness.handlers.get("tool_call")).toBeUndefined();
  });
});

test("cleans disabled model choices using each call's settings and grant authority", () => {
  const result = Bun.spawnSync(
    [
      process.execPath,
      "--eval",
      `
import assert from "node:assert/strict";
import { register } from "@oh-my-pi/pi-coding-agent/config/registry";
import { Settings, withActiveSettings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { installTaskArgsModule } from "./src/task-args.ts";
import { parseQolSettings } from "./src/settings.ts";
import { createHarness, moduleContext } from "./test/host.ts";

const tool = {
  name: "task", sourceInfo: { source: "builtin" },
  parameters: { properties: { sourceSession: {}, model: {} } },
};
function install(parameters = tool.parameters) {
  const harness = createHarness([{ ...tool, parameters }]);
  const statuses = [];
  const state = installTaskArgsModule(moduleContext({
    pi: harness.pi, ctx: harness.context(), settings: parseQolSettings({}).settings,
    setStatus: (_, state) => statuses.push(state),
  }));
  return { state, harness, statuses };
}
async function call(installed, settings, input = { agent: "ds-flash", model: "wrong" }) {
  const [result] = await withActiveSettings(settings, () => installed.harness.emit(
    "tool_call", { toolName: "task", input }, installed.harness.context(),
  ));
  return result?.input ?? input;
}
const old = install();
assert.deepEqual(await call(old), { agent: "ds-flash" });
const oldModelOnly = install({ properties: { model: {} } });
assert.equal(oldModelOnly.state.status, "unavailable");
assert.equal(oldModelOnly.harness.handlers.has("tool_call"), false);
const mode = register({ id: "task.perCallModel", type: "enum", values: ["off", "eval", "on"], default: "off" });
const installed = install();
const scoped = value => Settings.isolated({ "task.perCallModel": value });
assert.deepEqual(await call(installed), { agent: "ds-flash", model: "wrong" });
for (const value of ["off", "eval"]) {
  assert.deepEqual(await call(installed, scoped(value)), { agent: "ds-flash" });
}
assert.equal(installed.statuses.at(-1).detail, "rewrites=2");
assert.deepEqual(await call(installed, scoped("on")), { agent: "ds-flash", model: "wrong" });
assert.equal(installed.statuses.at(-1).detail, "rewrites=2");
for (const [effective, authority, retained] of [
  ["on", "off", false], ["on", "eval", false], ["off", "on", false], ["on", "on", true],
]) {
  const settings = scoped(effective);
  settings.grantAuthority = () => scoped(authority);
  assert.deepEqual(await call(installed, settings), retained
    ? { agent: "ds-flash", model: "wrong" } : { agent: "ds-flash" });
}
const live = scoped("off");
assert.deepEqual(await call(installed, live), { agent: "ds-flash" });
mode.override(live, "on");
assert.deepEqual(await call(installed, live), { agent: "ds-flash", model: "wrong" });
mode.override(live, "eval");
assert.deepEqual(await call(installed, live), { agent: "ds-flash" });
assert.deepEqual(await Promise.all([
  call(installed, scoped("on")), call(installed, scoped("off")),
]), [{ agent: "ds-flash", model: "wrong" }, { agent: "ds-flash" }]);
assert.equal(installed.statuses.at(-1).detail, "rewrites=8");
for (const [initialMode, initialGrant] of [
  ["off", "on"], ["eval", "on"], ["on", "off"], ["on", "on"],
]) {
  const initiallyEnabled = initialMode === "on" && initialGrant === "on";
  const properties = {
    agent: {}, task: {}, solutionSpace: {}, ...(initiallyEnabled ? { model: {} } : {}),
  };
  for (const schema of [{ properties }, { properties: { tasks: { items: { properties } } } }]) {
    for (const parameters of [schema, { toJsonSchema: () => schema }]) {
      const initial = scoped(initialMode);
      initial.grantAuthority = () => scoped(initialGrant);
      const modern = withActiveSettings(initial, () => install(parameters));
      assert.equal(modern.state.status, "enabled");
      assert.deepEqual(await call(modern, initial), initiallyEnabled
        ? { agent: "ds-flash", model: "wrong" } : { agent: "ds-flash" });
      for (const value of ["off", "eval"]) {
        assert.deepEqual(await call(modern, scoped(value)), { agent: "ds-flash" });
      }
      assert.deepEqual(await call(modern, scoped("on")), { agent: "ds-flash", model: "wrong" });
      assert.deepEqual(await call(modern), { agent: "ds-flash", model: "wrong" });
      const denied = scoped("on");
      denied.grantAuthority = () => scoped("off");
      assert.deepEqual(await call(modern, denied), { agent: "ds-flash" });
      const kept = { agent: "worker", task: "unchanged" };
      const changed = { agent: "seance", model: "wrong", sourceSession: "unrecognized" };
      const batch = { tasks: [kept, changed, null], model: "batch-level" };
      const cleaned = await call(modern, scoped("off"), batch);
      assert.deepEqual(cleaned, {
        tasks: [kept, { agent: "seance", sourceSession: "unrecognized" }, null], model: "batch-level",
      });
      assert.equal(cleaned.tasks[0], kept);
      assert.equal(changed.model, "wrong");
      assert.equal(await call(modern, scoped("on"), batch), batch);
      mode.override(initial, "on");
      initial.grantAuthority = () => scoped("on");
      assert.equal(await call(modern, initial, batch), batch);
      mode.override(initial, "eval");
      assert.deepEqual(await call(modern, initial, batch), cleaned);
      assert.equal(modern.statuses.at(-1).detail, initiallyEnabled ? "rewrites=5" : "rewrites=6");
    }
  }
}
console.log("TASK_MODEL_PERMISSIONS_OK");
`,
    ],
    { cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe" },
  );
  if (result.exitCode !== 0) throw new Error(new TextDecoder().decode(result.stderr));
  expect(new TextDecoder().decode(result.stdout).trim()).toBe("TASK_MODEL_PERMISSIONS_OK");
});
