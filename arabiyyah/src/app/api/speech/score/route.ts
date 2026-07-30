import { NextResponse } from "next/server";

import { isAiConfigured, transcribe } from "@/lib/ai/client";
import { markSpeaking, speakingScore } from "@/lib/ai/marker";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope } from "@/lib/curriculum/scope";
import { getStudent } from "@/lib/student/store";

/**
 * Score a spoken attempt.
 *
 * Two stages: transcribe the audio, then judge the transcript against the
 * target. Splitting them means a poor recording produces "I could not hear
 * that, try again" rather than a confident-sounding but meaningless score.
 */

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  if (!isAiConfigured()) {
    return NextResponse.json({ error: "Speech scoring is not configured." }, { status: 503 });
  }

  const form = await request.formData();
  const audio = form.get("audio");
  const target = form.get("target");

  if (!(audio instanceof File) || typeof target !== "string") {
    return NextResponse.json({ error: "Malformed request." }, { status: 400 });
  }
  if (audio.size > MAX_AUDIO_BYTES) {
    return NextResponse.json({ error: "Recording is too long." }, { status: 413 });
  }

  const student = await getStudent();
  const scope = buildScope(curriculum(), {
    bookId: student.bookId,
    lessonOrder: student.lessonOrder,
  });

  try {
    const transcript = await transcribe(audio);

    if (transcript.trim().length === 0) {
      return NextResponse.json({
        transcript: "",
        needsReview: true,
        feedback: "I could not hear anything — try recording again somewhere quieter.",
      });
    }

    const { mark, needsReview, reviewReason } = await markSpeaking({
      target,
      transcript,
      scope,
    });

    return NextResponse.json({
      transcript,
      score: speakingScore(mark),
      accuracy: mark.accuracy,
      fluency: mark.fluency,
      confidence: mark.confidence,
      missedSounds: mark.missedSounds,
      feedback: mark.feedback,
      needsReview,
      reviewReason,
    });
  } catch (error) {
    console.error("[speech/score]", error);
    return NextResponse.json({ error: "Could not score that recording." }, { status: 502 });
  }
}
