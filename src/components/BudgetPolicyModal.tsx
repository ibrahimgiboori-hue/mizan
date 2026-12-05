import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { BudgetPolicy, Language, ProjectState } from '../types';
import {
  computeAllBoqMetrics,
  computeBudgetControlSummary,
  computeEquipmentRentalMetrics,
  formatCurrency,
  formatNumber,
  getEffectiveBudgetPolicy,
  getTotalLaborCost,
  round2,
  syncAutoLaborRates,
} from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { SlideDrawer } from './ui/ArchitecturalKit';
import { NumberInput } from './ui/NumberInput';

interface BudgetPolicyModalProps {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onSavePolicy: (policy: BudgetPolicy) => void;
}

const INPUT =
  'w-24 px-2.5 py-1.5 text-sm font-mono-num text-end border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 disabled:bg-slate-100 disabled:text-slate-400';

function Row({
  label,
  value,
  percent,
  onChange,
  note,
  noteTone,
  disabled,
}: {
  label: string;
  value: number;
  percent: number;
  onChange?: (v: number) => void;
  note?: string;
  noteTone?: 'red' | 'amber' | 'green';
  disabled?: boolean;
}) {
  const num = (v: string) => Math.max(0, Math.min(100, Number(v) || 0));
  const toneCls = noteTone === 'red' ? 'text-red-700' : noteTone === 'amber' ? 'text-amber-700' : noteTone === 'green' ? 'text-emerald-700' : 'text-slate-500';
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <div className="text-sm text-slate-800">{label}</div>
        {note && <div className={`text-[11px] ${toneCls}`}>{note}</div>}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className="font-mono-num text-sm text-slate-700 w-32 text-end">{formatNumber(value)}</span>
        {onChange ? (
          <span className="inline-flex items-center gap-1">
            <NumberInput
              inputMode="decimal"
              min={0}
              max={100}
              step="any"
              disabled={disabled}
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
 * Project budget, set before contractors and materials are priced:
 * target profit → cost ceiling → the ceiling split into materials, labor, equipment and petty cash.
 * Each line shows what has been priced or spent against it, so a contractor price or a supplier
 * quote can be judged against the plan.
 */
export function BudgetPolicyModal({ open, state, lang, onClose, onSavePolicy }: BudgetPolicyModalProps) {
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';
  const laborOnlyProject = state.projectInfo.projectMode === 'Labor Only';

  const metrics = computeAllBoqMetrics(state);
  const contract = round2(metrics.reduce((s, m) => s + m.totalSellExclVat, 0));
  const pricedMaterials = round2(
    metrics.reduce(
      (s, m) =>
        s +
        (laborOnlyProject || m.boqItem.scopeType === 'Labor Only'
          ? 0
          : m.materials.reduce((x, mat) => x + mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat, 0) * m.boqItem.contractQty),
      0
    )
  );
  const pricedLabor = round2(metrics.reduce((s, m) => s + getTotalLaborCost(m.boqItem), 0));
  const spentEquipment = round2(computeEquipmentRentalMetrics(state).reduce((s, r) => s + r.totalExclVat, 0));
  const spentPetty = round2(state.pettyCashExpenses.reduce((s, e) => s + e.amountExclVat, 0));
  const spentOverhead = round2((state.directExpenses ?? []).reduce((s, e) => s + e.amountExclVat, 0));
  const anyLaborPriced = state.boqItems.some((b) => b.laborSubcontractorName?.trim() || (b.laborSplits?.length ?? 0) > 0);

  const current = getEffectiveBudgetPolicy(state);
  const approved = Boolean(current.approvedAt);

  const [profitPct, setProfitPct] = useState(25);
  const [materialsPct, setMaterialsPct] = useState(35);
  const [laborPct, setLaborPct] = useState(30);
  const [equipmentPct, setEquipmentPct] = useState(5);
  const [pettyPct, setPettyPct] = useState(5);
  const [overheadPct, setOverheadPct] = useState(0);

  useEffect(() => {
    if (!open) return;
    const p = getEffectiveBudgetPolicy(state);
    setProfitPct(p.minProfitPct);
    setEquipmentPct(p.equipmentCapPct);
    setPettyPct(p.pettyCashCapPct);
    setOverheadPct(p.overheadCapPct ?? 0);
    if (p.approvedAt) {
      setMaterialsPct(p.materialsCapPct);
      setLaborPct(p.laborCapPct);
    } else {
      // First time: start from what is priced (if anything) and give labor the rest of the ceiling
      const pct = (a: number) => (contract > 0 ? round2((a / contract) * 100) : 0);
      const mats = laborOnlyProject ? 0 : pricedMaterials > 0 ? pct(pricedMaterials) : p.materialsCapPct;
      setMaterialsPct(mats);
      setLaborPct(round2(Math.max(0, 100 - p.minProfitPct - mats - p.equipmentCapPct - p.pettyCashCapPct - (p.overheadCapPct ?? 0))));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pct = (amount: number) => (contract > 0 ? (amount / contract) * 100 : 0);
  const amount = (p: number) => round2((contract * p) / 100);
  const ceilingPct = round2(100 - profitPct);
  const allocatedPct = round2((laborOnlyProject ? 0 : materialsPct) + laborPct + equipmentPct + pettyPct + overheadPct);
  const unallocatedPct = round2(ceilingPct - allocatedPct);
  const overAllocated = unallocatedPct < -0.005;

  const draft: BudgetPolicy = {
    ...current,
    minProfitPct: round2(profitPct),
    maxTotalCostPct: ceilingPct,
    materialsCapPct: laborOnlyProject ? 0 : round2(materialsPct),
    laborCapPct: round2(laborPct),
    equipmentCapPct: round2(equipmentPct),
    pettyCashCapPct: round2(pettyPct),
    overheadCapPct: round2(overheadPct),
    otherCapPct: 0,
    approvedAt: current.approvedAt ?? todayLocal(),
  };
  // Profit if this budget were approved now, with everything priced and spent so far
  const preview = computeBudgetControlSummary(
    syncAutoLaborRates({ ...state, projectInfo: { ...state.projectInfo, budgetPolicy: draft } })
  );

  // Materials and labor: what was priced, or what was actually bought/earned when that is higher
  const live = computeBudgetControlSummary(state);
  const actualOf = (key: 'materials' | 'labor') => live.buckets.find((b) => b.key === key)?.actualAmountExclVat ?? 0;
  const matActual = actualOf('materials');
  const labActual = actualOf('labor');
  const usage = (spentOrPriced: number, budgetPct: number, verb: 'priced' | 'spent' | 'actual') => {
    if (contract <= 0) return { note: undefined as string | undefined, tone: undefined as 'red' | 'amber' | 'green' | undefined };
    if (spentOrPriced <= 0.005) return { note: verb === 'priced' ? L('لم يُسعَّر بعد', 'Not priced yet') : L('لم يُصرف شيء بعد', 'Nothing spent yet'), tone: undefined };
    const budget = amount(budgetPct);
    const label = verb === 'priced' ? L('المسعّر', 'Priced') : verb === 'actual' ? L('الفعلي', 'Actual') : L('المصروف', 'Spent');
    if (spentOrPriced > budget + 0.01)
      return { note: L(`${label} ${formatNumber(spentOrPriced)} — أعلى من الميزانية بـ ${formatNumber(spentOrPriced - budget)}`, `${label} ${formatNumber(spentOrPriced)} — ${formatNumber(spentOrPriced - budget)} over`), tone: 'amber' as const };
    return { note: L(`${label} ${formatNumber(spentOrPriced)} — المتبقي ${formatNumber(budget - spentOrPriced)}`, `${label} ${formatNumber(spentOrPriced)} — ${formatNumber(budget - spentOrPriced)} left`), tone: 'green' as const };
  };
  const uMat = matActual > pricedMaterials + 0.01 ? usage(matActual, materialsPct, 'actual') : usage(pricedMaterials, materialsPct, 'priced');
  const uLab =
    labActual > pricedLabor + 0.01 ? usage(labActual, laborPct, 'actual') : usage(anyLaborPriced ? pricedLabor : 0, laborPct, 'priced');
  const uEq = usage(spentEquipment, equipmentPct, 'spent');
  const uPc = usage(spentPetty, pettyPct, 'spent');
  const uOh = usage(spentOverhead, overheadPct, 'spent');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (overAllocated || contract <= 0) return;
    onSavePolicy(draft);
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
        {contract <= 0 ? (
          <div className="flex items-start gap-2 p-3 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            {L(
              'أدخل بنود المشروع وأسعار المالك أولاً.',
              'Enter the BOQ items and owner rates first.'
            )}
          </div>
        ) : (
          <div
            className={`flex items-start gap-2 p-3 text-xs font-medium rounded-lg border ${
              approved ? 'text-emerald-800 bg-emerald-50 border-emerald-200' : 'text-slate-700 bg-slate-50 border-slate-200'
            }`}
          >
            {approved ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
            {approved
              ? L(`معتمدة بتاريخ ${current.approvedAt}`, `Approved on ${current.approvedAt}`)
              : L('غير معتمدة', 'Not approved')}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl px-4 divide-y divide-slate-100">
          <Row label={L('الهامش المستهدف', 'Target profit')} value={amount(profitPct)} percent={profitPct} onChange={setProfitPct} />
          <Row label={L('سقف التكاليف', 'Cost ceiling')} value={amount(ceilingPct)} percent={ceilingPct} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4 divide-y divide-slate-100">
          <div className="pt-3 pb-1 text-xs font-semibold text-slate-500">
            {L('توزيع سقف التكاليف (الميزانية التقديرية)', 'Splitting the cost ceiling (estimated budget)')}
          </div>
          <Row
            label={L('المواد', 'Materials')}
            value={laborOnlyProject ? 0 : amount(materialsPct)}
            percent={laborOnlyProject ? 0 : materialsPct}
            onChange={setMaterialsPct}
            disabled={laborOnlyProject}
            note={laborOnlyProject ? L('مشروع مصنعية فقط', 'Labor-only project') : uMat.note}
            noteTone={uMat.tone}
          />
          <Row label={L('المصنعية ومقاولو الباطن', 'Labor and subcontractors')} value={amount(laborPct)} percent={laborPct} onChange={setLaborPct} note={uLab.note} noteTone={uLab.tone} />
          <Row label={L('تأجير المعدات', 'Equipment rental')} value={amount(equipmentPct)} percent={equipmentPct} onChange={setEquipmentPct} note={uEq.note} noteTone={uEq.tone} />
          <Row label={L('العُهد والمصروفات النثرية', 'Petty cash & site expenses')} value={amount(pettyPct)} percent={pettyPct} onChange={setPettyPct} note={uPc.note} noteTone={uPc.tone} />
          <Row label={L('المصاريف الإدارية والرواتب', 'Admin, salaries & overhead')} value={amount(overheadPct)} percent={overheadPct} onChange={setOverheadPct} note={uOh.note} noteTone={uOh.tone} />
          <div className="flex items-center justify-between gap-3 py-2.5 font-semibold">
            <span className="text-sm text-slate-900">{L('إجمالي الموزّع', 'Total allocated')}</span>
            <span className={`font-mono-num text-sm ${overAllocated ? 'text-red-700' : 'text-slate-900'}`}>
              {formatNumber(amount(allocatedPct))} · {allocatedPct.toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5 font-semibold">
            <div>
              <div className={`text-sm ${overAllocated ? 'text-red-700' : 'text-slate-900'}`}>
                {overAllocated ? L('التوزيع يتجاوز سقف التكاليف', 'Allocation exceeds the cost ceiling') : L('غير موزّع', 'Unallocated')}
              </div>
              {!overAllocated && unallocatedPct > 0.005 && (
                <div className="text-[11px] font-normal text-slate-500">{L('احتياطي', 'Reserve')}</div>
              )}
            </div>
            <span className={`font-mono-num text-sm ${overAllocated ? 'text-red-700' : 'text-slate-700'}`}>
              {formatNumber(Math.abs(amount(unallocatedPct)))} · {Math.abs(unallocatedPct).toFixed(1)}%
            </span>
          </div>
        </div>

        {contract > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl px-4">
            <div className="flex items-center justify-between gap-3 py-3 font-semibold">
              <div>
                <div className="text-sm text-slate-900">{L('صافي الهامش التقديري', 'Estimated net profit')}</div>
              </div>
              <span className={`font-mono-num text-sm ${preview.isProfitBelowTarget ? 'text-red-700' : 'text-emerald-700'}`}>
                {formatNumber(preview.projectedProfitExclVat)} · {preview.projectedProfitPct.toFixed(1)}%
              </span>
            </div>
          </div>
        )}

        {overAllocated && (
          <div className="flex items-start gap-2 p-3 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            {L(
              `مجموع الميزانيات يتجاوز سقف التكاليف بـ ${formatNumber(amount(-unallocatedPct))}.`,
              `The budgets exceed the cost ceiling by ${formatNumber(amount(-unallocatedPct))}.`
            )}
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
            {L('إلغاء', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={overAllocated || contract <= 0}
            className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {approved ? L('حفظ التعديل', 'Save changes') : L('اعتماد الميزانية', 'Approve budget')}
          </button>
        </div>
      </form>
    </SlideDrawer>
  );
}
