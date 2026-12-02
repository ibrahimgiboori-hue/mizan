import { describe, expect, it } from 'vitest';
import { DEFAULT_LETTERHEAD_MARGINS, getLetterheadMode, normalizeLetterheadMargins, pageMarginsMm } from '../utils/printLayout';

describe('printing on letterhead', () => {
  it('is the default', () => {
    expect(getLetterheadMode()).toBe(true);
  });
  it('keeps a safe area at the top and bottom of every page', () => {
    expect(pageMarginsMm(true)).toEqual({ top: DEFAULT_LETTERHEAD_MARGINS.topMm, bottom: DEFAULT_LETTERHEAD_MARGINS.bottomMm, side: 15 });
    expect(pageMarginsMm(false)).toEqual({ top: 10, bottom: 10, side: 10 });
  });
  it('rejects margins that would not fit a page', () => {
    expect(normalizeLetterheadMargins({ topMm: 0, bottomMm: 500 })).toEqual(DEFAULT_LETTERHEAD_MARGINS);
    expect(normalizeLetterheadMargins({ topMm: 52.4, bottomMm: 25 })).toEqual({ topMm: 52, bottomMm: 25 });
  });
});
