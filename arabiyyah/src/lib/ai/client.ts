import "server-only";

import OpenAI from "openai";
import type { z } from "zod";

import { extractJsonObject } from "./json";

/**
 * Thin wrapper over the OpenAI Responses API.
 *
 * Everything model-specific lives here so the rest of the app talks in terms of
 * tutoring, marking and transcription rather than API shapes — and so the
 * platform can be pointed at a different provider without touching pedagogy.
 */

let client: OpenAI | null = null;

export function isAiConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

function getClient(): OpenAI {
  if (!isAiConfigured()) {
    throw new AiNotConfiguredError();
  }
  client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}

export class AiNotConfiguredError extends Error {
  constructor() {
    super("OPENAI_API_KEY is not set; AI features are unavailable in this deployment.");
    this.name = "AiNotConfiguredError";
  }
}

export const models = {
  tutor: () => process.env.OPENAI_TUTOR_MODEL ?? "gpt-4o",
  transcribe: () => process.env.OPENAI_TRANSCRIBE_MODEL ?? "whisper-1",
  tts: () => process.env.OPENAI_TTS_MODEL ?? "tts-1",
  embedding: () => process.env.OPENAI_EMBEDDING_MODEL ?? "text-embedding-3-small",
};

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

function toResponsesInput(system: string, turns: ChatTurn[]) {
  return [
    { role: "system" as const, content: system },
    ...turns.map((t) => ({ role: t.role, content: t.content })),
  ];
}

/** One complete, non-streamed reply. */
export async function complete(params: {
  system: string;
  turns: ChatTurn[];
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<string> {
  const response = await getClient().responses.create({
    model: models.tutor(),
    input: toResponsesInput(params.system, params.turns),
    temperature: params.temperature ?? 0.6,
    max_output_tokens: params.maxOutputTokens ?? 600,
  });

  return response.output_text ?? "";
}

/**
 * Stream a reply as raw text deltas.
 *
 * Callers are expected to buffer these through the scope guard rather than
 * forwarding them straight to the student — see `tutor.ts`.
 */
export async function* streamDeltas(params: {
  system: string;
  turns: ChatTurn[];
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const stream = await getClient().responses.create(
    {
      model: models.tutor(),
      input: toResponsesInput(params.system, params.turns),
      temperature: params.temperature ?? 0.6,
      max_output_tokens: params.maxOutputTokens ?? 600,
      stream: true,
    },
    { signal: params.signal },
  );

  for await (const event of stream) {
    if (event.type === "response.output_text.delta") {
      yield event.delta;
    }
  }
}

/**
 * Ask for JSON and validate it.
 *
 * Models occasionally wrap JSON in prose or fences despite instructions, so the
 * first balanced object in the reply is extracted before parsing. A schema
 * failure is surfaced rather than silently coerced — a malformed mark is worse
 * than a missing one.
 */
export async function completeJson<T>(params: {
  system: string;
  turns: ChatTurn[];
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<T> {
  const raw = await complete({
    system: params.system,
    turns: params.turns,
    temperature: params.temperature ?? 0.2,
    maxOutputTokens: params.maxOutputTokens ?? 900,
  });

  const json = extractJsonObject(raw);
  if (json === null) {
    throw new Error(`Model did not return JSON. Received: ${raw.slice(0, 200)}`);
  }

  return params.schema.parse(json);
}

// ---------------------------------------------------------------------------
// Speech
// ---------------------------------------------------------------------------

/** Transcribe a student's recording. Arabic is forced to avoid language drift. */
export async function transcribe(audio: File): Promise<string> {
  const result = await getClient().audio.transcriptions.create({
    file: audio,
    model: models.transcribe(),
    language: "ar",
  });
  return result.text;
}

/** Synthesise a native-speed model pronunciation. Returns MP3 bytes. */
export async function synthesise(text: string): Promise<ArrayBuffer> {
  const response = await getClient().audio.speech.create({
    model: models.tts(),
    voice: (process.env.OPENAI_TTS_VOICE ?? "alloy") as "alloy",
    input: text,
    response_format: "mp3",
  });
  return response.arrayBuffer();
}

/** Embed curriculum text for semantic search over lessons. */
export async function embed(texts: string[]): Promise<number[][]> {
  const response = await getClient().embeddings.create({
    model: models.embedding(),
    input: texts,
  });
  return response.data.map((d) => d.embedding);
}
