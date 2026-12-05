import { Plus } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BoqItem, Language, ProjectState, ScopeType } from '../types';
import { exclFromIncl, formatNumber, lineAmounts, round2 } from '../utils/calculations';
import { getBoqUnitOptions } from '../utils/categories';
import { normalizeNumericText } from '../utils/numericText';
import { SlideDrawer } from './ui/ArchitecturalKit';
import { NumberInput } from './ui/NumberInput';

/** Next item number following the pattern of the last one: 1.4 → 1.5, B-09 → B-10, else PREFIX-01. */
export function nextItemNumber(items: Pick<BoqItem, 'itemCode'>[], prefix: string): string {
  const used = new Set(items.map((b) => (b.itemCode || '').trim()));
  const last = [...items].reverse().find((b) => /\d+\s*$/.test(b.itemCode || ''));
  let base: string;
  let n: number;
  let width: number;
  if (last) {
    const m = /^(.*?)(\d+)\s*$/.exec(last.itemCode.trim())!;
    base = m[1];
    n = parseInt(m[2], 10) + 1;
    width = m[2].length;
  } else {
    base = `${prefix}-`;
    n = 1;
    width = 2;
  }
  let code = `${base}${String(n).padStart(width, '0')}`;
  while (used.has(code)) {
    n += 1;
    code = `${base}${String(n).padStart(width, '0')}`;
  }
  return code;
}

const toNumber = (s: string): number => {
  const v = Number(normalizeNumericText(s));
  return Number.isFinite(v) ? v : 0;
};

const CELL = 'w-full px-2 py-1.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600';

interface QuickAddProps {
  state: ProjectState;
  lang: Language;
  /** Increment to move the cursor to the description field. */
  focusNonce: number;
  onAdd: (item: BoqItem) => void;
  /** Table columns before the item number (checkbox, materials). */
  leadingCols: number;
}

/**
 * The last row of the BOQ table: type an item the way it appears in the contract
 * (number, description, unit, quantity, unit rate) and press Enter.
 */
export function BoqQuickAddRow({ state, lang, focusNonce, onAdd, leadingCols }: QuickAddProps) {
  const ar = lang === 'ar';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const prefix = state.companyProfile?.companyCode?.trim() || 'ARK';
  const mixed = state.projectInfo.projectMode === 'Mixed';
  const defaultScope: ScopeType = state.projectInfo.projectMode === 'Labor Only' ? 'Labor Only' : 'Supply & Install';
  const suggested = useMemo(() => nextItemNumber(state.boqItems, prefix), [state.boqItems, prefix]);
  const [code, setCode] = useState('');
  const [desc, setDesc] = useState('');
  const [unit, setUnit] = useState('');
  const [qty, setQty] = useState('');
  const [rate, setRate] = useState('');
  const [scope, setScope] = useState<ScopeType>(defaultScope);
  const [error, setError] = useState('');
  const descRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusNonce > 0) {
      descRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      descRef.current?.focus();
    }
  }, [focusNonce]);

  const units = useMemo(() => {
    const own = state.boqItems.map((b) => b.unit.trim()).filter(Boolean);
    return [...new Set([...own, ...getBoqUnitOptions(lang)])];
  }, [state.boqItems, lang]);

  const finalCode = code.trim() || suggested;
  const q = toNumber(qty);
  const r = toNumber(rate);
  const total = q > 0 && r > 0 ? round2(q * r) : 0;

  const submit = () => {
    const missing: string[] = [];
    if (!desc.trim()) missing.push(ar ? 'الوصف' : 'description');
    if (!unit.trim()) missing.push(ar ? 'الوحدة' : 'unit');
    if (q <= 0) missing.push(ar ? 'الكمية' : 'quantity');
    if (r <= 0) missing.push(ar ? 'سعر الوحدة' : 'unit rate');
    if (missing.length) {
      setError(ar ? `أكمل: ${missing.join('، ')}` : `Complete: ${missing.join(', ')}`);
      return;
    }
    if (state.boqItems.some((b) => b.itemCode.trim() === finalCode)) {
      setError(ar ? `رقم البند ${finalCode} مستخدم.` : `Item ${finalCode} already exists.`);
      return;
    }
    onAdd({
      id: `boq-${Date.now()}`,
      itemCode: finalCode,
      descriptionAr: desc.trim(),
      descriptionEn: desc.trim(),
      scopeType: mixed ? scope : defaultScope,
      unit: unit.trim(),
      contractQty: q,
      sellRateExclVat: exclFromIncl(r, vatRate),
      laborSubcontractorName: '',
      laborUnitRate: 0,
      laborRateMode: 'auto',
      primarySupplierName: '',
      pettyCashUnitAllowance: 0,
    });
    setCode('');
    setDesc('');
    setUnit('');
    setQty('');
    setRate('');
    setError('');
    descRef.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  };

  return (
    <>
      <tr className="bg-teal-50/40 border-t-2 border-teal-100" data-quick-add="">
        {Array.from({ length: leadingCols }).map((_, i) => (
          <td key={i} className={i === leadingCols - 1 ? 'py-2 px-3 text-xs font-semibold text-teal-800 whitespace-nowrap' : 'py-2 px-3'}>
            {i === leadingCols - 1 ? (ar ? 'بند جديد' : 'New item') : null}
          </td>
        ))}
        <td className="py-2 px-2 w-28">
          <input
            aria-label={ar ? 'رقم البند' : 'Item no.'}
            value={code}
            placeholder={suggested}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={onKey}
            className={`${CELL} font-mono-num`}
          />
        </td>
        <td className="py-2 px-2 min-w-[220px]">
          <input
            ref={descRef}
            aria-label={ar ? 'الوصف' : 'Description'}
            placeholder={ar ? 'الوصف' : 'Description'}
            value={desc}
            onChange={(e) => {
              setDesc(e.target.value);
              setError('');
            }}
            onKeyDown={onKey}
            className={CELL}
          />
          {mixed && (
            <select
              aria-label={ar ? 'نوع البند' : 'Item type'}
              value={scope}
              onChange={(e) => setScope(e.target.value as ScopeType)}
              className={`${CELL} mt-1.5`}
            >
              <option value="Supply & Install">{ar ? 'توريد وتركيب' : 'Supply & install'}</option>
              <option value="Labor Only">{ar ? 'مصنعية فقط' : 'Labor only'}</option>
            </select>
          )}
        </td>
        <td className="py-2 px-2">
          <div className="flex items-center gap-1.5 justify-end">
            <NumberInput
              aria-label={ar ? 'الكمية' : 'Quantity'}
              placeholder={ar ? 'الكمية' : 'Qty'}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              onKeyDown={onKey}
              className={`${CELL} w-24 font-mono-num`}
            />
            <input
              aria-label={ar ? 'الوحدة' : 'Unit'}
              placeholder={ar ? 'الوحدة' : 'Unit'}
              list="boq-quick-units"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              onKeyDown={onKey}
              className={`${CELL} w-20`}
            />
            <datalist id="boq-quick-units">
              {units.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </div>
        </td>
        <td className="py-2 px-2">
          <NumberInput
            aria-label={ar ? 'سعر الوحدة' : 'Unit rate'}
            placeholder={ar ? 'سعر الوحدة' : 'Rate'}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            onKeyDown={onKey}
            className={`${CELL} w-28 font-mono-num`}
          />
        </td>
        <td colSpan={2} className="py-2 px-3 text-end font-mono-num text-xs text-slate-600 whitespace-nowrap">
          {total > 0 ? `${ar ? 'الإجمالي' : 'Total'} ${formatNumber(total)}` : ''}
        </td>
        <td className="py-2 px-3 text-end sticky end-0 bg-teal-50">
          <button
            type="button"
            onClick={submit}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {ar ? 'إضافة' : 'Add'}
          </button>
        </td>
      </tr>
      {error && (
        <tr>
          <td colSpan={leadingCols + 6} className="px-3 pb-2 text-xs font-semibold text-red-700 text-end">
            {error}
          </td>
        </tr>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Paste from Excel
// ---------------------------------------------------------------------------

export interface PastedRow {
  code: string;
  desc: string;
  unit: string;
  qty: number;
  rate: number;
  issue?: string;
}

const isNum = (s: string) => {
  const t = s.trim();
  if (!t) return false;
  // Allow digits with thousands separators, decimals, Arabic-Indic digits
  return /^[\d٠-٩۰-۹.,٫٬\s]+$/.test(t) && /[\d٠-٩۰-۹]/.test(t);
};

/** Reads rows copied from a spreadsheet: number, description, unit, quantity, rate (and an optional total). */
export function parsePastedBoq(text: string): PastedRow[] {
  const rows: PastedRow[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const cells = rawLine.split('\t').map((c) => c.trim());
    const nums: { i: number; v: number }[] = [];
    cells.forEach((c, i) => {
      if (isNum(c)) nums.push({ i, v: Number(normalizeNumericText(c)) });
    });
    // A trailing total (qty × rate) is ignored
    if (nums.length >= 3) {
      const [a, b, c] = nums.slice(-3);
      if (Math.abs(a.v * b.v - c.v) <= Math.max(1, c.v * 0.005)) nums.pop();
    }
    const texts = cells.map((c, i) => ({ c, i })).filter((x) => x.c && !nums.some((n) => n.i === x.i));
    if (nums.length < 2) {
      // Headings and notes have no quantity and rate
      if (texts.length === 0) continue;
      continue;
    }
    const qtyCell = nums[nums.length - 2];
    const rateCell = nums[nums.length - 1];
    // Item number: a short first cell with a digit, or a leading number before the description
    let code = '';
    const first = cells[0] ?? '';
    const firstIsCode = first && first.length <= 14 && /\d/.test(first) && !first.includes(' ') && 0 < qtyCell.i;
    if (firstIsCode) code = first;
    const rest = texts.filter((x) => !(firstIsCode && x.i === 0));
    // Unit: the short text right before the quantity, else the shortest text
    const beforeQty = rest.filter((x) => x.i < qtyCell.i);
    const unitCand = [...beforeQty].reverse().find((x) => x.c.length <= 12) ?? rest.find((x) => x.c.length <= 12 && x.i > qtyCell.i);
    const descCand = rest.filter((x) => x !== unitCand).sort((a, b) => b.c.length - a.c.length)[0];
    rows.push({
      code,
      desc: descCand?.c ?? '',
      unit: unitCand && unitCand !== descCand ? unitCand.c : '',
      qty: qtyCell.v,
      rate: rateCell.v,
    });
  }
  return rows;
}

interface PasteDrawerProps {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onAddMany: (items: BoqItem[]) => void;
}

export function BoqPasteDrawer({ open, state, lang, onClose, onAddMany }: PasteDrawerProps) {
  const ar = lang === 'ar';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const prefix = state.companyProfile?.companyCode?.trim() || 'ARK';
  const [text, setText] = useState('');
  const [pricesIncl, setPricesIncl] = useState(true);
  const scope: ScopeType = state.projectInfo.projectMode === 'Labor Only' ? 'Labor Only' : 'Supply & Install';

  useEffect(() => {
    if (open) setText('');
  }, [open]);

  const parsed = useMemo(() => {
    const rows = parsePastedBoq(text);
    const taken = new Set(state.boqItems.map((b) => b.itemCode.trim()));
    const pool: Pick<BoqItem, 'itemCode'>[] = [...state.boqItems];
    return rows.map((r) => {
      let issue: string | undefined;
      if (!r.desc) issue = ar ? 'بدون وصف' : 'No description';
      else if (!r.unit) issue = ar ? 'بدون وحدة' : 'No unit';
      else if (r.qty <= 0 || r.rate <= 0) issue = ar ? 'الكمية أو السعر صفر' : 'Zero qty or rate';
      let code = r.code;
      if (!issue) {
        if (code && taken.has(code)) issue = ar ? 'رقم مكرر' : 'Duplicate no.';
        if (!code) code = nextItemNumber(pool, prefix);
        if (!issue) {
          taken.add(code);
          pool.push({ itemCode: code });
        }
      }
      return { ...r, code, issue };
    });
  }, [text, state.boqItems, prefix, ar]);

  const valid = parsed.filter((r) => !r.issue);
  const totalIncl = round2(
    valid.reduce((s, r) => s + (pricesIncl ? round2(r.qty * r.rate) : lineAmounts(r.qty, r.rate, vatRate).incl), 0)
  );

  const add = () => {
    const stamp = Date.now();
    onAddMany(
      valid.map((r, i) => ({
        id: `boq-${stamp}-${i}`,
        itemCode: r.code,
        descriptionAr: r.desc,
        descriptionEn: r.desc,
        scopeType: scope,
        unit: r.unit,
        contractQty: r.qty,
        sellRateExclVat: pricesIncl ? exclFromIncl(r.rate, vatRate) : r.rate,
        laborSubcontractorName: '',
        laborUnitRate: 0,
        laborRateMode: 'auto',
        primarySupplierName: '',
        pettyCashUnitAllowance: 0,
      }))
    );
    onClose();
  };

  return (
    <SlideDrawer open={open} onClose={onClose} title={ar ? 'لصق من إكسل' : 'Paste from Excel'} size="xl">
      <div className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 font-semibold">
            {ar ? 'رقم البند · الوصف · الوحدة · الكمية · سعر الوحدة' : 'No. · Description · Unit · Qty · Unit rate'}
          </div>
          <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-xs font-semibold">
            <button
              type="button"
              onClick={() => setPricesIncl(true)}
              className={`px-3 py-1.5 ${pricesIncl ? 'bg-teal-700 text-white' : 'bg-white text-slate-700'}`}
            >
              {ar ? 'الأسعار شاملة الضريبة' : 'Prices incl. VAT'}
            </button>
            <button
              type="button"
              onClick={() => setPricesIncl(false)}
              className={`px-3 py-1.5 ${!pricesIncl ? 'bg-teal-700 text-white' : 'bg-white text-slate-700'}`}
            >
              {ar ? 'قبل الضريبة' : 'Before VAT'}
            </button>
          </div>
        </div>
        <textarea
          aria-label={ar ? 'البنود' : 'Items'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          dir="auto"
          className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg font-mono-num"
        />
        {parsed.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-2 px-3 text-start">{ar ? 'رقم البند' : 'No.'}</th>
                  <th className="py-2 px-3 text-start">{ar ? 'الوصف' : 'Description'}</th>
                  <th className="py-2 px-3 text-start">{ar ? 'الوحدة' : 'Unit'}</th>
                  <th className="py-2 px-3 text-end">{ar ? 'الكمية' : 'Qty'}</th>
                  <th className="py-2 px-3 text-end">{ar ? 'سعر الوحدة' : 'Rate'}</th>
                  <th className="py-2 px-3 text-start"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsed.map((r, i) => (
                  <tr key={i} className={r.issue ? 'bg-red-50/60 text-slate-500' : ''}>
                    <td className="py-2 px-3 font-mono-num">{r.code || '—'}</td>
                    <td className="py-2 px-3">{r.desc || '—'}</td>
                    <td className="py-2 px-3">{r.unit || '—'}</td>
                    <td className="py-2 px-3 text-end font-mono-num">{formatNumber(r.qty)}</td>
                    <td className="py-2 px-3 text-end font-mono-num">{formatNumber(r.rate)}</td>
                    <td className="py-2 px-3 text-red-700 font-semibold whitespace-nowrap">{r.issue ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
          <div className="text-xs text-slate-600 font-mono-num">
            {valid.length > 0 && `${ar ? 'الإجمالي' : 'Total'} ${formatNumber(totalIncl)}`}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={valid.length === 0}
              onClick={add}
              className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-40"
            >
              {ar ? `إضافة ${valid.length} بند` : `Add ${valid.length} items`}
            </button>
          </div>
        </div>
      </div>
    </SlideDrawer>
  );
}

