/**
 * Task argument cleanup module.
 *
 * Explicit task items follow the schema's seance contract and the calling
 * session's ordinary model-selection permission. Older hosts retain their
 * seance-only cleanup without changing ordinary model-only schemas.
 */

import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { findScopedSettings, type Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import type { ModuleContext, ModuleState } from "./extension.ts";

export const TASK_TOOL_NAME = "task";

const SEANCE_FIELD = "sourceSession";

/** Whether a JSON schema object or any nested schema declares this property. */
function hasSchemaProperty(value: unknown, name: string): boolean {
  if (Array.isArray(value)) return value.some((entry) => hasSchemaProperty(entry, name));
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const properties = record.properties;
  if (properties !== null && typeof properties === "object" && Object.hasOwn(properties, name)) return true;
  return Object.values(record).some((entry) => hasSchemaProperty(entry, name));
}

/** One item and whether the cleanup produced a different object. */
interface CleanItem {
  value: unknown;
  changed: boolean;
}

/**
 * Remove inapplicable fields from one explicit task item. A schema exposing
 * seance fields reserves seance items for native validation.
 */
function cleanItem(item: unknown, perCallModel: boolean, seanceFields: boolean): CleanItem {
  if (item === null || typeof item !== "object" || Array.isArray(item)) {
    return { value: item, changed: false };
  }
  const record = item as Record<string, unknown>;
  const agent = typeof record.agent === "string" ? record.agent.trim() : "";
  if (agent.length === 0 || (seanceFields && agent === "seance")) return { value: item, changed: false };

  const hasTarget =
    (seanceFields && Object.hasOwn(record, SEANCE_FIELD)) || (!perCallModel && Object.hasOwn(record, "model"));
  if (!hasTarget) return { value: item, changed: false };

  const next = { ...record };
  if (seanceFields) delete next.sourceSession;
  if (!perCallModel) delete next.model;
  return { value: next, changed: true };
}

/**
 * Rewrite one task call input.
 *
 * A `tasks` array is a batch: each item is cleaned independently and unchanged
 * items keep their identity. Any other shape is a flat call and the top-level
 * object is the item. The top-level fields are never touched in a batch. The
 * function returns `undefined` when nothing changed, and never mutates the
 * input. `perCallModel` indicates whether ordinary task selection is allowed.
 */
export function sanitizeTaskArgs(
  input: Record<string, unknown>,
  perCallModel: boolean,
  seanceFields: boolean,
): Record<string, unknown> | undefined {
  if (Array.isArray(input.tasks)) {
    let changed = false;
    const tasks = input.tasks.map((item) => {
      const cleaned = cleanItem(item, perCallModel, seanceFields);
      if (!cleaned.changed) return item;
      changed = true;
      return cleaned.value;
    });
    return changed ? { ...input, tasks } : undefined;
  }

  const cleaned = cleanItem(input, perCallModel, seanceFields);
  return cleaned.changed ? (cleaned.value as Record<string, unknown>) : undefined;
}

/** Register the cleanup handler for the built-in `task` tool. */
export function installTaskArgsModule(context: ModuleContext): ModuleState {
  const { pi, settings, report, setStatus } = context;
  if (!settings.taskArgs.enabled) return { status: "disabled", reason: "taskArgs-disabled" };

  const task = pi.getAllTools().find((tool) => tool.name === TASK_TOOL_NAME);
  if (task === undefined) {
    report("taskArgs:task-tool-absent", "taskArgs stays inactive: this session exposes no built-in `task`");
    return { status: "unavailable", reason: "task-tool-absent" };
  }
  if (task.sourceInfo.source !== "builtin") {
    report(
      "taskArgs:task-tool-shadowed",
      "taskArgs stays inactive: another extension already replaced the `task` tool",
    );
    return { status: "incompatible", reason: "task-tool-shadowed" };
  }
  const parameters = task.parameters as { toJsonSchema?: () => Record<string, unknown> };
  const modelSetting = lookup("task.perCallModel");
  let seanceFieldPresent = false;
  try {
    const schema = typeof parameters.toJsonSchema === "function" ? parameters.toJsonSchema() : parameters;
    seanceFieldPresent = hasSchemaProperty(schema, SEANCE_FIELD);
  } catch {
    seanceFieldPresent = false;
  }
  if (!seanceFieldPresent && modelSetting === undefined) {
    report(
      "taskArgs:task-tool-without-cleanup-fields",
      "taskArgs stays inactive: the built-in `task` exposes neither seance fields nor governed model selection",
    );
    return { status: "unavailable", reason: "task-tool-without-cleanup-fields" };
  }

  let rewrites = 0;
  pi.on("tool_call", (event) => {
    if (event.toolName !== TASK_TOOL_NAME) return;
    let perCallModel = false;
    if (modelSetting !== undefined) {
      const hostSettings = findScopedSettings() as (Settings & { grantAuthority?: () => Settings }) | undefined;
      perCallModel =
        hostSettings === undefined ||
        (modelSetting.get(hostSettings) === "on" &&
          (typeof hostSettings.grantAuthority !== "function" ||
            modelSetting.get(hostSettings.grantAuthority()) === "on"));
    }
    const next = sanitizeTaskArgs(event.input, perCallModel, seanceFieldPresent);
    if (next === undefined) return;
    rewrites += 1;
    setStatus?.("taskArgs", { status: "enabled", detail: `rewrites=${rewrites}` });
    return { input: next };
  });

  return { status: "enabled", detail: "rewrites=0" };
}
