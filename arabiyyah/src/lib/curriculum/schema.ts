import { z } from "zod";

/**
 * The curriculum schema is the contract between the textbook and the app.
 *
 * Two rules drive every design decision here:
 *
 *  1. Nothing reaches a student that cannot be traced back to a page of the
 *     book. Every teachable unit therefore carries a `page` (or `pages`) and a
 *     `sourceStatus` describing how confident we are in that provenance.
 *  2. The AI tutor must be able to compute, cheaply and exactly, the set of
 *     material a student has been taught. Ordering is explicit (`order`) and
 *     prerequisites are declared, so scope is a pure function of the data.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Stable, human-readable identifier, e.g. `aby-1.u1.l01.vocab.ustadh`. */
export const IdSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, "ids are lowercase dot/dash separated slugs");

/**
 * How much we trust the provenance of a piece of content.
 *
 * - `verified`    — transcribed from the book and checked by a human reviewer.
 * - `draft`       — transcribed but not yet reviewed.
 * - `placeholder` — written by us to exercise the platform before the real
 *                   book has been ingested. Never cited to a student as if it
 *                   came from the book, and surfaced with a warning banner.
 */
export const SourceStatusSchema = z.enum(["verified", "draft", "placeholder"]);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

export const SkillSchema = z.enum([
  "vocabulary",
  "grammar",
  "listening",
  "speaking",
  "reading",
  "writing",
]);
export type Skill = z.infer<typeof SkillSchema>;

/** 1 (easiest) to 5 (hardest), relative to the student's position in the book. */
export const DifficultySchema = z.number().int().min(1).max(5);

export const GenderSchema = z.enum(["masculine", "feminine", "both"]);

export const PartOfSpeechSchema = z.enum([
  "noun",
  "verb",
  "adjective",
  "pronoun",
  "preposition",
  "particle",
  "adverb",
  "phrase",
  "number",
]);

/** A page or page range in the printed book. */
export const PageRefSchema = z
  .object({
    start: z.number().int().positive(),
    end: z.number().int().positive().optional(),
  })
  .refine((p) => p.end === undefined || p.end >= p.start, {
    message: "page range end must be >= start",
  });
export type PageRef = z.infer<typeof PageRefSchema>;

/**
 * An Arabic string in its three student-facing forms. Keeping these together
 * means no screen ever has to guess at vocalisation or transliteration.
 */
export const ArabicTextSchema = z.object({
  /** Unvocalised script, as it appears in running text. */
  arabic: z.string().min(1),
  /** Fully vocalised (with harakat) — what beginners read. */
  harakat: z.string().min(1),
  /** Romanisation used consistently across the platform. */
  transliteration: z.string().min(1),
  english: z.string().min(1),
  /** Path within the audio bucket, e.g. `aby-1/l01/greeting.mp3`. */
  audio: z.string().optional(),
});
export type ArabicText = z.infer<typeof ArabicTextSchema>;

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

export const VocabularyEntrySchema = z.object({
  id: IdSchema,
  arabic: z.string().min(1),
  harakat: z.string().min(1),
  transliteration: z.string().min(1),
  english: z.string().min(1),
  /** Broken or sound plural, vocalised. Absent for words with no plural. */
  plural: z.string().optional(),
  gender: GenderSchema.optional(),
  partOfSpeech: PartOfSpeechSchema,
  /** Root letters, e.g. `["ك","ت","ب"]`. Powers "related words". */
  root: z.array(z.string()).optional(),
  audio: z.string().optional(),
  example: ArabicTextSchema.optional(),
  /** Ids of other vocabulary entries a student should meet alongside this one. */
  related: z.array(IdSchema).default([]),
  page: PageRefSchema,
  tags: z.array(z.string()).default([]),
  sourceStatus: SourceStatusSchema,
});
export type VocabularyEntry = z.infer<typeof VocabularyEntrySchema>;

// ---------------------------------------------------------------------------
// Grammar
// ---------------------------------------------------------------------------

export const GrammarRuleSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  /** One-sentence statement of the rule, as a student would recite it. */
  rule: z.string().min(1),
  /** Step-by-step teaching text. Rendered as sequential cards, not a wall. */
  explanation: z.array(z.string().min(1)).min(1),
  examples: z.array(ArabicTextSchema).min(1),
  /** Common learner errors, used by the tutor to anticipate mistakes. */
  pitfalls: z.array(z.string()).default([]),
  /** Grammar rules that must be understood first. */
  prerequisites: z.array(IdSchema).default([]),
  page: PageRefSchema,
  sourceStatus: SourceStatusSchema,
});
export type GrammarRule = z.infer<typeof GrammarRuleSchema>;

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

export const ConversationTurnSchema = ArabicTextSchema.extend({
  /** Display name of the speaker, e.g. `خالد`. */
  speaker: z.string().min(1),
});

export const ConversationSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  situation: z.string().min(1),
  participants: z.array(z.string().min(1)).min(2),
  turns: z.array(ConversationTurnSchema).min(2),
  /** Speaker names the student may take over in Dialogue Mode. */
  playableRoles: z.array(z.string().min(1)).min(1),
  page: PageRefSchema,
  sourceStatus: SourceStatusSchema,
});
export type Conversation = z.infer<typeof ConversationSchema>;

// ---------------------------------------------------------------------------
// Exercises
// ---------------------------------------------------------------------------

const ExerciseBaseSchema = z.object({
  id: IdSchema,
  skill: SkillSchema,
  difficulty: DifficultySchema,
  /** Shown before the student answers. Ordered weakest hint first. */
  hints: z.array(z.string()).default([]),
  /** Shown after answering, whether right or wrong. */
  explanation: z.string().optional(),
  /** Vocabulary/grammar ids this exercise drills. Drives weak-area analytics. */
  targets: z.array(IdSchema).default([]),
  page: PageRefSchema,
  sourceStatus: SourceStatusSchema,
});

/**
 * Answer matching is deliberately declarative. `accepted` holds every form a
 * marker should treat as correct before normalisation; the grader additionally
 * strips harakat and normalises alif/ya/ta-marbuta variants (see
 * `lib/grading/arabic.ts`), so entries here need only cover genuine
 * alternatives of wording.
 */
const AnswerSchema = z.object({
  accepted: z.array(z.string().min(1)).min(1),
  /** Canonical answer shown in feedback and in teacher exports. */
  canonical: z.string().min(1),
});

export const ExerciseSchema = z.discriminatedUnion("kind", [
  ExerciseBaseSchema.extend({
    kind: z.literal("translate-to-arabic"),
    prompt: z.string().min(1),
    answer: AnswerSchema,
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("translate-to-english"),
    prompt: z.string().min(1),
    answer: AnswerSchema,
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("fill-blank"),
    /** Use `___` to mark the gap. */
    prompt: z.string().min(1).includes("___"),
    answer: AnswerSchema,
  }),
  // `correctIndex` is bounds-checked in `validate.ts` rather than with a
  // `.refine()` here: a refinement would make this member a ZodEffects, which
  // `discriminatedUnion` cannot introspect.
  ExerciseBaseSchema.extend({
    kind: z.literal("multiple-choice"),
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    correctIndex: z.number().int().min(0),
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("match-pairs"),
    prompt: z.string().min(1),
    pairs: z.array(z.object({ left: z.string().min(1), right: z.string().min(1) })).min(2),
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("arrange-sentence"),
    prompt: z.string().min(1),
    /** Correct word order. The UI shuffles a copy for the student. */
    tokens: z.array(z.string().min(1)).min(2),
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("listen-and-type"),
    /** Audio path in the bucket; falls back to TTS of `answer.canonical`. */
    audio: z.string().optional(),
    prompt: z.string().min(1),
    answer: AnswerSchema,
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("speak"),
    prompt: z.string().min(1),
    /** What the student is expected to say, vocalised. */
    target: z.string().min(1),
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("write"),
    prompt: z.string().min(1),
    /** Marking criteria handed to the AI grader alongside the rubric prompt. */
    rubric: z.array(z.string().min(1)).min(1),
    /** Optional model answer. Never shown before the student attempts. */
    modelAnswer: z.string().optional(),
  }),
  ExerciseBaseSchema.extend({
    kind: z.literal("dialogue-response"),
    /** The tutor says this; the student replies. */
    prompt: z.string().min(1),
    answer: AnswerSchema,
  }),
]);
export type Exercise = z.infer<typeof ExerciseSchema>;
export type ExerciseKind = Exercise["kind"];

// ---------------------------------------------------------------------------
// Lesson
// ---------------------------------------------------------------------------

export const LessonSchema = z.object({
  id: IdSchema,
  bookId: IdSchema,
  unitId: IdSchema,
  chapter: z.string().min(1),
  /** URL segment, unique within a book. */
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/, "slug must be kebab-case"),
  /** Position in the book. Defines "previously learnt" for the whole app. */
  order: z.number().int().positive(),
  title: z.object({ arabic: z.string().min(1), english: z.string().min(1) }),
  pages: PageRefSchema,
  objectives: z.array(z.string().min(1)).min(1),
  estimatedMinutes: z.number().int().positive(),
  difficulty: DifficultySchema,
  /** Lesson ids that should be completed first. */
  prerequisites: z.array(IdSchema).default([]),

  /** Teaching text for the Learn tab, rendered one card at a time. */
  introduction: z.array(z.string().min(1)).min(1),

  vocabulary: z.array(VocabularyEntrySchema).default([]),
  grammar: z.array(GrammarRuleSchema).default([]),
  conversations: z.array(ConversationSchema).default([]),
  exercises: z.array(ExerciseSchema).default([]),

  /** Exercise ids, drawn from `exercises`, that make up each mode. */
  quiz: z.array(IdSchema).default([]),
  homework: z.array(IdSchema).default([]),

  sourceStatus: SourceStatusSchema,
  /** Free-form notes for curriculum reviewers. Never shown to students. */
  reviewNotes: z.array(z.string()).default([]),
});
export type Lesson = z.infer<typeof LessonSchema>;

// ---------------------------------------------------------------------------
// Book
// ---------------------------------------------------------------------------

export const UnitSchema = z.object({
  id: IdSchema,
  title: z.object({ arabic: z.string().min(1), english: z.string().min(1) }),
  order: z.number().int().positive(),
  description: z.string().min(1),
});
export type Unit = z.infer<typeof UnitSchema>;

export const BookSchema = z.object({
  id: IdSchema,
  title: z.object({ arabic: z.string().min(1), english: z.string().min(1) }),
  /** e.g. "Book 1", used in breadcrumbs. */
  volume: z.string().min(1),
  level: z.enum(["beginner", "intermediate", "advanced"]),
  publisher: z.string().min(1),
  edition: z.string().optional(),
  units: z.array(UnitSchema).min(1),
  /** Total pages in the printed volume, used for the "book position" gauge. */
  totalPages: z.number().int().positive(),
});
export type Book = z.infer<typeof BookSchema>;

/** A book plus every lesson belonging to it, sorted by `order`. */
export interface LoadedBook {
  book: Book;
  lessons: Lesson[];
}

/** The complete curriculum available to a deployment. */
export interface Curriculum {
  books: LoadedBook[];
}
