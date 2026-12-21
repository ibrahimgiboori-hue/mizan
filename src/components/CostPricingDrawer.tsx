import React, { useEffect, useState } from 'react';
import { BoqItem, Language, MaterialRecipeItem, ProjectState } from '../types';
import { exclFromIncl, formatNumber, round2 } from '../utils/calculations';
import { parseSupplierPrices, systemMaterial } from '../utils/costPricing';
import { normalizeNumericText } from '../utils/numericText';
import { SlideDrawer } from './ui/ArchitecturalKit';
import { NumberInput } from './ui/NumberInput';

export interface CostPricingPayload {
  items: BoqItem[];
  materials: MaterialRecipeItem[];
}

interface Props {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onSave: (payload: CostPricingPayload) => void;
}

const toNumber = (s: string) => {
  const v = Number(normalizeNumericText(s || ''));
  return Number.isFinite(v) && v > 0 ? v : 0;
};
const CELL = 'w-24 px-2 py-1.5 text-sm bg-white border border-slate-300 rounded-md font-mono-num disabled:bg-slate-100';

/** One screen for the cost side of the whole BOQ: supplier price and contractor rate per item. */
export function CostPricingDrawer({ open, state, lang, onClose, onSave }: Props) {
  const ar = lang === 'ar';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const [incl, setIncl] = useState(false);
  const [supplier, setSupplier] = useState('');
  const [material, setMaterial] = useState<Record<string, string>>({});
  const [labor, setLabor] = useState<Record<string, string>>({});
  const [allLabor, setAllLabor] = useState('');
  const [paste, setPaste] = useState('');

  const shown = (excl: number) => (excl > 0 ? String(round2(incl ? excl * (1 + vatRate) : excl)) : '');
  const toExcl = (v: number) => (incl ? exclFromIncl(v, vatRate) : v);

  // Saved values are converted for display; only fields the user touches are written back.
  useEffect(() => {
    if (!open) return;
    setMaterial({});
    setLabor({});
    setAllLabor('');
    setPaste('');
    setSupplier('');
  }, [open, incl]);

  const rows = state.boqItems.map((b) => {
    const mat = systemMaterial(b.id, state.materialRecipes);
    const detailed = mat === null;
    const noMaterial = b.scopeType === 'Labor Only';
    const split = !!b.laborSplits?.length;
    const detailedCost = state.materialRecipes
      .filter((m) => m.boqItemId === b.id)
      .reduce((s, m) => s + m.qtyPerBoqUnit * m.approvedUnitPriceExclVat, 0);
    const matText = material[b.id] ?? (mat ? shown(mat.approvedUnitPriceExclVat) : '');
    // an automatic (derived) contractor rate is not a real quote, so it is not prefilled
    const labText = labor[b.id] ?? (b.laborRateMode === 'auto' ? '' : shown(b.laborUnitRate));
    const matExcl = noMaterial ? 0 : detailed ? detailedCost : material[b.id] !== undefined ? toExcl(toNumber(matText)) : mat?.approvedUnitPriceExclVat ?? 0;
    const labExcl = labor[b.id] !== undefined ? toExcl(toNumber(labText)) : b.laborRateMode === 'auto' ? 0 : b.laborUnitRate;
    const margin = b.sellRateExclVat - matExcl - labExcl;
    return { b, mat, detailed, noMaterial, split, matText, labText, matExcl, labExcl, margin };
  });

  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + r.b.contractQty * f(r), 0);
  const sales = sum((r) => r.b.sellRateExclVat);
  const materials = sum((r) => r.matExcl);
  const laborCost = sum((r) => r.labExcl);
  const margin = sales - materials - laborCost;

  const applyPaste = (text: string) => {
    setPaste(text);
    const prices = parseSupplierPrices(text, state.boqItems);
    setMaterial((prev) => {
      const next = { ...prev };
      for (const r of rows) if (!r.detailed && !r.noMaterial && prices[r.b.id] > 0) next[r.b.id] = String(prices[r.b.id]);
      return next;
    });
  };

  const applyLabor = () => {
    if (!toNumber(allLabor)) return;
    setLabor(Object.fromEntries(rows.filter((r) => !r.split).map((r) => [r.b.id, allLabor])));
  };

  const save = () => {
    const stamp = Date.now();
    const items: BoqItem[] = [];
    const mats: MaterialRecipeItem[] = [];
    rows.forEach((r, i) => {
      if (!r.split && labor[r.b.id] !== undefined && toNumber(labor[r.b.id]) > 0) {
        items.push({ ...r.b, laborUnitRate: toExcl(toNumber(labor[r.b.id])), laborRateMode: 'agreed' });
      }
      if (!r.detailed && !r.noMaterial && toNumber(r.matText) > 0 && (material[r.b.id] !== undefined || supplier.trim())) {
        mats.push({
          ...(r.mat ?? {
            id: `mat-${stamp}-${i}`,
            boqItemId: r.b.id,
            materialName: `${ar ? 'مواد نظام' : 'System materials'} ${r.b.descriptionAr}`,
            unit: r.b.unit,
            qtyPerBoqUnit: 1,
          }),
          approvedUnitPriceExclVat: material[r.b.id] !== undefined ? toExcl(toNumber(r.matText)) : r.mat!.approvedUnitPriceExclVat,
          assignedSupplierName: supplier.trim() || r.mat?.assignedSupplierName,
        });
      }
    });
    onSave({ items, materials: mats });
    onClose();
  };

  return (
    <SlideDrawer open={open} onClose={onClose} title={ar ? 'تسعير التكلفة' : 'Cost pricing'} size="xl">
      <div className="p-6 space-y-4">
        <div className="flex flex-wrap items-end gap-3 text-xs font-semibold text-slate-700">
          <select aria-label={ar ? 'الضريبة' : 'VAT'} value={incl ? 'incl' : 'excl'} onChange={(e) => setIncl(e.target.value === 'incl')} className="px-2 py-1.5 border border-slate-300 rounded-md">
            <option value="excl">{ar ? 'الأسعار قبل الضريبة' : 'Prices before VAT'}</option>
            <option value="incl">{ar ? 'الأسعار شاملة الضريبة' : 'Prices incl. VAT'}</option>
          </select>
          <input aria-label={ar ? 'المورد' : 'Supplier'} placeholder={ar ? 'المورد' : 'Supplier'} value={supplier} onChange={(e) => setSupplier(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded-md" />
          <NumberInput aria-label={ar ? 'سعر المقاول لكل البنود' : 'Contractor rate for all'} placeholder={ar ? 'سعر المقاول' : 'Contractor rate'} value={allLabor} onChange={(e) => setAllLabor(e.target.value)} className={CELL} />
          <button type="button" onClick={applyLabor} className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-md">{ar ? 'تطبيق على الكل' : 'Apply to all'}</button>
        </div>
        <textarea aria-label={ar ? 'لصق أسعار المورد' : 'Paste supplier prices'} placeholder={ar ? 'لصق أسعار المورد من إكسل' : 'Paste supplier prices from Excel'} value={paste} onChange={(e) => applyPaste(e.target.value)} rows={3} dir="auto" className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg font-mono-num" />
        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                {(ar ? ['البند', 'الكمية', 'سعر المالك', 'سعر المورد', 'سعر المقاول', 'هامش الوحدة'] : ['Item', 'Qty', 'Owner rate', 'Supplier', 'Contractor', 'Unit margin']).map((h) => (
                  <th key={h} className="py-2 px-3 text-start whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.b.id}>
                  <td className="py-1.5 px-3 whitespace-nowrap">{r.b.itemCode} · {r.b.descriptionAr}</td>
                  <td className="py-1.5 px-3 font-mono-num">{formatNumber(r.b.contractQty)}</td>
                  <td className="py-1.5 px-3 font-mono-num">{shown(r.b.sellRateExclVat)}</td>
                  <td className="py-1.5 px-3">
                    {r.noMaterial ? '—' : r.detailed ? (
                      <span className="text-slate-500">{ar ? 'تحليل تفصيلي' : 'Rate analysis'} {shown(r.matExcl)}</span>
                    ) : (
                      <NumberInput aria-label={`${ar ? 'سعر المورد' : 'Supplier price'} ${r.b.itemCode}`} value={r.matText} onChange={(e) => setMaterial((p) => ({ ...p, [r.b.id]: e.target.value }))} className={CELL} />
                    )}
                  </td>
                  <td className="py-1.5 px-3">
                    <NumberInput aria-label={`${ar ? 'سعر المقاول' : 'Contractor rate'} ${r.b.itemCode}`} disabled={r.split} value={r.split ? shown(r.b.laborUnitRate) : r.labText} onChange={(e) => setLabor((p) => ({ ...p, [r.b.id]: e.target.value }))} className={CELL} />
                  </td>
                  <td className={`py-1.5 px-3 font-mono-num ${r.margin < 0 ? 'text-red-700' : ''}`}>{round2(incl ? r.margin * (1 + vatRate) : r.margin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 text-xs font-semibold">
          <div className="font-mono-num text-slate-700">
            {ar ? 'قبل الضريبة: ' : 'Before VAT: '}
            {ar ? 'العقد' : 'Contract'} {formatNumber(sales)} · {ar ? 'المواد' : 'Materials'} {formatNumber(materials)} · {ar ? 'المصنعية' : 'Labor'} {formatNumber(laborCost)} · {ar ? 'الهامش' : 'Margin'} {formatNumber(margin)} ({sales > 0 ? round2((margin / sales) * 100) : 0}%)
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">{ar ? 'إلغاء' : 'Cancel'}</button>
            <button type="button" onClick={save} className="px-4 py-2 text-sm text-white bg-teal-700 hover:bg-teal-800 rounded-lg">{ar ? 'حفظ' : 'Save'}</button>
          </div>
        </div>
      </div>
    </SlideDrawer>
  );
}
