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
  const costCeiling = amount(100 - minProfitPct);
  const plannedTotal = round2(materials + labor);
  const expectedProfit = round2(contract - plannedTotal);
  const overCeiling = contract > 0 && plannedTotal > costCeiling + 0.01;
  // Allowances outside the BOQ are reserved by the automatic contractor rate
  const allowancePct = Math.min(100 - minProfitPct, equipmentPct + pettyPct + otherPct);
  const allowances = amount(allowancePct);
  const profitAfterAllowances = round2(contract - plannedTotal - allowances);
  const belowTargetAfterAllowances =
    contract > 0 && !overCeiling && profitAfterAllowances < amount(minProfitPct) - 0.01;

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
          <Row label={L('المواد', 'Materials')} note={L('حسب جدول الكميات', 'As priced in the BOQ')} value={materials} percent={pct(materials)} />
          <Row label={L('المصنعية والمقاولون', 'Labor')} note={L('حسب جدول الكميات', 'As priced in the BOQ')} value={labor} percent={pct(labor)} />
          <div className="flex items-center justify-between gap-3 py-2.5 font-semibold">
            <span className="text-sm text-slate-900">{L('تكلفة جدول الكميات', 'BOQ cost')}</span>
            <span className={`font-mono-num text-sm ${overCeiling ? 'text-red-700' : 'text-slate-900'}`}>
              {formatNumber(plannedTotal)} · {pct(plannedTotal).toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5 font-semibold">
            <span className="text-sm text-slate-900">{L('مجمل الربح حسب جدول الكميات', 'Gross profit as priced')}</span>
            <span className={`font-mono-num text-sm ${expectedProfit < 0 || overCeiling ? 'text-red-700' : 'text-emerald-700'}`}>
              {formatNumber(expectedProfit)} · {pct(expectedProfit).toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4 divide-y divide-slate-100">
          <div className="pt-3 pb-1 text-xs font-semibold text-slate-500">
            {L('مخصصات المصروفات غير المباشرة', 'Indirect-cost allowances')}
            <div className="mt-0.5 font-normal text-[11px] text-slate-500">
              {L(
                'تُحجز من بداية المشروع: يستبعدها سقف سعر المقاول، ويخصمها صافي الربح التقديري. الصرف ضمنها لا يؤثر على الربح، والتجاوز وحده يخفّضه، ويُحرَّر غير المصروف منها إلى الربح عند إغلاق المشروع.',
                'Reserved from the start: excluded from the contractor rate ceiling and deducted from estimated net profit. Spending within them does not affect profit; only an overrun reduces it, and the unspent balance is released to profit at project close.'
              )}
            </div>
          </div>
          <Row label={L('تأجير المعدات', 'Equipment rental')} value={amount(equipmentPct)} percent={equipmentPct} onChange={setEquipmentPct} />
          <Row label={L('العهد والمصروفات', 'Petty cash')} value={amount(pettyPct)} percent={pettyPct} onChange={setPettyPct} />
          <Row label={L('أخرى', 'Other')} value={amount(otherPct)} percent={otherPct} onChange={setOtherPct} />
          <div className="flex items-center justify-between gap-3 py-2.5 font-semibold">
            <span className="text-sm text-slate-900">{L('صافي الربح التقديري بعد المخصصات', 'Estimated net profit after allowances')}</span>
            <span
              className={`font-mono-num text-sm ${
                profitAfterAllowances < 0 || overCeiling ? 'text-red-700' : belowTargetAfterAllowances ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {formatNumber(profitAfterAllowances)} · {pct(profitAfterAllowances).toFixed(1)}%
            </span>
          </div>
        </div>

        {belowTargetAfterAllowances && (
          <div className="flex items-start gap-2 p-3 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            {L(
              'تكلفة جدول الكميات مضافاً إليها المخصصات تتجاوز سقف التكاليف، وصافي الربح التقديري أقل من المستهدف؛ غالباً بسبب سعر مقاول يتجاوز السقف التلقائي.',
              'BOQ cost plus allowances exceeds the cost ceiling, so estimated net profit is below target — usually a contractor rate above the automatic ceiling.'
            )}
          </div>
        )}

        {overCeiling && (
          <div className="flex items-start gap-2 p-3 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            {L(
              `تكلفة جدول الكميات تتجاوز سقف التكاليف بـ ${formatNumber(plannedTotal - costCeiling)}؛ الربح أقل من المستهدف.`,
              `BOQ cost exceeds the ceiling by ${formatNumber(plannedTotal - costCeiling)}; profit is below target.`
            )}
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
