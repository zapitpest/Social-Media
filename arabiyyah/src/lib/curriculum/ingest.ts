import { z } from "zod";

import { stripHarakat } from "@/lib/arabic/normalize";
import { transliterate } from "@/lib/arabic/transliterate";

import { LessonSchema, type Lesson, type SourceStatus } from "./schema";

/**
 * Curriculum ingestion.
 *
 * The pipeline has three stages, and this module is the second:
 *
 *   1. **Transcription** — a human (optionally assisted by OCR) types the book
 *      into page-by-page "blocks". This stage is deliberately not automated
 *      end-to-end: a mis-OCR'd harakat is a pronunciation error taught to every
 *      student who uses the platform.
 *   2. **Ingestion** (here) — blocks become validated lesson JSON. Ids are
 *      derived, page references are carried through from the transcription, and
 *      anything the transcriber left blank is either filled mechanically or
 *      reported as needing human attention.
 *   3. **Review** — a second reader checks the generated lesson and promotes
 *      its `sourceStatus` from `draft` to `verified`.
 *
 * Ingestion never invents content. If a field cannot be derived from what was
 * transcribed, it is reported, not guessed.
 */

// ---------------------------------------------------------------------------
// Transcription format
// ---------------------------------------------------------------------------

const TranscribedArabicSchema = z.object({
  harakat: z.string().min(1),
  english: z.string().min(1),
  /** Optional: derived from `harakat` when omitted. */
  arabic: z.string().optional(),
  transliteration: z.string().optional(),
  audio: z.string().optional(),
});

export const BlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("lesson-heading"),
    arabic: z.string().min(1),
    english: z.string().min(1),
    unitId: z.string().min(1),
    chapter: z.string().min(1),
    order: z.number().int().positive(),
    slug: z.string().optional(),
    estimatedMinutes: z.number().int().positive().optional(),
    difficulty: z.number().int().min(1).max(5).optional(),
    prerequisites: z.array(z.string()).optional(),
  }),
  z.object({ type: z.literal("objective"), text: z.string().min(1) }),
  z.object({ type: z.literal("introduction"), text: z.string().min(1) }),
  z.object({
    type: z.literal("vocabulary"),
    /** Short slug for the id, e.g. `ustadh`. Derived from the word if omitted. */
    key: z.string().optional(),
    harakat: z.string().min(1),
    english: z.string().min(1),
    transliteration: z.string().optional(),
    plural: z.string().optional(),
    gender: z.enum(["masculine", "feminine", "both"]).optional(),
    partOfSpeech: z
      .enum([
        "noun",
        "verb",
        "adjective",
        "pronoun",
        "preposition",
        "particle",
        "adverb",
        "phrase",
        "number",
      ])
      .optional(),
    example: TranscribedArabicSchema.optional(),
    tags: z.array(z.string()).optional(),
  }),
  z.object({
    type: z.literal("grammar"),
    key: z.string().optional(),
    title: z.string().min(1),
    rule: z.string().min(1),
    explanation: z.array(z.string().min(1)).min(1),
    examples: z.array(TranscribedArabicSchema).min(1),
    pitfalls: z.array(z.string()).optional(),
    prerequisites: z.array(z.string()).optional(),
  }),
  z.object({
    type: z.literal("dialogue"),
    key: z.string().optional(),
    title: z.string().min(1),
    situation: z.string().min(1),
    turns: z.array(TranscribedArabicSchema.extend({ speaker: z.string().min(1) })).min(2),
    playableRoles: z.array(z.string()).optional(),
  }),
  z.object({
    type: z.literal("exercise"),
    key: z.string().optional(),
    kind: z.string().min(1),
    skill: z.enum(["vocabulary", "grammar", "listening", "speaking", "reading", "writing"]),
    difficulty: z.number().int().min(1).max(5).optional(),
    prompt: z.string().min(1),
    /** Accepted answers, first one canonical. */
    answers: z.array(z.string()).optional(),
    options: z.array(z.string()).optional(),
    correctIndex: z.number().int().min(0).optional(),
    pairs: z.array(z.object({ left: z.string(), right: z.string() })).optional(),
    tokens: z.array(z.string()).optional(),
    target: z.string().optional(),
    rubric: z.array(z.string()).optional(),
    modelAnswer: z.string().optional(),
    hints: z.array(z.string()).optional(),
    explanation: z.string().optional(),
    /** Set to include this exercise in the lesson quiz or homework. */
    sets: z.array(z.enum(["quiz", "homework"])).optional(),
  }),
]);
export type Block = z.infer<typeof BlockSchema>;

export const PageSchema = z.object({
  page: z.number().int().positive(),
  blocks: z.array(BlockSchema),
});

export const TranscriptionBundleSchema = z.object({
  bookId: z.string().min(1),
  /** Applied to everything generated from this bundle. */
  sourceStatus: z.enum(["verified", "draft", "placeholder"]).default("draft"),
  pages: z.array(PageSchema).min(1),
});
export type TranscriptionBundle = z.infer<typeof TranscriptionBundleSchema>;

// ---------------------------------------------------------------------------
// Ingestion
// ---------------------------------------------------------------------------

export interface IngestNote {
  severity: "error" | "warning" | "info";
  page: number;
  message: string;
}

export interface IngestResult {
  lessons: Lesson[];
  notes: IngestNote[];
  ok: boolean;
}

/** Latin slug from an Arabic word, for readable ids. */
function slugFromArabic(text: string, fallback: string): string {
  const romanised = transliterate(stripHarakat(text))
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return romanised.length > 0 ? romanised.slice(0, 32) : fallback;
}

function slugFromEnglish(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Exercise kinds the transcription format can express. */
const EXERCISE_KINDS = new Set([
  "translate-to-arabic",
  "translate-to-english",
  "fill-blank",
  "multiple-choice",
  "match-pairs",
  "arrange-sentence",
  "listen-and-type",
  "speak",
  "write",
  "dialogue-response",
]);

interface LessonAccumulator {
  heading: Extract<Block, { type: "lesson-heading" }>;
  firstPage: number;
  lastPage: number;
  objectives: string[];
  introduction: string[];
  vocabulary: unknown[];
  grammar: unknown[];
  conversations: unknown[];
  exercises: unknown[];
  quiz: string[];
  homework: string[];
}

/**
 * Turn a transcription bundle into lessons.
 *
 * Blocks are assigned to whichever lesson heading most recently preceded them,
 * which matches how the book itself is laid out — a heading, then everything
 * belonging to that lesson until the next heading.
 */
export function ingestBundle(bundle: TranscriptionBundle): IngestResult {
  const notes: IngestNote[] = [];
  const accumulators: LessonAccumulator[] = [];
  const sourceStatus: SourceStatus = bundle.sourceStatus;

  let current: LessonAccumulator | null = null;
  let counters = { vocab: 0, grammar: 0, dialogue: 0, exercise: 0 };

  const pages = [...bundle.pages].sort((a, b) => a.page - b.page);

  for (const { page, blocks } of pages) {
    for (const block of blocks) {
      if (block.type === "lesson-heading") {
        current = {
          heading: block,
          firstPage: page,
          lastPage: page,
          objectives: [],
          introduction: [],
          vocabulary: [],
          grammar: [],
          conversations: [],
          exercises: [],
          quiz: [],
          homework: [],
        };
        counters = { vocab: 0, grammar: 0, dialogue: 0, exercise: 0 };
        accumulators.push(current);
        continue;
      }

      if (!current) {
        notes.push({
          severity: "error",
          page,
          message: `A ${block.type} block appears before any lesson heading and was dropped.`,
        });
        continue;
      }

      current.lastPage = Math.max(current.lastPage, page);
      const lessonId = `${bundle.bookId}.${slugFromEnglish(current.heading.english)}`;

      switch (block.type) {
        case "objective":
          current.objectives.push(block.text);
          break;

        case "introduction":
          current.introduction.push(block.text);
          break;

        case "vocabulary": {
          counters.vocab++;
          const key = block.key ?? slugFromArabic(block.harakat, `v${counters.vocab}`);
          if (!block.transliteration) {
            notes.push({
              severity: "warning",
              page,
              message: `Transliteration auto-generated for "${block.harakat}" — needs review.`,
            });
          }
          if (!block.partOfSpeech) {
            notes.push({
              severity: "warning",
              page,
              message: `Part of speech missing for "${block.harakat}"; defaulted to noun.`,
            });
          }
          current.vocabulary.push({
            id: `${lessonId}.v.${key}`,
            arabic: stripHarakat(block.harakat),
            harakat: block.harakat,
            transliteration: block.transliteration ?? transliterate(block.harakat),
            english: block.english,
            plural: block.plural,
            gender: block.gender,
            partOfSpeech: block.partOfSpeech ?? "noun",
            example: block.example ? toArabicText(block.example) : undefined,
            related: [],
            page: { start: page },
            tags: block.tags ?? [],
            sourceStatus,
          });
          break;
        }

        case "grammar": {
          counters.grammar++;
          const key = block.key ?? (slugFromEnglish(block.title) || `g${counters.grammar}`);
          current.grammar.push({
            id: `${lessonId}.g.${key}`,
            title: block.title,
            rule: block.rule,
            explanation: block.explanation,
            examples: block.examples.map(toArabicText),
            pitfalls: block.pitfalls ?? [],
            prerequisites: block.prerequisites ?? [],
            page: { start: page },
            sourceStatus,
          });
          break;
        }

        case "dialogue": {
          counters.dialogue++;
          const key = block.key ?? (slugFromEnglish(block.title) || `c${counters.dialogue}`);
          const speakers = [...new Set(block.turns.map((t) => t.speaker))];
          if (speakers.length < 2) {
            notes.push({
              severity: "error",
              page,
              message: `Dialogue "${block.title}" has fewer than two speakers.`,
            });
          }
          current.conversations.push({
            id: `${lessonId}.c.${key}`,
            title: block.title,
            situation: block.situation,
            participants: speakers,
            playableRoles: block.playableRoles ?? speakers.slice(1),
            turns: block.turns.map((turn) => ({
              ...toArabicText(turn),
              speaker: turn.speaker,
            })),
            page: { start: page },
            sourceStatus,
          });
          break;
        }

        case "exercise": {
          counters.exercise++;
          const key = block.key ?? String(counters.exercise).padStart(2, "0");
          const id = `${lessonId}.e.${key}`;

          if (!EXERCISE_KINDS.has(block.kind)) {
            notes.push({
              severity: "error",
              page,
              message: `Unknown exercise kind "${block.kind}" (id ${id}); block dropped.`,
            });
            break;
          }

          const built = buildExercise({ id, block, page, sourceStatus });
          if ("error" in built) {
            notes.push({ severity: "error", page, message: `${id}: ${built.error}` });
            break;
          }

          current.exercises.push(built.exercise);
          for (const set of block.sets ?? []) {
            if (set === "quiz") current.quiz.push(id);
            if (set === "homework") current.homework.push(id);
          }
          break;
        }
      }
    }
  }

  // Assemble and validate.
  const lessons: Lesson[] = [];
  for (const acc of accumulators) {
    const lessonId = `${bundle.bookId}.${slugFromEnglish(acc.heading.english)}`;

    if (acc.objectives.length === 0) {
      notes.push({
        severity: "error",
        page: acc.firstPage,
        message: `Lesson "${acc.heading.english}" has no objectives; the schema requires at least one.`,
      });
    }
    if (acc.introduction.length === 0) {
      notes.push({
        severity: "error",
        page: acc.firstPage,
        message: `Lesson "${acc.heading.english}" has no introduction text.`,
      });
    }
    if (acc.quiz.length === 0) {
      notes.push({
        severity: "warning",
        page: acc.firstPage,
        message: `Lesson "${acc.heading.english}" has no exercises marked for the quiz.`,
      });
    }

    const candidate = {
      id: lessonId,
      bookId: bundle.bookId,
      unitId: acc.heading.unitId,
      chapter: acc.heading.chapter,
      slug: acc.heading.slug ?? slugFromEnglish(acc.heading.english),
      order: acc.heading.order,
      title: { arabic: acc.heading.arabic, english: acc.heading.english },
      pages: { start: acc.firstPage, end: acc.lastPage },
      objectives: acc.objectives,
      estimatedMinutes: acc.heading.estimatedMinutes ?? estimateMinutes(acc),
      difficulty: acc.heading.difficulty ?? 1,
      prerequisites: acc.heading.prerequisites ?? [],
      introduction: acc.introduction,
      vocabulary: acc.vocabulary,
      grammar: acc.grammar,
      conversations: acc.conversations,
      exercises: acc.exercises,
      quiz: acc.quiz,
      homework: acc.homework,
      sourceStatus,
      reviewNotes:
        sourceStatus === "verified"
          ? []
          : ["Generated by ingestion. A second reader must check it against the book before use."],
    };

    const parsed = LessonSchema.safeParse(candidate);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        notes.push({
          severity: "error",
          page: acc.firstPage,
          message: `${lessonId} → ${issue.path.join(".")}: ${issue.message}`,
        });
      }
      continue;
    }

    lessons.push(parsed.data);
  }

  return {
    lessons,
    notes,
    ok: !notes.some((n) => n.severity === "error"),
  };
}

function toArabicText(input: {
  harakat: string;
  english: string;
  arabic?: string;
  transliteration?: string;
  audio?: string;
}) {
  return {
    arabic: input.arabic ?? stripHarakat(input.harakat),
    harakat: input.harakat,
    transliteration: input.transliteration ?? transliterate(input.harakat),
    english: input.english,
    audio: input.audio,
  };
}

/** Rough study time: a minute per word, three per rule, two per exercise. */
function estimateMinutes(acc: LessonAccumulator): number {
  return Math.max(
    10,
    acc.vocabulary.length + acc.grammar.length * 3 + acc.exercises.length * 2 + acc.conversations.length * 3,
  );
}

type BuiltExercise = { exercise: Record<string, unknown> } | { error: string };

function buildExercise(params: {
  id: string;
  block: Extract<Block, { type: "exercise" }>;
  page: number;
  sourceStatus: SourceStatus;
}): BuiltExercise {
  const { id, block, page, sourceStatus } = params;

  const base = {
    id,
    skill: block.skill,
    difficulty: block.difficulty ?? 2,
    hints: block.hints ?? [],
    explanation: block.explanation,
    targets: [],
    page: { start: page },
    sourceStatus,
  };

  const needsAnswers = [
    "translate-to-arabic",
    "translate-to-english",
    "fill-blank",
    "listen-and-type",
    "dialogue-response",
  ];

  if (needsAnswers.includes(block.kind)) {
    const answers = block.answers ?? [];
    const canonical = answers[0];
    if (!canonical) return { error: `kind "${block.kind}" requires at least one answer` };
    if (block.kind === "fill-blank" && !block.prompt.includes("___")) {
      return { error: "fill-blank prompts must mark the gap with ___" };
    }
    return {
      exercise: {
        ...base,
        kind: block.kind,
        prompt: block.prompt,
        answer: { accepted: answers, canonical },
      },
    };
  }

  switch (block.kind) {
    case "multiple-choice": {
      if (!block.options || block.options.length < 2) {
        return { error: "multiple-choice requires at least two options" };
      }
      if (block.correctIndex === undefined) return { error: "multiple-choice requires correctIndex" };
      return {
        exercise: { ...base, kind: block.kind, prompt: block.prompt, options: block.options, correctIndex: block.correctIndex },
      };
    }
    case "match-pairs": {
      if (!block.pairs || block.pairs.length < 2) return { error: "match-pairs requires at least two pairs" };
      return { exercise: { ...base, kind: block.kind, prompt: block.prompt, pairs: block.pairs } };
    }
    case "arrange-sentence": {
      if (!block.tokens || block.tokens.length < 2) {
        return { error: "arrange-sentence requires at least two tokens" };
      }
      return { exercise: { ...base, kind: block.kind, prompt: block.prompt, tokens: block.tokens } };
    }
    case "speak": {
      if (!block.target) return { error: "speak requires a target phrase" };
      return { exercise: { ...base, kind: block.kind, prompt: block.prompt, target: block.target } };
    }
    case "write": {
      if (!block.rubric || block.rubric.length === 0) return { error: "write requires a rubric" };
      return {
        exercise: {
          ...base,
          kind: block.kind,
          prompt: block.prompt,
          rubric: block.rubric,
          modelAnswer: block.modelAnswer,
        },
      };
    }
    default:
      return { error: `unhandled exercise kind "${block.kind}"` };
  }
}

/** Human-readable ingestion report. */
export function formatNotes(notes: IngestNote[]): string {
  if (notes.length === 0) return "No notes.";
  return notes
    .map((n) => `${n.severity.padEnd(7)} p.${String(n.page).padEnd(4)} ${n.message}`)
    .join("\n");
}
