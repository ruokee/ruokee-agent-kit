import { expect, test } from "bun:test";
import { parseSettings } from "../src/settings.ts";

const handoffDisabled = { ok: true, settings: { enabled: false } } as const;
const remoteDisabled = { ok: true, settings: { enabled: false, providerFilter: "", mode: "hooks" } } as const;

test("invalid explicit configuration never silently enables a repair or echoes private values", () => {
  const root = {
    remote: { ok: false, reason: "settings-root-invalid" },
    handoff: { ok: false, reason: "settings-root-invalid" },
    compactionUsage: { ok: false, reason: "settings-root-invalid" },
    modelPrompts: { ok: false, reason: "settings-root-invalid" },
    skillHints: { ok: false, reason: "settings-root-invalid" },
    pin: { ok: false, reason: "settings-root-invalid" },
  } as const;
  for (const input of [null, [], 0, false, "private-root"]) expect(parseSettings(input)).toEqual(root);
  for (const input of [
    { "private-dynamic-key": "private-value" },
    {
      compactionCacheProvider: "old-provider",
      compactionCacheProviderFilter: "synthetic-provider",
      compactionCacheEnabled: true,
      handoffCacheEnabled: true,
      pinEnabled: true,
    },
  ])
    expect(parseSettings(input)).toEqual({
      remote: { ok: false, reason: "settings-unknown-key" },
      handoff: { ok: false, reason: "settings-unknown-key" },
      compactionUsage: { ok: false, reason: "settings-unknown-key" },
      modelPrompts: { ok: false, reason: "settings-unknown-key" },
      skillHints: { ok: false, reason: "settings-unknown-key" },
      pin: { ok: false, reason: "settings-unknown-key" },
    });
});

test("a remote field failure leaves the handoff switch usable", () => {
  const cases = [
    [{ compactionCacheEnabled: null }, "compactionCacheEnabled=type"],
    [{ compactionCacheEnabled: "true" }, "compactionCacheEnabled=type"],
    [{ compactionCacheProviderFilter: null }, "compactionCacheProviderFilter=type"],
    [{ compactionCacheProviderFilter: [] }, "compactionCacheProviderFilter=type"],
    [{ compactionCacheMode: null }, "compactionCacheMode=enum"],
    [{ compactionCacheMode: "private-invalid-mode" }, "compactionCacheMode=enum"],
  ] as const;
  for (const [input, reason] of cases) {
    const settings = parseSettings(input);
    expect(settings.remote).toEqual({ ok: false, reason });
    expect(settings.handoff).toEqual(handoffDisabled);
  }
});

test("a handoff switch failure leaves remote alignment settings usable", () => {
  for (const input of [{ handoffCacheEnabled: null }, { handoffCacheEnabled: "true" }, { handoffCacheEnabled: 1 }]) {
    const settings = parseSettings(input);
    expect(settings.handoff).toEqual({ ok: false, reason: "handoffCacheEnabled=type" });
    expect(settings.remote).toEqual(remoteDisabled);
  }
});

test("provider filtering and mode cannot override an explicit disabled switch", () => {
  for (const mode of ["standard", "hooks"] as const)
    expect(
      parseSettings({
        compactionCacheEnabled: false,
        compactionCacheProviderFilter: "synthetic-provider",
        compactionCacheMode: mode,
      }).remote,
    ).toEqual({ ok: true, settings: { enabled: false, providerFilter: "synthetic-provider", mode } });
});

test("each capability reports its own switch without enabling the other", () => {
  const settings = parseSettings({ compactionCacheEnabled: true, compactionCacheProviderFilter: "synthetic-provider" });
  expect(settings.remote).toEqual({
    ok: true,
    settings: { enabled: true, providerFilter: "synthetic-provider", mode: "hooks" },
  });
  expect(settings.handoff).toEqual(handoffDisabled);
  expect(parseSettings({ handoffCacheEnabled: true })).toEqual({
    remote: remoteDisabled,
    handoff: { ok: true, settings: { enabled: true } },
    compactionUsage: { ok: true, settings: { enabled: true } },
    modelPrompts: { ok: true, settings: { enabled: false } },
    skillHints: { ok: true, settings: { enabled: false, display: true } },
    pin: { ok: true, settings: { enabled: false, maxBytes: 16_384 } },
  });
});

test("silent Skill hints still reach the model and invalid display settings stay local", () => {
  const silent = parseSettings({ skillHintsEnabled: true, skillHintsDisplay: false });
  expect(silent.skillHints).toEqual({ ok: true, settings: { enabled: true, display: false } });
  const invalid = parseSettings({ skillHintsDisplay: "false", modelPromptsEnabled: true });
  expect(invalid.skillHints).toEqual({ ok: false, reason: "skillHintsDisplay=type" });
  expect(invalid.modelPrompts).toEqual({ ok: true, settings: { enabled: true } });
});

test("migrated switches fail locally and retain independent defaults", () => {
  for (const value of [null, "private-value", 1]) {
    const usage = parseSettings({ compactionUsageEnabled: value, modelPromptsEnabled: true });
    expect(usage.compactionUsage).toEqual({ ok: false, reason: "compactionUsageEnabled=type" });
    expect(usage.modelPrompts).toEqual({ ok: true, settings: { enabled: true } });
    expect(usage.remote).toEqual(remoteDisabled);
    const prompts = parseSettings({ modelPromptsEnabled: value });
    expect(prompts.modelPrompts).toEqual({ ok: false, reason: "modelPromptsEnabled=type" });
    expect(prompts.compactionUsage).toEqual({ ok: true, settings: { enabled: true } });
    expect(prompts.handoff).toEqual(handoffDisabled);
    const hints = parseSettings({ skillHintsEnabled: value, pinEnabled: true });
    expect(hints.skillHints).toEqual({ ok: false, reason: "skillHintsEnabled=type" });
    expect(hints.pin.ok).toBe(true);
    const pin = parseSettings({ pinEnabled: value, modelPromptsEnabled: true });
    expect(pin.pin).toEqual({ ok: false, reason: "pinEnabled=type" });
    expect(pin.compactionUsage).toEqual({ ok: true, settings: { enabled: true } });
    expect(pin.modelPrompts).toEqual({ ok: true, settings: { enabled: true } });
  }
});

test("a Pin capacity override must be a positive integer and affects only Pin", () => {
  expect(parseSettings({ pinEnabled: true, pinMaxBytes: 4096 }).pin).toEqual({
    ok: true,
    settings: { enabled: true, maxBytes: 4096 },
  });
  for (const pinMaxBytes of [null, "4096", 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const settings = parseSettings({ pinEnabled: true, pinMaxBytes });
    expect(settings.pin).toEqual({ ok: false, reason: "pinMaxBytes=positive-integer" });
    expect(settings.remote).toEqual(remoteDisabled);
  }
});
