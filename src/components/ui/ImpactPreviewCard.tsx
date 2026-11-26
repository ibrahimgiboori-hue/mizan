import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import React from 'react';
import { t } from '../../i18n';
import { Language } from '../../types';
import { ImpactPreviewResult, ImpactTone } from '../../utils/impactPreview';

interface ImpactPreviewCardProps {
  preview: ImpactPreviewResult | null;
  lang: Language;
  compact?: boolean;
  emptyHint?: string;
}

const TONE_CLASSES: Record<ImpactTone, string> = {
  default: 'text-slate-900',
  teal: 'text-teal-800',
  emerald: 'text-emerald-800',
  amber: 'text-amber-800',
  red: 'text-red-700',
};

export const ImpactPreviewCard: React.FC<ImpactPreviewCardProps> = ({
  preview,
  lang,
  compact = false,
  emptyHint,
}) => {
  const DirectionArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  if (!preview) {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
        {emptyHint ||
          (lang === 'ar'
            ? 'اختر البند أو الطرف لعرض ملخص الأثر الفوري (قبل ← بعد).'
            : 'Select an item or party to preview the live Before → After impact.')}
      </div>
    );
  }

  const statusConfig =
    preview.status === 'critical'
      ? {
          icon: ShieldAlert,
          label: t(lang, 'impactCriticalStatus'),
          textClass: 'text-red-700',
          bannerClass: 'bg-red-50 border-t border-red-200 text-red-900',
          iconClass: 'text-red-600',
        }
      : preview.status === 'warning'
      ? {
          icon: AlertTriangle,
          label: t(lang, 'impactWarningStatus'),
          textClass: 'text-amber-800',
          bannerClass: 'bg-amber-50 border-t border-amber-200 text-amber-900',
          iconClass: 'text-amber-600',
        }
      : {
          icon: CheckCircle2,
          label: t(lang, 'impactSafeStatus'),
          textClass: 'text-emerald-800',
          bannerClass: '',
          iconClass: 'text-emerald-700',
        };

  const StatusIcon = statusConfig.icon;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Header strip */}
      <div
        className={`${
          compact ? 'px-4 py-3' : 'px-5 py-3.5'
        } bg-slate-100/70 border-b border-slate-200 flex items-start justify-between gap-3`}
      >
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-slate-500">
            {t(lang, 'impactPreviewTitle')}
          </div>
          <div className="text-sm font-bold text-slate-900 truncate mt-0.5">
            {preview.title}
          </div>
          {preview.subtitle && (
            <div className="text-[11px] text-slate-600 truncate mt-0.5">
              {preview.subtitle}
            </div>
          )}
        </div>
        <div
          className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap ${statusConfig.textClass}`}
        >
          <StatusIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{statusConfig.label}</span>
        </div>
      </div>

      {/* 3 Core Before -> After Indicators */}
      <div className="divide-y divide-slate-200/80">
        {preview.metrics.map((row, idx) => (
          <div
            key={idx}
            className={`${compact ? 'px-4 py-3' : 'px-5 py-3.5'} flex flex-col gap-1.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">{row.label}</span>
              {row.deltaLabel && (
                <span className="text-[11px] font-mono-num font-semibold text-slate-500 whitespace-nowrap">
                  {row.deltaLabel}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 font-mono-num">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="text-xs text-slate-500" title={t(lang, 'impactBefore')}>
                  {row.before}
                </span>
                <DirectionArrow className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span
                  className={`${
                    compact ? 'text-sm' : 'text-[15px]'
                  } font-bold ${TONE_CLASSES[row.tone ?? 'default']}`}
                  title={t(lang, 'impactAfter')}
                >
                  {row.after}
                </span>
              </div>
              <div className="text-[10px] font-sans text-slate-400 shrink-0 hidden sm:block">
                {t(lang, 'impactBefore')} / {t(lang, 'impactAfter')}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Immediate Threshold Warning Strip */}
      {preview.warningMessage && (
        <div
          className={`${compact ? 'px-4 py-2.5' : 'px-5 py-3'} ${
            statusConfig.bannerClass
          } flex items-start gap-2.5 text-xs font-medium leading-relaxed`}
        >
          <StatusIcon className={`w-4 h-4 shrink-0 mt-0.5 ${statusConfig.iconClass}`} />
          <span>{preview.warningMessage}</span>
        </div>
      )}
    </div>
  );
};
