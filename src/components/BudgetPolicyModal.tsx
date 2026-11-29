import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { t } from '../i18n';
import { BudgetPolicy, Language, ProjectState } from '../types';
import {
  formatCurrency,
  getEffectiveBudgetPolicy,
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

function round4(val: number): number {
  return Math.round((val + Number.EPSILON) * 10000) / 10000;
}

function formatInputNum(val: number, maxDecimals = 2): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Number(val.toFixed(maxDecimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

interface DualAmountPercentRowProps {
  label: string;
  baseAmount: number;
  pct: number;
  currency: string;
  lang: Language;
  onChangePct: (nextPct: number) => void;
  maxPct?: number;
  valueAccentClass?: string;
}

/**
 * Single-line bi-directional row: Label + Amount input + % input on the same horizontal line.
 * Typing an Amount immediately computes the exact %; typing a % immediately computes the exact Amount.
 */
function DualAmountPercentRow({
  label,
  baseAmount,
  pct,
  currency,
  lang,
  onChangePct,
  maxPct = 100,
  valueAccentClass = 'text-slate-900',
}: DualAmountPercentRowProps) {
  const [activeField, setActiveField] = useState<'amount' | 'pct' | null>(null);
  const [draft, setDraft] = useState('');

  const computedAmount = baseAmount > 0 ? round2((baseAmount * pct) / 100) : 0;

  const amountDisplay =
    activeField === 'amount'
      ? draft
      : baseAmount > 0
      ? formatInputNum(computedAmount, 2)
      : '';

  const pctDisplay = activeField === 'pct' ? draft : formatInputNum(pct, 2);

  const handleAmountChange = (raw: string) => {
    setDraft(raw);
    if (baseAmount <= 0) return;
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      onChangePct(0);
      return;
    }
    const clampedAmount = Math.min(parsed, (baseAmount * maxPct) / 100);
    onChangePct(round4((clampedAmount / baseAmount) * 100));
  };

  const handlePctChange = (raw: string) => {
    setDraft(raw);
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      onChangePct(0);
      return;
    }
    onChangePct(round4(Math.min(maxPct, parsed)));
  };

  return (
    <div className="grid grid-cols-12 items-center gap-2.5 py-2.5 px-3 bg-white border border-slate-200 rounded-xl">
      <div className="col-span-12 sm:col-span-5 text-xs font-semibold text-slate-800 truncate">
        {label}
      </div>

      {/* Amount input */}
      <div className="col-span-7 sm:col-span-4 relative">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          disabled={baseAmount <= 0}
          placeholder={baseAmount > 0 ? '0' : '—'}
          value={amountDisplay}
          onFocus={(e) => {
            setActiveField('amount');
            setDraft(baseAmount > 0 ? formatInputNum(computedAmount, 2) : '');
            e.currentTarget.select();
          }}
          onChange={(e) => handleAmountChange(e.target.value)}
          onBlur={() => setActiveField(null)}
          className={`w-full py-1.5 ps-2.5 pe-11 text-xs font-mono-num font-semibold border border-slate-300 rounded-lg bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 disabled:bg-slate-100 disabled:text-slate-400 ${valueAccentClass}`}
          aria-label={`${label} (${currency})`}
        />
        <span className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-[10px] font-mono-num font-semibold text-slate-400">
          {currency}
        </span>
      </div>

      {/* Percentage input */}
      <div className="col-span-5 sm:col-span-3 relative">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          max={maxPct}
          step="any"
          placeholder="0"
          value={pctDisplay}
          onFocus={(e) => {
            setActiveField('pct');
            setDraft(formatInputNum(pct, 2));
            e.currentTarget.select();
          }}
          onChange={(e) => handlePctChange(e.target.value)}
          onBlur={() => setActiveField(null)}
          className={`w-full py-1.5 ps-2.5 pe-7 text-xs font-mono-num font-semibold border border-slate-300 rounded-lg bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 ${valueAccentClass}`}
          aria-label={`${label} (${lang === 'ar' ? 'نسبة %' : '%'})`}
        />
        <span className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-[11px] font-mono-num font-bold text-slate-400">
          %
        </span>
      </div>
    </div>
  );
}

export function BudgetPolicyModal({
  open,
  state,
  lang,
  onClose,
  onSavePolicy,
}: BudgetPolicyModalProps) {
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';
  const isLaborOnly = state.projectInfo.projectMode === 'Labor Only';

  const contractExcl = round2(
    state.boqItems.reduce((s, b) => s + b.contractQty * b.sellRateExclVat, 0)
  );

  // Step 1: Margin & Cost Pool | Step 2: Allocate 100% of Cost Pool across categories
  const [step, setStep] = useState<'margin' | 'buckets'>('margin');

  // Step 1 state (% of Contract Value)
  const [minProfitPct, setMinProfitPct] = useState(25);

  // Step 2 state (% of Cost Pool — ALWAYS totals 100% of Cost Pool, independent of Margin!)
  const [materialsSharePct, setMaterialsSharePct] = useState(45);
  const [laborSharePct, setLaborSharePct] = useState(35);
  const [equipmentSharePct, setEquipmentSharePct] = useState(7);
  const [pettyCashSharePct, setPettyCashSharePct] = useState(7);
  const [otherSharePct, setOtherSharePct] = useState(6);

  useEffect(() => {
    if (!open) return;
    setStep('margin');
    const eff = getEffectiveBudgetPolicy(state);
    const margin = Math.max(0, Math.min(95, eff.minProfitPct));
    const costBasePct = Math.max(0, 100 - margin);
    setMinProfitPct(round4(margin));

    if (costBasePct > 0) {
      setMaterialsSharePct(isLaborOnly ? 0 : round4((eff.materialsCapPct / costBasePct) * 100));
      setLaborSharePct(round4((eff.laborCapPct / costBasePct) * 100));
      setEquipmentSharePct(round4((eff.equipmentCapPct / costBasePct) * 100));
      setPettyCashSharePct(round4((eff.pettyCashCapPct / costBasePct) * 100));
      setOtherSharePct(round4((eff.otherCapPct / costBasePct) * 100));
    } else {
      setMaterialsSharePct(0);
      setLaborSharePct(0);
      setEquipmentSharePct(0);
      setPettyCashSharePct(0);
      setOtherSharePct(0);
    }
  }, [open, state, isLaborOnly]);

  const maxTotalCostPct = round4(Math.max(0, 100 - minProfitPct));
  const costPoolExcl = round2(contractExcl * (maxTotalCostPct / 100));

  const sumCostSharesPct = round2(
    (isLaborOnly ? 0 : materialsSharePct) +
      laborSharePct +
      equipmentSharePct +
      pettyCashSharePct +
      otherSharePct
  );
  const diffFrom100 = round2(sumCostSharesPct - 100);
  const remainingAmount =
    costPoolExcl > 0 ? round2(costPoolExcl * ((100 - sumCostSharesPct) / 100)) : 0;

  const applyDefaultCostShares = () => {
    if (isLaborOnly) {
      setMaterialsSharePct(0);
      setLaborSharePct(73);
      setEquipmentSharePct(13);
      setPettyCashSharePct(7);
      setOtherSharePct(7);
    } else {
      setMaterialsSharePct(45);
      setLaborSharePct(35);
      setEquipmentSharePct(7);
      setPettyCashSharePct(7);
      setOtherSharePct(6);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 'margin') {
      setStep('buckets');
      return;
    }
    const factor = maxTotalCostPct / 100;
    onSavePolicy({
      minProfitPct: round4(minProfitPct),
      maxTotalCostPct: round4(maxTotalCostPct),
      materialsCapPct: isLaborOnly ? 0 : round4(materialsSharePct * factor),
      laborCapPct: round4(laborSharePct * factor),
      equipmentCapPct: round4(equipmentSharePct * factor),
      pettyCashCapPct: round4(pettyCashSharePct * factor),
      otherCapPct: round4(otherSharePct * factor),
    });
    onClose();
  };

  const NextIcon = lang === 'ar' ? ArrowLeft : ArrowRight;
  const PrevIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const balanceTone =
    Math.abs(diffFrom100) <= 0.05
      ? 'emerald'
      : diffFrom100 > 0
      ? 'red'
      : 'violet';
  const balanceColorClass =
    balanceTone === 'emerald'
      ? 'text-emerald-700'
      : balanceTone === 'red'
      ? 'text-red-700'
      : 'text-violet-700';

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={L('ميزانية المشروع المبدئية وحدود التنبيه', 'Preliminary Project Budget & Guardrails')}
      subtitle={
        contractExcl > 0
          ? `${L('قيمة العقد قبل الضريبة', 'Contract value excl. VAT')}: ${formatCurrency(contractExcl, currency)}`
          : undefined
      }
      size="lg"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-5">
        {/* Stepper toggle */}
        <div className="flex items-center gap-2 p-1 bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => setStep('margin')}
            className={`flex-1 py-2 px-3 rounded-lg transition-colors ${
              step === 'margin'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {L('1. الهامش وسقف التكاليف', '1. Margin & Cost Pool')}
          </button>
          <button
            type="button"
            onClick={() => setStep('buckets')}
            className={`flex-1 py-2 px-3 rounded-lg transition-colors ${
              step === 'buckets'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {L('2. توزيع ميزانية التكاليف', '2. Cost Allocation (100%)')}
          </button>
        </div>

        {/* STEP 1: Margin & Total Cost Pool (disappears once user moves to Step 2) */}
        {step === 'margin' && (
          <div className="space-y-3">
            {/* Column headers */}
            <div className="grid grid-cols-12 gap-2.5 px-3 text-[11px] font-semibold text-slate-500">
              <div className="col-span-12 sm:col-span-5">{L('البند', 'Item')}</div>
              <div className="col-span-7 sm:col-span-4">{L('المبلغ', 'Amount')}</div>
              <div className="col-span-5 sm:col-span-3">{L('النسبة من العقد', '% of Contract')}</div>
            </div>

            <DualAmountPercentRow
              label={L('الهامش التقديري المستهدف', 'Target Estimated Margin')}
              baseAmount={contractExcl}
              pct={minProfitPct}
              currency={currency}
              lang={lang}
              maxPct={95}
              valueAccentClass="text-emerald-700"
              onChangePct={(nextMarginPct) => setMinProfitPct(Math.max(0, Math.min(95, nextMarginPct)))}
            />

            <DualAmountPercentRow
              label={L('إجمالي ميزانية التكاليف', 'Total Cost Budget Pool')}
              baseAmount={contractExcl}
              pct={maxTotalCostPct}
              currency={currency}
              lang={lang}
              maxPct={100}
              valueAccentClass="text-slate-900"
              onChangePct={(nextCostPct) => {
                const clampedCost = Math.max(5, Math.min(100, nextCostPct));
                setMinProfitPct(round4(100 - clampedCost));
              }}
            />

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                <span>{L('توزيع ميزانية التكاليف', 'Allocate Cost Budget')}</span>
                <NextIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Cost Pool Allocation (100% of Cost Pool ONLY — Margin is untouched & hidden) */}
        {step === 'buckets' && (
          <div className="space-y-4">
            {/* Locked Cost Pool Banner */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {L('ميزانية التكاليف المتاحة للتوزيع (100%)', 'Cost Budget Pool to Allocate (100%)')}
                </div>
                <div className="mt-0.5 text-lg font-mono-num font-bold text-slate-900">
                  {contractExcl > 0 ? formatCurrency(costPoolExcl, currency) : `${round2(maxTotalCostPct)}%`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep('margin')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{L('تعديل الهامش', 'Edit Margin')}</span>
                </button>
                <button
                  type="button"
                  onClick={applyDefaultCostShares}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{L('النسب القياسية', 'Defaults')}</span>
                </button>
              </div>
            </div>

            {/* Column headers */}
            <div className="grid grid-cols-12 gap-2.5 px-3 text-[11px] font-semibold text-slate-500">
              <div className="col-span-12 sm:col-span-5">{L('بند التكلفة', 'Cost Category')}</div>
              <div className="col-span-7 sm:col-span-4">{L('المبلغ المخصص', 'Allocated Amount')}</div>
              <div className="col-span-5 sm:col-span-3">{L('النسبة من التكاليف', '% of Cost')}</div>
            </div>

            {/* Single-line dual inputs */}
            <div className="space-y-2">
              {!isLaborOnly && (
                <DualAmountPercentRow
                  label={L('المواد', 'Materials')}
                  baseAmount={costPoolExcl}
                  pct={materialsSharePct}
                  currency={currency}
                  lang={lang}
                  onChangePct={setMaterialsSharePct}
                />
              )}
              <DualAmountPercentRow
                label={L('المصنعية والمقاولين', 'Labor & Subcontractors')}
                baseAmount={costPoolExcl}
                pct={laborSharePct}
                currency={currency}
                lang={lang}
                onChangePct={setLaborSharePct}
              />
              <DualAmountPercentRow
                label={L('تأجير المعدات', 'Equipment Rentals')}
                baseAmount={costPoolExcl}
                pct={equipmentSharePct}
                currency={currency}
                lang={lang}
                onChangePct={setEquipmentSharePct}
              />
              <DualAmountPercentRow
                label={L('سقف العهد التشغيلية', 'Operating Petty Cash')}
                baseAmount={costPoolExcl}
                pct={pettyCashSharePct}
                currency={currency}
                lang={lang}
                onChangePct={setPettyCashSharePct}
              />
              <DualAmountPercentRow
                label={L('مصروفات أخرى / احتياطي', 'Other / Contingency')}
                baseAmount={costPoolExcl}
                pct={otherSharePct}
                currency={currency}
                lang={lang}
                onChangePct={setOtherSharePct}
              />
            </div>

            {/* Balance Bar (out of 100% of Cost Pool) */}
            <div className="p-3.5 rounded-xl border bg-slate-50 border-slate-200 text-xs flex flex-wrap items-center justify-between gap-3 text-slate-800">
              <span className="flex items-center gap-2 font-semibold">
                {balanceTone === 'emerald' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                ) : (
                  <AlertTriangle className={`w-4 h-4 shrink-0 ${balanceColorClass}`} />
                )}
                <span>
                  {balanceTone === 'emerald'
                    ? L('التوزيع متوازن (100% من التكاليف)', 'Balanced (100% of Cost Budget)')
                    : diffFrom100 > 0
                    ? L(
                        `تجاوز ميزانية التكاليف بـ ${
                          costPoolExcl > 0
                            ? `${formatCurrency(Math.abs(remainingAmount), currency)} (+${diffFrom100}%)`
                            : `+${diffFrom100}%`
                        }`,
                        `Exceeds cost budget by ${
                          costPoolExcl > 0
                            ? `${formatCurrency(Math.abs(remainingAmount), currency)} (+${diffFrom100}%)`
                            : `+${diffFrom100}%`
                        }`
                      )
                    : L(
                        `متبقي للتوزيع: ${
                          costPoolExcl > 0
                            ? `${formatCurrency(remainingAmount, currency)} (${Math.abs(diffFrom100)}%)`
                            : `${Math.abs(diffFrom100)}%`
                        }`,
                        `Unallocated: ${
                          costPoolExcl > 0
                            ? `${formatCurrency(remainingAmount, currency)} (${Math.abs(diffFrom100)}%)`
                            : `${Math.abs(diffFrom100)}%`
                        }`
                      )}
                </span>
              </span>
              <span className={`font-mono-num font-bold shrink-0 ${balanceColorClass}`}>
                {sumCostSharesPct}% / 100%
              </span>
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStep('margin')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <PrevIcon className="w-3.5 h-3.5" />
                <span>{L('السابق', 'Back')}</span>
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  {L('حفظ الميزانية', 'Save Budget')}
                </button>
              </div>
            </div>
          </div>
        )}
      </form>
    </SlideDrawer>
  );
}
