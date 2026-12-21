import { BoqItem, MaterialRecipeItem } from '../types';
import { normalizeNumericText } from './numericText';

/** The single "system supply" material of an item: one unit per BOQ unit. undefined = none yet, null = detailed rate analysis. */
export function systemMaterial(itemId: string, recipes: MaterialRecipeItem[]): MaterialRecipeItem | null | undefined {
  const own = recipes.filter((m) => m.boqItemId === itemId);
  if (own.length === 0) return undefined;
  return own.length === 1 && Math.abs(own[0].qtyPerBoqUnit - 1) < 1e-9 ? own[0] : null;
}

const key = (s: string) => s.replace(/\s+/g, '').toLowerCase();
const num = (s: string): number => {
  const t = s.trim();
  if (!t || !/^[\d٠-٩۰-۹.,٫٬\s]+$/.test(t)) return NaN;
  return Number(normalizeNumericText(t));
};

/**
 * Reads supplier unit prices copied from a spreadsheet. Full rows are matched to items by
 * description; a bare column of prices is taken in item order (only when the counts match).
 */
export function parseSupplierPrices(
  text: string,
  items: Pick<BoqItem, 'id' | 'itemCode' | 'descriptionAr'>[]
): Record<string, number> {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: Record<string, number> = {};
  if (lines.length === items.length && lines.every((l) => Number.isFinite(num(l)))) {
    lines.forEach((l, i) => (out[items[i].id] = num(l)));
    return out;
  }
  for (const line of lines) {
    const cells = line.split('\t').map((c) => c.trim());
    const item = items.find((b) => cells.some((c) => key(c) === key(b.descriptionAr)));
    if (!item) continue;
    const nums = cells.map(num).filter((n) => Number.isFinite(n));
    if (nums.length === 0) continue;
    const [q, rate, total] = nums.slice(-3);
    // qty × rate ≈ amount → the rate is the middle number; otherwise the last number
    const hasAmount = nums.length >= 3 && Math.abs(q * rate - total) <= Math.max(1, total * 0.005);
    out[item.id] = hasAmount ? rate : nums[nums.length - 1];
  }
  return out;
}
