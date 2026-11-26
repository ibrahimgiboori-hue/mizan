import { AlertOctagon, AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { t } from '../i18n';
import { Language, RiskLevel } from '../types';

interface RiskBadgeProps {
  level: RiskLevel;
  ratioPct?: number;
  lang: Language;
}

export function RiskBadge({ level, ratioPct, lang }: RiskBadgeProps) {
  const styles: Record<RiskLevel, string> = {
    safe: 'text-emerald-800 bg-emerald-50 border-emerald-200',
    medium: 'text-amber-800 bg-amber-50 border-amber-200',
    high: 'text-orange-800 bg-orange-50 border-orange-200',
    loss: 'text-red-800 bg-red-50 border-red-200',
  };

  const icons: Record<RiskLevel, typeof CheckCircle2> = {
    safe: CheckCircle2,
    medium: AlertTriangle,
    high: ShieldAlert,
    loss: AlertOctagon,
  };

  const labels: Record<RiskLevel, string> = {
    safe: t(lang, 'riskSafe'),
    medium: t(lang, 'riskMedium'),
    high: t(lang, 'riskHigh'),
    loss: t(lang, 'riskLoss'),
  };

  const Icon = icons[level];

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-semibold border rounded whitespace-nowrap shrink-0 ${styles[level]}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{labels[level]}</span>
      {ratioPct !== undefined && (
        <span className="font-mono-num opacity-85">{ratioPct.toFixed(1)}%</span>
      )}
    </span>
  );
}
