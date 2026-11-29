import { ChevronDown, FileSpreadsheet, FileText } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Language } from '../../types';

export interface ModuleReportMenuItem {
  id: string;
  label: string;
  kind: 'letter' | 'report';
  disabled?: boolean;
  onSelect: () => void;
}

export function ModuleReportsMenu({
  lang,
  label,
  items,
}: {
  lang: Language;
  label?: string;
  items: ModuleReportMenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
      >
        <FileText className="w-3.5 h-3.5 text-teal-800" />
        <span>{label ?? (lang === 'ar' ? 'تقارير وخطابات' : 'Reports & Letters')}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute end-0 mt-1.5 w-72 bg-white border border-slate-200 rounded-xl shadow-lg z-40 py-1.5 overflow-hidden">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                setOpen(false);
                item.onSelect();
              }}
              className={`w-full px-3.5 py-2.5 text-start flex items-center justify-between gap-2.5 transition-colors ${
                item.disabled
                  ? 'opacity-55 cursor-not-allowed bg-slate-50/60'
                  : 'hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {item.kind === 'letter' ? (
                  <FileText className={`w-4 h-4 shrink-0 ${item.disabled ? 'text-slate-400' : 'text-teal-700'}`} />
                ) : (
                  <FileSpreadsheet className={`w-4 h-4 shrink-0 ${item.disabled ? 'text-slate-400' : 'text-slate-600'}`} />
                )}
                <span className={`text-xs font-bold leading-snug truncate ${item.disabled ? 'text-slate-500' : 'text-slate-900'}`}>
                  {item.label}
                </span>
              </span>
              {item.disabled && (
                <span className="text-[10px] font-medium text-slate-400 whitespace-nowrap shrink-0">
                  {lang === 'ar' ? 'لا توجد بيانات' : 'No data'}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
