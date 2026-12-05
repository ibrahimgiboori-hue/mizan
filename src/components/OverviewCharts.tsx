import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { Language, ProjectAlert, ProjectBudgetControlSummary, ProjectState } from '../types';
import { computeAllBoqMetrics, computeMaterialPositions, formatNumber } from '../utils/calculations';

/** Validated light-mode pair (teal / orange): CVD ΔE 12.5, normal ΔE 27.2, both ≥ 3:1 on white. */
const PROGRESS = '#8c3434';
const SUPPLY = '#2f6f9f';
const SPENT = '#4a4f54';
const EXPECTED = '#cfd4d8';
const OVER = '#c4261b';

const BUCKET_LABEL: Record<string, [string, string]> = {
  materials: ['المواد', 'Materials'],
  labor: ['المصنعية والمقاولون', 'Labor'],
  equipment: ['المعدات', 'Equipment'],
  pettyCash: ['العهد', 'Petty cash'],
  overhead: ['إدارية ورواتب', 'Admin & overhead'],
  other: ['أخرى', 'Other'],
};

function Legend({ items }: { items: Array<{ label: string; swatch: React.ReactNode }> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.swatch}
          {i.label}
        </span>
      ))}
    </div>
  );
}

const Box = ({ color }: { color: string }) => (
  <span className="inline-block w-2.5 h-2.5 rounded-[3px]" style={{ background: color }} />
);

/**
 * Spending against the allowed limit, per budget category: what is spent, what is still expected,
 * and where the limit sits. Over-limit rows are flagged with an icon and a word, not color alone.
 */
export function BudgetLimitsChart({ lang, budget }: { lang: Language; budget: ProjectBudgetControlSummary }) {
  const ar = lang === 'ar';
  const rows: Array<{ key: string; cap: number; actual: number; forecast: number; exceeded: boolean; allowance?: boolean; abovePlan?: boolean }> = budget.buckets
    .map((b) => {
      const forecast = b.actualAmountExclVat + b.reservedRemainingExclVat;
      const allowance = b.key === 'equipment' || b.key === 'pettyCash' || b.key === 'overhead' || b.key === 'other';
      return { key: b.key, cap: b.capAmountExclVat, actual: b.actualAmountExclVat, forecast, exceeded: b.isExceeded, allowance, abovePlan: b.isAbovePlan };
    })
    .filter((r) => r.cap > 0 || r.forecast > 0);
  rows.push({
    key: 'total',
    cap: budget.maxCostAmountExclVat,
    actual: budget.actualTotalCostExclVat,
    forecast: budget.forecastTotalCostExclVat,
    exceeded: budget.isTotalCostExceeded,
  });

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="t-section">{ar ? 'التكاليف الفعلية مقابل الموازنة' : 'Actual costs vs. budget'}</h2>
        <Legend
          items={[
            { label: ar ? 'فعلي' : 'Actual', swatch: <Box color={SPENT} /> },
            { label: ar ? 'تقديري حتى الإنجاز' : 'Estimate at completion', swatch: <Box color={EXPECTED} /> },
            { label: ar ? 'الموازنة' : 'Budget', swatch: <span className="inline-block w-0.5 h-3 bg-slate-900" /> },
          ]}
        />
      </div>
      <div className="space-y-3">
        {rows.map((r) => {
          const scale = Math.max(r.cap, r.forecast, r.actual, 1);
          // Allowances are reserved in full, so their percentage shows how much of it is spent
          const pctOfCap = r.cap > 0 ? ((r.allowance ? r.actual : r.forecast) / r.cap) * 100 : 0;
          const label = r.key === 'total' ? (ar ? 'إجمالي التكاليف' : 'Total cost') : ar ? BUCKET_LABEL[r.key][0] : BUCKET_LABEL[r.key][1];
          const tip = r.allowance
            ? ar
              ? `${label}: الفعلي ${formatNumber(r.actual, 0)} من المخصص ${formatNumber(r.cap, 0)}`
              : `${label}: spent ${formatNumber(r.actual, 0)} of the ${formatNumber(r.cap, 0)} allowance`
            : ar
            ? `${label}: الفعلي ${formatNumber(r.actual, 0)} · التقديري ${formatNumber(r.forecast, 0)} · الموازنة ${formatNumber(r.cap, 0)}`
            : `${label}: spent ${formatNumber(r.actual, 0)} · expected ${formatNumber(r.forecast, 0)} · limit ${formatNumber(r.cap, 0)}`;
          return (
            <div
              key={r.key}
              title={tip}
              className={`grid grid-cols-[7.5rem_1fr_7rem] items-center gap-3 ${r.key === 'total' ? 'pt-3 border-t border-slate-200' : ''}`}
            >
              <span className={`text-xs ${r.key === 'total' ? 'font-bold text-slate-900' : 'text-slate-700'}`}>{label}</span>
              <div className="relative h-3 bg-slate-100 rounded-full">
                <div
                  className="absolute inset-y-0 start-0 rounded-full"
                  style={{ width: `${(Math.max(r.forecast, r.actual) / scale) * 100}%`, background: r.exceeded ? '#f3b8b1' : EXPECTED }}
                />
                <div
                  className="absolute inset-y-0 start-0 rounded-full"
                  style={{ width: `${(r.actual / scale) * 100}%`, background: r.exceeded ? OVER : SPENT }}
                />
                {r.cap > 0 && (
                  <div className="absolute -top-1 -bottom-1 w-0.5 bg-slate-900" style={{ insetInlineStart: `calc(${(r.cap / scale) * 100}% - 1px)` }} />
                )}
              </div>
              <span
                className={`text-xs font-mono-num text-end inline-flex items-center justify-end gap-1 ${
                  r.exceeded ? 'text-red-700 font-semibold' : r.abovePlan ? 'text-amber-700' : 'text-slate-600'
                }`}
                title={r.abovePlan ? (ar ? 'أعلى من المخطط، ويغطيه وفر في بند آخر' : 'Above plan, offset by savings elsewhere') : undefined}
              >
                {(r.exceeded || r.abovePlan) && <AlertTriangle className="w-3.5 h-3.5" />}
                {r.cap > 0 ? `${(r.exceeded && Math.round(pctOfCap) <= 100 ? pctOfCap.toFixed(1) : pctOfCap.toFixed(0))}%` : '—'}
                {r.exceeded && <span>{ar ? 'تجاوز' : 'over'}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Overall progress and supply (weighted by value), then only the items that
 * are behind. The full per-item list lives on the progress screen.
 */
export function ProgressSupplyChart({
  lang,
  state,
  alerts,
  onOpenProgress,
}: {
  lang: Language;
  state: ProjectState;
  alerts: ProjectAlert[];
  onOpenProgress?: () => void;
}) {
  const ar = lang === 'ar';
  const metrics = computeAllBoqMetrics(state);
  const positions = computeMaterialPositions(state);
  const progressDelayed = new Set(alerts.filter((a) => a.category === 'progress_delay').map((a) => a.refCode));
  const supplyDelayed = new Set(alerts.filter((a) => a.category === 'supply_delay').map((a) => a.refCode));

  const rows = metrics.map((m) => {
    const mats = positions.filter((p) => p.boqItem.id === m.boqItem.id);
    const totalValue = mats.reduce((s, p) => s + p.requiredQty * p.material.approvedUnitPriceExclVat, 0);
    const suppliedValue = mats.reduce(
      (s, p) => s + Math.min(p.deliveredQty, p.requiredQty) * p.material.approvedUnitPriceExclVat,
      0
    );
    return {
      id: m.boqItem.id,
      code: m.boqItem.itemCode,
      name: (ar ? m.boqItem.descriptionAr : m.boqItem.descriptionEn) || m.boqItem.itemCode,
      progress: m.completionPct,
      supply: mats.length > 0 && totalValue > 0 ? (suppliedValue / totalValue) * 100 : null,
      progressLate: progressDelayed.has(m.boqItem.itemCode),
      supplyLate: supplyDelayed.has(m.boqItem.itemCode),
    };
  });
  const lateProgress = rows.filter((r) => r.progressLate).length;
  const lateSupply = rows.filter((r) => r.supplyLate).length;
  const lateRows = rows.filter((r) => r.progressLate || r.supplyLate);
  const MAX_ROWS = 5;

  const contractValue = metrics.reduce((sum, m) => sum + m.boqItem.contractQty * m.boqItem.sellRateExclVat, 0);
  const overallProgress =
    contractValue > 0
      ? (metrics.reduce((sum, m) => sum + (m.completionPct / 100) * m.boqItem.contractQty * m.boqItem.sellRateExclVat, 0) /
          contractValue) *
        100
      : 0;
  const requiredValue = positions.reduce((sum, p) => sum + p.requiredQty * p.material.approvedUnitPriceExclVat, 0);
  const suppliedValueAll = positions.reduce(
    (sum, p) => sum + Math.min(p.deliveredQty, p.requiredQty) * p.material.approvedUnitPriceExclVat,
    0
  );
  const overallSupply = requiredValue > 0 ? (suppliedValueAll / requiredValue) * 100 : null;

  if (rows.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h2 className="t-section">{ar ? 'الإنجاز والتوريد' : 'Progress & supply'}</h2>
          {lateProgress + lateSupply > 0 ? (
            <div className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
              <Clock className="w-3.5 h-3.5" />
              {ar
                ? [lateProgress ? `تأخر إنجاز في ${lateProgress} بند` : '', lateSupply ? `تأخر توريد في ${lateSupply} بند` : '']
                    .filter(Boolean)
                    .join(' · ')
                : [lateProgress ? `${lateProgress} item(s) behind on progress` : '', lateSupply ? `${lateSupply} behind on supply` : '']
                    .filter(Boolean)
                    .join(' · ')}
            </div>
          ) : (
            <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {ar ? 'لا يوجد تأخير' : 'No delays'}
            </div>
          )}
        </div>
        <Legend
          items={[
            { label: ar ? 'الإنجاز' : 'Progress', swatch: <Box color={PROGRESS} /> },
            { label: ar ? 'التوريد' : 'Supply', swatch: <Box color={SUPPLY} /> },
          ]}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-3">
        <div className="text-xs font-bold text-slate-900">{ar ? 'إجمالي المشروع' : 'Whole project'}</div>
        <div className="space-y-1">
          <Bar value={overallProgress} color={PROGRESS} label={ar ? `الإنجاز ${overallProgress.toFixed(0)}%` : `Progress ${overallProgress.toFixed(0)}%`} />
          {overallSupply !== null && (
            <Bar value={overallSupply} color={SUPPLY} label={ar ? `التوريد ${overallSupply.toFixed(0)}%` : `Supply ${overallSupply.toFixed(0)}%`} />
          )}
        </div>
      </div>

      {lateRows.length > 0 && (
        <div className="space-y-3.5 pt-3 border-t border-slate-200">
          <div className="text-xs font-semibold text-slate-500">{ar ? 'البنود المتأخرة' : 'Items behind'}</div>
          {lateRows.slice(0, MAX_ROWS).map((r) => (
            <div key={r.id} className="grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 truncate" title={r.name}>
                  <span className="font-mono-num text-slate-500">{r.code}</span> {r.name}
                </div>
                <div className="text-[11px] font-semibold text-amber-800 inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {[r.progressLate ? (ar ? 'تأخر إنجاز' : 'progress late') : '', r.supplyLate ? (ar ? 'تأخر توريد' : 'supply late') : '']
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <div className="space-y-1">
                <Bar value={r.progress} color={PROGRESS} label={ar ? `الإنجاز ${r.progress.toFixed(0)}%` : `Progress ${r.progress.toFixed(0)}%`} />
                {r.supply !== null ? (
                  <Bar value={r.supply} color={SUPPLY} label={ar ? `التوريد ${r.supply.toFixed(0)}%` : `Supply ${r.supply.toFixed(0)}%`} />
                ) : (
                  <div className="text-[11px] text-slate-400">{ar ? 'بدون مواد' : 'No materials'}</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {onOpenProgress && (
        <button
          type="button"
          onClick={onOpenProgress}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-900"
        >
          {lateRows.length > MAX_ROWS
            ? ar
              ? `كل البنود المتأخرة (${lateRows.length}) في الإنجاز`
              : `All ${lateRows.length} items behind in Progress`
            : ar
            ? 'تفاصيل البنود في الإنجاز'
            : 'Item details in Progress'}
        </button>
      )}
    </div>
  );
}

function Bar({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div className="grid grid-cols-[1fr_3rem] items-center gap-2" title={label}>
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: color }} />
      </div>
      <span className="text-[11px] font-mono-num text-slate-600 text-end">{value.toFixed(0)}%</span>
    </div>
  );
}
