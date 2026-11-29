import { X } from 'lucide-react';
import React, { useEffect } from 'react';
import { Language } from '../../types';

export type BriefValueTone = 'default' | 'emerald' | 'violet' | 'red';

export interface BriefKpi {
  label: string;
  value: string;
  subValue?: string;
  tone?: BriefValueTone;
}

export interface BriefRow {
  label: string;
  value: string;
  tone?: BriefValueTone;
}

export interface BriefSection {
  title?: string;
  rows: BriefRow[];
}

export interface QuickBriefData {
  title: string;
  code?: string;
  projectName?: string;
  asOfDate?: string;
  kpis?: BriefKpi[];
  progressPct?: number;
  progressLabel?: string;
  sections: BriefSection[];
}

const VALUE_TONE_CLASS: Record<BriefValueTone, string> = {
  default: 'text-slate-900',
  emerald: 'text-emerald-700',
  violet: 'text-violet-700',
  red: 'text-red-700',
};

interface QuickBriefModalProps {
  data: QuickBriefData | null;
  lang: Language;
  onClose: () => void;
}

export const QuickBriefModal: React.FC<QuickBriefModalProps> = ({
  data,
  lang,
  onClose,
}) => {
  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, onClose]);

  if (!data) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px] drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={data.title}
        className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl"
      >
        {/* Clean Screenshot-Ready Header */}
        <div className="px-5 py-4 bg-slate-100/70 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {(data.projectName || data.asOfDate) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mb-1">
                {data.projectName && <span className="truncate">{data.projectName}</span>}
                {data.projectName && data.asOfDate && <span aria-hidden="true">·</span>}
                {data.asOfDate && <span className="font-mono-num">{data.asOfDate}</span>}
              </div>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              {data.code && (
                <span className="font-mono-num text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                  {data.code}
                </span>
              )}
              <h3 className="text-base font-bold text-slate-900 leading-snug">
                {data.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {/* Primary Financial KPIs */}
          {data.kpis && data.kpis.length > 0 && (
            <div
              className={`grid gap-2.5 ${
                data.kpis.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
              }`}
            >
              {data.kpis.map((kpi, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0"
                >
                  <div className="text-[11px] font-medium text-slate-500 truncate">
                    {kpi.label}
                  </div>
                  <div
                    className={`mt-1 text-sm font-bold font-mono-num truncate ${
                      VALUE_TONE_CLASS[kpi.tone ?? 'default']
                    }`}
                  >
                    {kpi.value}
                  </div>
                  {kpi.subValue && (
                    <div className="mt-0.5 text-[10px] font-mono-num text-slate-500 truncate">
                      {kpi.subValue}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Optional Execution / Utilization Bar */}
          {data.progressPct !== undefined && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">
                  {data.progressLabel || (lang === 'ar' ? 'نسبة الإنجاز' : 'Completion')}
                </span>
                <span className="font-mono-num font-bold text-slate-900">
                  {data.progressPct.toFixed(1)}%
                </span>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-teal-700 transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, data.progressPct))}%` }}
                />
              </div>
            </div>
          )}

          {/* Key-Value Brief Sections */}
          {data.sections.map((section, sIdx) => (
            <div
              key={sIdx}
              className="rounded-xl border border-slate-200 overflow-hidden bg-white"
            >
              {section.title && (
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                  {section.title}
                </div>
              )}
              <dl className="divide-y divide-slate-100">
                {section.rows.map((row, rIdx) => (
                  <div
                    key={rIdx}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <dt className="text-slate-500 shrink-0">{row.label}</dt>
                    <dd
                      className={`font-mono-num font-semibold text-end truncate ${
                        VALUE_TONE_CLASS[row.tone ?? 'default']
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
