import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Lock } from "lucide-react";

import { PlaceholderNotice, SourceBadge } from "@/components/arabic";
import { ExerciseRunner } from "@/components/exercise-runner";
import {
  DialogueSection,
  GrammarSection,
  LearnSection,
  VocabularySection,
} from "@/components/lesson-sections";
import { QuizSection } from "@/components/quiz-section";
import { TutorChat } from "@/components/tutor-chat";
import { Badge, buttonClasses, Card, CardTitle, EmptyState, ProgressBar } from "@/components/ui";
import { isAiConfigured } from "@/lib/ai/client";
import { toClientExercise } from "@/lib/curriculum/client-view";
import {
  citeLesson,
  getBook,
  getLessonBySlug,
  nextLesson,
  previousLesson,
  resolveExercises,
} from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope, describeScope } from "@/lib/curriculum/scope";
import { applicableStages, lessonCompletion, lessonProgress, type LessonStage } from "@/lib/student/state";
import { getStudent } from "@/lib/student/store";
import { formatMinutes, formatPages, percent } from "@/lib/utils";

type Tab = LessonStage | "overview" | "tutor" | "homework";

const TAB_LABELS: Record<Tab, string> = {
  overview: "Overview",
  learn: "Learn",
  vocabulary: "Vocabulary",
  dialogue: "Dialogue",
  grammar: "Grammar",
  writing: "Writing",
  speaking: "Speaking",
  quiz: "Quiz",
  tutor: "Practise with AI",
  homework: "Homework",
};

export async function generateStaticParams() {
  return curriculum().books.flatMap((b) => b.lessons.map((l) => ({ slug: l.slug })));
}

export default async function LessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { slug } = await params;
  const { tab: rawTab } = await searchParams;

  const content = curriculum();
  const student = await getStudent();

  const lesson = getLessonBySlug(content, student.bookId, slug);
  const book = getBook(content, student.bookId);
  if (!lesson || !book) notFound();

  const progress = lessonProgress(student, lesson);
  const stages = applicableStages(lesson);
  const tabs: Tab[] = ["overview", ...stages, "homework", "tutor"];
  const tab = (tabs.includes(rawTab as Tab) ? rawTab : "overview") as Tab;

  const scope = buildScope(content, {
    bookId: student.bookId,
    lessonOrder: Math.max(student.lessonOrder, lesson.order),
  });

  const previous = previousLesson(content, lesson);
  const next = nextLesson(content, lesson);

  // A lesson more than one step beyond the student's position stays shut. The
  // book is a sequence, and skipping it is the fastest way to be lost by Unit 2.
  const locked = lesson.order > student.lessonOrder + 1;

  if (locked) {
    return (
      <EmptyState
        title="This lesson comes later in the book"
        description={`Finish lesson ${student.lessonOrder} first. The platform follows the book's order because each lesson assumes the one before it — ${lesson.title.english} builds on material you have not met yet.`}
        action={
          <Link href="/lessons" className={buttonClasses("primary", "md")}>
            <Lock className="h-4 w-4" aria-hidden />
            Back to the book
          </Link>
        }
      />
    );
  }

  return (
    <>
      <nav className="mb-6 flex items-center gap-2 text-sm text-muted">
        <Link href="/lessons" className="hover:underline">
          {book.volume}
        </Link>
        <span aria-hidden>/</span>
        <span>{lesson.chapter}</span>
      </nav>

      <header className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {lesson.order}. {lesson.title.english}
            </h1>
            <p lang="ar" dir="rtl" className="font-arabic text-2xl text-muted">
              {lesson.title.arabic}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <SourceBadge status={lesson.sourceStatus} />
            <Badge tone="neutral">{formatPages(lesson.pages)}</Badge>
            <Badge tone="neutral">{formatMinutes(lesson.estimatedMinutes)}</Badge>
            {progress.status === "completed" ? (
              <Badge tone="success">
                <Check className="h-3 w-3" aria-hidden />
                Complete
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="mt-4 max-w-md">
          <ProgressBar value={lessonCompletion(student, lesson)} label="Lesson progress" />
          <p className="mt-1.5 text-xs text-muted">
            {percent(lessonCompletion(student, lesson))} through this lesson ·{" "}
            {citeLesson(book, lesson)}
          </p>
        </div>
      </header>

      <PlaceholderNotice status={lesson.sourceStatus} />

      {/* Tabs are links, not client state: a student can bookmark the vocabulary
          of a lesson, and the back button does what they expect. */}
      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-[var(--border)]">
        {tabs.map((candidate) => {
          const active = candidate === tab;
          const done = candidate !== "overview" && candidate !== "tutor" && candidate !== "homework"
            ? progress.stages[candidate as LessonStage]
            : false;

          return (
            <Link
              key={candidate}
              href={`/lessons/${lesson.slug}?tab=${candidate}`}
              aria-current={active ? "page" : undefined}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? "border-accent-500 text-accent-700 dark:text-accent-100"
                  : "border-transparent text-muted hover:text-[var(--text)]"
              }`}
            >
              {TAB_LABELS[candidate]}
              {done ? <Check className="h-3.5 w-3.5 text-success-500" aria-hidden /> : null}
            </Link>
          );
        })}
      </div>

      <section>
        {tab === "overview" ? (
          <OverviewTab lesson={lesson} bookTitle={book.title.english} slug={lesson.slug} />
        ) : null}

        {tab === "learn" ? (
          <LearnSection
            lessonId={lesson.id}
            cards={lesson.introduction}
            objectives={lesson.objectives}
          />
        ) : null}

        {tab === "vocabulary" ? (
          <VocabularySection
            lessonId={lesson.id}
            entries={lesson.vocabulary}
            favourites={Object.values(student.flashcards)
              .filter((c) => c.favourite)
              .map((c) => c.itemId)}
            difficult={Object.values(student.flashcards)
              .filter((c) => c.difficult)
              .map((c) => c.itemId)}
            showTransliteration={student.preferences.showTransliteration}
          />
        ) : null}

        {tab === "dialogue" ? (
          <DialogueSection lessonId={lesson.id} conversations={lesson.conversations} />
        ) : null}

        {tab === "grammar" ? (
          <GrammarSection lessonId={lesson.id} rules={lesson.grammar} />
        ) : null}

        {tab === "writing" ? (
          <StageExercises
            lessonId={lesson.id}
            stage="writing"
            exercises={lesson.exercises.filter((e) => e.kind === "write")}
            heading="Writing practice"
            blurb="Write your answer in Arabic with harakat. It is marked against this lesson's own criteria, and nothing beyond them."
          />
        ) : null}

        {tab === "speaking" ? (
          <StageExercises
            lessonId={lesson.id}
            stage="speaking"
            exercises={lesson.exercises.filter((e) => e.kind === "speak")}
            heading="Speaking practice"
            blurb="Record each phrase. You will get a score for accuracy, fluency and confidence, and be told which sounds did not come through."
          />
        ) : null}

        {tab === "quiz" ? (
          <QuizSection
            lessonId={lesson.id}
            exercises={resolveExercises(lesson, lesson.quiz).map((e) => toClientExercise(e))}
            bestScore={progress.bestQuizScore}
          />
        ) : null}

        {tab === "homework" ? (
          lesson.homework.length === 0 ? (
            <EmptyState
              title="No homework set for this lesson"
              description="Your teacher can assign homework from the teacher dashboard, and it will appear here."
            />
          ) : (
            <ExerciseRunner
              lessonId={lesson.id}
              title="Homework"
              exercises={resolveExercises(lesson, lesson.homework).map((e) => toClientExercise(e))}
            />
          )
        ) : null}

        {tab === "tutor" ? (
          <TutorChat
            lessonId={lesson.id}
            mode="tutor"
            scopeSummary={describeScope(scope)}
            aiConfigured={isAiConfigured()}
            opener={`السَّلَامُ عَلَيْكُمْ! Let's practise ${lesson.title.english.toLowerCase()}. I'll only use what you've met so far — start whenever you're ready.`}
          />
        ) : null}
      </section>

      <nav className="mt-10 flex items-center justify-between border-t border-[var(--border)] pt-6">
        {previous ? (
          <Link href={`/lessons/${previous.slug}`} className={buttonClasses("secondary", "md")}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {previous.title.english}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={`/lessons/${next.slug}`} className={buttonClasses("secondary", "md")}>
            {next.title.english}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : null}
      </nav>
    </>
  );
}

// ---------------------------------------------------------------------------

function OverviewTab({
  lesson,
  bookTitle,
  slug,
}: {
  lesson: ReturnType<typeof getLessonBySlug> & {};
  bookTitle: string;
  slug: string;
}) {
  if (!lesson) return null;

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardTitle className="mb-3">Objectives</CardTitle>
          <ul className="space-y-2">
            {lesson.objectives.map((objective) => (
              <li key={objective} className="flex gap-2 text-sm">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" aria-hidden />
                {objective}
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardTitle className="mb-3">What this lesson contains</CardTitle>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ["Words", lesson.vocabulary.length],
              ["Grammar rules", lesson.grammar.length],
              ["Dialogues", lesson.conversations.length],
              ["Exercises", lesson.exercises.length],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
                <dd className="mt-0.5 text-2xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Link href={`/lessons/${slug}?tab=learn`} className={buttonClasses("primary", "lg")}>
          Start the lesson
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>

      <div className="space-y-6">
        <Card>
          <CardTitle className="mb-2">In your book</CardTitle>
          <p className="text-sm text-muted">
            {bookTitle}, {formatPages(lesson.pages)}. Have it open beside you — everything here
            follows those pages.
          </p>
        </Card>

        {lesson.prerequisites.length > 0 ? (
          <Card>
            <CardTitle className="mb-2">Before you start</CardTitle>
            <p className="text-sm text-muted">
              This lesson assumes you have completed {lesson.prerequisites.length} earlier lesson
              {lesson.prerequisites.length === 1 ? "" : "s"}.
            </p>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function StageExercises({
  lessonId,
  stage,
  exercises,
  heading,
  blurb,
}: {
  lessonId: string;
  stage: LessonStage;
  exercises: Parameters<typeof toClientExercise>[0][];
  heading: string;
  blurb: string;
}) {
  if (exercises.length === 0) {
    return (
      <EmptyState
        title={`No ${stage} practice in this lesson`}
        description="Later lessons in the book introduce this. Carry on with the rest of the lesson for now."
      />
    );
  }

  return (
    <div className="space-y-4">
      <Card className="bg-[var(--surface-sunken)]">
        <CardTitle>{heading}</CardTitle>
        <p className="mt-1 text-sm text-muted">{blurb}</p>
      </Card>
      <ExerciseRunner
        lessonId={lessonId}
        exercises={exercises.map((e) => toClientExercise(e))}
        hideScore
      />
    </div>
  );
}
