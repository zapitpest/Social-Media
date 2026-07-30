import "server-only";

import type { CurriculumScope } from "@/lib/curriculum/scope";

import { AiNotConfiguredError, complete, streamDeltas, type ChatTurn } from "./client";
import {
  buildReviewFlag,
  buildScopeCorrection,
  inspectTutorReply,
  SAFE_FALLBACK_REPLY,
  type ReviewFlag,
} from "./guard";
import { buildTutorSystemPrompt, type TutorContext } from "./prompt";

/**
 * Guarded streaming.
 *
 * Streaming and fail-closed guarding pull against each other: you cannot
 * un-show a sentence a student has already read. The compromise here is to
 * stream at sentence granularity — text is released only once a complete
 * sentence has passed the curriculum check, which costs a fraction of a second
 * of perceived latency and keeps the guarantee absolute.
 *
 * If a sentence fails, the whole reply is regenerated with the offending words
 * named, and the client is told to replace what it has shown so far. One repair
 * attempt; after that the tutor falls back to a safe prompt rather than risk
 * teaching unseen material.
 */

export type TutorEvent =
  | { type: "chunk"; text: string }
  | { type: "replace"; text: string }
  | { type: "done"; text: string; flag: ReviewFlag | null }
  | { type: "error"; message: string; recoverable: boolean };

/** Sentence-ish boundary: Arabic full stop and question mark included. */
const BOUNDARY = /[.!?؟۔\n]/;

function splitAtLastBoundary(buffer: string): [ready: string, rest: string] {
  let cut = -1;
  for (let i = buffer.length - 1; i >= 0; i--) {
    const char = buffer[i];
    if (char && BOUNDARY.test(char)) {
      cut = i;
      break;
    }
  }
  if (cut === -1) return ["", buffer];
  return [buffer.slice(0, cut + 1), buffer.slice(cut + 1)];
}

export interface TutorTurnParams {
  context: TutorContext;
  history: ChatTurn[];
  signal?: AbortSignal;
}

export async function* runTutorTurn(params: TutorTurnParams): AsyncGenerator<TutorEvent> {
  const { context, history, signal } = params;
  const scope = context.scope;
  const system = buildTutorSystemPrompt(context);

  let emitted = "";
  let buffer = "";

  try {
    for await (const delta of streamDeltas({ system, turns: history, signal })) {
      buffer += delta;

      const [ready, rest] = splitAtLastBoundary(buffer);
      if (!ready) continue;

      const check = inspectTutorReply(emitted + ready, scope);
      if (check.verdict === "out-of-scope") {
        // Abandon this generation and repair from the top.
        const repaired = await repair({ system, history, scope, unknownWords: check.unknownWords });
        yield { type: "replace", text: repaired.text };
        yield { type: "done", text: repaired.text, flag: repaired.flag };
        return;
      }

      // `inspectTutorReply` strips `[check]` markers, so emit the cleaned form.
      const cleanedReady = ready.replace(/\[check\]\s*/gi, "");
      emitted += cleanedReady;
      buffer = rest;
      yield { type: "chunk", text: cleanedReady };
    }

    // Whatever is left after the last boundary.
    const full = emitted + buffer;
    const finalCheck = inspectTutorReply(full, scope);

    if (finalCheck.verdict === "out-of-scope") {
      const repaired = await repair({
        system,
        history,
        scope,
        unknownWords: finalCheck.unknownWords,
      });
      yield { type: "replace", text: repaired.text };
      yield { type: "done", text: repaired.text, flag: repaired.flag };
      return;
    }

    const tail = finalCheck.text.slice(emitted.length);
    if (tail) yield { type: "chunk", text: tail };

    yield { type: "done", text: finalCheck.text, flag: buildReviewFlag(finalCheck, scope) };
  } catch (error) {
    if (error instanceof AiNotConfiguredError) {
      yield {
        type: "error",
        message:
          "The AI tutor is not configured for this deployment. Lessons, drills and revision all work without it.",
        recoverable: false,
      };
      return;
    }
    if (signal?.aborted) return;

    yield {
      type: "error",
      message: "The tutor lost its connection. Your progress is saved — try that turn again.",
      recoverable: true,
    };
  }
}

async function repair(params: {
  system: string;
  history: ChatTurn[];
  scope: CurriculumScope;
  unknownWords: string[];
}): Promise<{ text: string; flag: ReviewFlag | null }> {
  const correctedHistory: ChatTurn[] = [
    ...params.history,
    { role: "user", content: buildScopeCorrection(params.unknownWords) },
  ];

  try {
    const retry = await complete({ system: params.system, turns: correctedHistory, temperature: 0.3 });
    const check = inspectTutorReply(retry, params.scope);

    if (check.verdict === "out-of-scope") {
      // Two strikes: stop trying to coax the model and fail closed.
      return { text: SAFE_FALLBACK_REPLY, flag: buildReviewFlag(check, params.scope) };
    }

    return { text: check.text, flag: buildReviewFlag(check, params.scope) };
  } catch {
    return { text: SAFE_FALLBACK_REPLY, flag: null };
  }
}

/** Encode tutor events as Server-Sent Events for the streaming route. */
export function toEventStream(events: AsyncGenerator<TutorEvent>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      try {
        for await (const event of events) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown error";
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ type: "error", message, recoverable: true })}\n\n`,
          ),
        );
      } finally {
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      }
    },
  });
}
