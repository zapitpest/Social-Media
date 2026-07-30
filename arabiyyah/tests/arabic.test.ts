import { describe, expect, it } from "vitest";

import {
  arabicTokens,
  containsArabic,
  diagnose,
  hasHarakat,
  levenshtein,
  normalizeArabic,
  similarity,
  stripHarakat,
} from "@/lib/arabic/normalize";
import { transliterate } from "@/lib/arabic/transliterate";

describe("stripHarakat", () => {
  it("removes vowel marks but keeps letters", () => {
    expect(stripHarakat("كِتَابٌ")).toBe("كتاب");
    expect(stripHarakat("السَّلَامُ عَلَيْكُمْ")).toBe("السلام عليكم");
  });

  it("removes shadda and tatweel", () => {
    expect(stripHarakat("مُدَرِّسٌ")).toBe("مدرس");
    expect(stripHarakat("كــتاب")).toBe("كتاب");
  });
});

describe("hasHarakat", () => {
  it("distinguishes vocalised from bare text", () => {
    expect(hasHarakat("كِتَابٌ")).toBe(true);
    expect(hasHarakat("كتاب")).toBe(false);
  });
});

describe("normalizeArabic", () => {
  it("folds the orthographic variants beginners actually type", () => {
    // A student typing bare alif for hamzated alif should still match.
    expect(normalizeArabic("أستاذ")).toBe(normalizeArabic("استاذ"));
    // ta marbuta typed as ha.
    expect(normalizeArabic("طالبة")).toBe(normalizeArabic("طالبه"));
    // alif maqsura typed as ya.
    expect(normalizeArabic("على")).toBe(normalizeArabic("علي"));
  });

  it("ignores harakat by default", () => {
    expect(normalizeArabic("كِتَابٌ")).toBe(normalizeArabic("كتاب"));
  });

  it("can be told to respect orthography", () => {
    const strict = { foldOrthography: false, foldTaMarbuta: false };
    expect(normalizeArabic("أستاذ", strict)).not.toBe(normalizeArabic("استاذ", strict));
  });

  it("converts Arabic-Indic digits", () => {
    expect(normalizeArabic("٢٠٢٤")).toBe("2024");
  });

  it("collapses whitespace and strips punctuation", () => {
    expect(normalizeArabic("  ما   اسمك؟  ")).toBe("ما اسمك");
  });
});

describe("arabicTokens", () => {
  it("keeps only Arabic-script words", () => {
    expect(arabicTokens("أنا طالب (a student)")).toEqual(["انا", "طالب"]);
  });

  it("returns nothing for pure English", () => {
    expect(arabicTokens("Try that once more.")).toEqual([]);
  });
});

describe("containsArabic", () => {
  it("detects Arabic script", () => {
    expect(containsArabic("Say مَرْحَبًا")).toBe(true);
    expect(containsArabic("Say hello")).toBe(false);
  });
});

describe("levenshtein and similarity", () => {
  it("is zero for identical strings", () => {
    expect(levenshtein("كتاب", "كتاب")).toBe(0);
    expect(similarity("كتاب", "كتاب")).toBe(1);
  });

  it("counts single edits", () => {
    expect(levenshtein("كتاب", "كتب")).toBe(1);
    expect(levenshtein("", "abc")).toBe(3);
  });

  it("scores near misses highly", () => {
    expect(similarity("مصري", "مصر")).toBeGreaterThan(0.7);
  });
});

describe("diagnose", () => {
  it("reports nothing when the answer is exact", () => {
    expect(diagnose("كِتَابٌ", "كِتَابٌ")).toEqual([]);
  });

  it("identifies a missing harakat as such", () => {
    expect(diagnose("كتاب", "كِتَابٌ")).toEqual(["harakat"]);
  });

  it("identifies a dropped ta marbuta", () => {
    expect(diagnose("طالبه", "طالبة")).toContain("ta-marbuta");
  });

  it("identifies a dropped hamza", () => {
    expect(diagnose("استاذ", "أستاذ")).toContain("hamza");
  });

  it("identifies word order when every word is present", () => {
    expect(diagnose("طالب أنا", "أنا طالب")).toContain("word-order");
  });

  it("falls back to spelling for unrelated answers", () => {
    expect(diagnose("مدرسة", "كتاب")).toEqual(["spelling"]);
  });
});

describe("transliterate", () => {
  it("romanises with long vowels", () => {
    expect(transliterate("كِتَابٌ")).toBe("kitābun");
  });

  it("assimilates the definite article before sun letters", () => {
    expect(transliterate("السَّلَامُ")).toBe("as-salāmu");
  });

  it("keeps the article before moon letters", () => {
    expect(transliterate("الْقَمَرُ")).toBe("al-qamaru");
  });

  it("doubles a consonant carrying shadda", () => {
    expect(transliterate("مُدَرِّسٌ")).toBe("mudarrisun");
  });

  it("passes non-Arabic text through untouched", () => {
    expect(transliterate("2024")).toBe("2024");
  });
});
