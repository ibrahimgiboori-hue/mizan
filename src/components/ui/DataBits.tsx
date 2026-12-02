import { FileSpreadsheet, Pencil, Printer, Search, Trash2 } from 'lucide-react';
import React from 'react';
import { Language } from '../../types';
import { QuickRange, quickRange } from '../../utils/date';
import { printWithPageMargins } from '../../utils/printLayout';

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative flex-1 min-w-[200px] max-w-md">
      <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full ps-9 pe-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
      />
    </div>
  );
}

const QUICK: Array<{ id: QuickRange; ar: string; en: string }> = [
  { id: 'today', ar: 'اليوم', en: 'Today' },
  { id: 'week', ar: 'هذا الأسبوع', en: 'This week' },
  { id: 'month', ar: 'هذا الشهر', en: 'This month' },
  { id: 'lastMonth', ar: 'الشهر الماضي', en: 'Last month' },
];

export function DateRangeFilter({
  lang,
  from,
  to,
  onChange,
}: {
  lang: Language;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const activeQuick = QUICK.find((q) => {
    const [f, t] = quickRange(q.id);
    return f === from && t === to;
  })?.id;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
        <button
          type="button"
          onClick={() => onChange('', '')}
          className={`px-2.5 py-1 text-xs font-semibold rounded-md ${
            !from && !to ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {lang === 'ar' ? 'كل الفترات' : 'All time'}
        </button>
        {QUICK.map((q) => (
          <button
            key={q.id}
            type="button"
            onClick={() => {
              const [f, t] = quickRange(q.id);
              onChange(f, t);
            }}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap ${
              activeQuick === q.id
                ? 'bg-white text-slate-900 border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {lang === 'ar' ? q.ar : q.en}
          </button>
        ))}
      </div>
      <div className="inline-flex items-center gap-1.5 text-xs text-slate-600">
        <span>{lang === 'ar' ? 'من' : 'From'}</span>
        <input
          type="date"
          value={from}
          onChange={(e) => onChange(e.target.value, to)}
          className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg font-mono-num"
        />
        <span>{lang === 'ar' ? 'إلى' : 'To'}</span>
        <input
          type="date"
          value={to}
          onChange={(e) => onChange(from, e.target.value)}
          className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg font-mono-num"
        />
      </div>
    </div>
  );
}

export function inDateRange(date: string, from: string, to: string): boolean {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

export function ExportPrintButtons({
  lang,
  onExport,
  exportLabel,
}: {
  lang: Language;
  onExport?: () => void;
  exportLabel?: string;
}) {
  return (
    <>
      {onExport && (
        <button
          type="button"
          onClick={onExport}
          className="no-print inline-flex items-center gap-1.5 h-8 text-[13px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
          <span>{exportLabel ?? (lang === 'ar' ? 'تصدير تقرير Excel' : 'Export Excel report')}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => printWithPageMargins()}
        className="no-print inline-flex items-center gap-1.5 h-8 text-[13px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
      >
        <Printer className="w-3.5 h-3.5 shrink-0" />
        <span>{lang === 'ar' ? 'طباعة / PDF' : 'Print / PDF'}</span>
      </button>
    </>
  );
}

export function RowActions({
  lang,
  onEdit,
  onDelete,
  children,
}: {
  lang: Language;
  onEdit?: () => void;
  onDelete?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="no-print inline-flex items-center gap-1">
      {children}
      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="p-1.5 text-slate-500 hover:text-teal-800 hover:bg-teal-50 rounded-md"
          aria-label={lang === 'ar' ? 'تعديل' : 'Edit'}
          title={lang === 'ar' ? 'تعديل' : 'Edit'}
        >
          <Pencil className="w-4 h-4" />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md"
          aria-label={lang === 'ar' ? 'حذف' : 'Delete'}
          title={lang === 'ar' ? 'حذف' : 'Delete'}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return <p className="mt-1 text-xs font-medium text-red-700">{message}</p>;
}

export function Chip({
  active,
  onClick,
  children,
  tone = 'default',
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  tone?: 'default' | 'red';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
        active
          ? `bg-white border border-slate-200 ${tone === 'red' ? 'text-red-700' : 'text-slate-900'}`
          : 'text-slate-600 hover:text-slate-900'
      }`}
    >
      {children}
    </button>
  );
}

export const TH = 'py-3 px-4 text-xs font-semibold text-slate-600 whitespace-nowrap';
export const TD = 'py-3 px-4 align-middle';

/** Print-only header so printed pages say which project/report they are. */
export function PrintHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="print-only mb-4">
      <div className="text-lg font-bold">{title}</div>
      {subtitle && <div className="text-xs">{subtitle}</div>}
    </div>
  );
}
