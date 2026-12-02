/**
 * Printing on the company's pre-printed letterhead.
 *
 * Letterhead printing is the default: the app prints no company header, logo or
 * footer, and keeps a blank safe area at the top and bottom of every page so the
 * text never overlaps the stationery. The safe area (mm) is set in Settings.
 */

const MODE_KEY = 'mizan_letterhead_mode';
const MARGINS_KEY = 'mizan_letterhead_margins';

export const DEFAULT_LETTERHEAD_MARGINS = { topMm: 45, bottomMm: 30 };
export const SIDE_MARGIN_MM = 15;
const PLAIN_MARGIN_MM = 10;

export interface LetterheadMargins {
  topMm: number;
  bottomMm: number;
}

/** On unless it was explicitly switched off. */
export function getLetterheadMode(): boolean {
  try {
    return typeof window === 'undefined' || window.localStorage.getItem(MODE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setLetterheadMode(on: boolean): void {
  try {
    window.localStorage.setItem(MODE_KEY, on ? '1' : '0');
  } catch {
    // storage unavailable: the default (on) still applies
  }
}

const clampMm = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 5 && n <= 120 ? Math.round(n) : fallback;
};

export function normalizeLetterheadMargins(m?: Partial<LetterheadMargins> | null): LetterheadMargins {
  return {
    topMm: clampMm(m?.topMm, DEFAULT_LETTERHEAD_MARGINS.topMm),
    bottomMm: clampMm(m?.bottomMm, DEFAULT_LETTERHEAD_MARGINS.bottomMm),
  };
}

export function getLetterheadMargins(): LetterheadMargins {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(MARGINS_KEY) : null;
    return normalizeLetterheadMargins(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_LETTERHEAD_MARGINS };
  }
}

export function storeLetterheadMargins(m?: Partial<LetterheadMargins> | null): void {
  try {
    window.localStorage.setItem(MARGINS_KEY, JSON.stringify(normalizeLetterheadMargins(m)));
  } catch {
    // ignore
  }
}

/** Page margins (mm) for a print: the letterhead safe area, or a plain-paper margin. */
export function pageMarginsMm(letterhead: boolean): { top: number; bottom: number; side: number } {
  if (!letterhead) return { top: PLAIN_MARGIN_MM, bottom: PLAIN_MARGIN_MM, side: PLAIN_MARGIN_MM };
  const m = getLetterheadMargins();
  return { top: m.topMm, bottom: m.bottomMm, side: SIDE_MARGIN_MM };
}

/**
 * Prints with the right @page margins on every page, then removes them.
 * The browser repeats @page margins on each sheet, so page two is as safe as page one.
 */
export function printWithPageMargins(letterhead: boolean = getLetterheadMode(), print: () => void = () => window.print()): void {
  const { top, bottom, side } = pageMarginsMm(letterhead);
  const style = document.createElement('style');
  style.id = 'print-page-margins';
  style.textContent = `@media print { @page { size: A4 portrait; margin: ${top}mm ${side}mm ${bottom}mm ${side}mm; } }`;
  document.getElementById('print-page-margins')?.remove();
  document.head.appendChild(style);
  const cleanup = () => {
    style.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  print();
}
