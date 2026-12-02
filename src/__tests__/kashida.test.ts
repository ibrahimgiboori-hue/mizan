import { describe, expect, it } from 'vitest';
import { applyKashida, kashidaWord, stripKashida } from '../utils/kashida';

describe('automatic kashida', () => {
  const cases: [string, string][] = [
    ['التكاليف', 'التكاليـف'],
    ['الميزانية', 'الميزانيـة'],
    ['المشروع', 'المشـروع'],
    ['للمشروع', 'للمشـروع'],
    ['لوحة', 'لوحـة'],
    ['التحكم', 'التحكـم'],
    ['جدول', 'جـدول'],
    ['الكميات', 'الكميـات'],
    ['والمعدات', 'والمعـدات'],
    ['الحسابات', 'الحسـابات'],
    ['ضريبة', 'ضريبـة'],
    ['ميزان', 'ميـزان'],
    ['الاحتياطي', 'الاحتياطـي'],
  ];
  it.each(cases)('%s → %s', (word, expected) => {
    expect(kashidaWord(word)).toBe(expected);
  });

  it('leaves short words, lam-alef and words without a joint alone', () => {
    expect(kashidaWord('من')).toBe('من');
    expect(kashidaWord('إداري')).toBe('إداري');
    expect(kashidaWord('لا')).toBe('لا');
    expect(kashidaWord('الإعلان')).not.toContain('لـا');
  });

  it('never elongates the definite article', () => {
    for (const w of ['الموازنة', 'والتوريد', 'بالمشروع', 'للعقد']) {
      const out = kashidaWord(w);
      expect(out.startsWith('الـ') || out.startsWith('والـ') || out.startsWith('بالـ') || out.startsWith('للـ') || out.startsWith('لـ')).toBe(false);
    }
  });

  it('is idempotent and reversible', () => {
    const title = 'المركز النقدي للمشروع — 2026';
    const once = applyKashida(title);
    expect(applyKashida(once)).toBe(once);
    expect(stripKashida(once)).toBe(title);
  });

  it('ignores Latin text and numbers', () => {
    expect(applyKashida('Monthly cash flow 2026')).toBe('Monthly cash flow 2026');
  });

  it('keeps diacritics attached to their letter', () => {
    expect(stripKashida(kashidaWord('مُقَدَّمَة'))).toBe('مُقَدَّمَة');
    expect(kashidaWord('مُقَدَّمَة')).toContain('مَـة');
  });
});
