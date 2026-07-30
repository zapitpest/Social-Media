/**
 * Arabic → Latin transliteration.
 *
 * Used only to fill gaps during ingestion: a transcriber who has typed the
 * Arabic and the English should not also have to type the romanisation. Output
 * is marked for review rather than trusted, because no rule-based
 * transliterator handles sun letters, hamzat al-waṣl and case endings correctly
 * in every position, and this one does not pretend to.
 *
 * The scheme is a light ALA-LC: long vowels macronned, emphatics dotted.
 */

const CONSONANTS: Record<string, string> = {
  ء: "ʾ",
  آ: "ʾā",
  أ: "ʾ",
  إ: "ʾ",
  ؤ: "ʾ",
  ئ: "ʾ",
  ا: "ā",
  ب: "b",
  ة: "a",
  ت: "t",
  ث: "th",
  ج: "j",
  ح: "ḥ",
  خ: "kh",
  د: "d",
  ذ: "dh",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "sh",
  ص: "ṣ",
  ض: "ḍ",
  ط: "ṭ",
  ظ: "ẓ",
  ع: "ʿ",
  غ: "gh",
  ف: "f",
  ق: "q",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  و: "w",
  ى: "ā",
  ي: "y",
};

const SHORT_VOWELS: Record<string, string> = {
  "َ": "a", // fatḥa
  "ُ": "u", // ḍamma
  "ِ": "i", // kasra
};

const TANWIN: Record<string, string> = {
  "ً": "an",
  "ٌ": "un",
  "ٍ": "in",
};

const SHADDA = "ّ";
const SUKUN = "ْ";
const SUPERSCRIPT_ALIF = "ٰ";

/** Everything that attaches to a letter rather than standing as one. */
const COMBINING_MARKS = new Set([
  ...Object.keys(SHORT_VOWELS),
  ...Object.keys(TANWIN),
  SHADDA,
  SUKUN,
  SUPERSCRIPT_ALIF,
]);

/** Letters that assimilate the ل of الـ. */
const SUN_LETTERS = new Set([
  "ت",
  "ث",
  "د",
  "ذ",
  "ر",
  "ز",
  "س",
  "ش",
  "ص",
  "ض",
  "ط",
  "ظ",
  "ل",
  "ن",
]);

function transliterateWord(word: string): string {
  let out = "";
  let i = 0;

  // The last consonant written, and where it ended in `out`. A shadda doubles
  // that consonant *in place*, which matters because the shadda may be typed
  // either side of its vowel — رِّ and رّـِ both occur in the wild.
  let lastConsonant = "";
  let lastConsonantEnd = 0;

  /**
   * Index of the shadda that marks article assimilation, if any. It is skipped
   * rather than doubled: `as-salām` already shows the doubling through its
   * hyphenation, and doubling again would give `as-ssalām`.
   */
  let assimilationShaddaAt = -1;

  // Definite article, with sun-letter assimilation.
  if (word.startsWith("ال") && word.length > 2) {
    const next = word[2];
    if (next && SUN_LETTERS.has(next)) {
      out += `a${CONSONANTS[next] ?? ""}-`;
      // The assimilation shadda sits somewhere in the marks attached to the sun
      // letter — before or after its vowel, depending on how it was typed.
      for (let j = 3; j < word.length; j++) {
        const mark = word[j];
        if (!mark || !COMBINING_MARKS.has(mark)) break;
        if (mark === SHADDA) {
          assimilationShaddaAt = j;
          break;
        }
      }
    } else {
      out += "al-";
    }
    i = 2;
  }

  while (i < word.length) {
    const char = word[i];
    if (!char) break;

    // Long vowels: a short vowel followed by its matching letter of prolongation.
    const previous = out.slice(-1);
    if (char === "ا" && previous === "a") {
      out = `${out.slice(0, -1)}ā`;
      i++;
      continue;
    }
    if (char === "و" && previous === "u") {
      out = `${out.slice(0, -1)}ū`;
      i++;
      continue;
    }
    if (char === "ي" && previous === "i") {
      out = `${out.slice(0, -1)}ī`;
      i++;
      continue;
    }

    if (char === SHADDA) {
      if (i === assimilationShaddaAt) {
        // Already represented by the article's hyphenation.
      } else if (lastConsonant) {
        out = out.slice(0, lastConsonantEnd) + lastConsonant + out.slice(lastConsonantEnd);
        lastConsonantEnd += lastConsonant.length;
      }
      i++;
      continue;
    }

    if (char === SUKUN) {
      i++;
      continue;
    }

    if (char === SUPERSCRIPT_ALIF) {
      out += "ā";
      i++;
      continue;
    }

    const tanwin = TANWIN[char];
    if (tanwin) {
      out += tanwin;
      i++;
      continue;
    }

    const shortVowel = SHORT_VOWELS[char];
    if (shortVowel) {
      out += shortVowel;
      i++;
      continue;
    }

    const consonant = CONSONANTS[char];
    if (consonant !== undefined) {
      out += consonant;
      // ا and ة are vowel-like; doubling them with a shadda is never right.
      if (char !== "ا" && char !== "ة" && char !== "ى") {
        lastConsonant = consonant;
        lastConsonantEnd = out.length;
      }
      i++;
      continue;
    }

    // Anything else (Latin text, digits, punctuation) passes through.
    out += char;
    i++;
  }

  return out;
}

/**
 * Transliterate a phrase.
 *
 * Always review the result: final case endings, hamzat al-waṣl across word
 * boundaries and proper nouns all need a human eye.
 */
export function transliterate(text: string): string {
  return text
    .normalize("NFC")
    .split(/(\s+)/)
    .map((part) => (/\s/.test(part) ? part : transliterateWord(part)))
    .join("")
    .trim();
}
