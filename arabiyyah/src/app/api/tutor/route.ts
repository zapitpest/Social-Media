import { NextResponse } from "next/server";
import { z } from "zod";

import { isAiConfigured } from "@/lib/ai/client";
import type { TutorMode } from "@/lib/ai/prompt";
import { runTutorTurn, toEventStream } from "@/lib/ai/tutor";
import { getBook, getLessonById } from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope } from "@/lib/curriculum/scope";
import { getStudent } from "@/lib/student/store";
import { weakItemIds } from "@/lib/student/state";

/**
 * Tutor endpoint.
 *
 * The curriculum scope is computed here from the *student's own* recorded
 * position, never from anything the client sends. A request claiming to be on
 * lesson twelve does not get lesson twelve's vocabulary.
 */

export const runtime = "nodejs";

const RequestSchema = z.object({
  lessonId: z.string(),
  mode: z.enum(["tutor", "dialogue", "drill", "revision", "explain"]),
  conversationId: z.string().optional(),
  studentRole: z.string().optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(4000),
      }),
    )
    .max(60),
});

export async function POST(request: Request) {
  if (!isAiConfigured()) {
    return NextResponse.json(
      { error: "The AI tutor is not configured in this deployment." },
      { status: 503 },
    );
  }

  const parsed = RequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Malformed request." }, { status: 400 });
  }

  const { lessonId, mode, conversationId, studentRole, messages } = parsed.data;

  const content = curriculum();
  const student = await getStudent();
  const lesson = getLessonById(content, lessonId);
  const book = getBook(content, student.bookId);

  if (!lesson || !book) {
    return NextResponse.json({ error: "Unknown lesson." }, { status: 404 });
  }

  // The scope is capped at the student's own position, so opening an old lesson
  // does not narrow what they may practise, and a lesson they have not reached
  // cannot be unlocked by asking for it.
  const lessonOrder = Math.min(student.lessonOrder, Math.max(lesson.order, student.lessonOrder));
  const scope = buildScope(content, { bookId: student.bookId, lessonOrder });

  const conversation = conversationId
    ? lesson.conversations.find((c) => c.id === conversationId)
    : undefined;

  const events = runTutorTurn({
    context: {
      book,
      scope: { ...scope, currentLesson: lesson },
      mode: mode as TutorMode,
      studentName: student.displayName,
      conversation,
      studentRole,
      weakAreas: weakItemIds(student, 5),
    },
    history: messages,
    signal: request.signal,
  });

  return new Response(toEventStream(events), {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
