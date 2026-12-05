import React, { useMemo, useState } from 'react';
import { Language, ProgressMeasurement, ProjectState } from '../types';
import {
  computeAllBoqMetrics,
  formatCurrency,
  formatNumber,
  formatUnitPrice,
  getMeasurementPayable,
  isLaborRateAwaitingMaterials,
  round2,
} from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { dateProblem } from '../utils/workflowRules';
import { FocusedEntryView, INPUT_CLS, LABEL_CLS } from './ui/ArchitecturalKit';
import { FieldError } from './ui/DataBits';
import { useFeedback } from './ui/Feedback';
import { NumberInput } from './ui/NumberInput';

const fq = (n: number) => formatNumber(n, Number.isInteger(round2(n)) ? 0 : 2);

interface SheetRow {
  key: string;
  boqItemId: string;
  code: string;
  desc: string;
  unit: string;
  contractor: string;
  /** What this contractor can still log on the item */
  remaining: number;
}

/**
 * Measurement sheet for one certificate: every open item (one line per contractor on a split item)
 * with the quantity executed this period. One save records all lines.
 */
export function MeasurementSheet({
  lang,
  state,
  defaultPhase,
  knownPhases,
  onAddMeasurement,
  onBack,
  onSaved,
  savedNotice,
  onDismissSavedNotice,
  savedActions,
}: {
  lang: Language;
  state: ProjectState;
  defaultPhase: string;
  knownPhases: string[];
  onAddMeasurement: (m: ProgressMeasurement) => void;
  onBack: () => void;
  onSaved: (summary: string, phase: string, contractors: string[]) => void;
  savedNotice?: string | null;
  onDismissSavedNotice?: () => void;
  savedActions?: React.ReactNode;
}) {
  const ar = lang === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);
  const { confirm } = useFeedback();
  const currency = state.projectInfo.currency || 'SAR';
  const vat = state.projectInfo.vatRate ?? 0.15;
  const [phase, setPhase] = useState(defaultPhase);
  const [date, setDate] = useState(todayLocal());
  const [qty, setQty] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo<SheetRow[]>(() => {
    const out: SheetRow[] = [];
    for (const m of computeAllBoqMetrics(state)) {
      const b = m.boqItem;
      if (m.remainingQty <= 0.001) continue;
      const desc = (ar ? b.descriptionAr : b.descriptionEn) || b.descriptionAr;
      const logged = state.progressMeasurements.filter((p) => p.boqItemId === b.id);
      if (b.laborSplits && b.laborSplits.length > 0) {
        for (const sp of b.laborSplits) {
          const done = logged.filter((p) => p.subcontractorName === sp.subcontractorName).reduce((s, p) => s + p.newlyExecutedQty, 0);
          const rem = round2(Math.min(sp.allocatedQty - done, m.remainingQty));
          if (rem > 0.001) out.push({ key: `${b.id}|${sp.subcontractorName}`, boqItemId: b.id, code: b.itemCode, desc, unit: b.unit, contractor: sp.subcontractorName, remaining: rem });
        }
      } else {
        out.push({ key: b.id, boqItemId: b.id, code: b.itemCode, desc, unit: b.unit, contractor: b.laborSubcontractorName, remaining: round2(m.remainingQty) });
      }
    }
    return out;
  }, [state, ar]);

  const qtyOf = (k: string) => Number(qty[k]) || 0;
  const payableOf = (r: SheetRow) =>
    qtyOf(r.key) > 0 && r.contractor
      ? getMeasurementPayable(state, { boqItemId: r.boqItemId, subcontractorName: r.contractor, newlyExecutedQty: qtyOf(r.key) }).incl
      : 0;
  const totalPayable = round2(rows.reduce((s, r) => s + payableOf(r), 0));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const filled = rows.filter((r) => qtyOf(r.key) > 0);
    if (filled.length === 0) return setError(L('أدخل الكمية المنفذة لبند واحد على الأقل.', 'Enter the executed quantity for at least one item.'));
    const dErr = dateProblem(state, date, lang);
    if (dErr) return setError(dErr);
    const over = filled.find((r) => qtyOf(r.key) > r.remaining + 0.0001);
    if (over) return setError(L(`الكمية في البند ${over.code} أكبر من المتبقي (${fq(over.remaining)} ${over.unit}).`, `Item ${over.code} exceeds what remains (${fq(over.remaining)} ${over.unit}).`));
    const provisional = filled
      .map((r) => state.boqItems.find((b) => b.id === r.boqItemId)!)
      .filter((b, i, all) => all.indexOf(b) === i && isLaborRateAwaitingMaterials(state, b));
    if (provisional.length > 0) {
      const ok = await confirm({
        title: L('مواد البند غير مسعّرة', 'Item materials not priced'),
        message: L(
          `سعر المقاول مبدئي في: ${provisional.map((b) => `${b.itemCode} (${formatUnitPrice(b.laborUnitRate, vat)})`).join('، ')}. تسجيل الإنجاز يعتمده.`,
          `The contractor rate is provisional on: ${provisional.map((b) => b.itemCode).join(', ')}. Logging work fixes it.`
        ),
        confirmLabel: L('اعتماد السعر وتسجيل الإنجاز', 'Approve rate and log work'),
        cancelLabel: L('رجوع', 'Back'),
      });
      if (!ok) return;
    }
    const name = phase.trim() || L('بدون مستخلص', 'No phase');
    const stamp = Date.now();
    filled.forEach((r, i) =>
      onAddMeasurement({
        id: `prog-${stamp}-${i}`,
        date,
        boqItemId: r.boqItemId,
        phaseName: name,
        subcontractorName: r.contractor,
        newlyExecutedQty: round2(qtyOf(r.key)),
        notes: '',
      })
    );
    const contractors = [...new Set(filled.map((r) => r.contractor))];
    onSaved(
      L(
        `تم تسجيل إنجاز ${filled.length} بند ضمن «${name}» — مستحق للمقاولين ${formatCurrency(totalPayable, currency)}.`,
        `Logged ${filled.length} item(s) under "${name}" — ${formatCurrency(totalPayable, currency)} due to contractors.`
      ),
      name,
      contractors
    );
    setQty({});
  };

  return (
    <FocusedEntryView
      lang={lang}
      title={L('تسجيل إنجاز', 'Log progress')}
      onBack={onBack}
      savedNotice={savedNotice}
      onDismissSavedNotice={onDismissSavedNotice}
      savedActions={savedActions}
      wide
    >
      <form onSubmit={submit} className="p-6 space-y-5" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>{L('المستخلص', 'Certificate')}</label>
            <input type="text" list="sheet-phases" value={phase} onChange={(e) => setPhase(e.target.value)} className={INPUT_CLS} />
            <datalist id="sheet-phases">
              {knownPhases.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={LABEL_CLS}>{L('التاريخ', 'Date')}</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2 px-2.5 text-start">{L('البند', 'Item')}</th>
                <th className="py-2 px-2.5 text-start">{L('المقاول', 'Contractor')}</th>
                <th className="py-2 px-2.5 text-end whitespace-nowrap">{L('المتبقي', 'Remaining')}</th>
                <th className="py-2 px-2.5 text-end whitespace-nowrap">{L('المنفذ الآن', 'Executed now')}</th>
                <th className="py-2 px-2.5 text-end whitespace-nowrap">{L('المستحق', 'Payable')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.key} className={r.contractor ? '' : 'text-slate-400'}>
                  <td className="py-2 px-2.5">
                    <div className="font-medium text-slate-900">
                      <span className="font-mono-num text-teal-800 me-1.5">{r.code}</span>
                      {r.desc}
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-xs whitespace-nowrap">{r.contractor || L('بدون مقاول', 'No contractor')}</td>
                  <td className="py-2 px-2.5 text-end font-mono-num whitespace-nowrap">
                    {fq(r.remaining)} {r.unit}
                  </td>
                  <td className="py-2 px-2.5 w-28">
                    <NumberInput
                      aria-label={`${L('المنفذ الآن', 'Executed now')} ${r.code}${r.contractor ? ` ${r.contractor}` : ''}`}
                      disabled={!r.contractor}
                      value={qty[r.key] ?? ''}
                      onChange={(e) => setQty((p) => ({ ...p, [r.key]: e.target.value }))}
                      className="w-full px-2 py-1.5 text-sm bg-white border border-slate-300 rounded-md font-mono-num disabled:bg-slate-100"
                    />
                  </td>
                  <td className="py-2 px-2.5 text-end font-mono-num text-xs whitespace-nowrap">
                    {payableOf(r) > 0 ? formatNumber(payableOf(r)) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <FieldError message={error} />

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            {L('مستحق المقاولين', 'Due to contractors')}:{' '}
            <span className="font-mono-num font-bold text-slate-900">{formatCurrency(totalPayable, currency)}</span>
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
