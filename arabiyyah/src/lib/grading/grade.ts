import { diagnose, normalizeArabic, similarity, type Discrepancy } from "@/lib/arabic/normalize";
import type { Exercise } from "@/lib/curriculum/schema";

/**
 * Deterministic marking.
 *
 * Everything that can be marked without a model is marked without a model:
 * it is instant, free, reproducible, and — unlike an LLM — it cannot decide on
 * a whim that a correct answer is wrong. Only open writing and speaking tasks
 * are handed to the AI (see `lib/ai/`), and even those are given the
 * deterministic verdict as a starting point where one exists.
 */

export type ExerciseResponse =
  | { kind: "text"; value: string }
  | { kind: "choice"; index: number }
  | { kind: "ordering"; tokens: string[] }
  | { kind: "pairs"; pairs: { left: string; right: string }[] };

export interface GradedAnswer {
  correct: boolean;
  /** Right word, wrong form — retrieved but not yet precise. */
  nearMiss: boolean;
  /** 0–1. Partial credit is real for ordering and matching tasks. */
  score: number;
  discrepancies: Discrepancy[];
  /** Student-facing message, written in the platform's teaching voice. */
  feedback: string;
  /** The answer as the book would write it. */
  canonical: string;
  /** True when marking needs a model (open writing/speaking). */
  requiresAiReview: boolean;
}

/**
 * Encouraging phrasing, per the platform's teaching rules: the tutor never says
 * "wrong". Feedback names the specific gap so the next attempt has somewhere to
 * go.
 */
const DISCREPANCY_FEEDBACK: Record<Discrepancy, string> = {
  harakat: "The letters are right — check your harakat.",
  hamza: "Very close. Look again at the hamza.",
  "ta-marbuta": "Nearly there — this word ends in ة, not ه.",
  "alif-maqsura": "Almost — this one ends in ى, not ي.",
  "word-order": "Every word is correct; the order needs a change.",
  spelling: "Close. Compare your spelling letter by letter.",
};

function textAnswerOf(exercise: Exercise): { accepted: string[]; canonical: string } | null {
  switch (exercise.kind) {
    case "translate-to-arabic":
    case "translate-to-english":
    case "fill-blank":
    case "listen-and-type":
    case "dialogue-response":
      return exercise.answer;
    default:
      return null;
  }
}

function gradeText(attempt: string, accepted: string[], canonical: string): GradedAnswer {
  const trimmed = attempt.trim();
  if (trimmed.length === 0) {
    return {
      correct: false,
      nearMiss: false,
      score: 0,
      discrepancies: [],
      feedback: "Have a go — even a partial answer is worth writing down.",
      canonical,
      requiresAiReview: false,
    };
  }

  // Exact match against any accepted form, before any folding.
  if (accepted.some((a) => a.trim().normalize("NFC") === trimmed.normalize("NFC"))) {
    return {
      correct: true,
      nearMiss: false,
      score: 1,
      discrepancies: [],
      feedback: "Exactly right, harakat and all.",
      canonical,
      requiresAiReview: false,
    };
  }

  const normalizedAttempt = normalizeArabic(trimmed);
  const matched = accepted.find((a) => normalizeArabic(a) === normalizedAttempt);

  if (matched) {
    // Correct word, imprecise form. Accepted, but the gap is named.
    const discrepancies = diagnose(trimmed, matched);
    const onlyHarakat = discrepancies.length === 1 && discrepancies[0] === "harakat";
    return {
      correct: true,
      nearMiss: discrepancies.length > 0,
      score: onlyHarakat ? 0.9 : 0.95,
      discrepancies,
      feedback:
        discrepancies.length === 0
          ? "Correct."
          : `Correct. ${DISCREPANCY_FEEDBACK[discrepancies[0] as Discrepancy]}`,
      canonical,
      requiresAiReview: false,
    };
  }

  // Not a match — find the closest accepted answer to explain the difference.
  let closest = accepted[0] ?? canonical;
  let best = 0;
  for (const candidate of accepted) {
    const score = similarity(normalizeArabic(candidate), normalizedAttempt);
    if (score > best) {
      best = score;
      closest = candidate;
    }
  }

  const discrepancies = diagnose(trimmed, closest);
  const nearMiss = best >= 0.8;

  return {
    correct: false,
    nearMiss,
    score: nearMiss ? 0.4 : 0,
    discrepancies,
    feedback: nearMiss
      ? `Very close. ${DISCREPANCY_FEEDBACK[discrepancies[0] ?? "spelling"]}`
      : "Not quite yet — let's work through it together.",
    canonical,
    requiresAiReview: false,
  };
}

/** Mark a response. Pure and synchronous for every closed exercise type. */
export function gradeExercise(exercise: Exercise, response: ExerciseResponse): GradedAnswer {
  switch (exercise.kind) {
    case "multiple-choice": {
      if (response.kind !== "choice") return mismatch(exercise);
      const correct = response.index === exercise.correctIndex;
      const canonical = exercise.options[exercise.correctIndex] ?? "";
      return {
        correct,
        nearMiss: false,
        score: correct ? 1 : 0,
        discrepancies: [],
        feedback: correct ? "That's the one." : "Not that one — read the options once more.",
        canonical,
        requiresAiReview: false,
      };
    }

    case "arrange-sentence": {
      if (response.kind !== "ordering") return mismatch(exercise);
      const expected = exercise.tokens;
      const attempt = response.tokens;
      const correct =
        attempt.length === expected.length &&
        attempt.every((t, i) => normalizeArabic(t) === normalizeArabic(expected[i] ?? ""));

      // Partial credit: how many tokens sit in the right place.
      const inPlace = attempt.filter(
        (t, i) => i < expected.length && normalizeArabic(t) === normalizeArabic(expected[i] ?? ""),
      ).length;
      const score = expected.length === 0 ? 0 : inPlace / expected.length;

      return {
        correct,
        nearMiss: !correct && score >= 0.6,
        score,
        discrepancies: correct ? [] : ["word-order"],
        feedback: correct
          ? "Perfect word order."
          : score >= 0.6
            ? "Most of it is in place — one or two words need moving."
            : "Let's rebuild it: start with the word that opens the sentence.",
        canonical: expected.join(" "),
        requiresAiReview: false,
      };
    }

    case "match-pairs": {
      if (response.kind !== "pairs") return mismatch(exercise);
      const expected = new Map(
        exercise.pairs.map((p) => [normalizeArabic(p.left), normalizeArabic(p.right)]),
      );
      const matched = response.pairs.filter(
        (p) => expected.get(normalizeArabic(p.left)) === normalizeArabic(p.right),
      ).length;
      const score = exercise.pairs.length === 0 ? 0 : matched / exercise.pairs.length;
      const correct = matched === exercise.pairs.length;

      return {
        correct,
        nearMiss: !correct && score >= 0.6,
        score,
        discrepancies: [],
        feedback: correct
          ? "All matched."
          : `${matched} of ${exercise.pairs.length} matched. Look again at the rest.`,
        canonical: exercise.pairs.map((p) => `${p.left} → ${p.right}`).join(", "),
        requiresAiReview: false,
      };
    }

    case "speak":
      // Pronunciation is scored from audio by the speech pipeline.
      return {
        correct: false,
        nearMiss: false,
        score: 0,
        discrepancies: [],
        feedback: "Recording received — listening now.",
        canonical: exercise.target,
        requiresAiReview: true,
      };

    case "write":
      // Open writing is marked against the rubric by the AI marker.
      return {
        correct: false,
        nearMiss: false,
        score: 0,
        discrepancies: [],
        feedback: "Answer received — marking against the lesson's criteria.",
        canonical: exercise.modelAnswer ?? "",
        requiresAiReview: true,
      };

    default: {
      const answer = textAnswerOf(exercise);
      if (!answer || response.kind !== "text") return mismatch(exercise);
      return gradeText(response.value, answer.accepted, answer.canonical);
    }
  }
}

/** The UI sent a response shape this exercise cannot use. */
function mismatch(exercise: Exercise): GradedAnswer {
  return {
    correct: false,
    nearMiss: false,
    score: 0,
    discrepancies: [],
    feedback: "That answer didn't come through — please try again.",
    canonical: "",
    requiresAiReview: false,
  };
}

/** Aggregate a set of graded answers into a quiz or homework result. */
export function summariseAttempt(results: GradedAnswer[]): {
  score: number;
  correct: number;
  total: number;
  percentage: number;
} {
  const total = results.length;
  const correct = results.filter((r) => r.correct).length;
  const score = results.reduce((sum, r) => sum + r.score, 0);
  return {
    score,
    correct,
    total,
    percentage: total === 0 ? 0 : Math.round((score / total) * 100),
  };
}
