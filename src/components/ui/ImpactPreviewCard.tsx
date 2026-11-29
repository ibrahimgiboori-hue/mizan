import React from 'react';
import { Language } from '../../types';
import { ImpactPreviewResult, ImpactTone } from '../../utils/impactPreview';
import { PositionCard, PositionRow } from './PositionCard';

interface ImpactPreviewCardProps {
  preview: ImpactPreviewResult | null;
  lang: Language;
  compact?: boolean;
  emptyHint?: string;
}

const TONE: Record<ImpactTone, PositionRow['tone']> = {
  default: 'default',
  teal: 'default',
  emerald: 'emerald',
  amber: 'amber',
  red: 'red',
};

/** Before → after effect of the entry being typed, in the same card style used across the app. */
export const ImpactPreviewCard: React.FC<ImpactPreviewCardProps> = ({ preview, lang }) => {
  if (!preview) return null;
  return (
    <PositionCard
      lang={lang}
      title={preview.title}
      subtitle={preview.subtitle || undefined}
      rows={preview.metrics.map((m) => ({
        label: m.label,
        now: m.before,
        after: m.after,
        tone: TONE[m.tone ?? 'default'],
      }))}
      warnings={preview.warningMessage ? [preview.warningMessage] : []}
      warningTone={preview.status === 'critical' ? 'red' : 'amber'}
    />
  );
};
