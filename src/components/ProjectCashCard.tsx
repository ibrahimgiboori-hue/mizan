import { AlertTriangle } from 'lucide-react';
import { Language } from '../types';
import { formatNumber } from '../utils/calculations';
import { ProjectCashAllocation } from '../utils/settlementLedger';

const C_PAID = '#475569';
const C_KEEP = '#cbd5e1';
const C_PROFIT = '#059669';
const C_POCKET = '#c62828';
const C_COST = '#0b8f86';

const Box = ({ color }: { color: string }) => (
  <span className="inline-block w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: color }} />
);

function Line({
  color,
  label,
  value,
  note,
  strong,
  tone,
}: {
  color?: string;
  label: string;
  value: number;
  note?: string;
  strong?: boolean;
  tone?: 'red' | 'green' | 'amber';
}) {
  const toneCls =
    tone === 'red' ? 'text-red-700' : tone === 'green' ? 'text-emerald-700' : tone === 'amber' ? 'text-amber-700' : 'text-slate-900';
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="flex items-start gap-2 min-w-0">
        {color ? <span className="mt-1"><Box color={color} /></span> : <span className="w-2.5" />}
        <div className="min-w-0">
          <div className={`text-xs ${strong ? 'font-bold' : ''} ${tone ? toneCls : 'text-slate-700'}`}>{label}</div>
          {note && <div className="text-[11px] text-slate-500">{note}</div>}
        </div>
      </div>
      <span dir="ltr" className={`font-mono-num text-sm shrink-0 ${strong ? 'font-bold' : 'font-semibold'} ${toneCls}`}>
        {formatNumber(value)}
      </span>
    </div>
  );
}

/**
 * The project's money in two answers: how much of the cost budget is used (the profit stays put
 * while costs stay inside it), and where the owner's money went — costs paid, money to keep for
 * dues and coming costs, profit that can be taken, or what came out of the owner's own pocket.
 */
export function ProjectCashCard({ lang, cash }: { lang: Language; cash: ProjectCashAllocation }) {
  const ar = lang === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);
  const marginPct = Math.round(cash.marginRate * 1000) / 10;

  const budget = cash.costBudgetExclVat;
  const used = cash.costRecordedExclVat;
  const usedPct = budget > 0 ? (used / budget) * 100 : 0;
  const overBudget = budget > 0 && used > budget + 0.01;

  const scale = Math.max(cash.receivedExclVat, cash.paidExclVat, 1);
  const segs =
    cash.selfFundedExclVat > 0
      ? [
          { w: cash.receivedExclVat, c: C_PAID },
          { w: cash.selfFundedExclVat, c: C_POCKET },
        ]
      : [
          { w: cash.paidExclVat, c: C_PAID },
          { w: cash.keepForCostsExclVat, c: C_KEEP },
          { w: cash.profitAvailableExclVat, c: C_PROFIT },
        ];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">{L('المركز النقدي للمشروع', 'Project cash position')}</h2>
        <span className="text-[11px] text-slate-500">{L('المبالغ قبل ضريبة القيمة المضافة', 'Amounts before VAT')}</span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* 1. Cost budget fills up with every cost; expected profit stays put inside it */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-slate-800">{L('الموازنة التقديرية للتكاليف', 'Estimated cost budget')}</div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs text-slate-600">
              {L(`التكاليف الفعلية ${formatNumber(used)} من التكاليف التقديرية ${formatNumber(budget)}`, `Actual costs ${formatNumber(used)} of estimated ${formatNumber(budget)}`)}
            </span>
            <span className={`font-mono-num text-sm font-bold ${overBudget ? 'text-red-700' : 'text-slate-900'}`}>
              {usedPct.toFixed(0)}%
            </span>
          </div>
          <div className="relative h-3.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="absolute inset-y-0 start-0 rounded-full"
              style={{ width: `${Math.min(100, usedPct)}%`, background: overBudget ? C_POCKET : C_COST }}
            />
          </div>
          <div className="text-[11px] text-slate-500 leading-relaxed">
            {overBudget
              ? L(
                  `تجاوزت التكاليف الفعلية الموازنة بمبلغ ${formatNumber(used - budget)}، ويُخصم التجاوز من صافي الربح التقديري.`,
                  `Actual costs exceed the budget by ${formatNumber(used - budget)}; the overrun reduces estimated net profit.`
                )
              : L(
                  `صافي الربح التقديري ${formatNumber(cash.contractExclVat - budget)} (${marginPct}%)، ولا يتأثر ما دامت التكاليف الفعلية ضمن الموازنة.`,
                  `Estimated net profit ${formatNumber(cash.contractExclVat - budget)} (${marginPct}%) is unaffected while actual costs stay within budget.`
                )}
          </div>
        </div>

        {/* 2. Owner's money: costs, keep, profit — or own pocket */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-800">{L('توزيع المتحصلات من المالك', 'Allocation of owner collections')}</div>
          <div className="relative h-3.5 bg-slate-100 rounded-full overflow-hidden flex">
            {segs
              .filter((s) => s.w > 0.005)
              .map((s, i) => (
                <div key={i} style={{ width: `${(s.w / scale) * 100}%`, background: s.c }} />
              ))}
          </div>
          <div className="divide-y divide-slate-100">
            <Line label={L('المتحصلات من المالك', 'Collections from the owner')} value={cash.receivedExclVat} strong />
            <Line
              color={C_PAID}
              label={L('المدفوعات على المشروع', 'Project disbursements')}
              note={L('الموردون ومقاولو الباطن وإيجار المعدات والعُهد', 'Suppliers, subcontractors, equipment rental, petty cash')}
              value={cash.paidExclVat}
            />
            {cash.selfFundedExclVat > 0 ? (
              <Line
                color={C_POCKET}
                label={L('تمويل ذاتي من الشركة', 'Company self-financing')}
                note={L('يُسترد من دفعات المالك القادمة', "Recovered from the owner's next payments")}
                value={cash.selfFundedExclVat}
                tone="red"
                strong
              />
            ) : (
              <>
                <Line
                  color={C_KEEP}
                  label={L('رصيد محجوز للالتزامات والتكاليف', 'Reserved for obligations and costs')}
                  note={(() => {
                    const parts: string[] = [];
                    if (cash.duesExclVat > 0.005)
                      parts.push(L(`${formatNumber(Math.min(cash.duesExclVat, cash.keepForCostsExclVat))} التزامات مستحقة السداد`, `${formatNumber(Math.min(cash.duesExclVat, cash.keepForCostsExclVat))} due for payment`));
                    if (cash.advanceOutstandingExclVat > 0.005)
                      parts.push(L(`${formatNumber(cash.advanceOutstandingExclVat)} دفعة مقدمة لم تُسترد`, `${formatNumber(cash.advanceOutstandingExclVat)} advance not yet recovered`));
                    return parts.length > 0
                      ? L(`منه: ${parts.join('، ')}`, `Of which: ${parts.join(', ')}`)
                      : L('لتغطية التكاليف المتبقية', 'For the remaining costs');
                  })()}
                  value={cash.keepForCostsExclVat}
                />
                <Line
                  color={C_PROFIT}
                  label={L('ربح محقق قابل للتوزيع', 'Realized distributable profit')}
                  value={cash.profitAvailableExclVat}
                  tone="green"
                  strong
                />
              </>
            )}
          </div>
          {(cash.receivableExclVat > 0.005 || cash.retentionReceivableExclVat > 0.005 || cash.retentionPayableExclVat > 0.005) && (
            <div className="pt-2">
              <div className="text-[11px] font-semibold text-slate-600">{L('أرصدة لم تتحول إلى نقد بعد', 'Balances not yet in cash')}</div>
              <div className="divide-y divide-slate-100">
                {cash.receivableExclVat > 0.005 && (
                  <Line label={L('مستخلصات معتمدة لم تُحصَّل', 'Certified, not yet collected')} value={cash.receivableExclVat} />
                )}
                {cash.retentionReceivableExclVat > 0.005 && (
                  <Line
                    label={L('محتجزات ضمان لدى المالك', 'Retention held by the owner')}
                    note={L('تُحصَّل بعد الاستلام النهائي', 'Collected after final handover')}
                    value={cash.retentionReceivableExclVat}
                  />
                )}
                {cash.retentionPayableExclVat > 0.005 && (
                  <Line
                    label={L('محتجزات ضمان لمقاولي الباطن', 'Retention held for subcontractors')}
                    note={L('التزام يُسدَّد بعد الاستلام النهائي', 'Payable after final handover')}
                    value={-cash.retentionPayableExclVat}
                  />
                )}
              </div>
            </div>
          )}
          {cash.duesUncoveredExclVat > 0.005 && (
            <div className="flex items-start gap-2 p-2.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {L(
                `عجز نقدي: التزامات مستحقة بمبلغ ${formatNumber(cash.duesUncoveredExclVat)} لا يغطيها الرصيد النقدي للمشروع.`,
                `Cash shortfall: ${formatNumber(cash.duesUncoveredExclVat)} of due obligations are not covered by the project's cash balance.`
              )}
            </div>
          )}
          <div className="pt-2 text-[11px] text-slate-500 leading-relaxed space-y-1">
            {Math.abs(cash.vatDueInclVat) > 0.005 && (
              <div>
                {cash.vatDueInclVat > 0
                  ? L(
                      `في الرصيد النقدي ضريبة قيمة مضافة ${formatNumber(cash.vatDueInclVat)} (المحصّلة ناقص المدفوعة): التزام للهيئة وليست ربحاً. المستحق للإقرار في الملخص الضريبي.`,
                      `The cash balance holds ${formatNumber(cash.vatDueInclVat)} of VAT (collected less paid): owed to the authority, not profit. The return figure is in the VAT summary.`
                    )
                  : L(
                      `دفعت ضريبة على المشتريات أكثر مما حصّلت بـ ${formatNumber(-cash.vatDueInclVat)}. المستحق للإقرار في الملخص الضريبي.`,
                      `${formatNumber(-cash.vatDueInclVat)} more VAT paid on purchases than collected. The return figure is in the VAT summary.`
                    )}
              </div>
            )}
            <div>
              {L(
                `أساس التوزيع: يُخصَّص من كل دفعة عن أعمال منجزة ${marginPct}% ربحاً وفق هامش الربح التقديري، ولا يصبح قابلاً للتوزيع إلا بعد استرداد التمويل الذاتي وتغطية الالتزامات المستحقة والدفعة المقدمة غير المستردة.`,
                `Allocation basis: ${marginPct}% of every payment for executed work is profit at the estimated margin; it becomes distributable only after self-financing is recovered and due obligations and the unrecovered advance are covered.`
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
