import type { Exercise, Skill } from "./schema";
import { seededShuffle } from "@/lib/utils";

/**
 * Client-safe projections of curriculum data.
 *
 * Server components can pass anything to client components, and a `correctIndex`
 * that reaches the browser is a `correctIndex` a student can read in devtools.
 * Rather than trusting each screen to remember that, exercises are narrowed
 * here — the client view simply has no field to leak.
 *
 * Answers stay on the server and are compared there (`app/actions.ts`).
 */

interface ClientExerciseBase {
  id: string;
  kind: Exercise["kind"];
  skill: Skill;
  difficulty: number;
  prompt: string;
  hints: string[];
  page: { start: number; end?: number };
}

export type ClientExercise =
  | (ClientExerciseBase & { kind: "translate-to-arabic" | "translate-to-english" | "fill-blank" | "dialogue-response"; expectsArabic: boolean })
  | (ClientExerciseBase & { kind: "listen-and-type"; audio?: string; ttsText?: string })
  | (ClientExerciseBase & { kind: "multiple-choice"; options: string[] })
  | (ClientExerciseBase & { kind: "match-pairs"; left: string[]; right: string[] })
  | (ClientExerciseBase & { kind: "arrange-sentence"; shuffled: string[] })
  | (ClientExerciseBase & { kind: "speak"; target: string })
  | (ClientExerciseBase & { kind: "write"; rubric: string[] });

/**
 * Narrow an exercise for the browser.
 *
 * `seed` keeps shuffles stable across re-renders and reloads — a student who
 * refreshes mid-question should not have the options move under them.
 */
export function toClientExercise(exercise: Exercise, seed = exercise.id): ClientExercise {
  const base: ClientExerciseBase = {
    id: exercise.id,
    kind: exercise.kind,
    skill: exercise.skill,
    difficulty: exercise.difficulty,
    prompt: exercise.prompt,
    hints: exercise.hints,
    page: exercise.page,
  };

  switch (exercise.kind) {
    case "multiple-choice":
      // Options are shown in the book's order; shuffling them would break the
      // "which of these" phrasing some exercises rely on.
      return { ...base, kind: "multiple-choice", options: exercise.options };

    case "match-pairs":
      return {
        ...base,
        kind: "match-pairs",
        left: exercise.pairs.map((p) => p.left),
        right: seededShuffle(
          exercise.pairs.map((p) => p.right),
          `${seed}:right`,
        ),
      };

    case "arrange-sentence":
      return {
        ...base,
        kind: "arrange-sentence",
        shuffled: seededShuffle(exercise.tokens, seed),
      };

    case "speak":
      // The target is the thing the student is asked to say aloud, so it is
      // shown deliberately — this is not a hidden answer.
      return { ...base, kind: "speak", target: exercise.target };

    case "write":
      // The rubric is shown; `modelAnswer` is not.
      return { ...base, kind: "write", rubric: exercise.rubric };

    case "listen-and-type":
      return {
        ...base,
        kind: "listen-and-type",
        audio: exercise.audio,
        // With no recorded audio, the client asks the server to synthesise it.
        // The text itself never crosses the wire.
        ttsText: exercise.audio ? undefined : exercise.id,
      };

    default:
      return {
        ...base,
        kind: exercise.kind,
        // Tells the input which keyboard direction and font to use.
        expectsArabic: exercise.kind !== "translate-to-english",
      };
  }
}

/** Whether an exercise can be answered without leaving the keyboard. */
export function isTypedExercise(kind: Exercise["kind"]): boolean {
  return (
    kind === "translate-to-arabic" ||
    kind === "translate-to-english" ||
    kind === "fill-blank" ||
    kind === "listen-and-type" ||
    kind === "dialogue-response" ||
    kind === "write"
  );
}

export const EXERCISE_LABELS: Record<Exercise["kind"], string> = {
  "translate-to-arabic": "Translate into Arabic",
  "translate-to-english": "Translate into English",
  "fill-blank": "Fill the gap",
  "multiple-choice": "Choose the answer",
  "match-pairs": "Match the pairs",
  "arrange-sentence": "Put the words in order",
  "listen-and-type": "Listen and write",
  speak: "Say it aloud",
  write: "Write your answer",
  "dialogue-response": "Reply",
};
