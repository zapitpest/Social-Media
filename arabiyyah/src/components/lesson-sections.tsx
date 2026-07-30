"use client";

import { useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Star, Volume2, Zap } from "lucide-react";

import { markStageComplete, toggleFlashcard } from "@/app/actions";
import type { Conversation, GrammarRule, VocabularyEntry } from "@/lib/curriculum/schema";
import type { LessonStage } from "@/lib/student/state";
import { cn } from "@/lib/utils";

import { Badge, Button, Card, CardTitle, ProgressBar } from "./ui";

/**
 * The teaching surfaces of a lesson.
 *
 * All three follow the same rule: show one thing at a time. A lesson dumped
 * onto a page as a wall of vocabulary is a reference sheet, not a lesson, and
 * students skim it. Stepping through forces the pace the book intends.
 */

// ---------------------------------------------------------------------------
// Learn
// ---------------------------------------------------------------------------

export function LearnSection({
  lessonId,
  cards,
  objectives,
}: {
  lessonId: string;
  cards: string[];
  objectives: string[];
}) {
  const [index, setIndex] = useState(0);
  const [, startTransition] = useTransition();
  const isLast = index === cards.length - 1;

  return (
    <div className="space-y-6">
      <Card>
        <CardTitle className="mb-3">What you will be able to do</CardTitle>
        <ul className="space-y-2">
          {objectives.map((objective) => (
            <li key={objective} className="flex gap-2 text-sm">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" aria-hidden />
              {objective}
            </li>
          ))}
        </ul>
      </Card>

      <div>
        <ProgressBar value={(index + 1) / cards.length} label="Through the explanation" />
        <p className="mt-1.5 text-xs text-muted">
          Step {index + 1} of {cards.length}
        </p>
      </div>

      <Card className="min-h-48">
        <p className="text-lg leading-relaxed">{renderWithArabic(cards[index] ?? "")}</p>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="secondary" onClick={() => setIndex(Math.max(0, index - 1))} disabled={index === 0}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
          Back
        </Button>

        {isLast ? (
          <Button
            onClick={() => startTransition(() => markStageComplete(lessonId, "learn").then(() => {}))}
          >
            I have read this
          </Button>
        ) : (
          <Button onClick={() => setIndex(index + 1)}>
            Next
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Teaching text mixes English prose with Arabic examples. Splitting on script
 * lets each run be typeset properly instead of forcing one direction on both.
 */
function renderWithArabic(text: string) {
  return text.split(/([؀-ۿݐ-ݿ][؀-ۿݐ-ݿ\sً-ْ]*)/g).map((part, i) =>
    /[؀-ۿ]/.test(part) ? (
      <span key={i} lang="ar" dir="rtl" className="font-arabic text-xl">
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

export function VocabularySection({
  lessonId,
  entries,
  favourites,
  difficult,
  showTransliteration,
}: {
  lessonId: string;
  entries: VocabularyEntry[];
  favourites: string[];
  difficult: string[];
  showTransliteration: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [, startTransition] = useTransition();

  const entry = entries[index];
  if (!entry) return null;

  const isLast = index === entries.length - 1;
  const next = () => {
    setFlipped(false);
    if (isLast) {
      startTransition(() => markStageComplete(lessonId, "vocabulary").then(() => {}));
    } else {
      setIndex(index + 1);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <ProgressBar value={(index + 1) / entries.length} label="Through the vocabulary" />
        <p className="mt-1.5 text-xs text-muted">
          Card {index + 1} of {entries.length}
        </p>
      </div>

      <Card className="relative min-h-72">
        <div className="absolute right-4 top-4 flex gap-1">
          <FlagButton
            itemId={entry.id}
            flag="favourite"
            active={favourites.includes(entry.id)}
            label="Favourite"
            icon={<Star className="h-4 w-4" aria-hidden />}
          />
          <FlagButton
            itemId={entry.id}
            flag="difficult"
            active={difficult.includes(entry.id)}
            label="Mark as difficult"
            icon={<Zap className="h-4 w-4" aria-hidden />}
          />
        </div>

        <div className="flex min-h-64 flex-col items-center justify-center gap-4 text-center">
          <p lang="ar" dir="rtl" className="font-arabic text-5xl">
            {entry.harakat}
          </p>

          {flipped ? (
            <div className="w-full space-y-3">
              {showTransliteration ? (
                <p className="text-lg italic text-muted">{entry.transliteration}</p>
              ) : null}
              <p className="text-xl font-medium">{entry.english}</p>

              <div className="flex flex-wrap justify-center gap-2">
                <Badge tone="neutral">{entry.partOfSpeech}</Badge>
                {entry.gender && entry.gender !== "both" ? (
                  <Badge tone="neutral">{entry.gender}</Badge>
                ) : null}
                {entry.plural ? (
                  <Badge tone="neutral">
                    plural{" "}
                    <span lang="ar" className="font-arabic">
                      {entry.plural}
                    </span>
                  </Badge>
                ) : null}
              </div>

              {entry.example ? (
                <div className="mt-2 rounded-lg bg-[var(--surface-sunken)] p-4 text-center">
                  <p lang="ar" dir="rtl" className="font-arabic text-2xl">
                    {entry.example.harakat}
                  </p>
                  <p className="mt-1 text-sm text-muted">{entry.example.english}</p>
                </div>
              ) : null}

              <p className="text-xs text-muted">Book page {entry.page.start}</p>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setFlipped(true)}>
              Show meaning
            </Button>
          )}
        </div>
      </Card>

      <div className="flex items-center justify-between">
        <Button
          variant="secondary"
          onClick={() => {
            setFlipped(false);
            setIndex(Math.max(0, index - 1));
          }}
          disabled={index === 0}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
          Back
        </Button>
        <Button onClick={next}>
          {isLast ? "Finish vocabulary" : "Next card"}
          {isLast ? null : <ChevronRight className="h-4 w-4" aria-hidden />}
        </Button>
      </div>
    </div>
  );
}

function FlagButton({
  itemId,
  flag,
  active,
  label,
  icon,
}: {
  itemId: string;
  flag: "favourite" | "difficult";
  active: boolean;
  label: string;
  icon: React.ReactNode;
}) {
  const [optimistic, setOptimistic] = useState(active);
  const [, startTransition] = useTransition();

  return (
    <button
      type="button"
      aria-pressed={optimistic}
      aria-label={label}
      onClick={() => {
        setOptimistic(!optimistic);
        startTransition(() => toggleFlashcard(itemId, flag).then(() => {}));
      }}
      className={cn(
        "rounded-lg p-2 transition-colors",
        optimistic
          ? flag === "favourite"
            ? "bg-gold-100 text-gold-600"
            : "bg-nearly-100 text-nearly-700"
          : "text-muted hover:bg-[var(--surface-sunken)]",
      )}
    >
      {icon}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Dialogue
// ---------------------------------------------------------------------------

export function DialogueSection({
  lessonId,
  conversations,
}: {
  lessonId: string;
  conversations: Conversation[];
}) {
  const [conversationIndex, setConversationIndex] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [showEnglish, setShowEnglish] = useState(true);
  const [, startTransition] = useTransition();

  const conversation = conversations[conversationIndex];
  if (!conversation) return null;

  const done = revealed >= conversation.turns.length;

  return (
    <div className="space-y-6">
      {conversations.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {conversations.map((c, i) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setConversationIndex(i);
                setRevealed(0);
              }}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm transition-colors",
                i === conversationIndex
                  ? "bg-accent-100 text-accent-700 dark:bg-accent-900 dark:text-accent-100"
                  : "text-muted hover:bg-[var(--surface-sunken)]",
              )}
            >
              {c.title}
            </button>
          ))}
        </div>
      ) : null}

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>{conversation.title}</CardTitle>
            <p className="text-sm text-muted">{conversation.situation}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={showEnglish}
              onChange={(e) => setShowEnglish(e.target.checked)}
              className="accent-[var(--color-accent-500)]"
            />
            Show English
          </label>
        </div>

        <ol className="space-y-3">
          {conversation.turns.slice(0, Math.max(1, revealed)).map((turn, i) => (
            <li
              key={i}
              className={cn(
                "rounded-lg p-3",
                i % 2 === 0 ? "bg-[var(--surface-sunken)]" : "bg-accent-50 dark:bg-accent-900/40",
              )}
            >
              <p className="mb-1 text-xs font-medium text-muted">
                <span lang="ar" className="font-arabic">
                  {turn.speaker}
                </span>
              </p>
              <p lang="ar" dir="rtl" className="font-arabic text-2xl">
                {turn.harakat}
              </p>
              <p className="mt-1 text-xs italic text-muted">{turn.transliteration}</p>
              {showEnglish ? <p className="mt-1 text-sm">{turn.english}</p> : null}
            </li>
          ))}
        </ol>

        <div className="mt-5 flex flex-wrap gap-2">
          {done ? (
            <>
              <Button
                onClick={() =>
                  startTransition(() => markStageComplete(lessonId, "dialogue").then(() => {}))
                }
              >
                I have worked through this
              </Button>
              <Button variant="secondary" onClick={() => setRevealed(0)}>
                Start again
              </Button>
            </>
          ) : (
            <Button onClick={() => setRevealed(Math.max(2, revealed + 1))}>
              Next line
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Button>
          )}
        </div>
      </Card>

      <Card className="bg-[var(--surface-sunken)]">
        <p className="text-sm">
          Want to <span className="font-medium">act this out</span>? Open the Tutor tab and ask to
          rehearse &ldquo;{conversation.title}&rdquo;. The tutor will play{" "}
          {conversation.participants.filter((p) => !conversation.playableRoles.includes(p)).join(", ") ||
            "the other roles"}{" "}
          and correct you line by line.
        </p>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grammar
// ---------------------------------------------------------------------------

export function GrammarSection({ lessonId, rules }: { lessonId: string; rules: GrammarRule[] }) {
  const [openId, setOpenId] = useState<string | null>(rules[0]?.id ?? null);
  const [, startTransition] = useTransition();

  return (
    <div className="space-y-4">
      {rules.map((rule) => {
        const open = openId === rule.id;
        return (
          <Card key={rule.id} className={cn("transition-colors", open && "border-accent-500/40")}>
            <button
              type="button"
              onClick={() => setOpenId(open ? null : rule.id)}
              aria-expanded={open}
              className="flex w-full items-start justify-between gap-4 text-left"
            >
              <span>
                <CardTitle>{rule.title}</CardTitle>
                <span className="mt-1 block text-sm text-muted">{rule.rule}</span>
              </span>
              <ChevronRight
                className={cn("mt-1 h-4 w-4 shrink-0 transition-transform", open && "rotate-90")}
                aria-hidden
              />
            </button>

            {open ? (
              <div className="mt-5 space-y-5">
                <ol className="space-y-3">
                  {rule.explanation.map((step, i) => (
                    <li key={i} className="flex gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-100 text-xs font-semibold text-accent-700 dark:bg-accent-900 dark:text-accent-100">
                        {i + 1}
                      </span>
                      <span className="text-sm leading-relaxed">{renderWithArabic(step)}</span>
                    </li>
                  ))}
                </ol>

                <div className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">Examples</p>
                  {rule.examples.map((example, i) => (
                    <div key={i} className="rounded-lg bg-[var(--surface-sunken)] p-3">
                      <p lang="ar" dir="rtl" className="font-arabic text-2xl">
                        {example.harakat}
                      </p>
                      <p className="mt-1 text-xs italic text-muted">{example.transliteration}</p>
                      <p className="text-sm">{example.english}</p>
                    </div>
                  ))}
                </div>

                {rule.pitfalls.length > 0 ? (
                  <div className="rounded-lg border border-nearly-500/30 bg-nearly-100 p-3 dark:bg-nearly-700/20">
                    <p className="mb-1 text-xs font-medium uppercase tracking-wide">
                      Watch out for
                    </p>
                    <ul className="space-y-1 text-sm">
                      {rule.pitfalls.map((pitfall) => (
                        <li key={pitfall}>{renderWithArabic(pitfall)}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <p className="text-xs text-muted">
                  Book page {rule.page.start}
                  {rule.page.end && rule.page.end !== rule.page.start ? `–${rule.page.end}` : ""}
                </p>
              </div>
            ) : null}
          </Card>
        );
      })}

      <Button
        onClick={() => startTransition(() => markStageComplete(lessonId, "grammar").then(() => {}))}
      >
        I have studied these rules
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function ListenButton({ text }: { text: string }) {
  const [loading, setLoading] = useState(false);

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={loading}
      onClick={async () => {
        setLoading(true);
        try {
          const response = await fetch("/api/speech/say", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text }),
          });
          if (response.ok) {
            const audio = new Audio(URL.createObjectURL(await response.blob()));
            await audio.play();
          }
        } finally {
          setLoading(false);
        }
      }}
      aria-label="Listen"
    >
      <Volume2 className="h-4 w-4" aria-hidden />
    </Button>
  );
}
