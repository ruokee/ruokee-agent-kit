import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { object } from "./reuse.ts";

function usageWindowStart(branch: readonly SessionEntry[]): number {
  for (let i = branch.length - 1; i >= 0; i--) {
    const entry = branch[i]!;
    if (entry.type === "reset_boundary") return i + 1;
    if (entry.type !== "compaction") continue;

    let start = branch.findIndex((candidate) => candidate.id === entry.firstKeptEntryId);
    if (start === -1) start = i + 1;
    while (start > 0) {
      const type = branch[start - 1]!.type;
      if (
        type === "message" ||
        type === "custom_message" ||
        type === "branch_summary" ||
        type === "compaction" ||
        type === "reset_boundary"
      )
        break;
      start--;
    }
    return start;
  }
  return 0;
}

export function activeUsage(
  messages: readonly AgentMessage[],
  branch: readonly SessionEntry[],
  getEntries: () => readonly SessionEntry[],
): { tokens: number; cost: number } {
  let tokens = 0;
  let cost = 0;
  for (const message of messages) {
    if (message.role === "assistant" && message.usage) {
      tokens += message.usage.totalTokens;
      cost += message.usage.cost.total;
    } else if (message.role === "toolResult" && message.toolName === "task" && object(message.details)) {
      const usage = message.details.usage;
      if (
        object(usage) &&
        typeof usage.totalTokens === "number" &&
        object(usage.cost) &&
        typeof usage.cost.total === "number"
      ) {
        tokens += usage.totalTokens;
        cost += usage.cost.total;
      }
    }
  }

  const leaf = branch.at(-1);
  if (leaf === undefined) return { tokens, cost };

  // A leaf can own late usage even if a compaction or reset left no later entry.
  const activeChild = new Map<string | null, string | null>();
  activeChild.set(leaf.id, null);
  for (let i = usageWindowStart(branch); i < branch.length; i++) {
    const entry = branch[i]!;
    activeChild.set(entry.parentId, entry.id);
    if (entry.type === "model_usage") {
      tokens += entry.usage.totalTokens;
      cost += entry.usage.cost.total;
    }
  }
  for (const entry of getEntries()) {
    if (entry.type !== "model_usage" || entry.activeLeafId === undefined) continue;
    const child = activeChild.get(entry.parentId);
    if (child === undefined || child === entry.id) continue;
    tokens += entry.usage.totalTokens;
    cost += entry.usage.cost.total;
  }
  return { tokens, cost };
}
