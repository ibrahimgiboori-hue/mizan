/**
 * Automatic kashida (tatweel ـ) for Arabic display text.
 *
 * One elongation per word, placed where Arabic calligraphy places it:
 * after seen/sad, before a final taa marbuta or haa, before the final letter,
 * or at the end of a joined segment. Never after the definite article's lam,
 * never inside lam-alef, never in words of fewer than three letters, and
 * never in words that already carry a tatweel.
 */

export const TATWEEL = 'ـ';

/** Letters that join to the following letter. */
const DUAL_JOINING = new Set(Array.from('بتثجحخسشصضطظعغفقكلمنهيئىیکگپچڤ'));
/** Letters that join only to the preceding letter (end a joined segment). */
const RIGHT_JOINING = new Set(Array.from('اأإآٱدذرزوؤة'));
const SEEN_SAD = new Set(Array.from('سشصض'));
const ALEFS = new Set(Array.from('اأإآٱ'));
const FINAL_SOFT = new Set(Array.from('ةه'));

const WORD_RE = /[ء-غـ-ٰٟ-ۓ]+/g;
const MARK_RE = /[ً-ٰٟ]/;

interface Letter {
  ch: string;
  /** Index in the word just after this letter and its diacritics. */
  end: number;
}

function splitLetters(word: string): Letter[] {
  const out: Letter[] = [];
  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i];
    if (MARK_RE.test(ch)) {
      if (out.length) out[out.length - 1].end = i + 1;
      continue;
    }
    out.push({ ch, end: i + 1 });
  }
  return out;
}

/** Index of the last letter of a leading definite article, or -1. */
function articleEnd(letters: Letter[]): number {
  const s = letters.map((l) => l.ch).join('');
  if (s.startsWith('لل')) return 1;
  const m = /^([وفبك]?)ال/.exec(s);
  return m ? m[1].length + 1 : -1;
}

/** Position (letter index) after which the kashida goes, or -1. */
export function kashidaPosition(word: string): number {
  if (word.includes(TATWEEL)) return -1;
  const letters = splitLetters(word);
  const n = letters.length;
  if (n < 3) return -1;
  const skipThrough = articleEnd(letters);
  let best = -1;
  let bestScore = 0;
  for (let i = Math.max(0, skipThrough + 1); i < n - 1; i += 1) {
    const a = letters[i].ch;
    const b = letters[i + 1].ch;
    if (!DUAL_JOINING.has(a) || b === 'ء') continue;
    if (a === 'ل' && ALEFS.has(b)) continue;
    const isLast = i + 1 === n - 1;
    let score = 1;
    if (SEEN_SAD.has(a)) score = i === 0 ? 3.5 : 5;
    else if (isLast && FINAL_SOFT.has(b)) score = 4;
    else if (isLast) score = 3;
    else if (RIGHT_JOINING.has(b)) score = 2.5;
    if (score >= bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}

export function kashidaWord(word: string, count = 1): string {
  const pos = kashidaPosition(word);
  if (pos < 0) return word;
  const at = splitLetters(word)[pos].end;
  return word.slice(0, at) + TATWEEL.repeat(count) + word.slice(at);
}

/** Adds one kashida to every eligible Arabic word in the text. */
export function applyKashida(text: string, count = 1): string {
  if (!text || !/[ء-ي]/.test(text)) return text;
  return text.replace(WORD_RE, (w) => kashidaWord(w, count));
}

/** Removes every tatweel (for search, copy, comparison). */
export function stripKashida(text: string): string {
  return text.split(TATWEEL).join('');
}
