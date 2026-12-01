import { AlertTriangle } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { BudgetPolicy, Language, ProjectState } from '../types';
import {
  computeAllBoqMetrics,
  formatCurrency,
  formatNumber,
  getEffectiveBudgetPolicy,
  getTotalLaborCost,
  round2,
} from '../utils/calculations';
import { SlideDrawer } from './ui/ArchitecturalKit';

interface BudgetPolicyModalProps {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onSavePolicy: (policy: BudgetPolicy) => void;
}

const INPUT =
  'w-24 px-2.5 py-1.5 text-sm font-mono-num text-end border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600';

function Row({
  label,
  value,
  percent,
  onChange,
  note,
}: {
  label: string;
  value: number;
  percent: number;
  onChange?: (v: number) => void;
  note?: string;
}) {
const num = (v: string) => Math.max(0, Math.min(100, Number(v) || 0));
return (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <div className="min-w-0">
      <div className="text-sm text-slate-800">{label}</div>
      {note && <div className="text-[11px] text-slate-500">{note}</div>}
    </div>
    <div className="flex items-center gap-3 shrink-0">
      <span className="font-mono-num text-sm text-slate-700 w-32 text-end">{formatNumber(value)}</span>
      {onChange ? (
        <span className="inline-flex items-center gap-1">
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            step="any"
            value={String(round2(percent))}
            onChange={(e) => onChange(num(e.target.value))}
            className={INPUT}
          />
          <span className="text-xs text-slate-500">%</span>
        </span>
      ) : (
        <span className="w-[6.75rem] text-end font-mono-num text-sm text-slate-500">{percent.toFixed(1)}%</span>
      )}
    </div>
  </div>
);
}

/**
 * Project budget: the target profit, plus limits for costs that are not priced in the BOQ.
 * Materials and labor are budgeted by the BOQ itself (what was priced), so they are shown, not set.
 */
export function BudgetPolicyModal({ open, state, lang, onClose, onSavePolicy }: BudgetPolicyModalProps) {
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';

  const metrics = computeAllBoqMetrics(state);
  const contract = round2(metrics.reduce((s, m) => s + m.totalSellExclVat, 0));
  const materials = round2(
    metrics.reduce(
      (s, m) =>
        s +
        (state.projectInfo.projectMode === 'Labor Only' || m.boqItem.scopeType === 'Labor Only'
          ? 0
          : m.materials.reduce((x, mat) => x + mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat, 0) * m.boqItem.contractQty),
      0
    )
  );
  const labor = round2(metrics.reduce((s, m) => s + getTotalLaborCost(m.boqItem), 0));

  const [minProfitPct, setMinProfitPct] = useState(25);
  const [equipmentPct, setEquipmentPct] = useState(5);
  const [pettyPct, setPettyPct] = useState(5);
  const [otherPct, setOtherPct] = useState(5);

  useEffect(() => {
    if (!open) return;
    const p = getEffectiveBudgetPolicy(state);
    setMinProfitPct(p.minProfitPct);
    setEquipmentPct(p.equipmentCapPct);
    setPettyPct(p.pettyCashCapPct);
    setOtherPct(p.otherCapPct);
  }, [open, state]);

  const pct = (amount: number) => (contract > 0 ? (amount / contract) * 100 : 0);
  const amount = (p: number) => round2((contract * p) / 100);
  // Every cost sits inside the cost ceiling: materials and labor as priced in the BOQ, plus the
  // allowances for equipment, petty cash and other expenses. The target profit is what is left.
  const targetProfit = amount(minProfitPct);
  const costCeiling = amount(100 - minProfitPct);
  const allowances = round2(amount(equipmentPct) + amount(pettyPct) + amount(otherPct));
  const totalCost = round2(materials + labor + allowances);
  const overBy = round2(totalCost - costCeiling);
  const overCeiling = contract > 0 && overBy > 0.01;
  const netProfit = round2(contract - totalCost);
  // What labor may cost so that materials + labor + allowances stay inside the ceiling
  const laborRoom = round2(costCeiling - materials - allowances);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const current = getEffectiveBudgetPolicy(state);
    onSavePolicy({
      ...current,
      minProfitPct: round2(minProfitPct),
      maxTotalCostPct: round2(100 - minProfitPct),
      equipmentCapPct: round2(equipmentPct),
      pettyCashCapPct: round2(pettyPct),
      otherCapPct: round2(otherPct),
      // Materials and labor follow the BOQ; the stored values are informational only
      materialsCapPct: round2(pct(materials)),
      laborCapPct: round2(pct(labor)),
    });
    onClose();
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={L('ميزانية المشروع', 'Project budget')}
      subtitle={contract > 0 ? `${L('قيمة العقد قبل الضريبة', 'Contract value excl. VAT')}: ${formatCurrency(contract, currency)}` : undefined}
      size="lg"
    >
      <form onSubmit={submit} className="p-6 space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl px-4 divide-y divide-slate-100">
          <Row label={L('الربح المستهدف', 'Target profit')} value={amount(minProfitPct)} percent={minProfitPct} onChange={setMinProfitPct} />
          <Row label={L('سقف التكاليف', 'Cost ceiling')} value={costCeiling} percent={100 - minProfitPct} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4 divide-y divide-slate-100">
          <div className="pt-3 pb-1 text-xs font-semibold text-slate-500">
            {L('التكاليف التقديرية (كلها ضمن سقف التكاليف)', 'Estimated costs (all within the cost ceiling)')}
          </div>
          <Row label={L('المواد', 'Materials')} note={L('حسب جدول الكميات', 'As priced in the BOQ')} value={materials} percent={pct(materials)} />
          <Row label={L('المصنعية ومقاولو الباطن', 'Labor and subcontractors')} note={L('حسب جدول الكميات', 'As priced in the BOQ')} value={labor} percent={pct(labor)} />
          <Row label={L('تأجير المعدات', 'Equipment rental')} note={L('مخصص', 'Allowance')} value={amount(equipmentPct)} percent={equipmentPct} onChange={setEquipmentPct} />
          <Row label={L('العُهد والمصروفات', 'Petty cash')} note={L('مخصص', 'Allowance')} value={amount(pettyPct)} percent={pettyPct} onChange={setPettyPct} />
          <Row label={L('مصروفات أخرى', 'Other expenses')} note={L('مخصص', 'Allowance')} value={amount(otherPct)} percent={otherPct} onChange={setOtherPct} />
          <div className="flex items-center justify-between gap-3 py-2.5 font-semibold">
            <span className="text-sm text-slate-900">{L('إجمالي التكاليف التقديرية', 'Total estimated cost')}</span>
            <span className={`font-mono-num text-sm ${overCeiling ? 'text-red-700' : 'text-slate-900'}`}>
              {formatNumber(totalCost)} · {pct(totalCost).toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5 font-semibold">
            <span className={`text-sm ${overCeiling ? 'text-red-700' : 'text-slate-900'}`}>
              {overCeiling ? L('التجاوز على سقف التكاليف', 'Over the cost ceiling') : L('المتبقي من سقف التكاليف', 'Left within the cost ceiling')}
            </span>
            <span className={`font-mono-num text-sm ${overCeiling ? 'text-red-700' : 'text-emerald-700'}`}>
              {formatNumber(Math.abs(overBy))}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4">
          <div className="flex items-center justify-between gap-3 py-3 font-semibold">
            <div>
              <div className="text-sm text-slate-900">{L('صافي الربح التقديري', 'Estimated net profit')}</div>
              <div className="text-[11px] font-normal text-slate-500">{L('قيمة العقد ناقص إجمالي التكاليف التقديرية', 'Contract value less total estimated cost')}</div>
            </div>
            <span className={`font-mono-num text-sm ${overCeiling || netProfit < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
              {formatNumber(netProfit)} · {pct(netProfit).toFixed(1)}%
            </span>
          </div>
        </div>

        {overCeiling && (
          <div className="flex items-start gap-2 p-3 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div>
                {L(
                  `إجمالي التكاليف التقديرية يتجاوز سقف التكاليف بمبلغ ${formatNumber(overBy)}، فينخفض صافي الربح عن المستهدف (${formatNumber(targetProfit)}).`,
                  `Total estimated cost exceeds the cost ceiling by ${formatNumber(overBy)}, so net profit falls below the target (${formatNumber(targetProfit)}).`
                )}
              </div>
              {laborRoom >= 0 && labor > laborRoom + 0.01 && (
                <div>
                  {L(
                    `لتحقيق الربح المستهدف يجب ألا تتجاوز المصنعية ومقاولو الباطن ${formatNumber(laborRoom)}، وهي حالياً ${formatNumber(labor)}.`,
                    `To reach the target, labor and subcontractors must not exceed ${formatNumber(laborRoom)}; they are ${formatNumber(labor)} now.`
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
            {L('إلغاء', 'Cancel')}
          </button>
          <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
            {L('حفظ', 'Save')}
          </button>
        </div>
      </form>
    </SlideDrawer>
  );
}
