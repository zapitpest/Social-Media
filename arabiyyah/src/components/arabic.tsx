import { AlertTriangle } from "lucide-react";

import type { SourceStatus } from "@/lib/curriculum/schema";
import { cn } from "@/lib/utils";

import { Badge } from "./ui";

/**
 * Arabic display.
 *
 * Every Arabic string in the app goes through here so that the three student
 * preferences that matter — harakat, transliteration, and text size — are
 * honoured everywhere without each screen reimplementing them.
 */
export function ArabicText({
  arabic,
  harakat,
  transliteration,
  english,
  showHarakat = true,
  showTransliteration = true,
  size = "md",
  className,
}: {
  arabic: string;
  harakat?: string;
  transliteration?: string;
  english?: string;
  showHarakat?: boolean;
  showTransliteration?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const sizes = {
    sm: "text-lg",
    md: "text-2xl",
    lg: "text-3xl",
    xl: "text-5xl",
  };

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <p lang="ar" dir="rtl" className={cn("font-arabic font-medium", sizes[size])}>
        {showHarakat && harakat ? harakat : arabic}
      </p>
      {showTransliteration && transliteration ? (
        <p className="text-sm italic text-muted">{transliteration}</p>
      ) : null}
      {english ? <p className="text-sm">{english}</p> : null}
    </div>
  );
}

/** Inline Arabic within a sentence of English. */
export function ArabicInline({ children, className }: { children: string; className?: string }) {
  return (
    <span lang="ar" dir="rtl" className={cn("font-arabic", className)}>
      {children}
    </span>
  );
}

/**
 * Provenance.
 *
 * Placeholder content is never shown without this marker. A student who cannot
 * find a word on the page the app cites should be able to see immediately that
 * the app, not their copy of the book, is at fault.
 */
export function SourceBadge({ status }: { status: SourceStatus }) {
  if (status === "verified") return null;

  return status === "draft" ? (
    <Badge tone="neutral">Draft — awaiting review</Badge>
  ) : (
    <Badge tone="nearly">
      <AlertTriangle className="h-3 w-3" aria-hidden />
      Placeholder content
    </Badge>
  );
}

/**
 * Full-width warning for a lesson that has not been transcribed from the book.
 *
 * Deliberately loud. The platform's whole claim is that it follows the book; a
 * lesson that does not must say so before a student studies from it.
 */
export function PlaceholderNotice({ status }: { status: SourceStatus }) {
  if (status !== "placeholder") return null;

  return (
    <div className="mb-6 flex gap-3 rounded-[var(--radius-card)] border border-nearly-500/40 bg-nearly-100 p-4 text-nearly-700 dark:bg-nearly-700/20 dark:text-nearly-100">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="text-sm">
        <p className="font-semibold">This lesson has not been transcribed from the textbook yet.</p>
        <p className="mt-1">
          The topic and sequence follow the book, but the examples, dialogue and exercises here were
          written to exercise the platform — and the page numbers are estimates. Do not rely on this
          content matching your copy until it has been ingested and reviewed.
        </p>
      </div>
    </div>
  );
}
