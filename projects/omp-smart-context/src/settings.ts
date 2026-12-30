const DEFAULT_PIN_MAX_BYTES = 16_384;

export type Mode = "standard" | "hooks";
export interface RemoteSettings {
  readonly enabled: boolean;
  readonly providerFilter: string;
  readonly mode: Mode;
}
export type RemoteResult =
  { readonly ok: true; readonly settings: RemoteSettings } | { readonly ok: false; readonly reason: string };
export type ToggleResult =
  | { readonly ok: true; readonly settings: { readonly enabled: boolean } }
  | { readonly ok: false; readonly reason: string };
export type SkillHintsResult =
  | { readonly ok: true; readonly settings: { readonly enabled: boolean; readonly display: boolean } }
  | { readonly ok: false; readonly reason: string };
export type PinResult =
  | { readonly ok: true; readonly settings: { readonly enabled: boolean; readonly maxBytes: number } }
  | { readonly ok: false; readonly reason: string };
export interface AlignmentSettings {
  readonly remote: RemoteResult;
  readonly handoff: ToggleResult;
}
export interface Settings extends AlignmentSettings {
  readonly compactionUsage: ToggleResult;
  readonly modelPrompts: ToggleResult;
  readonly skillHints: SkillHintsResult;
  readonly pin: PinResult;
}
export interface ModuleState {
  readonly status: "pending" | "enabled" | "disabled" | "invalid" | "incompatible";
  readonly reason?: string;
  readonly detail?: string;
}

const KEYS: Record<string, true> = {
  compactionCacheEnabled: true,
  compactionCacheProviderFilter: true,
  compactionCacheMode: true,
  handoffCacheEnabled: true,
  compactionUsageEnabled: true,
  modelPromptsEnabled: true,
  skillHintsEnabled: true,
  skillHintsDisplay: true,
  pinEnabled: true,
  pinMaxBytes: true,
};

export function rejectedSettings(reason: string): Settings {
  return {
    remote: { ok: false, reason },
    handoff: { ok: false, reason },
    compactionUsage: { ok: false, reason },
    modelPrompts: { ok: false, reason },
    skillHints: { ok: false, reason },
    pin: { ok: false, reason },
  };
}

function toggle(values: Record<string, unknown>, key: string, fallback: boolean): ToggleResult {
  const value = values[key];
  return value === undefined || typeof value === "boolean"
    ? { ok: true, settings: { enabled: value ?? fallback } }
    : { ok: false, reason: `${key}=type` };
}

function skillHintsSettings(values: Record<string, unknown>): SkillHintsResult {
  const enabled = toggle(values, "skillHintsEnabled", false);
  if (!enabled.ok) return enabled;
  const display = toggle(values, "skillHintsDisplay", true);
  if (!display.ok) return display;
  return { ok: true, settings: { enabled: enabled.settings.enabled, display: display.settings.enabled } };
}

function pinSettings(values: Record<string, unknown>): PinResult {
  const enabled = toggle(values, "pinEnabled", false);
  if (!enabled.ok) return enabled;
  const maxBytes = values.pinMaxBytes === undefined ? DEFAULT_PIN_MAX_BYTES : values.pinMaxBytes;
  if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    return { ok: false, reason: "pinMaxBytes=positive-integer" };
  }
  return { ok: true, settings: { enabled: enabled.settings.enabled, maxBytes } };
}

/** Validate one native activation snapshot without echoing private values or unknown keys. */
export function parseSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return rejectedSettings("settings-root-invalid");
  const values = raw as Record<string, unknown>;
  if (Object.keys(values).some((key) => !Object.hasOwn(KEYS, key))) return rejectedSettings("settings-unknown-key");
  const enabled = values.compactionCacheEnabled ?? false,
    providerFilter = values.compactionCacheProviderFilter ?? "",
    mode = values.compactionCacheMode ?? "hooks";
  const remote: RemoteResult =
    values.compactionCacheEnabled === null || typeof enabled !== "boolean"
      ? { ok: false, reason: "compactionCacheEnabled=type" }
      : values.compactionCacheProviderFilter === null || typeof providerFilter !== "string"
        ? { ok: false, reason: "compactionCacheProviderFilter=type" }
        : values.compactionCacheMode === null || (mode !== "standard" && mode !== "hooks")
          ? { ok: false, reason: "compactionCacheMode=enum" }
          : { ok: true, settings: { enabled, providerFilter, mode } };
  return {
    remote,
    handoff: toggle(values, "handoffCacheEnabled", false),
    compactionUsage: toggle(values, "compactionUsageEnabled", true),
    modelPrompts: toggle(values, "modelPromptsEnabled", false),
    skillHints: skillHintsSettings(values),
    pin: pinSettings(values),
  };
}
