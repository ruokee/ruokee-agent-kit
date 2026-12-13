import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual as equal } from "node:util";
import { normalizeTools, type AgentMessage, type StreamFn } from "@oh-my-pi/pi-agent-core";
import {
  toolWireSchema,
  type ApiKeyResolver,
  type Context,
  type Model,
  type SimpleStreamOptions,
} from "@oh-my-pi/pi-ai";
import { convertTools } from "@oh-my-pi/pi-ai/providers/openai-responses";
import { buildResponsesInput } from "@oh-my-pi/pi-ai/providers/openai-shared";
import * as nativeAnthropic from "@oh-my-pi/pi-ai/providers/anthropic";
import * as nativeAnthropicClient from "@oh-my-pi/pi-ai/providers/anthropic-client";
import { normalizeAnthropicBaseUrl, resolveDirectAnthropicBaseUrl } from "@oh-my-pi/pi-ai/providers/anthropic-state";
import { coworkFetch } from "@oh-my-pi/pi-ai/providers/cowork-fetch";
import { transportFetch } from "@oh-my-pi/pi-ai/utils/transport-fetch";
import type { FetchImpl } from "@oh-my-pi/pi-ai";
import type { Alignment, AnthropicSource } from "./handoff.ts";
import type { AgentSession, ExtensionContext, ModelRegistry } from "@oh-my-pi/pi-coding-agent";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import type { SessionHandoff } from "@oh-my-pi/pi-coding-agent/session/session-handoff";
import { logger } from "@oh-my-pi/pi-utils";
import {
  align,
  alignResponses,
  alignAnthropic,
  initialHandoff,
  type ChatRequest,
  type HandoffStatus,
  type Ownership,
  type ResponsesSource,
} from "./handoff.ts";
import { body, nativeV2, object, reuse, type Body, type Reference } from "./reuse.ts";
import { copy, encode, nativeIndependent, payload, standardResult, units } from "./proof.ts";
import type { ToggleResult, RemoteResult, RemoteSettings, AlignmentSettings } from "./settings.ts";
import { PACKAGE_VERSION as VERSION } from "./version.ts";

type HandoffModule = { SessionHandoff?: typeof SessionHandoff };

function missingHandoffModule(error: unknown, subpath: string): boolean {
  if (!object(error) || error.code !== "ERR_MODULE_NOT_FOUND") return false;
  const host = "@oh-my-pi/pi-coding-agent";
  const url = new URL(import.meta.url);
  const importer = fileURLToPath(url) + url.search;
  // Standalone OMP reports the package, while source installs report the full specifier.
  return (
    error.message === `Cannot find package '${host}' imported from ${importer}` ||
    error.message === `Cannot find module '${host}/${subpath}' from '${importer}'`
  );
}

// Neither path exists on every host. Literal imports let standalone OMP bind the selected host module.
async function importHandoff(): Promise<HandoffModule | undefined> {
  try {
    // @ts-expect-error The 18.13.3 development dependency only has the old path.
    return await import("@oh-my-pi/pi-coding-agent/session/compaction/handoff");
  } catch (error) {
    if (!missingHandoffModule(error, "session/compaction/handoff")) throw error;
  }
  try {
    return await import("@oh-my-pi/pi-coding-agent/session/session-handoff");
  } catch (error) {
    if (!missingHandoffModule(error, "session/session-handoff")) throw error;
    return undefined;
  }
}

const handoffHost = await importHandoff().then(
  (module) => ({
    prototype: module?.SessionHandoff?.prototype,
    reason: module ? "session-interface" : "handoff-module-missing",
  }),
  (error: unknown) => {
    logger.warn("omp-smart-context: failed to load the host Handoff module", { error });
    return { prototype: undefined, reason: "handoff-module-load-failed" };
  },
);

const SLOT = Symbol.for("ruokee.omp-smart-context.alignment.coordinator");
const OLD_QOL = Symbol.for("ruokee.omp-qol.compaction-cache.registry");
const OLD_CACHE = Symbol.for("ruokee.omp-smart-cache.remote.coordinator");
const slots = globalThis as typeof globalThis & { [key: symbol]: unknown };
const nativeAnthropicRequest = nativeAnthropicClient.AnthropicHttpClient?.prototype.request;
const nativeHandoffGeneration = handoffHost.prototype?.generateDocument;
const increment = (value: number): number => Math.min(Number.MAX_SAFE_INTEGER, value + 1);
function displayEvalProjection(state: State, messages: AgentMessage[]): Set<number> | undefined {
  let history: AgentMessage[] | undefined;
  let projected: Set<number> | undefined;
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index]!;
    if (
      message.role !== "custom" ||
      message.customType !== "eval-state-context" ||
      message.attribution !== "agent" ||
      message.display !== false
    )
      continue;
    history ??= state.manager.buildSessionContext().messages;
    // Persisted snapshots remain canonical history, including snapshots rebuilt on resume.
    if (
      history.some(
        (item) =>
          item.role === "custom" &&
          item.customType === message.customType &&
          item.content === message.content &&
          item.timestamp === message.timestamp &&
          item.attribution === message.attribution &&
          item.display === message.display,
      )
    )
      continue;
    (projected ??= new Set()).add(index);
  }
  return projected;
}

export interface Status {
  state: "disabled" | "unavailable" | "awaiting-reference" | "already-aligned" | "rewritten" | "rejected";
  online: string;
  binding: string;
  candidate: string;
  sending: string;
  dispatch: number;
  operation: number;
  reference: number;
  operations: number;
  sends: number;
  retries: number;
  aligned: number;
  rewritten: number;
  rejected: number;
  reused: number;
  retained: number;
}
/** One command reports each capability in its own section. */
export interface Snapshot {
  readonly remote: Readonly<Status>;
  readonly handoff: Readonly<HandoffStatus>;
}
export interface Registration {
  status(): Snapshot;
  invalidate(reason: string): void;
  close(): void;
}
interface RemoteSelection {
  readonly active: boolean;
  readonly reason: string;
  readonly state: Status["state"];
  readonly settings?: RemoteSettings;
}
interface HandoffSelection {
  readonly enabled: boolean;
  readonly reason: string;
  readonly state: HandoffStatus["state"];
}
interface Selection {
  readonly remote: RemoteSelection;
  readonly handoff: HandoffSelection;
}
interface State {
  readonly id: number;
  readonly agentId: string;
  readonly session: AgentSession;
  readonly agent: AgentSession["agent"];
  readonly manager: AgentSession["sessionManager"];
  readonly runner: NonNullable<AgentSession["extensionRunner"]>;
  readonly registry: ModelRegistry;
  readonly selection: Selection;
  readonly status: Status;
  readonly handoff: HandoffSession;
  readonly raw: WeakMap<AbortSignal, Observation>;
  readonly restores: (() => void)[];
  readonly owned: (() => boolean)[];
  readonly remoteOwned: (() => boolean)[];
  readonly sideOwned: (() => boolean)[];
  active: boolean;
  epoch: number;
  reference?: Reference;
  persistent: string;
  provider: string;
  unavailable?: string;
  sourceFailure?: string;
}
interface HandoffSession {
  readonly enabled: boolean;
  readonly status: HandoffStatus;
  readonly operations: WeakMap<AbortSignal, SideOperation>;
  generation: number;
  reference?: SideReference;
  unavailable?: string;
}
interface SideReference {
  readonly id: number;
  readonly body: ChatRequest;
  readonly owner: Ownership;
  readonly responses?: ResponsesSource;
  readonly anthropic?: AnthropicSource;
}
interface SideOperation {
  readonly id: number;
  readonly state: State;
  readonly epoch: number;
  readonly root: AbortSignal;
  readonly model: Model;
  readonly persistent: string;
  readonly provider: string;
  readonly reference: SideReference;
  readonly snapshot?: readonly AgentMessage[];
  sends: number;
  revoked?: boolean;
  prepared?: boolean;
  memo?: { native: string; sent: ChatRequest; reason: string };
}
interface SidePending {
  readonly state: State;
  readonly owner: Ownership;
  readonly epoch: number;
  readonly persistent: string;
  readonly provider: string;
  readonly signal: AbortSignal;
  readonly generation: number;
  anthropic?: ResponsesSource;
  oauth?: boolean;
  prepared?: boolean;
  responses?: ResponsesSource;
  sent?: boolean;
  body?: ChatRequest;
  failed?: string;
}
interface Observation {
  readonly id: number;
  readonly state: State;
  readonly epoch: number;
  readonly model: Model;
  readonly sideGeneration: number;
  readonly raw: AgentMessage[];
  readonly sourceTools: unknown;
  readonly expectedTools: unknown;
  readonly independent: boolean;
  readonly evalProjection?: ReadonlySet<number>;
  side?: SidePending;
  hooks?: AgentMessage[];
  prepared?: Pick<Context, "messages">;
  preparedTools?: unknown;
  source?: Reference["source"];
  standardSource?: Reference["source"];
  payload?: Body;
  reference?: Reference;
  credential?: Operation;
  failed?: string;
}
interface Operation {
  readonly id: number;
  readonly state: State;
  readonly epoch: number;
  readonly root: AbortSignal;
  readonly model: Model;
  readonly persistent: string;
  readonly provider: string;
  readonly reference: Reference | undefined;
  sends: number;
  revoked?: boolean;
  memo?: { native: string; sent: string; reason: string; reused: number; retained: number };
}
interface RegistryPatch {
  readonly states: Set<State>;
  readonly owned: () => boolean;
  readonly restore: () => void;
}
interface Patch {
  readonly owned: () => boolean;
  readonly restore: () => void;
}
interface AnthropicRequest {
  readonly state: State;
  readonly model: Model;
  readonly signal: AbortSignal;
  readonly path: string;
  readonly oauth: boolean;
  readonly native: string;
  readonly body: ChatRequest;
  readonly pending?: SidePending;
  readonly operation?: SideOperation;
}
/** Host payload and response hooks, named here so this module never publishes a `ReturnType` contract. */
type PayloadHook = NonNullable<SimpleStreamOptions["onPayload"]>;
type ResponseHook = NonNullable<SimpleStreamOptions["onResponse"]>;
type PayloadArgs = Parameters<PayloadHook>;

/** Preserve inherited properties and restore only wrappers still owned by this registration. */
function patch<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): Patch {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor ? !("value" in descriptor) || !descriptor.writable : !Object.isExtensible(target))
    throw new Error("host-interface");
  Object.defineProperty(
    target,
    key,
    descriptor ? { ...descriptor, value } : { value, writable: true, configurable: true, enumerable: true },
  );
  const owned = () => target[key] === value;
  return {
    owned,
    restore: () => {
      if (!owned()) return;
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else Reflect.deleteProperty(target, key);
    },
  };
}
function initial(reason: string, state: Status["state"] = "awaiting-reference"): Status {
  return {
    state,
    online: reason,
    binding: "not-bound",
    candidate: "not-checked",
    sending: "not-sent",
    dispatch: 0,
    operation: 0,
    reference: 0,
    operations: 0,
    sends: 0,
    retries: 0,
    aligned: 0,
    rewritten: 0,
    rejected: 0,
    reused: 0,
    retained: 0,
  };
}
/** Filter repair eligibility without changing the session model or native routing. */
function remoteTarget(state: State, model: Model | undefined): boolean {
  const settings = state.selection.remote.settings;
  return (
    !!settings &&
    settings.enabled &&
    model !== undefined &&
    model.provider === settings.providerFilter &&
    model.api === "openai-responses"
  );
}
/** The ownership a reference was captured with; one changed field refuses the operation. */
function ownerSnapshot(state: State): Ownership {
  const agent = state.agent,
    model: Model | undefined = agent.state.model;
  return {
    provider: model?.provider,
    model: model?.id,
    api: model?.api,
    baseUrl: model?.baseUrl,
    prompt: copy(agent.state.systemPrompt),
    thinkingLevel: agent.state.thinkingLevel,
    disableReasoning: agent.state.disableReasoning,
    tools: agent.state.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: copy(toolWireSchema(tool)),
    })),
  };
}
function modelMatches(left: unknown, right: Model | undefined): boolean {
  return (
    object(left) &&
    !!right &&
    left.id === right.id &&
    left.provider === right.provider &&
    left.api === right.api &&
    left.baseUrl === right.baseUrl
  );
}
function endpoints(model: Model): [string, string] {
  const base = model.baseUrl.replace(/\/+$/, "");
  const online = base.endsWith("/responses")
    ? base
    : base.endsWith("/v1")
      ? `${base}/responses`
      : `${base}/v1/responses`;
  return [online, model.remoteCompaction?.v2Endpoint ?? model.remoteCompaction?.streamingEndpoint ?? online];
}
function remoteSelection(result: RemoteResult): RemoteSelection {
  if (!result.ok) return { active: false, reason: result.reason, state: "unavailable" };
  if (!result.settings.enabled) return { active: false, reason: "disabled", state: "disabled" };
  if (!result.settings.providerFilter) return { active: false, reason: "provider-filter-empty", state: "unavailable" };
  return { active: true, reason: "reference-not-sent", state: "awaiting-reference", settings: result.settings };
}
function handoffSelection(result: ToggleResult): HandoffSelection {
  if (!result.ok) return { enabled: false, reason: result.reason, state: "unavailable" };
  if (!result.settings.enabled) return { enabled: false, reason: "handoff-disabled", state: "disabled" };
  return { enabled: true, reason: "reference-not-sent", state: "awaiting-reference" };
}

class Coordinator {
  readonly protocol = 1;
  readonly version = VERSION;
  readonly states = new Map<AgentSession, State>();
  readonly registries = new Map<ModelRegistry, RegistryPatch>();
  readonly parents = new WeakMap<AbortSignal, readonly AbortSignal[]>();
  readonly roots = new WeakMap<AbortSignal, Operation | null>();
  readonly sideRoots = new WeakMap<AbortSignal, SideOperation | null>();
  readonly dispatch = new AsyncLocalStorage<Observation>();
  readonly handoffScope = new AsyncLocalStorage<{ signal: AbortSignal; referenceCutoff: number }>();
  readonly transport: Patch[] = [];
  readonly anthropicRequest = new AsyncLocalStorage<AnthropicRequest | undefined>();
  readonly anthropicDelegate = new AsyncLocalStorage<boolean>();
  readonly anthropicFetches = new WeakSet<FetchImpl>();
  handoffGenerationPatch?: Patch;
  anthropicPatch?: Patch;
  anthropicFailure?: string;
  fetchInstalled = false;
  fetchFailure?: string;
  sequence = 0;
  closed = false;
  retiredConflict = false;

  constructor() {
    const originalAny = AbortSignal.any;
    const coordinator = this;
    const wrappedAny: typeof AbortSignal.any = function (this: typeof AbortSignal, signals) {
      const result = Reflect.apply(originalAny, this, [signals]);
      try {
        coordinator.parents.set(result, [...signals]);
      } catch {
        /* Observation cannot change cancellation. */
      }
      return result;
    };
    this.transport.push(patch(AbortSignal, "any", wrappedAny));
  }

  /** Startup extensions may still wrap fetch before the first model request. */
  installFetch(): void {
    if (this.fetchInstalled || this.fetchFailure || this.closed) return;
    try {
      const coordinator = this;
      const originalFetch = globalThis.fetch;
      const wrappedFetch = function (this: unknown, input: string | URL | Request, init?: RequestInit) {
        let outgoing = init;
        try {
          if (!coordinator.anthropicDelegate.getStore()) outgoing = coordinator.inspect(input, init);
        } catch {
          const inherited = coordinator.dispatch.getStore();
          if (inherited) inherited.state.status.sending = "send-inspection-failed";
        }
        // Native exceptions and Promise identity remain outside observer containment.
        return Reflect.apply(originalFetch, this, [input, outgoing]);
      } as typeof fetch;
      // Preserve Bun's preconnect property and the captured transport's descriptors.
      Object.defineProperties(wrappedFetch, Object.getOwnPropertyDescriptors(originalFetch));
      this.transport.push(patch(globalThis, "fetch", wrappedFetch));
      this.fetchInstalled = true;
    } catch {
      this.fetchFailure = "host-interface";
    }
  }

  next(): number {
    return (this.sequence = increment(this.sequence));
  }
  ancestors(signal?: AbortSignal): AbortSignal[] {
    const found: AbortSignal[] = [],
      seen = new Set<AbortSignal>(),
      queue = signal ? [signal] : [];
    for (let item; (item = queue.pop());) {
      if (seen.has(item)) continue;
      seen.add(item);
      found.push(item);
      queue.push(...(this.parents.get(item) ?? []));
    }
    return found;
  }
  owner(signal?: AbortSignal): Operation | null | undefined {
    let owner: Operation | undefined;
    for (const parent of this.ancestors(signal)) {
      const op = this.roots.get(parent);
      if (op === null || (owner && op && owner !== op)) return null;
      if (op) owner = op;
    }
    return owner;
  }
  sideOwner(signal?: AbortSignal): SideOperation | null | undefined {
    let owner: SideOperation | undefined;
    for (const parent of this.ancestors(signal)) {
      const op = this.sideRoots.get(parent);
      if (op === null || (owner && op && owner !== op)) return null;
      if (op) owner = op;
    }
    return owner;
  }
  valid(state: State): boolean {
    if (!state.active || this.closed || !state.selection.remote.active) return false;
    if (this.fetchFailure) return this.unavailable(state, this.fetchFailure);
    if (slots[OLD_QOL] !== undefined) return this.unavailable(state, "mixed-qol-owner");
    if (this.transport.some((installed) => !installed.owned()))
      return this.unavailable(state, "transport-wrapper-lost");
    if (state.owned.some((owned) => !owned()) || state.remoteOwned.some((owned) => !owned()))
      return this.unavailable(state, "session-wrapper-lost");
    const registry = this.registries.get(state.registry);
    if (!registry?.owned()) return this.unavailable(state, "registry-wrapper-lost");
    if (
      AgentRegistry.global().get(state.agentId)?.session !== state.session ||
      state.session.agent !== state.agent ||
      state.session.sessionManager !== state.manager ||
      state.session.extensionRunner !== state.runner
    )
      return this.unavailable(state, "session-identity-lost");
    return !state.unavailable;
  }
  /** Handoff uses its session seams and the coordinator's single final transport boundary. */
  validSide(state: State): boolean {
    if (!state.active || this.closed || !state.handoff.enabled) return false;
    if (this.fetchFailure) return this.unavailableSide(state, this.fetchFailure);
    if (slots[OLD_QOL] !== undefined) return this.unavailableSide(state, "mixed-qol-owner");
    if (this.transport.some((installed) => !installed.owned()))
      return this.unavailableSide(state, "transport-wrapper-lost");
    if (state.handoff.unavailable) {
      state.handoff.status.state = "unavailable";
      return false;
    }
    if (state.session.model?.api === "anthropic-messages" && !this.installAnthropic()) {
      state.handoff.reference = undefined;
      state.handoff.status.reference = 0;
      state.handoff.status.online = this.anthropicFailure ?? "anthropic-wrapper-lost";
      state.handoff.status.state = "unavailable";
      return false;
    }
    if (
      state.owned.some((owned) => !owned()) ||
      state.sideOwned.some((owned) => !owned()) ||
      (["openai-responses", "anthropic-messages"].includes(state.session.model?.api ?? "") &&
        state.remoteOwned.some((owned) => !owned()))
    )
      return this.unavailableSide(state, "session-wrapper-lost");
    if (
      AgentRegistry.global().get(state.agentId)?.session !== state.session ||
      state.session.agent !== state.agent ||
      state.session.sessionManager !== state.manager ||
      state.session.extensionRunner !== state.runner
    )
      return this.unavailableSide(state, "session-identity-lost");
    return true;
  }
  unavailable(state: State, reason: string): false {
    if (!state.unavailable) {
      state.unavailable = reason;
      this.invalidate(state, reason);
    }
    state.status.state = "unavailable";
    return false;
  }
  unavailableSide(state: State, reason: string): false {
    const handoff = state.handoff;
    if (!handoff.unavailable) {
      handoff.unavailable = reason;
      handoff.reference = undefined;
      handoff.status.reference = 0;
      handoff.status.online = reason;
    }
    handoff.status.state = "unavailable";
    return false;
  }
  invalidate(state: State, reason: string): void {
    state.epoch = increment(state.epoch);
    state.reference = undefined;
    state.status.reference = 0;
    if (state.selection.remote.active) {
      state.status.online = state.unavailable ?? state.sourceFailure ?? reason;
      if (!state.unavailable) state.status.state = "awaiting-reference";
    }
    const handoff = state.handoff;
    handoff.reference = undefined;
    handoff.status.reference = 0;
    if (handoff.enabled) {
      handoff.status.online = handoff.unavailable ?? reason;
      if (!handoff.unavailable) handoff.status.state = "awaiting-reference";
    }
  }
  failure(observation: Observation, reason: string): void {
    observation.failed = reason;
    if (observation.state.status.dispatch === observation.id) {
      observation.state.sourceFailure = reason;
      observation.state.status.online = reason;
    }
  }
  operationValid(op: Operation, signal?: AbortSignal): boolean {
    const state = op.state;
    if (
      op.epoch !== state.epoch ||
      op.root.aborted ||
      state.manager.getSessionId() !== op.persistent ||
      state.session.sessionId !== op.provider ||
      !modelMatches(op.model, state.session.model)
    )
      op.revoked = true;
    return !op.revoked && this.valid(state) && !signal?.aborted && !state.session.isSessionTransitioning;
  }
  sideOperationValid(op: SideOperation): boolean {
    const state = op.state;
    if (
      op.epoch !== state.epoch ||
      op.root.aborted ||
      state.manager.getSessionId() !== op.persistent ||
      state.session.sessionId !== op.provider ||
      !modelMatches(op.model, state.session.model) ||
      op.reference !== state.handoff.reference ||
      !this.sideOwnershipConfirmed(state, op.reference) ||
      !this.validSide(state) ||
      state.session.isSessionTransitioning
    )
      op.revoked = true;
    return !op.revoked;
  }
  registry(registry: ModelRegistry): RegistryPatch {
    const known = this.registries.get(registry);
    if (known) return known;
    const original = registry.resolver;
    const coordinator = this;
    const users = new Set<State>();
    const wrapped = function (this: ModelRegistry, ...args: Parameters<ModelRegistry["resolver"]>): ApiKeyResolver {
      const resolver = Reflect.apply(original, this, args) as ApiKeyResolver;
      if (typeof resolver !== "function") return resolver;
      let snapshot: Omit<Operation, "id" | "root" | "sends"> | undefined;
      try {
        const [model, provider] = args;
        const matches = [...users].filter(
          (state) =>
            coordinator.valid(state) &&
            remoteTarget(state, state.session.model) &&
            modelMatches(model, state.session.model) &&
            state.session.sessionId === provider,
        );
        if (this === registry && matches.length === 1) {
          const state = matches[0]!;
          snapshot = {
            state,
            epoch: state.epoch,
            model: copy(state.session.model!),
            persistent: state.manager.getSessionId(),
            provider: state.session.sessionId,
            reference: state.reference,
          };
        } else for (const state of matches) state.status.binding = "identity-ambiguous";
      } catch {
        for (const state of users) state.status.binding = "binding-inspection-failed";
      }
      const dispatch = snapshot?.state.status.dispatch;
      return function (this: unknown, ...resolveArgs: Parameters<ApiKeyResolver>) {
        try {
          const root = resolveArgs[0]?.signal;
          if (root instanceof AbortSignal) {
            if (snapshot) coordinator.installFetch();
            let known = coordinator.roots.get(root);
            if (!coordinator.roots.has(root)) {
              const operation = snapshot ? { ...snapshot, id: coordinator.next(), root, sends: 0 } : null;
              coordinator.roots.set(root, (known = operation));
              if (operation) {
                operation.state.status.operation = operation.id;
                operation.state.status.binding = operation.reference ? "reference-bound" : "missing-reference-bound";
              }
            }
            if (
              known &&
              snapshot &&
              snapshot.state === known.state &&
              snapshot.persistent === known.persistent &&
              snapshot.provider === known.provider &&
              modelMatches(snapshot.model, known.model)
            ) {
              // Mid-turn compaction can advance the epoch without replacing the ordinary run signal.
              // Revoke its old operation permanently; a new dispatch proves its own credential binding.
              if (snapshot.epoch !== known.epoch) known.revoked = true;
              const matches = new Set(
                coordinator
                  .ancestors(root)
                  .map((parent) => snapshot.state.raw.get(parent))
                  .filter(
                    (value): value is Observation => !!value && value.id === dispatch && value.epoch === snapshot.epoch,
                  ),
              );
              if (matches.size === 1) {
                const observation = [...matches][0]!;
                observation.credential ??=
                  known.epoch === snapshot.epoch && !known.revoked
                    ? known
                    : { ...snapshot, id: coordinator.next(), root, sends: 0 };
              }
            } else if (known) {
              coordinator.roots.set(root, null);
              known.state.status.binding = "root-identity-conflict";
            }
          }
        } catch {
          if (snapshot) snapshot.state.status.binding = "binding-inspection-failed";
        }
        return Reflect.apply(resolver, this, resolveArgs);
      };
    } as ModelRegistry["resolver"];
    const installed = patch(registry, "resolver", wrapped);
    const entry = { ...installed, states: users };
    this.registries.set(registry, entry);
    return entry;
  }

  inspect(input: string | URL | Request, init?: RequestInit): RequestInit | undefined {
    const side = this.sideOwner(init?.signal ?? undefined);
    if (side) return this.inspectSide(side, input, init);
    const signal = init?.signal ?? undefined;
    const op = this.owner(signal);
    const inherited = this.dispatch.getStore();
    const observation =
      inherited && this.ancestors(signal).some((parent) => inherited.state.raw.get(parent) === inherited)
        ? inherited
        : undefined;
    let value: unknown,
      parsed = false;
    if (observation?.side) {
      const pending = observation.side;
      const url = input instanceof Request ? input.url : String(input);
      if (url === endpoints(observation.model)[0]) {
        if (input instanceof Request || init?.method?.toUpperCase() !== "POST" || typeof init.body !== "string") {
          this.sideFailure(pending, "unsupported-transport-shape");
        } else {
          value = JSON.parse(init.body);
          parsed = true;
          if (body(value) && !nativeV2(value)) {
            if (!pending.failed && equal(pending.body, value) && this.sidePendingValid(pending)) pending.sent = true;
            else this.sideFailure(pending, "final-payload-unconfirmed");
          }
        }
      }
    }
    const state = op?.state ?? observation?.state;
    if (!state || !remoteTarget(state, op?.model ?? observation?.model) || !state.active) return init;
    const [online, remote] = endpoints(op?.model ?? observation!.model);
    const url = input instanceof Request ? input.url : String(input);
    if (url !== online && url !== remote) return init;
    if (input instanceof Request || init?.method?.toUpperCase() !== "POST" || typeof init.body !== "string") {
      state.status.sending = "unsupported-transport-shape";
      return init;
    }
    if (op?.memo && op.memo.native === init.body && this.operationValid(op, signal)) {
      this.record(op, op.memo.reason, op.memo.reused, op.memo.retained);
      return op.memo.sent === init.body ? init : { ...init, body: op.memo.sent };
    }
    if (!parsed) value = JSON.parse(init.body);
    if (!body(value)) {
      state.status.sending = "unsupported-payload-shape";
      return init;
    }
    if (!nativeV2(value)) {
      if (!observation || url !== online) return init;
      if (state.status.dispatch !== observation.id) return init;
      const credential = observation.credential;
      if (
        op === null ||
        !credential ||
        credential.state !== observation.state ||
        !this.ancestors(signal).includes(credential.root) ||
        !this.operationValid(credential, signal) ||
        observation.epoch !== state.epoch
      ) {
        this.failure(observation, "dispatch-identity-unconfirmed");
        return init;
      }
      if (observation.failed || !observation.reference || !equal(observation.payload, value)) {
        this.failure(observation, observation.failed ?? "final-payload-unconfirmed");
        return init;
      }
      state.reference = observation.reference;
      state.status.reference = observation.reference.id;
      state.status.online = "ordinary-send-confirmed";
      state.status.state = "awaiting-reference";
      return init;
    }
    if (!op) {
      state.status.binding = "identity-unconfirmed";
      return init;
    }
    let reason: string,
      reused = 0,
      retained = value.input.length;
    let outgoing = init;
    if (!this.operationValid(op, signal)) reason = state.unavailable ?? "operation-invalidated";
    else if (!op.reference) reason = "reference-not-sent";
    else {
      const result = reuse(op.reference, value, state.selection.remote.settings!.mode);
      reason = result.reason;
      reused = result.reused;
      retained = result.retained;
      if (result.changed) outgoing = { ...init, body: JSON.stringify(result.body) };
    }
    op.memo = { native: init.body, sent: outgoing.body as string, reason, reused, retained };
    this.record(op, reason, reused, retained);
    return outgoing;
  }

  /** This optional seam belongs only to Anthropic; losing it cannot disable the other protocols. */
  installAnthropic(): boolean {
    if (this.anthropicFailure) return false;
    if (this.anthropicPatch) {
      if (this.anthropicPatch.owned()) return true;
      this.anthropicFailure = "anthropic-wrapper-lost";
      return false;
    }
    const prototype = nativeAnthropicClient.AnthropicHttpClient?.prototype;
    if (
      !prototype ||
      typeof nativeAnthropicRequest !== "function" ||
      prototype.request !== nativeAnthropicRequest ||
      typeof nativeAnthropic.buildAnthropicSystemBlocks !== "function" ||
      typeof nativeAnthropic.wrapFetchForCch !== "function"
    ) {
      this.anthropicFailure = "anthropic-interface-unconfirmed";
      return false;
    }
    const coordinator = this;
    const wrapped: typeof nativeAnthropicRequest = function (
      this: nativeAnthropicClient.AnthropicHttpClient,
      method,
      path,
      params,
      options,
    ) {
      let frame: AnthropicRequest | undefined;
      try {
        const signal = options?.signal;
        if (signal && method === "POST" && (path === "/v1/messages" || path === "/v1/messages?beta=true")) {
          const operation = coordinator.sideOwner(signal);
          const observation = coordinator.dispatch.getStore();
          const pending =
            !operation &&
            operation !== null &&
            observation?.side?.anthropic &&
            coordinator.ancestors(signal).includes(observation.side.signal)
              ? observation.side
              : undefined;
          const state = operation?.state ?? pending?.state;
          const model = operation?.model ?? (pending ? observation?.model : undefined);
          if (state && model?.api === "anthropic-messages") {
            const native = JSON.stringify(params);
            const body: unknown = native === undefined ? undefined : JSON.parse(native);
            if (typeof native === "string" && object(body))
              frame = {
                state,
                model,
                signal,
                path,
                oauth: path === "/v1/messages?beta=true",
                native,
                body,
                pending,
                operation: operation ?? undefined,
              };
          }
        }
      } catch {
        // A failed observation leaves the complete native request available.
      }
      return coordinator.anthropicRequest.run(frame, () =>
        Reflect.apply(nativeAnthropicRequest, this, [method, path, params, options]),
      );
    };
    try {
      this.anthropicPatch = patch(prototype, "request", wrapped);
      return true;
    } catch {
      this.anthropicFailure = "anthropic-interface-unconfirmed";
      return false;
    }
  }

  /** Inject below native transport policy, keeping caller-owned fetch implementations untouched. */
  anthropicOptions(state: State, model: Model, options: SimpleStreamOptions): SimpleStreamOptions {
    if (options.fetch) {
      if (!this.anthropicFetches.has(options.fetch)) state.handoff.status.sending = "transport-unconfirmed";
      return options;
    }
    const base = model.provider === "anthropic" ? coworkFetch : globalThis.fetch;
    const boundary: FetchImpl = (input, init) => this.inspectAnthropic(state, model, base, input, init);
    if (base.preconnect) boundary.preconnect = base.preconnect;
    const fetch = transportFetch(model, boundary);
    this.anthropicFetches.add(fetch);
    return { ...options, fetch };
  }

  inspectAnthropic(
    state: State,
    model: Model,
    base: FetchImpl,
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> {
    const observed = this.anthropicRequest.getStore();
    const frame = observed?.state === state && modelMatches(observed.model, model) ? observed : undefined;
    let delegated = false;
    let alignment: Alignment = { reason: "final-payload-unconfirmed", axes: 0, unprojected: 0 };
    const send = (outgoing = init): Promise<Response> => {
      if (frame?.operation) {
        if (!this.sideOperationValid(frame.operation) || frame.signal.aborted || init?.signal?.aborted) {
          outgoing = init;
          alignment = { reason: "operation-invalidated", axes: 0, unprojected: 0 };
        }
        this.sideRecord(frame.operation, alignment.reason, alignment.axes, alignment.unprojected);
      }
      delegated = true;
      return this.anthropicDelegate.run(true, () => base(input, outgoing));
    };
    const reject = (reason: string): Promise<Response> => {
      alignment = { reason, axes: 0, unprojected: 0 };
      if (frame?.pending) this.sideFailure(frame.pending, reason);
      return send();
    };
    try {
      if (!frame) return reject("transport-source-unconfirmed");
      const baseUrl =
        model.provider === "anthropic"
          ? resolveDirectAnthropicBaseUrl(model)
          : normalizeAnthropicBaseUrl(model.baseUrl);
      if (input instanceof Request || String(input) !== `${baseUrl}${frame.path}` || init?.method !== "POST")
        return reject("unsupported-transport-shape");
      if (frame.signal.aborted || init.signal?.aborted || !this.validSide(state))
        return reject("operation-invalidated");
      const verified: FetchImpl = (_input, expected) => {
        if (!equal(expected?.body, init.body)) return reject("final-payload-unconfirmed");
        if (frame.pending) {
          const pending = frame.pending;
          if (pending.failed || !pending.prepared || !this.sidePendingValid(pending))
            return reject(pending.failed ?? "dispatch-invalidated");
          if (pending.body && (!equal(pending.body, frame.body) || pending.oauth !== frame.oauth))
            return reject("payload-retry-changed");
          pending.body = frame.body;
          pending.oauth = frame.oauth;
          pending.sent = true;
          return send();
        }
        const operation = frame.operation;
        if (!operation?.prepared) return reject("payload-proof-unconfirmed");
        if (operation.reference.anthropic?.oauth !== frame.oauth) return reject("authentication-shape-changed");
        alignment = this.sideCandidate(operation, frame.body);
        if (!alignment.body) return send();
        const body = JSON.stringify(alignment.body);
        if (!frame.oauth) return send({ ...init, body });
        return nativeAnthropic.wrapFetchForCch((_input, candidate) => send({ ...init, body: candidate?.body }))(input, {
          ...init,
          body,
        });
      };
      return frame.oauth
        ? nativeAnthropic.wrapFetchForCch(verified)(input, { ...init, body: frame.native })
        : verified(input, { ...init, body: frame.native });
    } catch (error) {
      if (delegated) throw error;
      return reject("send-inspection-failed");
    }
  }

  inspectSide(op: SideOperation, input: string | URL | Request, init?: RequestInit): RequestInit | undefined {
    const url = input instanceof Request ? input.url : String(input);
    const endpoint =
      op.model.api === "openai-responses"
        ? endpoints(op.model)[0]
        : `${op.model.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    if (url !== endpoint) return init;
    if (input instanceof Request || init?.method?.toUpperCase() !== "POST" || typeof init.body !== "string") {
      op.state.handoff.status.sending = "unsupported-transport-shape";
      return init;
    }
    const value: unknown = JSON.parse(init.body);
    if (!op.prepared) {
      this.sideRecord(op, "payload-proof-unconfirmed", 0, 0);
      return init;
    }
    if (!object(value)) {
      this.sideRecord(op, "unsupported-payload-shape", 0, 0);
      return init;
    }
    const candidate = this.sideCandidate(op, value);
    const outgoing = candidate.body ? { ...init, body: JSON.stringify(candidate.body) } : init;
    this.sideRecord(op, candidate.reason, candidate.axes, candidate.unprojected);
    return outgoing;
  }

  record(op: Operation, reason: string, reused: number, retained: number): void {
    const { status } = op.state;
    const first = op.sends === 0;
    op.sends = increment(op.sends);
    status.sends = increment(status.sends);
    if (first) status.operations = increment(status.operations);
    else status.retries = increment(status.retries);
    status.reused = reused;
    status.retained = retained;
    status.candidate = reason;
    status.sending = reason === "rewritten" ? "rewritten-delegated" : "native-delegated";
    if (reason === "rewritten" || reason === "already-aligned") {
      status.state = reason;
      status.aligned = increment(status.aligned);
      if (reason === "rewritten") status.rewritten = increment(status.rewritten);
    } else {
      status.state = op.state.unavailable ? "unavailable" : "rejected";
      status.rejected = increment(status.rejected);
    }
  }

  sideRecord(op: SideOperation, reason: string, axes: number, unprojected: number): void {
    const { status } = op.state.handoff;
    const first = op.sends === 0;
    op.sends = increment(op.sends);
    status.sends = increment(status.sends);
    if (first) status.operations = increment(status.operations);
    else status.retries = increment(status.retries);
    status.axes = Math.min(Number.MAX_SAFE_INTEGER, status.axes + axes);
    status.unprojected = Math.min(Number.MAX_SAFE_INTEGER, status.unprojected + unprojected);
    status.candidate = reason;
    status.sending = reason === "rewritten" ? "rewritten-delegated" : "native-delegated";
    if (reason === "rewritten" || reason === "already-aligned") {
      status.state = reason;
      status.aligned = increment(status.aligned);
      if (reason === "rewritten") status.rewritten = increment(status.rewritten);
    } else {
      status.state = op.state.handoff.unavailable ? "unavailable" : "rejected";
      status.rejected = increment(status.rejected);
    }
  }

  /** A new ordinary dispatch is pending; only its confirmed 2xx response replaces the session's reference. */
  sidePending(state: State, signal?: AbortSignal, generation = state.handoff.generation): SidePending | undefined {
    const handoff = state.handoff;
    if (!signal) {
      handoff.status.online = "dispatch-signal-unconfirmed";
      return undefined;
    }
    let owner: Ownership;
    try {
      owner = ownerSnapshot(state);
    } catch {
      handoff.status.online = "source-observation-failed";
      return undefined;
    }
    handoff.status.online = "ordinary-dispatch-pending";
    if (!handoff.unavailable) handoff.status.state = "awaiting-reference";
    return {
      state,
      owner,
      epoch: state.epoch,
      persistent: state.manager.getSessionId(),
      provider: state.session.sessionId,
      signal,
      generation,
    };
  }
  sideCapture(pending: SidePending, returned: unknown, args: unknown[]): void {
    const value = returned ?? args[0];
    if (!object(value)) {
      this.sideFailure(pending, "payload-proof-unconfirmed");
      return;
    }
    if (pending.anthropic) {
      pending.prepared = true;
      return;
    }
    const captured = pending.responses ? payload(value) : (copy(value) as ChatRequest);
    if (!captured) {
      this.sideFailure(pending, "unsupported-payload-shape");
      return;
    }
    if (pending.body !== undefined) {
      if (!equal(pending.body, captured)) {
        this.sideFailure(pending, "payload-retry-changed");
        pending.body = undefined;
      }
      return;
    }
    pending.body = captured;
  }
  sideFailure(pending: SidePending, reason: string): void {
    pending.failed = reason;
    const state = pending.state;
    if (pending.generation === state.handoff.generation && pending.epoch === state.epoch)
      state.handoff.status.online = reason;
  }
  sideConfirm(pending: SidePending, response: unknown): void {
    const handoff = pending.state.handoff;
    if (pending.failed) return;
    if (!object(response) || typeof response.status !== "number" || response.status < 200 || response.status >= 300)
      return;
    if (!this.sidePendingValid(pending)) {
      this.sideFailure(pending, "dispatch-invalidated");
      return;
    }
    if ((pending.responses || pending.anthropic) && !pending.sent) {
      this.sideFailure(pending, "final-send-unconfirmed");
      return;
    }
    if (pending.body === undefined) return;
    if (pending.responses ? !body(pending.body) : !Array.isArray(pending.body.messages)) {
      handoff.status.online = "unsupported-payload-shape";
      return;
    }
    const reference = {
      id: this.next(),
      body: pending.body,
      owner: pending.owner,
      responses: pending.responses,
      anthropic:
        pending.anthropic && pending.oauth !== undefined ? { ...pending.anthropic, oauth: pending.oauth } : undefined,
    };
    handoff.reference = reference;
    handoff.status.reference = reference.id;
    handoff.status.online = "ordinary-send-confirmed";
    if (!handoff.unavailable) handoff.status.state = "awaiting-reference";
  }
  sidePendingValid(pending: SidePending): boolean {
    const state = pending.state;
    return (
      pending.epoch === state.epoch &&
      pending.generation === state.handoff.generation &&
      !pending.signal.aborted &&
      pending.persistent === state.manager.getSessionId() &&
      pending.provider === state.session.sessionId &&
      !state.session.isSessionTransitioning &&
      this.validSide(state) &&
      this.sideOwnershipConfirmed(state, pending)
    );
  }
  sideOwnershipConfirmed(state: State, reference: Pick<SideReference, "owner">): boolean {
    try {
      return equal(reference.owner, ownerSnapshot(state));
    } catch {
      return false;
    }
  }
  /** Bind the native handoff snapshot to its own operation signal, never to a shared or newer reference. */
  sideBind(state: State, messages: AgentMessage[], signal?: AbortSignal, model?: Model): void {
    const handoff = state.handoff;
    if (!handoff.enabled || !signal || state.session.isSessionTransitioning) return;
    const legacy = state.session.isGeneratingHandoff;
    const scope = typeof legacy === "boolean" ? undefined : this.handoffScope.getStore();
    if (typeof legacy === "boolean") {
      if (!legacy) return;
    } else if (scope?.signal !== signal || !modelMatches(model, state.session.model)) return;
    const tail: unknown = messages[messages.length - 1];
    if (!object(tail) || tail.role !== "user" || tail.attribution !== "agent") return;
    if (
      legacy === true &&
      (messages.length !== state.agent.state.messages.length + 1 ||
        !equal(messages.slice(0, -1), state.agent.state.messages))
    )
      return;
    if (this.sideRoots.has(signal)) {
      handoff.status.binding = "operation-already-bound";
      return;
    }
    this.sideRoots.set(signal, null);
    const reference = handoff.reference;
    if (!reference || (scope && reference.id > scope.referenceCutoff)) {
      handoff.status.binding = "live-reference-unconfirmed";
      return;
    }
    if (!this.sideOwnershipConfirmed(state, reference)) {
      handoff.status.binding = "reference-owner-changed";
      return;
    }
    const operation: SideOperation = {
      id: this.next(),
      state,
      epoch: state.epoch,
      root: signal,
      model: copy(state.session.model!) as Model,
      persistent: state.manager.getSessionId(),
      provider: state.session.sessionId,
      reference,
      snapshot: reference.responses || reference.anthropic ? copy(messages) : undefined,
      sends: 0,
    };
    handoff.operations.set(signal, operation);
    this.sideRoots.set(signal, operation);
    handoff.status.binding = "reference-bound";
  }
  /** Project only the final physical body; callbacks never count a send or publish a rewrite. */
  sideCandidate(op: SideOperation, value: ChatRequest): Alignment {
    if (!this.sideOperationValid(op))
      return { reason: op.state.handoff.unavailable ?? "operation-invalidated", axes: 0, unprojected: 0 };
    const native = JSON.stringify(value);
    const memo = op.memo;
    if (memo && memo.native === native)
      return {
        reason: memo.reason,
        body: memo.reason === "rewritten" ? memo.sent : undefined,
        axes: 0,
        unprojected: 0,
      };
    let alignment: Alignment;
    if (op.model.api === "anthropic-messages")
      alignment =
        op.reference.anthropic && op.snapshot
          ? alignAnthropic(op.reference.body, value, { ...op.reference.anthropic, snapshot: op.snapshot })
          : { reason: "source-proof-unconfirmed", axes: 0, unprojected: 0 };
    else if (op.model.api === "openai-responses")
      alignment =
        op.reference.responses && op.snapshot
          ? alignResponses(op.reference.body, value, { ...op.reference.responses, snapshot: op.snapshot })
          : { reason: "source-proof-unconfirmed", axes: 0, unprojected: 0 };
    else alignment = align(op.reference.body, value);
    op.memo = { native, sent: alignment.body ?? value, reason: alignment.reason };
    return alignment;
  }

  register(ctx: ExtensionContext, selection: Selection, session: AgentSession): Registration {
    const known = this.states.get(session);
    if (known) {
      if (!equal(known.selection, selection))
        return inactive("activation-conflict", "unavailable", "activation-conflict", "unavailable");
      return this.handle(known);
    }
    const state: State = {
      id: this.next(),
      agentId: ctx.agent.id,
      session,
      agent: session.agent,
      manager: session.sessionManager,
      runner: session.extensionRunner!,
      registry: ctx.modelRegistry,
      selection,
      status: selection.remote.active
        ? initial("reference-not-sent")
        : initial(selection.remote.reason, selection.remote.state),
      handoff: {
        enabled: selection.handoff.enabled,
        status: selection.handoff.enabled
          ? initialHandoff("reference-not-sent")
          : initialHandoff(selection.handoff.reason, selection.handoff.state),
        operations: new WeakMap(),
        generation: 0,
      },
      raw: new WeakMap(),
      restores: [],
      owned: [],
      remoteOwned: [],
      sideOwned: [],
      active: true,
      epoch: 0,
      persistent: session.sessionManager.getSessionId(),
      provider: session.sessionId,
    };
    this.states.set(session, state);
    try {
      const registry = this.registry(state.registry);
      registry.states.add(state);
      this.observe(state);
      session.addDisposer(() => this.close(state));
    } catch {
      this.unavailable(state, "host-interface");
      this.unavailableSide(state, "host-interface");
      this.close(state);
      return inactive("host-interface", "unavailable", "host-interface", "unavailable");
    }
    return this.handle(state);
  }

  observe(state: State): void {
    const { session, runner } = state;
    if (
      typeof session.isSessionTransitioning !== "boolean" ||
      typeof session.agent.addBeforeModelCallHook !== "function" ||
      typeof session.addDisposer !== "function"
    )
      throw new Error("host-interface");
    const pending = new WeakSet<AbortSignal>();
    state.restores.push(
      session.agent.addBeforeModelCallHook((signal) => {
        this.installFetch();
        if (signal) pending.add(signal);
      }),
    );
    const context = runner.emitContext;
    const coordinator = this;
    const wrappedContext: typeof context = function (this: typeof runner, messages, signal) {
      let observation: Observation | undefined;
      try {
        if (signal && pending.delete(signal)) {
          if (state.handoff.enabled) {
            state.handoff.generation = increment(state.handoff.generation);
            state.handoff.reference = undefined;
            state.handoff.status.reference = 0;
            state.handoff.status.online = "reference-not-sent";
            if (!state.handoff.unavailable) state.handoff.status.state = "awaiting-reference";
          }
          if (state.selection.remote.active) {
            state.reference = undefined;
            state.sourceFailure = undefined;
            state.status.reference = 0;
            state.status.dispatch = 0;
            state.status.online = "ordinary-dispatch-pending";
            if (!state.unavailable) state.status.state = "awaiting-reference";
          }
          const remote = remoteTarget(state, session.model) && coordinator.valid(state);
          const side =
            ["openai-responses", "anthropic-messages"].includes(session.model?.api ?? "") &&
            coordinator.validSide(state);
          if ((remote || side) && !session.isSessionTransitioning) {
            state.persistent = state.manager.getSessionId();
            state.provider = session.sessionId;
            const model = copy(session.model!) as Model;
            let sourceTools: unknown,
              expectedTools: unknown,
              independent = false,
              failed: string | undefined;
            if (remote) {
              try {
                const normalized =
                  normalizeTools(session.agent.state.tools, {
                    injectIntent: session.agent.intentTracing,
                    pruneDescriptions: session.agent.pruneToolDescriptions,
                  }) ?? [];
                const responses = model as Model<"openai-responses">;
                sourceTools = copy(
                  convertTools(session.agent.state.tools, responses.compat.supportsStrictMode, responses),
                );
                expectedTools = copy(
                  convertTools(normalized, responses.compat.supportsStrictMode !== false, responses),
                );
                independent = nativeIndependent(session, messages);
              } catch {
                failed = state.sourceFailure = state.status.online = "source-observation-failed";
              }
            }
            observation = {
              id: coordinator.next(),
              state,
              epoch: state.epoch,
              sideGeneration: state.handoff.generation,
              model,
              raw: copy(messages),
              evalProjection: displayEvalProjection(state, messages),
              sourceTools,
              expectedTools,
              independent,
              failed,
            };
            state.raw.set(signal, observation);
            if (remote) state.status.dispatch = observation.id;
          }
          if (state.selection.remote.active && (!remote || session.isSessionTransitioning) && !state.unavailable)
            state.status.online = session.isSessionTransitioning ? "navigation-unsettled" : "model-not-targeted";
        }
      } catch {
        if (state.selection.remote.active) state.sourceFailure = state.status.online = "source-observation-failed";
        if (state.handoff.enabled && ["openai-responses", "anthropic-messages"].includes(session.model?.api ?? ""))
          state.handoff.status.online = "source-observation-failed";
      }
      const result: Promise<AgentMessage[]> = Reflect.apply(context, this, [messages, signal]);
      if (observation) {
        const observed = observation;
        void result.then(
          (messages) => {
            try {
              observed.hooks = copy(messages);
            } catch {
              coordinator.failure(observed, "hook-observation-failed");
            }
          },
          () => {
            coordinator.failure(observed, "native-preparation-rejected");
          },
        );
      }
      return result;
    };
    const contextPatch = patch(runner, "emitContext", wrappedContext);
    state.restores.push(contextPatch.restore);
    state.remoteOwned.push(contextPatch.owned);
    const stream = session.agent.streamFn;
    const wrappedStream: StreamFn = function (this: AgentSession["agent"], model, prepared, options) {
      if (model?.api === "openai-completions") {
        // Only an ordinary main-loop dispatch with tools supplies a reference: never a handoff window,
        // never a dispatch without a tool set to bind the reference to.
        if (!coordinator.validSide(state) || coordinator.inHandoff(session) || !prepared.tools?.length)
          return Reflect.apply(stream, this, [model, prepared, options]);
        const observed = coordinator.sidePending(state, options?.signal);
        if (!observed) return Reflect.apply(stream, this, [model, prepared, options]);
        const prior = options?.onPayload,
          priorResponse = options?.onResponse;
        const onPayload: PayloadHook = function (this: unknown, ...args) {
          const returned = prior ? Reflect.apply(prior, this, args) : undefined;
          // Containment: a throw here would break the host's own request pipeline.
          const capture = (value: unknown) => {
            try {
              coordinator.sideCapture(observed, value, args);
            } catch {
              coordinator.sideFailure(observed, "source-observation-failed");
            }
          };
          if (returned instanceof Promise)
            void returned.then(capture, () => coordinator.sideFailure(observed, "native-payload-rejected"));
          else capture(returned);
          return returned;
        };
        const onResponse: ResponseHook = function (this: unknown, ...args) {
          const settled = priorResponse ? Reflect.apply(priorResponse, this, args) : undefined;
          coordinator.sideConfirm(observed, args[0]);
          return settled;
        };
        return Reflect.apply(stream, this, [model, prepared, { ...options, onPayload, onResponse }]);
      }
      if (model?.api !== "openai-responses" && model?.api !== "anthropic-messages")
        return Reflect.apply(stream, this, [model, prepared, options]);
      let observation: Observation | undefined;
      try {
        const matches = new Set(
          coordinator
            .ancestors(options?.signal)
            .map((signal) => state.raw.get(signal))
            .filter((value): value is Observation => !!value),
        );
        if (
          matches.size === 1 &&
          ((remoteTarget(state, model) && coordinator.valid(state)) || coordinator.validSide(state))
        ) {
          observation = [...matches][0]!;
          if (!coordinator.inHandoff(session) && prepared.tools?.length && coordinator.validSide(state)) {
            const pending = coordinator.sidePending(state, options?.signal, observation.sideGeneration);
            if (pending) {
              if (model.api === "anthropic-messages") {
                const system =
                  nativeAnthropic.buildAnthropicSystemBlocks(prepared.systemPrompt)?.map((block) => block.text) ?? [];
                pending.anthropic = { system, source: observation.raw };
              } else {
                const responsesModel = model as Model<"openai-responses">;
                const system = buildResponsesInput({
                  model: responsesModel,
                  context: { systemPrompt: prepared.systemPrompt, messages: [] },
                  systemRole: "developer",
                  strictResponsesPairing: responsesModel.compat.strictResponsesPairing,
                  supportsImageDetailOriginal: responsesModel.compat.supportsImageDetailOriginal === true,
                }).map((item) => {
                  if (!object(item) || item.role !== "developer" || typeof item.content !== "string")
                    throw new Error("system-source-unconfirmed");
                  return item.content;
                });
                pending.responses = { system, source: observation.raw };
              }
              observation.side = pending;
            }
          }
          if (remoteTarget(state, model) && coordinator.valid(state)) {
            observation.prepared = { messages: copy(prepared.messages) };
            observation.preparedTools = copy(
              convertTools(
                prepared.tools ?? [],
                (model as Model<"openai-responses">).compat.supportsStrictMode !== false,
                model as Model<"openai-responses">,
              ),
            );
            const projected = observation.evalProjection;
            if (projected && state.selection.remote.settings?.mode === "standard")
              observation.standardSource = copy(encode(model, observation.raw));
            const source = projected
              ? observation.raw.filter((_message, index) => !projected.has(index))
              : observation.raw;
            observation.source = copy(encode(model, source));
          }
        } else if (state.selection.remote.active) state.status.online = "dispatch-unconfirmed";
      } catch {
        if (state.selection.remote.active) {
          if (observation) coordinator.failure(observation, "source-encoding-unconfirmed");
          else state.sourceFailure = state.status.online = "source-encoding-unconfirmed";
        }
        if (state.handoff.enabled) state.handoff.status.online = "source-encoding-unconfirmed";
      }
      if (!observation || (!observation.source && !observation.side))
        return Reflect.apply(stream, this, [model, prepared, options]);
      const observed = observation;
      const prior = options?.onPayload;
      const capture = (returned: unknown, args: PayloadArgs): void => {
        if (observed.side) {
          try {
            coordinator.sideCapture(observed.side, returned, args);
          } catch {
            coordinator.sideFailure(observed.side, "source-observation-failed");
          }
        }
        if (!observed.source) return;
        try {
          if (observed.payload) {
            if (!equal(observed.payload, payload(returned ?? args[0]))) {
              coordinator.failure(observed, "payload-retry-changed");
              observed.reference = undefined;
            }
            return;
          }
          const sent = payload(returned ?? args[0]);
          if (!sent || !observed.hooks || !observed.prepared || !observed.source) {
            coordinator.failure(observed, "payload-proof-unconfirmed");
            return;
          }
          observed.payload = sent;
          const model = observed.model as Model<"openai-responses">;
          observed.reference = {
            id: observed.id,
            source: observed.source,
            body: sent,
            units: units(
              model,
              observed.raw,
              observed.prepared.messages,
              [...observed.source],
              sent,
              observed.independent,
              state.manager.getCwd(),
            ),
            sourceTools: observed.sourceTools,
            expectedTools: observed.expectedTools,
            preparedTools: observed.preparedTools,
            implicitToolChoice: !object(options) || options.toolChoice === undefined,
            standard: standardResult(observed.standardSource ?? observed.source, sent.input, state.manager.getCwd()),
          };
        } catch {
          coordinator.failure(observed, "payload-proof-unconfirmed");
        }
      };
      const onPayload: PayloadHook = function (this: unknown, ...args) {
        const returned: unknown = prior ? Reflect.apply(prior, this, args) : undefined;
        if (returned instanceof Promise) {
          void returned.then(
            (value) => capture(value, args),
            () => {
              coordinator.failure(observed, "native-payload-rejected");
              if (observed.side) coordinator.sideFailure(observed.side, "native-payload-rejected");
            },
          );
        } else capture(returned, args);
        return returned;
      };
      const priorResponse = options?.onResponse;
      const onResponse: ResponseHook = function (this: unknown, ...args) {
        const result = priorResponse ? Reflect.apply(priorResponse, this, args) : undefined;
        if (observed.side) coordinator.sideConfirm(observed.side, args[0]);
        return result;
      };
      const outgoing = { ...options, onPayload, onResponse };
      return coordinator.dispatch.run(observed, () =>
        Reflect.apply(stream, this, [
          model,
          prepared,
          model.api === "anthropic-messages" ? coordinator.anthropicOptions(state, model, outgoing) : outgoing,
        ]),
      );
    };
    const streamPatch = patch(session.agent, "streamFn", wrappedStream);
    state.restores.push(streamPatch.restore);
    state.owned.push(streamPatch.owned);
    for (const name of ["switchSession", "branch", "navigateTree", "freshSession", "newSession", "fork"] as const) {
      const original = session[name];
      if (typeof original !== "function") continue;
      const wrapped = function (this: AgentSession, ...args: unknown[]) {
        coordinator.invalidate(state, `navigation-${name}`);
        return Reflect.apply(original, this, args);
      } as typeof original;
      const installed = patch(session, name, wrapped);
      state.restores.push(installed.restore);
      state.owned.push(installed.owned);
    }
    if (state.handoff.enabled) {
      // A handoff seam this host does not expose leaves the handoff capability unavailable only.
      try {
        this.observeSide(state);
      } catch {
        this.unavailableSide(state, "host-interface");
      }
    }
  }
  inHandoff(session: AgentSession): boolean {
    return session.isGeneratingHandoff ?? this.handoffScope.getStore() !== undefined;
  }

  /** The generator has no public session identity. Freeze the publication cutoff before it awaits credentials. */
  observeHandoffGeneration(): Patch | undefined {
    if (this.handoffGenerationPatch) return this.handoffGenerationPatch;
    const prototype = handoffHost.prototype;
    if (
      !prototype ||
      typeof nativeHandoffGeneration !== "function" ||
      prototype.generateDocument !== nativeHandoffGeneration
    )
      return undefined;
    const coordinator = this;
    const wrapped: typeof nativeHandoffGeneration = function (this: SessionHandoff, ...args) {
      const signal = args[1]?.signal;
      if (!signal) return Reflect.apply(nativeHandoffGeneration, this, args);
      return coordinator.handoffScope.run({ signal, referenceCutoff: coordinator.sequence }, () =>
        Reflect.apply(nativeHandoffGeneration, this, args),
      );
    };
    return (this.handoffGenerationPatch = patch(prototype, "generateDocument", wrapped));
  }

  /** Missing Handoff interfaces leave this capability unavailable without affecting Remote. */
  observeSide(state: State): void {
    const { session } = state;
    if (
      typeof session.convertMessagesToLlm !== "function" ||
      typeof session.prepareSimpleStreamOptions !== "function"
    ) {
      this.unavailableSide(state, "session-interface");
      return;
    }
    // Native session methods live on the prototype; an instance override belongs to its installer.
    if (Object.hasOwn(session, "convertMessagesToLlm") || Object.hasOwn(session, "prepareSimpleStreamOptions")) {
      this.unavailableSide(state, "session-wrapped");
      return;
    }
    if (typeof session.isGeneratingHandoff !== "boolean") {
      const generationPatch = this.observeHandoffGeneration();
      if (!generationPatch?.owned()) {
        this.unavailableSide(state, handoffHost.reason);
        return;
      }
      state.sideOwned.push(generationPatch.owned);
    }
    const convert = session.convertMessagesToLlm;
    const coordinator = this;
    const wrappedConvert: typeof convert = function (this: AgentSession, ...args) {
      try {
        coordinator.sideBind(state, ...args);
      } catch {
        state.handoff.status.binding = "binding-inspection-failed";
      }
      return Reflect.apply(convert, this, args);
    };
    const convertPatch = patch(session, "convertMessagesToLlm", wrappedConvert);
    state.restores.push(convertPatch.restore);
    state.sideOwned.push(convertPatch.owned);
    const prepare = session.prepareSimpleStreamOptions;
    const wrappedPrepare: typeof prepare = function (this: AgentSession, options, provider) {
      const operation = options?.signal ? state.handoff.operations.get(options.signal) : undefined;
      if (!operation) return Reflect.apply(prepare, this, [options, provider]);
      const prior = options.onPayload;
      const onPayload: PayloadHook = function (this: unknown, ...args) {
        const returned = prior ? Reflect.apply(prior, this, args) : undefined;
        const prepared = (value: unknown) => {
          operation.prepared = object(value ?? args[0]);
          return value;
        };
        return returned instanceof Promise ? returned.then(prepared) : prepared(returned);
      };
      const prepared = Reflect.apply(prepare, this, [{ ...options, onPayload }, provider]) as SimpleStreamOptions;
      return operation.model.api === "anthropic-messages"
        ? coordinator.anthropicOptions(state, operation.model, prepared)
        : prepared;
    };
    const preparePatch = patch(session, "prepareSimpleStreamOptions", wrappedPrepare);
    state.restores.push(preparePatch.restore);
    state.sideOwned.push(preparePatch.owned);
  }
  handle(state: State): Registration {
    return {
      status: () => {
        this.valid(state);
        this.validSide(state);
        return { remote: { ...state.status }, handoff: { ...state.handoff.status } };
      },
      invalidate: (reason) => this.invalidate(state, reason),
      close: () => this.close(state),
    };
  }
  close(state: State): void {
    if (!state.active) return;
    this.invalidate(state, "session-released");
    state.active = false;
    for (let index = state.restores.length - 1; index >= 0; index--) {
      try {
        state.restores[index]!();
      } catch {
        /* Never seize a foreign wrapper. */
      }
    }
    state.restores.length = 0;
    state.owned.length = 0;
    state.remoteOwned.length = 0;
    state.sideOwned.length = 0;
    this.states.delete(state.session);
    const registry = this.registries.get(state.registry);
    registry?.states.delete(state);
    if (registry && !registry.states.size) {
      registry.restore();
      this.registries.delete(state.registry);
    }
    if (!this.states.size) {
      this.closed = true;
      this.retiredConflict = this.transport.some((installed) => !installed.owned());
      for (let index = this.transport.length - 1; index >= 0; index--) this.transport[index]!.restore();
      this.transport.length = 0;
      this.anthropicPatch?.restore();
      this.handoffGenerationPatch?.restore();
      this.handoffScope.disable();
      this.anthropicRequest.disable();
      this.anthropicDelegate.disable();
      this.dispatch.disable();
    }
  }
}
function inactive(
  remoteReason: string,
  remoteState: Status["state"] = "disabled",
  handoffReason = remoteReason,
  handoffState: HandoffStatus["state"] = "disabled",
): Registration {
  const remote = initial(remoteReason, remoteState);
  const handoff = initialHandoff(handoffReason, handoffState);
  return {
    status: () => ({ remote: { ...remote }, handoff: { ...handoff } }),
    invalidate: () => {},
    close: () => {},
  };
}
export function register(ctx: ExtensionContext, settings: AlignmentSettings): Registration {
  const remote = remoteSelection(settings.remote);
  const handoff = handoffSelection(settings.handoff);
  // Only a capability that is active reports a shared conflict as its own state.
  const refuse = (reason: string): Registration =>
    inactive(
      remote.active ? reason : remote.reason,
      remote.active ? "unavailable" : remote.state,
      handoff.enabled ? reason : handoff.reason,
      handoff.enabled ? "unavailable" : handoff.state,
    );
  if (!remote.active && !handoff.enabled) return inactive(remote.reason, remote.state, handoff.reason, handoff.state);
  if (slots[OLD_QOL] !== undefined) return refuse("mixed-qol-owner");
  if (slots[OLD_CACHE] !== undefined) return refuse("mixed-smart-cache-owner");
  const present = slots[SLOT];
  if (
    present !== undefined &&
    (!object(present) ||
      present.protocol !== 1 ||
      present.version !== VERSION ||
      typeof present.register !== "function" ||
      typeof present.closed !== "boolean" ||
      !(present.states instanceof Map) ||
      !(present.roots instanceof WeakMap) ||
      !(present.parents instanceof WeakMap))
  )
    return refuse("coordinator-conflict");
  try {
    const session = AgentRegistry.global().get(ctx.agent.id)?.session;
    if (!session || session.sessionManager !== ctx.sessionManager || !session.extensionRunner)
      return refuse("session-interface");
    let coordinator = present as Coordinator | undefined;
    if (coordinator?.closed && coordinator.retiredConflict) return refuse("transport-wrapper-lost");
    if (!coordinator || coordinator.closed) {
      // Retaining weak ancestry/root knowledge prevents a new generation from rebinding old roots.
      const previous = coordinator;
      coordinator = new Coordinator();
      if (previous) {
        Object.defineProperties(coordinator, {
          roots: { value: previous.roots },
          parents: { value: previous.parents },
          sideRoots: { value: previous.sideRoots },
        });
      }
      slots[SLOT] = coordinator;
    }
    return coordinator.register(ctx, { remote, handoff }, session);
  } catch {
    return refuse("host-interface");
  }
}
