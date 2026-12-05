import { Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ExpenseVatMode, Language, PettyCashCustody, PettyCashExpense, ProjectState } from '../types';
import { buildExpenseAmountFields, expenseInclVat, formatCurrency, getExpenseAmounts, round2 } from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { dateProblem } from '../utils/workflowRules';
import { FocusedEntryView, INPUT_CLS, LABEL_CLS } from './ui/ArchitecturalKit';
import { FieldError } from './ui/DataBits';
import { NumberInput } from './ui/NumberInput';

type Row = { id: string; date: string; desc: string; category: string; receipt: string; amount: string; vat: ExpenseVatMode };

const blank = (date: string, vat: ExpenseVatMode = 'incl'): Row => ({
  id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  date,
  desc: '',
  category: '',
  receipt: '',
  amount: '',
  vat,
});

const isEmpty = (r: Row) => !r.desc.trim() && !r.category.trim() && !r.receipt.trim() && !(Number(r.amount) > 0);

/**
 * Custody expense statement: the supervisor's receipts typed line by line, as on the paper
 * statement, and saved together. A new line appears as soon as the last one is used.
 */
export function ExpenseSheet({
  lang,
  state,
  custodies,
  initialCustodyId,
  categories,
  onAddExpense,
  onBack,
  onSaved,
  savedNotice,
  onDismissSavedNotice,
}: {
  lang: Language;
  state: ProjectState;
  custodies: PettyCashCustody[];
  initialCustodyId: string;
  categories: string[];
  onAddExpense: (e: PettyCashExpense) => void;
  onBack: () => void;
  onSaved: (notice: string, custodyId: string) => void;
  savedNotice?: string | null;
  onDismissSavedNotice?: () => void;
}) {
  const ar = lang === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);
  const vat = state.projectInfo.vatRate ?? 0.15;
  const currency = state.projectInfo.currency || 'SAR';
  const [custodyId, setCustodyId] = useState(initialCustodyId);
  const [rows, setRows] = useState<Row[]>(() => [blank(todayLocal()), blank(todayLocal()), blank(todayLocal())]);
  const [error, setError] = useState<string | null>(null);

  const cust = custodies.find((c) => c.id === custodyId);
  const spentBefore = useMemo(
    () => round2(state.pettyCashExpenses.filter((e) => e.custodyId === custodyId).reduce((s, e) => s + expenseInclVat(e, vat), 0)),
    [state.pettyCashExpenses, custodyId, vat]
  );
  const inclOf = (r: Row) => getExpenseAmounts(buildExpenseAmountFields(Number(r.amount) || 0, r.vat, vat), vat).incl;
  const total = round2(rows.reduce((s, r) => s + inclOf(r), 0));
  const remainingAfter = cust ? round2(cust.issuedAmountInclVat - spentBefore - total) : 0;

  const patch = (id: string, p: Partial<Row>) =>
    setRows((prev) => {
      const next = prev.map((r) => (r.id === id ? { ...r, ...p } : r));
      const last = next[next.length - 1];
      return isEmpty(last) ? next : [...next, blank(last.date, last.vat)];
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!cust) return setError(L('اختر العهدة.', 'Choose a custody.'));
    const used = rows.filter((r) => !isEmpty(r));
    if (used.length === 0) return setError(L('أدخل مصروفاً واحداً على الأقل.', 'Enter at least one expense.'));
    for (const [i, r] of used.entries()) {
      const n = i + 1;
      const dErr = dateProblem(state, r.date, lang, { date: cust.date, labelAr: 'تاريخ إصدار العهدة', labelEn: 'the custody issue date' });
      if (dErr) return setError(`${L('السطر', 'Line')} ${n}: ${dErr}`);
      if (!r.desc.trim()) return setError(L(`السطر ${n}: اكتب البيان.`, `Line ${n}: enter a description.`));
      if (!(Number(r.amount) > 0)) return setError(L(`السطر ${n}: أدخل المبلغ.`, `Line ${n}: enter the amount.`));
      if (!r.category.trim()) return setError(L(`السطر ${n}: اختر التصنيف.`, `Line ${n}: choose a category.`));
    }
    const stamp = Date.now();
    used.forEach((r, i) =>
      onAddExpense({
        id: `exp-${stamp}-${i}`,
        custodyId,
        date: r.date,
        description: r.desc.trim(),
        category: r.category.trim(),
        receiptRef: r.receipt.trim(),
        notes: '',
        ...buildExpenseAmountFields(Number(r.amount) || 0, r.vat, vat),
      })
    );
    const lastVat = used[used.length - 1].vat;
    setRows([blank(todayLocal(), lastVat), blank(todayLocal(), lastVat), blank(todayLocal(), lastVat)]);
    onSaved(
      L(
        `تم تسجيل ${used.length} مصروف على العهدة ${cust.custodyRef} بمبلغ ${formatCurrency(total, currency)}.`,
        `Recorded ${used.length} expense(s) on ${cust.custodyRef} (${formatCurrency(total, currency)}).`
      ),
      custodyId
    );
  };

  const CELL = 'w-full px-2 py-1.5 text-sm bg-white border border-slate-300 rounded-md';
  return (
    <FocusedEntryView
      lang={lang}
      title={L('مصروف عهدة', 'Custody expenses')}
      subtitle={cust ? `${cust.custodyRef} · ${cust.supervisorName}` : undefined}
      onBack={onBack}
      savedNotice={savedNotice}
      onDismissSavedNotice={onDismissSavedNotice}
      wide
    >
      <form onSubmit={submit} className="p-6 space-y-5" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div>
            <label className={LABEL_CLS}>{L('العهدة', 'Custody')}</label>
            <select value={custodyId} onChange={(e) => setCustodyId(e.target.value)} className={INPUT_CLS}>
              {custodies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.custodyRef} — {c.supervisorName}
                </option>
              ))}
            </select>
          </div>
          {cust && (
            <div className="text-xs text-slate-600 font-mono-num sm:text-end">
              {L('المتبقي في العهدة', 'Left in custody')}:{' '}
              <span className={`font-bold ${remainingAfter < -0.005 ? 'text-red-700' : 'text-slate-900'}`}>{formatCurrency(remainingAfter, currency)}</span>
            </div>
          )}
        </div>

        <datalist id="sheet-exp-cats">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2 px-2 text-start w-36">{L('التاريخ', 'Date')}</th>
                <th className="py-2 px-2 text-start min-w-[220px]">{L('البيان', 'Description')}</th>
                <th className="py-2 px-2 text-start w-40">{L('التصنيف', 'Category')}</th>
                <th className="py-2 px-2 text-start w-28">{L('رقم الفاتورة', 'Receipt no.')}</th>
                <th className="py-2 px-2 text-end w-28">{L('المبلغ', 'Amount')}</th>
                <th className="py-2 px-2 text-start w-36">{L('الضريبة', 'VAT')}</th>
                <th className="py-2 px-2 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className="py-1.5 px-2">
                    <input type="date" aria-label={`${L('التاريخ', 'Date')} ${i + 1}`} value={r.date} onChange={(e) => patch(r.id, { date: e.target.value })} className={`${CELL} font-mono-num`} />
                  </td>
                  <td className="py-1.5 px-2">
                    <input type="text" aria-label={`${L('البيان', 'Description')} ${i + 1}`} value={r.desc} onChange={(e) => patch(r.id, { desc: e.target.value })} className={CELL} />
                  </td>
                  <td className="py-1.5 px-2">
                    <input type="text" list="sheet-exp-cats" aria-label={`${L('التصنيف', 'Category')} ${i + 1}`} value={r.category} onChange={(e) => patch(r.id, { category: e.target.value })} className={CELL} />
                  </td>
                  <td className="py-1.5 px-2">
                    <input type="text" aria-label={`${L('رقم الفاتورة', 'Receipt no.')} ${i + 1}`} value={r.receipt} onChange={(e) => patch(r.id, { receipt: e.target.value })} className={`${CELL} font-mono-num`} />
                  </td>
                  <td className="py-1.5 px-2">
                    <NumberInput aria-label={`${L('المبلغ', 'Amount')} ${i + 1}`} value={r.amount} onChange={(e) => patch(r.id, { amount: e.target.value })} className={`${CELL} font-mono-num`} />
                  </td>
                  <td className="py-1.5 px-2">
                    <select aria-label={`${L('الضريبة', 'VAT')} ${i + 1}`} value={r.vat === 'excl' ? 'incl' : r.vat} onChange={(e) => patch(r.id, { vat: e.target.value as ExpenseVatMode })} className={CELL}>
                      <option value="incl">{L('شامل الضريبة', 'Incl. VAT')}</option>
                      <option value="none">{L('غير خاضع', 'No VAT')}</option>
                    </select>
                  </td>
                  <td className="py-1.5 px-1 text-center">
                    {!isEmpty(r) && (
                      <button
                        type="button"
                        aria-label={L('حذف السطر', 'Remove line')}
                        onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((x) => x.id !== r.id) : [blank(todayLocal())]))}
                        className="p-1 text-slate-400 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <FieldError message={error} />

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            {L('الإجمالي', 'Total')}: <span className="font-mono-num font-bold text-slate-900">{formatCurrency(total, currency)}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={onBack} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {L('إلغاء', 'Cancel')}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {L('حفظ', 'Save')}
            </button>
          </div>
        </div>
      </form>
    </FocusedEntryView>
  );
}
