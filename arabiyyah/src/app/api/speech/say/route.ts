import { NextResponse } from "next/server";
import { z } from "zod";

import { isAiConfigured, synthesise } from "@/lib/ai/client";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope, checkScope } from "@/lib/curriculum/scope";
import { getStudent } from "@/lib/student/store";

/**
 * Text-to-speech for a model pronunciation.
 *
 * The text is scope-checked before synthesis for the same reason tutor replies
 * are: an endpoint that will read any Arabic aloud is an endpoint that teaches
 * any Arabic aloud, which is exactly what the platform promises not to do.
 */

export const runtime = "nodejs";

const RequestSchema = z.object({ text: z.string().min(1).max(400) });

export async function POST(request: Request) {
  if (!isAiConfigured()) {
    return NextResponse.json({ error: "Speech is not configured." }, { status: 503 });
  }

  const parsed = RequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Malformed request." }, { status: 400 });
  }

  const student = await getStudent();
  const scope = buildScope(curriculum(), {
    bookId: student.bookId,
    lessonOrder: student.lessonOrder,
  });

  const check = checkScope(parsed.data.text, scope);
  if (!check.ok) {
    return NextResponse.json(
      { error: "That text is outside the material covered so far." },
      { status: 403 },
    );
  }

  try {
    const audio = await synthesise(parsed.data.text);
    return new Response(audio, {
      headers: {
        "Content-Type": "audio/mpeg",
        // Pronunciations are immutable; cache them hard.
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    console.error("[speech/say]", error);
    return NextResponse.json({ error: "Could not generate audio." }, { status: 502 });
  }
}
