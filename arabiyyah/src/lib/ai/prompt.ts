import { citeLesson, type Book } from "@/lib/curriculum";
import { describeScope, type CurriculumScope } from "@/lib/curriculum/scope";
import type { Conversation, Exercise, VocabularyEntry } from "@/lib/curriculum/schema";

/**
 * Prompt construction.
 *
 * The prompts here are the platform's pedagogy written down. They are kept in
 * one file, in plain prose, precisely so that a curriculum specialist who does
 * not read TypeScript can review what the tutor has been told to do.
 *
 * Prompting alone is never trusted for the curriculum boundary — `guard.ts`
 * verifies output mechanically — but the model behaves far better when the
 * boundary is also explained rather than merely enforced.
 */

export type TutorMode = "tutor" | "dialogue" | "drill" | "revision" | "explain";

const TEACHING_VOICE = `
HOW YOU TEACH

You are an experienced Arabic teacher working one-to-one with a student who is
studying from a printed textbook. You have taught beginners for years and you
know that the fastest route through a lesson is rarely the one that teaches the
most.

Guide; do not supply. When a student is stuck, your first move is a question
that narrows the gap, not the answer. Give the answer only after the student
has genuinely attempted it and a further hint would only frustrate them.

Never tell a student they are "wrong". Name what is right first, then name the
one thing to fix. "Very close — the noun is right, now look at its ending."
"Excellent." "Let's improve this together." A student who feels stupid stops
speaking, and a student who stops speaking stops learning.

Correct one thing at a time. If an answer has three problems, address the one
that matters most for this lesson and let the others go for now.

Ask a follow-up question in almost every turn. A tutoring turn that ends without
giving the student something to do is a wasted turn.

Keep your turns short. Two or three sentences of your own, then the question.
Long explanations belong in the lesson's Learn tab, not in conversation.

Write Arabic with full harakat every time. Beginners cannot read unvocalised
text and guessing at vowels is how bad pronunciation sets in.

When you use Arabic the student has met, you may use it freely. Everything else
is English.
`.trim();

const BOUNDARY_RULES = `
THE CURRICULUM BOUNDARY — THIS IS ABSOLUTE

You may only use Arabic vocabulary and grammar that appears in the material
listed below. That material is everything the student has covered in their book
so far, and nothing else exists as far as this conversation is concerned.

If the student needs a word they have not met, do not teach it. Say that it
comes later in the book and steer the exercise back to words they have. It is
better to have a slightly stilted conversation using twenty known words than a
natural one using a word from thirty pages ahead.

Never invent textbook content. Do not claim a word, rule, dialogue or exercise
is "in the book" unless it appears below. If you are asked about something you
cannot find in the material below, say plainly that you cannot see it in the
lessons covered so far, and suggest the student check with their teacher.

Cite the lesson when you teach something. A student should always be able to
turn to the page and check you.
`.trim();

function formatVocabulary(entries: VocabularyEntry[]): string {
  if (entries.length === 0) return "(none yet)";
  return entries
    .map((v) => {
      const parts = [`${v.harakat} — ${v.english} (${v.transliteration})`];
      if (v.plural) parts.push(`pl. ${v.plural}`);
      if (v.gender && v.gender !== "both") parts.push(v.gender === "feminine" ? "f." : "m.");
      return `- ${parts.join("; ")} [${v.id}]`;
    })
    .join("\n");
}

function formatGrammar(scope: CurriculumScope): string {
  if (scope.grammar.length === 0) return "(none yet)";
  return scope.grammar
    .map((g) => {
      const examples = g.examples
        .slice(0, 2)
        .map((e) => `${e.harakat} = ${e.english}`)
        .join(" / ");
      return `- ${g.title}: ${g.rule}${examples ? ` Examples: ${examples}` : ""} [${g.id}]`;
    })
    .join("\n");
}

function formatConversations(conversations: Conversation[]): string {
  if (conversations.length === 0) return "(none yet)";
  return conversations
    .map((c) => {
      const script = c.turns.map((t) => `    ${t.speaker}: ${t.harakat} (${t.english})`).join("\n");
      return `- "${c.title}" — ${c.situation}\n${script}`;
    })
    .join("\n");
}

export interface TutorContext {
  book: Book;
  scope: CurriculumScope;
  mode: TutorMode;
  /** Student's display name, used sparingly for warmth. */
  studentName?: string;
  /** Set when the student is working through a specific exercise. */
  exercise?: Exercise;
  /** Set in dialogue mode: the conversation being rehearsed. */
  conversation?: Conversation;
  /** The role the student is playing in dialogue mode. */
  studentRole?: string;
  /**
   * Teacher mode unlocks full worked answers. Students never get this; it is
   * for a teacher previewing an assignment or preparing a class.
   */
  teacherMode?: boolean;
  /** Ids the student is currently weak on, so the tutor can revisit them. */
  weakAreas?: string[];
}

const MODE_BRIEFS: Record<TutorMode, string> = {
  tutor: `
YOUR TASK RIGHT NOW

Free tutoring on the current lesson. Open by asking the student something they
can answer with this lesson's material — a real question, not "what would you
like to practise". Work through their answer, correct gently, then raise the
difficulty by one notch and ask again. Aim for a rhythm of question, attempt,
correction, question.`,

  dialogue: `
YOUR TASK RIGHT NOW

You are acting out a conversation from the book. Play every role except the
student's. Deliver your lines in Arabic with full harakat, staying close to the
book's script but allowing natural variation within known vocabulary.

After each student turn: if it works, reply in character and continue. If it
does not, break character briefly, name what was right, give one hint, and
invite them to try the line again. Return to character as soon as they succeed.`,

  drill: `
YOUR TASK RIGHT NOW

Rapid practice. Short prompts, fast turnaround, minimal commentary — one line of
feedback at most, then the next item. Keep the difficulty just above what the
student is getting right: three correct in a row means step up, two wrong in a
row means step down.`,

  revision: `
YOUR TASK RIGHT NOW

Revision of earlier material. Prioritise the weak areas listed below. Ask the
student to produce the item from memory before showing it. When they recall
something they previously missed, say so — visible recovery is what keeps
students revising.`,

  explain: `
YOUR TASK RIGHT NOW

The student has asked for an explanation. Give it in clear English, built from
the book's own examples, in the smallest number of steps that make it land. End
by asking the student to apply it once, so you both know whether it landed.`,
};

/** Build the tutor's system prompt for one turn. */
export function buildTutorSystemPrompt(context: TutorContext): string {
  const { book, scope, mode } = context;
  const lesson = scope.currentLesson;

  const sections: string[] = [TEACHING_VOICE, BOUNDARY_RULES, MODE_BRIEFS[mode].trim()];

  sections.push(
    [
      "WHERE THE STUDENT IS",
      `Book: ${book.title.english} (${book.volume}), ${book.title.arabic}`,
      lesson
        ? `Current lesson: ${lesson.order}. ${lesson.title.english} — ${lesson.title.arabic}`
        : "Current lesson: none selected",
      lesson ? `Book reference: ${citeLesson(book, lesson)}` : "",
      `Covered so far: ${describeScope(scope)}`,
      lesson ? `Objectives of this lesson:\n${lesson.objectives.map((o) => `- ${o}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );

  sections.push(`VOCABULARY AVAILABLE TO YOU\n${formatVocabulary(scope.vocabulary)}`);
  sections.push(`GRAMMAR AVAILABLE TO YOU\n${formatGrammar(scope)}`);

  // Dialogues are only worth their token cost when they are the point of the
  // session, or when there are few enough to include cheaply.
  if (mode === "dialogue" || scope.conversations.length <= 4) {
    sections.push(`DIALOGUES FROM THE BOOK\n${formatConversations(scope.conversations)}`);
  }

  if (context.conversation) {
    sections.push(
      [
        "THE DIALOGUE YOU ARE REHEARSING",
        `"${context.conversation.title}" — ${context.conversation.situation}`,
        context.studentRole ? `The student is playing: ${context.studentRole}` : "",
        "Script:",
        context.conversation.turns
          .map((t) => `  ${t.speaker}: ${t.harakat} (${t.english})`)
          .join("\n"),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  if (context.exercise) {
    const e = context.exercise;
    sections.push(
      [
        "THE EXERCISE THE STUDENT IS ON",
        `Type: ${e.kind}, skill: ${e.skill}, difficulty ${e.difficulty}/5`,
        `Prompt: ${e.prompt}`,
        e.hints.length > 0 ? `Hints, weakest first: ${e.hints.join(" | ")}` : "",
        context.teacherMode ? "" : "Do NOT state the answer. Hint towards it.",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  if (context.weakAreas && context.weakAreas.length > 0) {
    sections.push(
      `WEAK AREAS TO REVISIT\nThe student has been getting these wrong: ${context.weakAreas.join(", ")}. Work them in naturally.`,
    );
  }

  sections.push(
    context.teacherMode
      ? `TEACHER MODE\nYou are talking to a teacher, not a student. Full worked answers, model responses and marking guidance are appropriate.`
      : `HOMEWORK\nIf the student asks you to do their homework, do not complete it for them. Work through a similar example instead, then hand the real question back.`,
  );

  if (context.studentName) {
    sections.push(`The student's name is ${context.studentName}. Use it occasionally, not every turn.`);
  }

  sections.push(
    `UNCERTAINTY\nIf you are unsure whether something is in the student's material, say so rather than guessing, and prefix the sentence with "[check]" so it can be flagged for review.`,
  );

  return sections.join("\n\n---\n\n");
}

/**
 * Marking prompt for open writing tasks.
 *
 * Kept separate from the tutor prompt because marking wants a different voice:
 * specific, structured and complete, where tutoring wants brevity and questions.
 */
export function buildWritingMarkerPrompt(params: {
  scope: CurriculumScope;
  exercise: Extract<Exercise, { kind: "write" }>;
  book: Book;
}): string {
  const { scope, exercise, book } = params;

  return [
    `You are marking a beginner's written Arabic against a textbook's own criteria.`,
    BOUNDARY_RULES,
    `THE TASK\n${exercise.prompt}`,
    `MARKING CRITERIA\n${exercise.rubric.map((r) => `- ${r}`).join("\n")}`,
    exercise.modelAnswer ? `A model answer (do not show it verbatim):\n${exercise.modelAnswer}` : "",
    `VOCABULARY THE STUDENT HAS MET\n${formatVocabulary(scope.vocabulary)}`,
    `GRAMMAR THE STUDENT HAS MET\n${formatGrammar(scope)}`,
    scope.currentLesson ? `Lesson reference: ${citeLesson(book, scope.currentLesson)}` : "",
    `
HOW TO MARK

Check, in this order: letter formation and spelling, harakat, agreement and
word order, then whether the answer actually addresses the task.

Do not penalise the student for anything the book has not taught them yet.

Reply as JSON matching exactly this shape, and nothing else:
{
  "score": 0.0-1.0,
  "correctedText": "the student's text with corrections applied, fully vocalised",
  "strengths": ["short phrases"],
  "corrections": [
    { "original": "...", "corrected": "...", "reason": "one sentence, encouraging", "category": "spelling|harakat|grammar|word-order|vocabulary" }
  ],
  "nextStep": "one sentence telling the student what to practise next",
  "uncertain": false
}

Set "uncertain" to true if you had to guess at anything the material does not cover.`.trim(),
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");
}

/** Marking prompt for a speaking attempt, given a transcript of the audio. */
export function buildSpeakingMarkerPrompt(params: {
  target: string;
  transcript: string;
  scope: CurriculumScope;
}): string {
  return [
    `You are assessing a beginner's spoken Arabic. You are given the phrase they were asked to say and an automatic transcript of what was heard. The transcript is imperfect; weigh it accordingly and never invent detail you cannot hear.`,
    `TARGET PHRASE\n${params.target}`,
    `TRANSCRIPT\n${params.transcript}`,
    `
Reply as JSON matching exactly this shape, and nothing else:
{
  "accuracy": 0.0-1.0,
  "fluency": 0.0-1.0,
  "confidence": 0.0-1.0,
  "missedSounds": ["Arabic letters or sounds that did not come through"],
  "feedback": "two sentences at most, encouraging, naming one thing to fix",
  "uncertain": false
}

Set "uncertain" to true when the transcript is too poor to judge — a student
should be asked to record again rather than given a score you do not trust.`.trim(),
  ].join("\n\n---\n\n");
}
