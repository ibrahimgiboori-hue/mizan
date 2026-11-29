import { AlertTriangle } from 'lucide-react';
import { Language } from '../../types';

export interface PositionRow {
  label: string;
  now: string;
  /** Value after the entry being typed; shown only when it differs from `now` */
  after?: string;
  tone?: 'default' | 'red' | 'emerald' | 'amber';
}

const TONE: Record<NonNullable<PositionRow['tone']>, string> = {
  default: 'text-slate-900',
  red: 'text-red-700',
  emerald: 'text-emerald-700',
  amber: 'text-amber-700',
};

/**
 * Summary of the thing being worked on (a material, contractor, custody…), with the effect of
 * the current entry shown as "now → after". Warnings appear only when something is wrong.
 */
export function PositionCard({
  lang,
  title,
  subtitle,
  rows,
  warnings = [],
  warningTone = 'red',
  onDetails,
}: {
  lang: Language;
  title: string;
  subtitle?: string;
  rows: PositionRow[];
  warnings?: string[];
  warningTone?: 'red' | 'amber';
  onDetails?: () => void;
}) {
  const ar = lang === 'ar';
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 leading-snug">{title}</div>
          {subtitle && <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</div>}
        </div>
        {onDetails && (
          <button
            type="button"
            onClick={onDetails}
            className="shrink-0 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
          >
            {ar ? 'التفاصيل' : 'Details'}
          </button>
        )}
      </div>
      <dl className="divide-y divide-slate-100">
        {rows.map((r) => {
          const changed = r.after !== undefined && r.after !== r.now;
          return (
            <div key={r.label} className="px-4 py-2.5 flex items-start justify-between gap-3">
              <dt className="text-xs text-slate-600 pt-0.5">{r.label}</dt>
              <dd className="text-end font-mono-num min-w-0">
                <div className={`text-sm font-semibold ${TONE[r.tone ?? 'default']}`}>{changed ? r.after : r.now}</div>
                {changed && (
                  <div className="text-[11px] text-slate-400">
                    {ar ? 'بدلاً من' : 'was'} {r.now}
                  </div>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {warnings.length > 0 && (
        <div
          className={`px-4 py-3 border-t space-y-1 ${
            warningTone === 'amber'
              ? 'bg-amber-50 border-amber-200'
              : 'bg-red-50 border-red-200'
          }`}
        >
          {warnings.map((w) => (
            <div
              key={w}
              className={`flex items-start gap-1.5 text-xs font-medium ${
                warningTone === 'amber' ? 'text-amber-900' : 'text-red-800'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
