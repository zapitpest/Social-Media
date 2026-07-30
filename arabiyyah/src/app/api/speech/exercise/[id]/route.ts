import { NextResponse } from "next/server";

import { isAiConfigured, synthesise } from "@/lib/ai/client";
import { findEntity } from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope, isInScope } from "@/lib/curriculum/scope";
import { getStudent } from "@/lib/student/store";

/**
 * Audio for a listening exercise.
 *
 * The client asks for audio *by exercise id* rather than by text, so the answer
 * to a listen-and-type question never crosses the wire in readable form — the
 * whole point of the exercise is that the student writes down what they hear.
 *
 * Recorded audio from the book's own CD is preferred when the curriculum
 * supplies a path; TTS is the fallback.
 */

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const content = curriculum();
  const entity = findEntity(content, id);

  if (!entity || entity.type !== "exercise") {
    return NextResponse.json({ error: "Unknown exercise." }, { status: 404 });
  }

  const student = await getStudent();
  const scope = buildScope(content, { bookId: student.bookId, lessonOrder: student.lessonOrder });

  if (!isInScope(scope, id)) {
    return NextResponse.json({ error: "That exercise is not available yet." }, { status: 403 });
  }

  const exercise = entity.value;

  // Prefer the book's own recording where the curriculum provides one.
  if ("audio" in exercise && exercise.audio) {
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const bucket = process.env.SUPABASE_AUDIO_BUCKET ?? "curriculum-audio";
    if (base) {
      return NextResponse.redirect(`${base}/storage/v1/object/public/${bucket}/${exercise.audio}`);
    }
  }

  if (!isAiConfigured()) {
    return NextResponse.json({ error: "Audio is not available." }, { status: 503 });
  }

  const text =
    "answer" in exercise
      ? exercise.answer.canonical
      : "target" in exercise
        ? exercise.target
        : exercise.prompt;

  try {
    const audio = await synthesise(text);
    return new Response(audio, {
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    console.error("[speech/exercise]", error);
    return NextResponse.json({ error: "Could not generate audio." }, { status: 502 });
  }
}
