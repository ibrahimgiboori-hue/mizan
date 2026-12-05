import { ArrowLeft, ArrowRight, CheckCircle2, X } from 'lucide-react';
import React, { useEffect } from 'react';
import { Language } from '../../types';

interface SlideDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'md' | 'lg' | 'xl' | '2xl';
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<SlideDrawerProps['size']>, string> = {
  md: 'max-w-lg',
  lg: 'max-w-xl',
  xl: 'max-w-2xl',
  '2xl': 'max-w-3xl',
};

export function SlideDrawer({
  open,
  onClose,
  title,
  subtitle,
  size = 'xl',
  children,
}: SlideDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px] drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`drawer-panel relative w-full ${SIZE_CLASSES[size]} h-full bg-white border-s border-slate-200 flex flex-col overflow-hidden`}
      >
        <div className="px-6 py-4 bg-slate-100/70 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h3 className="t-section truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export interface PageTab {
  id: string;
  label: string;
  count?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  meta?: React.ReactNode;
  /** Secondary page actions (HeaderAction), shown before the fixed slots. */
  actions?: React.ReactNode;
  /** The page's main action. Always in the same slot, next to reports. */
  primary?: React.ReactNode;
  /** The reports and letters menu. Always at the far end of the header. */
  reports?: React.ReactNode;
  tabs?: PageTab[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
}

/**
 * One header for every screen: the same height, the same meta line, the
 * actions in fixed slots (secondary, primary, reports) and a tab row that is
 * always present, so moving between screens never shifts anything.
 */
export function SectionHeader({
  title,
  subtitle,
  meta,
  actions,
  primary,
  reports,
  tabs,
  activeTab,
  onTabChange,
}: SectionHeaderProps) {
  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 md:gap-6 md:h-[76px]">
        <div className="min-w-0 flex-1">
          <div className="h-5 flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap overflow-hidden">
            {meta}
            {meta && subtitle && <span aria-hidden="true">·</span>}
            {subtitle && <span className="truncate">{subtitle}</span>}
          </div>
          <h1 className="t-page truncate" title={title}>
            {title}
          </h1>
        </div>
        <div className="flex flex-wrap md:flex-nowrap items-center gap-x-5 gap-y-2 shrink-0 md:h-10">
          {/* Reading order: the main action first, then the next steps, reports last */}
          {primary && <div className="flex items-center">{primary}</div>}
          {actions}
          {reports && <div className="min-w-[120px] flex items-center">{reports}</div>}
        </div>
      </div>
      <div className="h-11 border-b border-slate-200 flex items-end gap-7 overflow-x-auto">
        {tabs?.map((tab) => {
          const active = tab.id === activeTab;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange?.(tab.id)}
              aria-pressed={active}
              className={`relative h-full inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap transition-colors ${
                active ? 'text-teal-700 font-semibold' : 'text-slate-500 hover:text-slate-900 font-medium'
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`font-mono-num text-[11px] ${active ? 'text-teal-700' : 'text-slate-400'}`}>{tab.count}</span>
              )}
              {active && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-teal-700 rounded-full" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface HeaderActionProps {
  icon: React.ComponentType<{ className?: string }>;
  label: React.ReactNode;
  onClick?: () => void;
  tone?: 'default' | 'primary' | 'danger';
  disabled?: boolean;
  title?: string;
  type?: 'button' | 'submit';
}

/** The project reference and client, for the header meta line. */
export function ProjectMeta({ quotationRef, clientName }: { quotationRef?: string; clientName?: string }) {
  return (
    <>
      <span className="font-mono-num font-semibold text-teal-700">{quotationRef}</span>
      {clientName && (
        <>
          <span aria-hidden="true">·</span>
          <span>{clientName}</span>
        </>
      )}
    </>
  );
}

/** A borderless action: one small icon and its label, the same size everywhere. */
export function HeaderAction({ icon: Icon, label, onClick, tone = 'default', disabled, title, type = 'button' }: HeaderActionProps) {
  const toneCls = disabled
    ? 'text-slate-400 cursor-not-allowed'
    : tone === 'primary'
    ? 'text-teal-700 hover:text-teal-900 font-semibold'
    : tone === 'danger'
    ? 'text-red-700 hover:text-red-800 font-medium'
    : 'text-slate-600 hover:text-slate-900 font-medium';
  return (
    <button
      type={type}
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      title={title}
      className={`inline-flex items-center gap-1.5 h-8 text-[13px] whitespace-nowrap transition-colors ${toneCls}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </button>
  );
}

export interface LedgerStatItem {
  label: string;
  value: string;
  subValue?: string;
  trailing?: React.ReactNode;
  tone?: 'default' | 'teal' | 'emerald' | 'amber' | 'violet' | 'red';
  progressPct?: number;
}

interface LedgerStatStripProps {
  items: LedgerStatItem[];
  footer?: React.ReactNode;
}

const TONE_TEXT: Record<NonNullable<LedgerStatItem['tone']>, string> = {
  default: 'text-slate-900',
  teal: 'text-slate-900',
  emerald: 'text-emerald-700',
  amber: 'text-violet-700',
  violet: 'text-violet-700',
  red: 'text-red-700',
};

export function LedgerStatStrip({ items, footer }: LedgerStatStripProps) {
  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-5">
        {items.map((item, idx) => (
          <div key={idx} className="min-w-0 flex flex-col">
            <div className="flex items-center justify-between gap-2 h-5">
              <span className="text-xs font-semibold text-slate-500 truncate">{item.label}</span>
              {item.trailing}
            </div>
            <div className={`mt-1.5 text-[22px] leading-tight font-bold font-mono-num truncate ${TONE_TEXT[item.tone ?? 'default']}`}>
              {item.value}
            </div>
            {item.progressPct !== undefined && (
              <div className="mt-2 w-full bg-slate-200 h-1 rounded-full overflow-hidden">
                <div
                  className="bg-teal-700 h-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, item.progressPct))}%` }}
                />
              </div>
            )}
            {item.subValue && <div className="mt-1 text-xs text-slate-500 font-mono-num truncate">{item.subValue}</div>}
          </div>
        ))}
      </div>
      {footer && <div className="mt-4">{footer}</div>}
    </div>
  );
}

interface FocusedEntryViewProps {
  lang: Language;
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack: () => void;
  savedNotice?: string | null;
  onDismissSavedNotice?: () => void;
  /** Next steps offered right after saving (e.g. the documents this entry feeds) */
  savedActions?: React.ReactNode;
  preview?: React.ReactNode;
  children: React.ReactNode;
  /** Edit mode hides "record another" after saving */
  isEdit?: boolean;
  /** Full-width card, for sheets with several columns */
  wide?: boolean;
}

export function FocusedEntryView({
  lang,
  title,
  subtitle,
  backLabel,
  onBack,
  savedNotice,
  onDismissSavedNotice,
  savedActions,
  preview,
  children,
  isEdit = false,
  wide = false,
}: FocusedEntryViewProps) {
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);
  const resolvedBackLabel =
    backLabel ||
    (lang === 'ar' ? 'رجوع' : 'Back');

  return (
    <div className="space-y-6">
      <SectionHeader
        title={title}
        meta={<BackLink lang={lang} label={resolvedBackLabel} onBack={onBack} />}
        subtitle={subtitle}
      />

      {/* Quiet Confirmation Strip for Sequential Data Entry */}
      {savedNotice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{savedNotice}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {savedActions}
            {onDismissSavedNotice && !isEdit && (
              <button
                type="button"
                onClick={onDismissSavedNotice}
                className="px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100/60 rounded-lg whitespace-nowrap"
              >
                {lang === 'ar' ? 'إضافة أخرى' : 'Add Another'}
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
            >
              {resolvedBackLabel}
            </button>
          </div>
        </div>
      )}

      {/* Uncluttered Entry Canvas: 7:5 Split when Preview is Present, Centered otherwise */}
      {preview ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            {children}
          </div>
          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
            {preview}
          </div>
        </div>
      ) : (
        <div className={`${wide ? '' : 'max-w-3xl mx-auto '}bg-white border border-slate-200 rounded-xl overflow-hidden`}>
          {children}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Compact "what's already recorded" card shown beside entry forms.
// Gives totals only — never the full history — with a link to the details.
// ---------------------------------------------------------------------------

export interface PriorSummaryItem {
  label: string;
  value: string;
  tone?: 'default' | 'teal' | 'emerald' | 'amber' | 'violet' | 'red';
}

interface PriorSummaryCardProps {
  lang: Language;
  title: string;
  items: PriorSummaryItem[];
  emptyText?: string;
  isEmpty?: boolean;
  onViewDetails?: () => void;
  detailsLabel?: string;
}

export function PriorSummaryCard({
  lang,
  title,
  items,
  emptyText,
  isEmpty,
  onViewDetails,
  detailsLabel,
}: PriorSummaryCardProps) {
  const Arrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 bg-slate-100/60 border-b border-slate-200 flex items-center justify-between gap-2">
        <span className="t-sub">{title}</span>
        {onViewDetails && !isEmpty && (
          <button
            type="button"
            onClick={onViewDetails}
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-900 hover:underline"
          >
            <span>{detailsLabel ?? (lang === 'ar' ? 'عرض التفاصيل' : 'View details')}</span>
            <Arrow className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {isEmpty ? (
        <div className="px-4 py-4 text-xs text-slate-500">
          {emptyText ?? (lang === 'ar' ? 'لا توجد حركات سابقة.' : 'No previous entries.')}
        </div>
      ) : (
        <dl className="grid grid-cols-2 divide-x divide-y rtl:divide-x-reverse divide-slate-100">
          {items.map((it, i) => (
            <div key={i} className="px-4 py-3 min-w-0">
              <dt className="text-[11px] text-slate-500 truncate">{it.label}</dt>
              <dd
                className={`mt-0.5 text-sm font-bold font-mono-num truncate ${
                  TONE_TEXT[it.tone ?? 'default']
                }`}
              >
                {it.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header for a module's "detailed records" view: back to summary + actions.
// ---------------------------------------------------------------------------

interface DetailsViewHeaderProps {
  lang: Language;
  title: string;
  subtitle?: string;
  onBack: () => void;
  backLabel?: string;
  actions?: React.ReactNode;
  primary?: React.ReactNode;
}

export function DetailsViewHeader({
  lang,
  title,
  subtitle,
  onBack,
  backLabel,
  actions,
  primary,
}: DetailsViewHeaderProps) {
  return (
    <SectionHeader
      title={title}
      meta={<BackLink lang={lang} label={backLabel} onBack={onBack} />}
      subtitle={subtitle}
      actions={actions}
      primary={primary}
    />
  );
}

/** "Back" as a small link on the header's meta line, so the title never moves. */
export function BackLink({ lang, label, onBack }: { lang: Language; label?: string; onBack: () => void }) {
  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  return (
    <button
      type="button"
      onClick={onBack}
      className="no-print inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
    >
      <BackIcon className="w-3.5 h-3.5" />
      <span>{label ?? (lang === 'ar' ? 'رجوع' : 'Back')}</span>
    </button>
  );
}

/** Button that opens the detailed records view from a summary page. */
export function ViewDetailsButton({
  lang,
  count,
  label,
  onClick,
}: {
  lang: Language;
  count: number;
  label?: string;
  onClick: () => void;
}) {
  const Arrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center justify-between gap-3 px-5 py-4 bg-white border border-slate-200 hover:border-teal-300 hover:bg-teal-50/40 rounded-xl transition-colors text-start"
    >
      <span className="text-sm font-semibold text-slate-800">
        {label ?? (lang === 'ar' ? 'السجل التفصيلي' : 'Detailed Ledger')}
      </span>
      <span className="inline-flex items-center gap-2 text-xs font-semibold text-teal-800">
        <span className="font-mono-num">
          {count} {lang === 'ar' ? 'حركة' : 'entries'}
        </span>
        <Arrow className="w-4 h-4" />
      </span>
    </button>
  );
}

export const INPUT_CLS =
  'w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg';
export const LABEL_CLS = 'block text-xs font-semibold text-slate-600 mb-1.5';
