import { join } from "node:path";
import { YAML } from "bun";
import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import type { AgentSession, ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import { normalizeCustomMessagePayload } from "@oh-my-pi/pi-coding-agent/session/messages";
import { keywordMatcher, type KeywordList } from "./skill-keywords.ts";
import { messageText } from "./pin/envelope.ts";
import { object } from "./reuse.ts";
import type { ModuleState, SkillHintsResult } from "./settings.ts";

type Skill = Pick<AgentSession["skills"][number], "name" | "filePath" | "baseDir" | "hide">;

async function readKeywords(skill: Skill): Promise<KeywordList | undefined> {
  const file = Bun.file(join(skill.baseDir, "keywords.yaml"));
  if (!(await file.exists())) return;
  const source: unknown = YAML.parse(await file.text());
  const words = object(source) && source.keywords;
  if (!Array.isArray(words) || !words.every((word) => typeof word === "string" && word.trim())) {
    throw new Error("invalid-keywords");
  }
  return { name: skill.name, keywords: words };
}

/** Match the delivered user text, never the body of a slash invocation or an agent companion. */
function submission(message: AgentMessage): string | undefined {
  if (message.role === "user" && !message.synthetic && message.attribution !== "agent") {
    return messageText(message.content);
  }
  if (
    message.role === "custom" &&
    message.customType === "skill-prompt" &&
    message.attribution === "user" &&
    object(message.details) &&
    typeof message.details.args === "string"
  )
    return message.details.args;
}

function entryText(message: AgentMessage, skill: Skill): string | undefined {
  if (
    message.role === "custom" &&
    message.customType === "skill-prompt" &&
    object(message.details) &&
    message.details.path === skill.filePath
  )
    return messageText(message.content);
  if (message.role !== "toolResult" || message.toolName !== "read" || message.isError) return;
  const header = `[Skill file: ${skill.filePath}]\n`;
  const first = message.content[0];
  if (first?.type !== "text") return;
  if (first.text.startsWith(header)) return first.text.slice(header.length);
  if (!object(message.details)) return;
  const { readTarget, resolvedPath } = message.details;
  const path = object(readTarget) ? readTarget.path : resolvedPath;
  if (path === skill.filePath) return first.text;
}

/** A surviving tool call, path or line count alone cannot distinguish a full read from an excerpt. */
async function loaded(skill: Skill, messages: readonly AgentMessage[]): Promise<boolean> {
  let entry: string | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    const text = entryText(message, skill);
    if (!text) continue;
    if (entry === undefined) {
      const file = Bun.file(skill.filePath);
      if (!(await file.exists())) return false;
      entry = (await file.text()).trim().replaceAll("\r\n", "\n");
    }
    const body = message.role === "custom" ? entry.replace(/^---\n[\s\S]*?\n---(?:\n|$)/, "").trim() : entry;
    const visible = text.replaceAll("\r\n", "\n");
    if (
      body &&
      (visible.includes(body) || (/^\s*1\|/.test(visible) && visible.replace(/^ *\d+\|/gm, "").includes(body)))
    )
      return true;
  }
  return false;
}

export class SkillHints {
  readonly state = { status: "enabled" as const, detail: "lists=0 invalid=0" };
  private skills: readonly Skill[] = [];
  private hidden?: ReadonlySet<string>;
  private match = keywordMatcher([]);
  private readonly byName = new Map<string, Skill>();

  private async index(skills: readonly Skill[], hidden?: ReadonlySet<string>) {
    if (skills === this.skills && hidden === this.hidden) return;
    const visible = skills.filter((skill) => !skill.hide && !hidden?.has(skill.name));
    const files = await Promise.allSettled(visible.map(readKeywords));
    const lists: KeywordList[] = [];
    let invalid = 0;
    for (const result of files) {
      if (result.status === "rejected") invalid++;
      else if (result.value) lists.push(result.value);
    }
    this.match = keywordMatcher(lists);
    this.byName.clear();
    for (const skill of visible) this.byName.set(skill.name, skill);
    this.skills = skills;
    this.hidden = hidden;
    this.state.detail = `lists=${lists.length} invalid=${invalid}`;
  }

  async project(messages: AgentMessage[], skills: readonly Skill[], hidden?: ReadonlySet<string>) {
    // Only the unanswered tail is a submission. Tool continuations and restored history stay untouched.
    let start = messages.length;
    while (start > 0) {
      const previous = messages[start - 1]!;
      if (previous.role === "assistant" || previous.role === "toolResult") break;
      if (previous.role === "custom" && previous.customType === "skill-hints") break;
      start--;
    }
    let output: AgentMessage[] | undefined;
    for (let i = start; i < messages.length; i++) {
      const message = messages[i]!;
      if (message.role !== "user" && message.role !== "custom") continue;
      const text = submission(message);
      if (!text) continue;
      await this.index(skills, hidden);
      const rows: string[] = [];
      for (const [name, words] of this.match(text)) {
        const skill = this.byName.get(name)!;
        if (await loaded(skill, messages)) continue;
        rows.push(`- ${name}: ${words.join(", ")}`);
      }
      if (!rows.length) continue;
      output ??= messages.slice();
      output.push({
        role: "custom",
        customType: "skill-hints",
        display: false,
        attribution: "user",
        content: `Skill hints:\n${rows.join("\n")}`,
        timestamp: message.timestamp,
      });
    }
    if (output) return { messages: output };
  }
}

const WIDGET = "omp-smart-context:skill-hints";

/** Older hosts drop excludeFromContext. Never send a display row through those hosts. */
export function installHintDisplay(pi: ExtensionAPI) {
  let widget: ExtensionContext["ui"] | undefined;
  const shown = new Set<string>();
  function clear() {
    widget?.setWidget(WIDGET, undefined);
    widget = undefined;
    shown.clear();
  }
  pi.on("agent_end", clear);
  pi.on("session_switch", clear);
  pi.on("session_shutdown", clear);

  return (ctx: ExtensionContext, messages: AgentMessage[], start: number) => {
    if (ctx.mode !== "tui" || !ctx.hasUI) return;
    const lines: string[] = [];
    for (let i = start; i < messages.length; i++) {
      const hint = messages[i]!;
      if (hint.role !== "custom" || hint.customType !== "skill-hints" || typeof hint.content !== "string") continue;
      // A retry can prepare the same input again before a reply exists.
      const id = `${hint.timestamp}:${i - start}:${hint.content}`;
      if (shown.has(id)) continue;
      shown.add(id);
      const payload = normalizeCustomMessagePayload({
        customType: "Skill hints",
        content: hint.content.slice("Skill hints:\n".length),
        display: true,
        excludeFromContext: true,
      });
      if ("excludeFromContext" in payload && payload.excludeFromContext === true) {
        // OMP queues transcript-only rows until the run settles. Show a live preview meanwhile.
        lines.push(...hint.content.split("\n"));
        pi.sendMessage(payload);
      } else {
        ctx.ui.notify(hint.content, "info");
      }
    }
    if (lines.length) {
      widget = ctx.ui;
      widget.setWidget(WIDGET, lines);
    }
  };
}

export function installSkillHintsModule(pi: ExtensionAPI, toggle: SkillHintsResult): ModuleState {
  if (!toggle.ok) return { status: "invalid", reason: toggle.reason };
  if (!toggle.settings.enabled) return { status: "disabled" };
  const hints = new SkillHints();
  const display = toggle.settings.display ? installHintDisplay(pi) : undefined;
  pi.on("context", async (event, ctx) => {
    const ref = AgentRegistry.global().get(ctx.agent.id);
    const session = ref?.session;
    if (ref?.kind !== "main" || !session || session.sessionManager !== ctx.sessionManager) return;
    if (
      lookup("skillful")?.get(session.settings) !== true ||
      !session.getEnabledToolNames().some((name) => session.getToolByName(name)?.readsSkillUris)
    )
      return;
    // Per-session visibility was added after the maintained baseline.
    const current: AgentSession & { hiddenSkillNames?: ReadonlySet<string> } = session;
    const result = await hints.project(event.messages, current.skills, current.hiddenSkillNames);
    if (result) display?.(ctx, result.messages, event.messages.length);
    return result;
  });
  return {
    status: "enabled",
    get detail() {
      return `${hints.state.detail} display=${display ? "on" : "off"}`;
    },
  };
}
