"use client";

import { useEffect, useRef, useState } from "react";
import { Send, ShieldCheck } from "lucide-react";

import type { TutorMode } from "@/lib/ai/prompt";
import { cn } from "@/lib/utils";

import { Badge, Button, Card } from "./ui";

/**
 * The AI tutor.
 *
 * Replies arrive as sentence-sized chunks rather than token-by-token, because
 * each sentence is checked against the student's curriculum scope before it is
 * released (see `lib/ai/tutor.ts`). Occasionally a whole reply is regenerated
 * after a scope violation, which arrives as a `replace` event — the component
 * swaps the message rather than appending, so a student never reads a sentence
 * that is then contradicted.
 */

interface Message {
  role: "user" | "assistant";
  content: string;
}

export interface TutorChatProps {
  lessonId: string;
  mode: TutorMode;
  /** Shown above the conversation, so the boundary is visible, not implied. */
  scopeSummary: string;
  conversationId?: string;
  studentRole?: string;
  opener?: string;
  aiConfigured: boolean;
}

const MODE_PLACEHOLDERS: Record<TutorMode, string> = {
  tutor: "Answer in Arabic, or ask a question in English…",
  dialogue: "Say your line…",
  drill: "Type your answer…",
  revision: "Answer from memory…",
  explain: "What would you like explained?",
};

export function TutorChat({
  lessonId,
  mode,
  scopeSummary,
  conversationId,
  studentRole,
  opener,
  aiConfigured,
}: TutorChatProps) {
  const [messages, setMessages] = useState<Message[]>(
    opener ? [{ role: "assistant", content: opener }] : [],
  );
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const send = async () => {
    const trimmed = input.trim();
    if (!trimmed || streaming) return;

    const history = [...messages, { role: "user" as const, content: trimmed }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setStreaming(true);
    setError(null);

    try {
      const response = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lessonId, mode, conversationId, studentRole, messages: history }),
      });

      if (!response.ok || !response.body) throw new Error(`Tutor unavailable (${response.status})`);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6);
          if (payload === "[DONE]") continue;

          const event = JSON.parse(payload) as
            | { type: "chunk"; text: string }
            | { type: "replace"; text: string }
            | { type: "done"; text: string }
            | { type: "error"; message: string };

          setMessages((current) => {
            const next = [...current];
            const last = next[next.length - 1];
            if (!last || last.role !== "assistant") return current;

            if (event.type === "chunk") {
              next[next.length - 1] = { ...last, content: last.content + event.text };
            } else if (event.type === "replace" || event.type === "done") {
              next[next.length - 1] = { ...last, content: event.text };
            }
            return next;
          });

          if (event.type === "error") setError(event.message);
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setStreaming(false);
    }
  };

  if (!aiConfigured) {
    return (
      <Card className="space-y-3">
        <p className="font-medium">The AI tutor is not configured in this deployment.</p>
        <p className="text-sm text-muted">
          Set <code className="rounded bg-[var(--surface-sunken)] px-1">OPENAI_API_KEY</code> to
          enable conversation, dialogue rehearsal and AI marking. Everything else — lessons,
          vocabulary, exercises, quizzes, revision and progress — works without it.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 rounded-lg bg-[var(--surface-sunken)] px-3 py-2 text-xs text-muted">
        <ShieldCheck className="h-4 w-4 shrink-0 text-accent-600" aria-hidden />
        <span>
          The tutor is limited to <span className="font-medium">{scopeSummary}</span>. It will not
          use words or grammar from later in the book.
        </span>
      </div>

      <Card className="p-0">
        <div ref={scroller} className="max-h-[28rem] space-y-4 overflow-y-auto p-5">
          {messages.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">
              Say hello in Arabic to begin, or ask a question about this lesson.
            </p>
          ) : null}

          {messages.map((message, i) => (
            <div
              key={i}
              className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}
            >
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-3",
                  message.role === "user"
                    ? "bg-accent-600 text-white"
                    : "bg-[var(--surface-sunken)]",
                )}
              >
                <TutorMessage content={message.content} streaming={streaming && i === messages.length - 1} />
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="flex gap-2 border-t border-[var(--border)] p-3"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={MODE_PLACEHOLDERS[mode]}
            disabled={streaming}
            className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 focus:border-accent-500 focus:outline-none"
            aria-label="Your message to the tutor"
          />
          <Button type="submit" disabled={streaming || input.trim().length === 0}>
            <Send className="h-4 w-4" aria-hidden />
            <span className="sr-only">Send</span>
          </Button>
        </form>
      </Card>

      {error ? (
        <p className="text-sm text-nearly-700 dark:text-nearly-100" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Split mixed Arabic/English so each script is typeset in its own direction. */
function TutorMessage({ content, streaming }: { content: string; streaming: boolean }) {
  if (content.length === 0 && streaming) {
    return (
      <span className="flex gap-1" aria-label="The tutor is thinking">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 animate-pulse rounded-full bg-current opacity-50"
            style={{ animationDelay: `${i * 150}ms` }}
          />
        ))}
      </span>
    );
  }

  return (
    <p className="whitespace-pre-wrap leading-relaxed">
      {content.split(/([؀-ۿ][؀-ۿ\sً-ْ،؟]*)/g).map((part, i) =>
        /[؀-ۿ]/.test(part) ? (
          <span key={i} lang="ar" dir="rtl" className="font-arabic text-xl">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}

/** Shows which lesson the tutor is bounded to, for the lesson header. */
export function ScopeBadge({ summary }: { summary: string }) {
  return (
    <Badge tone="accent">
      <ShieldCheck className="h-3 w-3" aria-hidden />
      {summary}
    </Badge>
  );
}
