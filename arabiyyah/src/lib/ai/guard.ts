import { checkScope, type CurriculumScope } from "@/lib/curriculum/scope";

/**
 * Output guard.
 *
 * The system prompt asks the model to stay inside the curriculum. This module
 * checks whether it did. The distinction matters: a prompt is a request, and a
 * request that is honoured 98% of the time still means a student meets unseen
 * grammar roughly once an hour. Every tutor reply is therefore verified against
 * the student's actual lexicon before it is accepted.
 */

export type GuardVerdict = "ok" | "out-of-scope" | "needs-review";

export interface GuardResult {
  verdict: GuardVerdict;
  /** Arabic words in the reply that the book has not introduced. */
  unknownWords: string[];
  /** True when the model flagged its own uncertainty with `[check]`. */
  selfFlagged: boolean;
  /** Reply with any `[check]` markers removed, safe to show. */
  text: string;
}

/**
 * Tolerance for unknown words.
 *
 * Zero tolerance is wrong in practice: transliterated names ("Sarah"), numerals
 * and the odd inflected form the lexicon does not list would all trip it, and a
 * tutor that refuses to speak is worse than one that occasionally uses a
 * predictable inflection. One unknown token in a reply is treated as noise; two
 * or more is treated as the model wandering off the curriculum.
 */
const UNKNOWN_WORD_TOLERANCE = 1;

const CHECK_MARKER = /\[check\]\s*/gi;

export function inspectTutorReply(text: string, scope: CurriculumScope): GuardResult {
  const selfFlagged = /\[check\]/i.test(text);
  const cleaned = text.replace(CHECK_MARKER, "").trim();

  const { unknownWords } = checkScope(cleaned, scope);

  let verdict: GuardVerdict = "ok";
  if (unknownWords.length > UNKNOWN_WORD_TOLERANCE) verdict = "out-of-scope";
  else if (selfFlagged) verdict = "needs-review";

  return { verdict, unknownWords, selfFlagged, text: cleaned };
}

/**
 * The corrective turn sent back to the model after an out-of-scope reply.
 *
 * Naming the offending words specifically works far better than repeating the
 * boundary rule — the model can see exactly what to remove.
 */
export function buildScopeCorrection(unknownWords: string[]): string {
  return [
    `Your reply used Arabic the student has not been taught: ${unknownWords.join(", ")}.`,
    `Rewrite it using only the vocabulary listed in your instructions.`,
    `Keep the same teaching intent — the same question, the same correction — just expressed with words the student knows.`,
    `Do not mention this correction to the student.`,
  ].join(" ");
}

/**
 * Shown when a reply cannot be brought back into scope after a retry. Failing
 * closed keeps the platform's promise intact: better a dull turn than one that
 * teaches material from thirty pages ahead.
 */
export const SAFE_FALLBACK_REPLY =
  "Let's stay with what we've covered so far. Try answering the last question again — " +
  "use the words from this lesson, and take your time.";

export interface ReviewFlag {
  reason: "out-of-scope" | "self-flagged";
  unknownWords: string[];
  excerpt: string;
  lessonId: string | undefined;
  createdAt: Date;
}

/**
 * Build a record for the curriculum reviewer queue.
 *
 * Guard trips are a curriculum signal as much as a model one: a word the tutor
 * reaches for repeatedly is often a word the lesson genuinely needs, and these
 * flags are how that reaches the people who maintain the content.
 */
export function buildReviewFlag(result: GuardResult, scope: CurriculumScope): ReviewFlag | null {
  if (result.verdict === "ok") return null;
  return {
    reason: result.verdict === "out-of-scope" ? "out-of-scope" : "self-flagged",
    unknownWords: result.unknownWords,
    excerpt: result.text.slice(0, 280),
    lessonId: scope.currentLesson?.id,
    createdAt: new Date(),
  };
}
