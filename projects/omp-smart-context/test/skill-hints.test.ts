import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import { convertToLlm } from "@oh-my-pi/pi-coding-agent/session/messages";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { keywordMatcher } from "../src/skill-keywords.ts";
import { SkillHints, installHintDisplay } from "../src/skill-hints.ts";
import { createHarness } from "./host.ts";

const match = keywordMatcher([
  { name: "quality", keywords: ["Shotgun Surgery", "霰弹式修改", "变异测试"] },
  { name: "testing", keywords: ["变异测试", "Test Oracle", "Test Oracle Problem"] },
  { name: "design", keywords: ["Typestate", "A+B"] },
  { name: "domain", keywords: ["聚合", "聚合根", "聚合根标识"] },
]);

test("literal terms keep first mention order, surface spelling and all owners", () => {
  expect([...match("看TYPEstate模式，shotgun  surgery 和 Shotgun Surgery、变异测试、A+B、霰弹式修改")]).toEqual([
    ["design", ["TYPEstate", "A+B"]],
    ["quality", ["shotgun  surgery", "变异测试", "霰弹式修改"]],
    ["testing", ["变异测试"]],
  ]);
  expect(
    match("MyTypestate TypestateBuilder typestate_impl shotgun-surgery shotgun_surgery Shotgun Surgeries AAB").size,
  ).toBe(0);
  expect(match("聚合根标识和聚合、聚合根").get("domain")).toEqual(["聚合根标识", "聚合", "聚合根"]);
  expect(match("Test Oracle Problem").get("testing")).toEqual(["Test Oracle Problem"]);
});

test("Markdown keeps authored labels and inline terminology apart from material and paths", () => {
  expect([...match("# **霰弹式修改**\n\n- 考虑使用`Typestate`模式\n- [变异测试](./聚合根.md)")]).toEqual([
    ["quality", ["霰弹式修改", "变异测试"]],
    ["design", ["Typestate"]],
    ["testing", ["变异测试"]],
  ]);
  expect(
    match(
      "[指南](./霰弹式修改.md) `src/Typestate.ts` /docs/聚合根 https://example.org/Typestate\n\n> 变异测试\n\n```ts\nTypestate\n```\n\n~~~\n聚合根\n~~~",
    ).size,
  ).toBe(0);
  expect(match("# Shotgun\n\nSurgery").size).toBe(0);
});

test("the baseline TUI shows new hints without posting a second model message", () => {
  const host = createHarness();
  const sent: unknown[] = [];
  host.pi.sendMessage = (message) => {
    sent.push(message);
  };
  const display = installHintDisplay(host.pi);
  const ctx = host.context({ mode: "tui", hasUI: true });
  const content = "Skill hints:\n- quality: 霰弹式修改\n- design: Typestate";
  const added = [{ key: "1:0", content }];
  display(host.context({ mode: "rpc", hasUI: true }), added);
  display(ctx, []);
  expect(host.notifications).toEqual([]);
  display(ctx, added);
  expect(host.notifications).toEqual([{ message: content, level: "info" }]);
  expect(sent).toEqual([]);
});

test("queued suggestions stay with each question while the agent finishes other work", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "skill-hints-"));
  try {
    const manager = SessionManager.inMemory(baseDir);
    const skill = { name: "domain", baseDir, filePath: join(baseDir, "SKILL.md") };
    await writeFile(join(baseDir, "keywords.yaml"), "keywords: [问题域, 限界上下文]");
    await writeFile(skill.filePath, "# Domain");
    const original: AgentMessage = { role: "user", content: "先检查格式", timestamp: 1 };
    const task = manager.appendMessage(original);
    const tool: AgentMessage = {
      role: "toolResult",
      toolName: "bash",
      toolCallId: "format",
      timestamp: 2,
      isError: false,
      content: [{ type: "text", text: "ok" }],
    };
    const first: AgentMessage = { role: "user", content: "然后解释问题域", timestamp: 3, steering: true };
    const second: AgentMessage = { ...first, content: "还有限界上下文" };
    manager.appendMessage(tool);
    manager.appendMessage(first);
    const secondId = manager.appendMessage(second);
    const hints = new SkillHints();
    const input = manager.buildSessionContext().messages;
    const result = (await hints.project(input, [skill], manager.getBranchView()))!;
    const expected = [
      original,
      tool,
      first,
      expect.objectContaining({ content: "Skill hints:\n- domain: 问题域" }),
      second,
      expect.objectContaining({ content: "Skill hints:\n- domain: 限界上下文" }),
    ];
    expect(result.messages).toEqual(expected);
    expect(result.added.map((hint) => hint.content)).toEqual([
      "Skill hints:\n- domain: 问题域",
      "Skill hints:\n- domain: 限界上下文",
    ]);
    for (const hint of result.added) manager.appendCustomEntry("omp-smart-context:skill-hints", hint);
    const retry = (await hints.project(structuredClone(input), [skill], manager.getBranchView()))!;
    expect(retry.messages).toEqual(expected);
    expect(retry.added).toEqual([]);

    const more = { ...tool, timestamp: 4, toolCallId: "check" };
    manager.appendMessage(more);
    const continued = (await hints.project(manager.buildSessionContext().messages, [skill], manager.getBranchView()))!;
    expect(continued.messages).toEqual([...expected, more]);
    expect(continued.added).toEqual([]);
    const read = {
      ...tool,
      toolName: "read",
      toolCallId: "domain",
      timestamp: 5,
      details: { readTarget: { path: skill.filePath } },
      content: [{ type: "text" as const, text: "# Domain" }],
    };
    const later = { ...first, timestamp: 6 };
    manager.appendMessage(read);
    manager.appendMessage(later);
    const history = manager.buildSessionContext().messages;
    const afterRead = (await hints.project(history, [skill], manager.getBranchView()))!;
    expect(afterRead.messages).toEqual([...expected, more, read, later]);
    expect(afterRead.added).toEqual([]);
    await writeFile(join(baseDir, "keywords.yaml"), "keywords: [其他词]");
    const resumed = new SkillHints();
    const replay = (await resumed.project(structuredClone(history), [skill], manager.getBranchView()))!;
    expect(replay.messages).toEqual(afterRead.messages);
    expect(replay.added).toEqual([]);
    expect(await resumed.project([more, read], [skill], manager.getBranchView())).toBeUndefined();

    manager.appendCompaction("First question summarized", undefined, secondId, 100);
    const compacted = manager.buildSessionContext().messages;
    const retained = (await resumed.project(compacted, [skill], manager.getBranchView()))!;
    expect(retained.messages).toEqual([
      compacted[0],
      second,
      expect.objectContaining({ content: "Skill hints:\n- domain: 限界上下文" }),
      more,
      read,
      later,
    ]);
    expect(retained.added).toEqual([]);
    manager.branch(task);
    expect(
      await resumed.project(manager.buildSessionContext().messages, [skill], manager.getBranchView()),
    ).toBeUndefined();
  } finally {
    await rm(baseDir, { recursive: true });
  }
});

test("only new submissions trigger matching, not tools, system input or peers", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "skill-hints-"));
  try {
    const filePath = join(baseDir, "SKILL.md");
    const skill = { name: "team/design", filePath, baseDir };
    const skills = [skill, { ...skill, name: "manual", hide: true }];
    const hints = new SkillHints();
    const user: AgentMessage = { role: "user", content: "考虑使用Typestate模式", timestamp: 1, attribution: "user" };
    const entry = "---\nname: design\n---\n# Design\nKeep phases distinct.";
    await writeFile(filePath, entry + "\n");
    await writeFile(join(baseDir, "keywords.yaml"), "keywords: [Typestate]");
    const read: AgentMessage = {
      role: "toolResult",
      toolName: "read",
      toolCallId: "r1",
      timestamp: 2,
      isError: false,
      content: [{ type: "text", text: `[Skill file: ${filePath}]\n${entry}` }],
    };
    const input = [user];
    const first = (await hints.project(input, skills, []))!.messages;
    const notice = "Skill hints:\n- team/design: Typestate";
    expect(convertToLlm(first).at(-1)?.content).toEqual([{ type: "text", text: notice }]);
    expect(input).toEqual([user]);
    expect(await hints.project(first, skills, [])).toBeUndefined();
    expect(await hints.project([user, read], skills, [])).toBeUndefined();
    expect(await hints.project([user, read, user], skills, [])).toBeUndefined();
    expect(await hints.project([{ ...user, attribution: "agent" }], skills, [])).toBeUndefined();
    expect(await hints.project([{ ...user, synthetic: true }], skills, [])).toBeUndefined();
    expect(
      await hints.project(
        [{ role: "custom", customType: "irc:incoming", content: "Typestate", timestamp: 3, display: true }],
        skills,
        [],
      ),
    ).toBeUndefined();
    expect(await hints.project([user], skills, [], new Set([skill.name]))).toBeUndefined();
    const fileRead = {
      ...read,
      details: { readTarget: { path: filePath } },
      content: [{ type: "text" as const, text: entry }],
    };
    expect(await hints.project([fileRead, user], skills, [])).toBeUndefined();
    const baselineRead = { ...fileRead, details: { resolvedPath: filePath } };
    expect(await hints.project([baselineRead, user], skills, [])).toBeUndefined();
    // Only a complete surviving body suppresses the next submission.
    for (const history of [
      { ...fileRead, details: { readTarget: { path: join(baseDir, "glossary.md") } } },
      { ...fileRead, content: [{ type: "text" as const, text: "# Design" }] },
      { ...read, isError: true },
      { ...read, content: [{ type: "text" as const, text: `[Skill file: ${filePath}]\n# Design` }] },
      { role: "user" as const, timestamp: 2, content: `I already read ${filePath}\n${entry}` },
      { role: "custom" as const, customType: "summary", content: "Read team/design", display: false, timestamp: 2 },
    ]) {
      expect((await hints.project([history, user], skills, []))?.messages.at(-1)).toMatchObject({ content: notice });
    }
    const invoked: AgentMessage = {
      role: "custom",
      customType: "skill-prompt",
      attribution: "user",
      display: true,
      content: "Skill:\n# Design\nKeep phases distinct.\nUser: Typestate",
      details: { path: filePath, args: "Typestate" },
      timestamp: 3,
    };
    expect(await hints.project([invoked, user], skills, [])).toBeUndefined();
    const other = { ...invoked, details: { path: "other", args: "Typestate" } };
    expect((await hints.project([other], skills, []))?.messages.at(-1)).toMatchObject({ content: notice });
    expect(await hints.project([{ ...other, details: { path: "other" } }], skills, [])).toBeUndefined();
    await writeFile(join(baseDir, "keywords.yaml"), "keywords: [17]");
    expect(await hints.project([user], [...skills], [])).toBeUndefined();
    expect(hints.state.detail).toContain("invalid=1");
  } finally {
    await rm(baseDir, { recursive: true });
  }
});
