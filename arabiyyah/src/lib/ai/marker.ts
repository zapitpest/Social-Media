import "server-only";

import { z } from "zod";

import type { Book } from "@/lib/curriculum/schema";
import type { Exercise } from "@/lib/curriculum/schema";
import type { CurriculumScope } from "@/lib/curriculum/scope";

import { completeJson } from "./client";
import { inspectTutorReply } from "./guard";
import { buildSpeakingMarkerPrompt, buildWritingMarkerPrompt } from "./prompt";

/**
 * AI marking for the two exercise types that cannot be marked deterministically.
 *
 * Model output is schema-validated and then scope-checked like any other tutor
 * text: a correction that introduces a word the student has not met is not a
 * correction, it is a new lesson delivered at the worst possible moment.
 */

export const WritingMarkSchema = z.object({
  score: z.number().min(0).max(1),
  correctedText: z.string(),
  strengths: z.array(z.string()).default([]),
  corrections: z
    .array(
      z.object({
        original: z.string(),
        corrected: z.string(),
        reason: z.string(),
        category: z.enum(["spelling", "harakat", "grammar", "word-order", "vocabulary"]),
      }),
    )
    .default([]),
  nextStep: z.string(),
  uncertain: z.boolean().default(false),
});
export type WritingMark = z.infer<typeof WritingMarkSchema>;

export const SpeakingMarkSchema = z.object({
  accuracy: z.number().min(0).max(1),
  fluency: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  missedSounds: z.array(z.string()).default([]),
  feedback: z.string(),
  uncertain: z.boolean().default(false),
});
export type SpeakingMark = z.infer<typeof SpeakingMarkSchema>;

export interface MarkResult<T> {
  mark: T;
  /** True when the mark should be reviewed by a teacher before it counts. */
  needsReview: boolean;
  reviewReason?: string;
}

export async function markWriting(params: {
  exercise: Extract<Exercise, { kind: "write" }>;
  submission: string;
  scope: CurriculumScope;
  book: Book;
}): Promise<MarkResult<WritingMark>> {
  const system = buildWritingMarkerPrompt({
    scope: params.scope,
    exercise: params.exercise,
    book: params.book,
  });

  const mark = await completeJson({
    system,
    turns: [{ role: "user", content: params.submission }],
    schema: WritingMarkSchema,
  });

  // The corrected text is shown to the student as a model answer, so it is held
  // to the same curriculum boundary as anything else the tutor writes.
  const scopeCheck = inspectTutorReply(mark.correctedText, params.scope);

  if (scopeCheck.verdict === "out-of-scope") {
    return {
      mark: {
        ...mark,
        // Keep the marks and the encouragement; drop the unverified rewrite.
        correctedText: params.submission,
        corrections: [],
        nextStep: mark.nextStep,
      },
      needsReview: true,
      reviewReason: `Correction used unseen vocabulary: ${scopeCheck.unknownWords.join(", ")}`,
    };
  }

  if (mark.uncertain) {
    return { mark, needsReview: true, reviewReason: "The marker reported low confidence." };
  }

  return { mark, needsReview: false };
}

export async function markSpeaking(params: {
  target: string;
  transcript: string;
  scope: CurriculumScope;
}): Promise<MarkResult<SpeakingMark>> {
  const system = buildSpeakingMarkerPrompt({
    target: params.target,
    transcript: params.transcript,
    scope: params.scope,
  });

  const mark = await completeJson({
    system,
    turns: [{ role: "user", content: `Transcript: ${params.transcript}` }],
    schema: SpeakingMarkSchema,
  });

  if (mark.uncertain || params.transcript.trim().length === 0) {
    return {
      mark,
      needsReview: true,
      reviewReason: "The recording was too unclear to score reliably.",
    };
  }

  return { mark, needsReview: false };
}

/** Overall 0–1 score for a speaking attempt, weighted towards accuracy. */
export function speakingScore(mark: SpeakingMark): number {
  return mark.accuracy * 0.6 + mark.fluency * 0.25 + mark.confidence * 0.15;
}
