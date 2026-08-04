import OpenAI from "openai";
import { LengthFinishReasonError } from "openai/error";
import { zodResponseFormat } from "openai/helpers/zod";
import type {
  AgentContext,
  AgentDecision,
  ModelProvider,
  ModelUsage,
  ProviderObserver,
} from "../core/types.ts";
import {
  fitRecentEvents,
  inputBudgetCharacters,
  serializeForModel,
} from "./context-budget.ts";
import { instructions } from "./instructions.ts";
import { decisionEnvelopeSchema } from "./schemas.ts";

export interface OpenAICompatibleStreamTrace {
  chunkCount: number;
  streamedContent: string;
  finishReasons: string[];
  reasoningCharacters: number;
  error: { name: string; message: string } | null;
}

export class OpenAICompatibleProvider implements ModelProvider {
  readonly #client: OpenAI;
  readonly #observer: ProviderObserver | null;
  readonly #onStreamTrace:
    | ((trace: OpenAICompatibleStreamTrace) => void)
    | null;
  readonly #instructions: string;
  #streaming: boolean;
  #signal: AbortSignal | null = null;

  private constructor(
    readonly model: string,
    readonly maxTokens: number,
    readonly contextTokens: number,
    instructions: string,
    options: {
      baseUrl: string;
      apiKey: string;
      timeoutMs: number;
      streaming?: boolean;
      observer?: ProviderObserver;
      onStreamTrace?: (trace: OpenAICompatibleStreamTrace) => void;
    },
  ) {
    this.#instructions = instructions;
    this.#client = new OpenAI({
      apiKey: options.apiKey,
      baseURL: options.baseUrl.replace(/\/+$/, ""),
      timeout: options.timeoutMs,
      maxRetries: 1,
    });
    this.#streaming = options.streaming ?? true;
    this.#observer = options.observer ?? null;
    this.#onStreamTrace = options.onStreamTrace ?? null;
  }

  static async create(options: {
    model: string;
    baseUrl: string;
    apiKey: string;
    timeoutMs: number;
    maxTokens: number;
    contextTokens: number;
    streaming?: boolean;
    observer?: ProviderObserver;
    onStreamTrace?: (trace: OpenAICompatibleStreamTrace) => void;
  }): Promise<OpenAICompatibleProvider> {
    return new OpenAICompatibleProvider(
      options.model,
      options.maxTokens,
      options.contextTokens,
      instructions(),
      options,
    );
  }

  setAbortSignal(signal: AbortSignal | null): void {
    this.#signal = signal;
  }

  async next(context: AgentContext): Promise<AgentDecision> {
    const budget = {
      instructions: this.#instructions,
      contextTokens: this.contextTokens,
      maxOutputTokens: this.maxTokens,
    };
    const framed = {
      ...context,
      observation: {
        ...context.observation,
        files: context.observation.files.slice(0, 500),
      },
    };
    // How much room the events actually have, once the task and the repository
    // observation have taken theirs. The agent hands over its whole history and
    // the window is decided here, where the model's real limits are known.
    const overhead = JSON.stringify({ ...framed, recentEvents: [] }).length;
    const body = {
      model: this.model,
      messages: [
        { role: "system" as const, content: this.#instructions },
        {
          role: "user" as const,
          content: serializeForModel(
            {
              ...framed,
              recentEvents: fitRecentEvents(
                context.recentEvents,
                inputBudgetCharacters(budget) - overhead,
              ),
            },
            budget,
          ),
        },
      ],
      response_format: zodResponseFormat(
        decisionEnvelopeSchema,
        "sun_decision",
      ),
      max_tokens: this.maxTokens,
    };

    this.#observer?.onPhaseStart?.("decide");
    const startedAt = Date.now();
    let usage: ModelUsage | null = null;
    let failed = true;
    try {
      let completion: CompletionLike | null = null;
      if (this.#streaming) {
        const trace: OpenAICompatibleStreamTrace = {
          chunkCount: 0,
          streamedContent: "",
          finishReasons: [],
          reasoningCharacters: 0,
          error: null,
        };
        let streamFailed = false;
        let streamError: unknown;
        try {
          const stream = this.#client.chat.completions.stream(
            { ...body, stream_options: { include_usage: true } },
            this.#requestOptions(),
          );
          stream.on("chunk", (chunk) => {
            trace.chunkCount += 1;
            const finishReason = chunk.choices[0]?.finish_reason;
            if (finishReason) trace.finishReasons.push(finishReason);
            const delta = chunk.choices[0]?.delta as
              | {
                  content?: string | null;
                  reasoning_content?: string | null;
                }
              | undefined;
            if (delta?.content) trace.streamedContent += delta.content;
            if (delta?.reasoning_content) {
              trace.reasoningCharacters += delta.reasoning_content.length;
              this.#observer?.onThinking?.(
                "decide",
                delta.reasoning_content,
              );
            }
          });
          completion = await stream.finalChatCompletion();
        } catch (error) {
          streamFailed = true;
          streamError = error;
        } finally {
          // The SDK raises before emitting the terminal chunk when structured
          // parsing sees finish_reason="length". Preserve that terminal fact
          // in the diagnostic trace even though the raw chunk is unavailable.
          if (streamError instanceof LengthFinishReasonError) {
            trace.finishReasons.push("length");
          }
          trace.error = streamFailed ? errorDetails(streamError) : null;
          this.#reportStreamTrace(trace);
        }
        if (streamFailed) {
          const error = streamError;
          if (isAbortError(error) || this.#signal?.aborted) throw error;
          this.#streaming = false;
        }
      }
      completion ??= await this.#client.chat.completions.parse(
        { ...body, stream: false },
        this.#requestOptions(),
      );
      usage = modelUsage(completion.usage, this.contextTokens);
      const message = completion.choices[0]?.message;
      if (!message?.parsed) {
        throw new Error("Compatible model returned no parsed tool decision");
      }
      const envelope = decisionEnvelopeSchema.parse(message.parsed);
      const decision = envelope.decision;
      failed = false;
      if (decision.kind !== "tool") return decision;
      return {
        ...decision,
        call: {
          ...decision.call,
          input: Object.fromEntries(
            Object.entries(decision.call.input).filter(
              ([, value]) => value !== null,
            ),
          ),
        },
      };
    } finally {
      this.#observer?.onPhaseEnd?.("decide", {
        durationMs: Date.now() - startedAt,
        usage,
        failed,
      });
    }
  }

  #requestOptions(): { signal?: AbortSignal } {
    return this.#signal ? { signal: this.#signal } : {};
  }

  #reportStreamTrace(trace: OpenAICompatibleStreamTrace): void {
    try {
      this.#onStreamTrace?.(trace);
    } catch {
      // Diagnostics must never alter provider behavior.
    }
  }
}

interface CompletionLike {
  choices: Array<{
    message?: { parsed?: unknown; refusal?: string | null } | undefined;
  }>;
  usage?:
    | {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      }
    | null;
}

function modelUsage(
  usage: CompletionLike["usage"],
  contextTokens: number,
): ModelUsage | null {
  if (!usage) return null;
  const promptTokens = usage.prompt_tokens ?? 0;
  const completionTokens = usage.completion_tokens ?? 0;
  return {
    promptTokens,
    completionTokens,
    totalTokens: usage.total_tokens ?? promptTokens + completionTokens,
    contextTokens,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "APIUserAbortError")
  );
}

function errorDetails(error: unknown): { name: string; message: string } {
  return error instanceof Error
    ? {
        name: error.name === "Error" ? error.constructor.name : error.name,
        message: error.message,
      }
    : { name: "UnknownError", message: String(error) };
}
