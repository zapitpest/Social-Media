import { describe, expect, it } from "vitest";

import { buildReviewFlag, buildScopeCorrection, inspectTutorReply } from "@/lib/ai/guard";
import { extractJsonObject } from "@/lib/ai/json";
import { buildScope } from "@/lib/curriculum/scope";

import { loadShippedCurriculum } from "./helpers/curriculum";

/**
 * The guard is what makes the platform's central claim true rather than
 * aspirational: prompts ask the model to stay inside the curriculum, and this
 * checks whether it did.
 */

const curriculum = loadShippedCurriculum();
const lessonOne = buildScope(curriculum, { bookId: "aby-1", lessonOrder: 1 });

describe("inspectTutorReply", () => {
  it("passes a reply built from words the student has met", () => {
    const result = inspectTutorReply("Good. Now say: أَنَا طَالِبٌ", lessonOne);
    expect(result.verdict).toBe("ok");
    expect(result.unknownWords).toEqual([]);
  });

  it("passes an all-English reply", () => {
    expect(inspectTutorReply("Very close — try the ending again.", lessonOne).verdict).toBe("ok");
  });

  it("catches a reply that reaches into a later lesson", () => {
    // مِصْرِيٌّ and جِنْسِيَّةٌ are taught in lesson 2.
    const result = inspectTutorReply("Say: أَنَا مِصْرِيٌّ وَجِنْسِيَّتِي مِصْرِيَّةٌ", lessonOne);
    expect(result.verdict).toBe("out-of-scope");
    expect(result.unknownWords.length).toBeGreaterThan(1);
  });

  it("tolerates a single unknown token, which is usually a name", () => {
    // A proper noun should not take the tutor offline mid-sentence.
    const result = inspectTutorReply("أَهْلًا وَسَهْلًا يَا سَارَة", lessonOne);
    expect(result.verdict).toBe("ok");
  });

  it("flags a reply the model marked uncertain", () => {
    const result = inspectTutorReply("[check] I cannot see that word in your lessons.", lessonOne);
    expect(result.verdict).toBe("needs-review");
    expect(result.selfFlagged).toBe(true);
  });

  it("strips the [check] marker before the student sees it", () => {
    const result = inspectTutorReply("[check] Not sure about that one.", lessonOne);
    expect(result.text).toBe("Not sure about that one.");
  });

  it("widens as the student advances through the book", () => {
    const lessonTwo = buildScope(curriculum, { bookId: "aby-1", lessonOrder: 2 });
    const reply = "Say: أَنَا مِصْرِيٌّ";
    expect(inspectTutorReply(reply, lessonOne).unknownWords.length).toBeGreaterThan(0);
    expect(inspectTutorReply(reply, lessonTwo).verdict).toBe("ok");
  });
});

describe("buildScopeCorrection", () => {
  it("names the offending words so the model can remove them", () => {
    const correction = buildScopeCorrection(["مصري", "جنسية"]);
    expect(correction).toContain("مصري");
    expect(correction).toContain("جنسية");
    expect(correction).toMatch(/do not mention this correction/i);
  });
});

describe("buildReviewFlag", () => {
  it("produces nothing for a clean reply", () => {
    const result = inspectTutorReply("Well done.", lessonOne);
    expect(buildReviewFlag(result, lessonOne)).toBeNull();
  });

  it("records the unknown words and the lesson for a reviewer", () => {
    const result = inspectTutorReply("قُلْ: أَنَا مِصْرِيٌّ وَجِنْسِيَّتِي مِصْرِيَّةٌ", lessonOne);
    const flag = buildReviewFlag(result, lessonOne);
    expect(flag?.reason).toBe("out-of-scope");
    expect(flag?.lessonId).toBe("aby-1.u1.l01");
    expect(flag?.unknownWords.length).toBeGreaterThan(0);
  });
});

describe("extractJsonObject", () => {
  it("parses a bare object", () => {
    expect(extractJsonObject('{"score":1}')).toEqual({ score: 1 });
  });

  it("finds an object wrapped in prose or fences", () => {
    expect(extractJsonObject('Here you go:\n```json\n{"score":0.5}\n```')).toEqual({ score: 0.5 });
  });

  it("handles braces inside strings", () => {
    expect(extractJsonObject('{"note":"use {} carefully"}')).toEqual({ note: "use {} carefully" });
  });

  it("handles nested objects", () => {
    expect(extractJsonObject('{"a":{"b":2}} trailing')).toEqual({ a: { b: 2 } });
  });

  it("returns null when there is no JSON", () => {
    expect(extractJsonObject("no json here")).toBeNull();
  });

  it("returns null for malformed JSON rather than throwing", () => {
    expect(extractJsonObject('{"a": }')).toBeNull();
  });
});
