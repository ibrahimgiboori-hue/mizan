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
      <span className={`font-mono-num text-sm shrink-0 ${strong ? 'font-bold' : 'font-semibold'} ${toneCls}`}>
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
        <h2 className="text-sm font-bold text-slate-900">{L('فلوس المشروع', 'Project money')}</h2>
        <span className="text-[11px] text-slate-500">{L('المبالغ بدون ضريبة القيمة المضافة', 'Amounts exclude VAT')}</span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* 1. Cost budget fills up with every cost; expected profit stays put inside it */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-slate-800">{L('ميزانية التكاليف', 'Cost budget')}</div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs text-slate-600">
              {L(`تكاليف مسجلة ${formatNumber(used)} من ${formatNumber(budget)}`, `${formatNumber(used)} recorded of ${formatNumber(budget)}`)}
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
                  `تجاوزت الميزانية بـ ${formatNumber(used - budget)}، وهذا الفرق ينقص الربح.`,
                  `Over budget by ${formatNumber(used - budget)}; that comes out of the profit.`
                )
              : L(
                  `الربح المتوقع ${formatNumber(cash.contractExclVat - budget)} (${marginPct}%) يبقى ثابتاً ما دامت التكاليف داخل الميزانية.`,
                  `Expected profit ${formatNumber(cash.contractExclVat - budget)} (${marginPct}%) stays put while costs stay inside the budget.`
                )}
          </div>
        </div>

        {/* 2. Owner's money: costs, keep, profit — or own pocket */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-800">{L('فلوس المالك: وين راحت؟', "Owner's money: where it went")}</div>
          <div className="relative h-3.5 bg-slate-100 rounded-full overflow-hidden flex">
            {segs
              .filter((s) => s.w > 0.005)
              .map((s, i) => (
                <div key={i} style={{ width: `${(s.w / scale) * 100}%`, background: s.c }} />
              ))}
          </div>
          <div className="divide-y divide-slate-100">
            <Line label={L('استلمت من المالك', 'Received from the owner')} value={cash.receivedExclVat} strong />
            <Line
              color={C_PAID}
              label={L('دفعت على المشروع', 'Paid out on the project')}
              note={L('موردين ومقاولين ومعدات وعهد', 'Suppliers, contractors, equipment, petty cash')}
              value={cash.paidExclVat}
            />
            {cash.selfFundedExclVat > 0 ? (
              <Line
                color={C_POCKET}
                label={L('دفعته من جيبك', 'Paid from your own pocket')}
                note={L('يرجع لك من أول دفعات المالك القادمة', "Comes back from the owner's next payments")}
                value={cash.selfFundedExclVat}
                tone="red"
                strong
              />
            ) : (
              <>
                <Line
                  color={C_KEEP}
                  label={L('خلّه للتكاليف', 'Keep for costs')}
                  note={
                    cash.duesExclVat > 0.005
                      ? L(`منها ${formatNumber(Math.min(cash.duesExclVat, cash.keepForCostsExclVat))} مستحق عليك الآن`, `${formatNumber(Math.min(cash.duesExclVat, cash.keepForCostsExclVat))} of it is owed now`)
                      : L('للتكاليف القادمة', 'For the coming costs')
                  }
                  value={cash.keepForCostsExclVat}
                />
                <Line
                  color={C_PROFIT}
                  label={L('ربح متاح تقدر تسحبه', 'Profit you can take')}
                  value={cash.profitAvailableExclVat}
                  tone="green"
                  strong
                />
              </>
            )}
          </div>
          {cash.duesUncoveredExclVat > 0.005 && (
            <div className="flex items-start gap-2 p-2.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {L(
                `عليك مستحقات ${formatNumber(cash.duesUncoveredExclVat)} ما تغطيها فلوس المشروع الحالية.`,
                `${formatNumber(cash.duesUncoveredExclVat)} of dues are not covered by the project money in hand.`
              )}
            </div>
          )}
          <div className="pt-2 text-[11px] text-slate-500 leading-relaxed space-y-1">
            {Math.abs(cash.vatDueInclVat) > 0.005 && (
              <div>
                {cash.vatDueInclVat > 0
                  ? L(
                      `ضريبة القيمة المضافة المستحقة للهيئة ${formatNumber(cash.vatDueInclVat)}: ليست ربحاً، لا تصرفها.`,
                      `VAT owed to the authority ${formatNumber(cash.vatDueInclVat)}: not profit, keep it aside.`
                    )
                  : L(
                      `لك عند هيئة الزكاة والضريبة ${formatNumber(-cash.vatDueInclVat)} ضريبة مدفوعة على المشتريات.`,
                      `${formatNumber(-cash.vatDueInclVat)} of input VAT is reclaimable from the authority.`
                    )}
              </div>
            )}
            <div>
              {L(
                `القاعدة: من كل دفعة من المالك ${marginPct}% ربح حسب ربحك المتوقع، ويصير متاحاً بعد تغطية ما دفعته والمستحق عليك.`,
                `Rule: ${marginPct}% of every owner payment is profit (your expected margin); it becomes available once what you paid and what you owe are covered.`
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
