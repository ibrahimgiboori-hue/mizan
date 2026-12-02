import { Eye, FileSpreadsheet, FileText, Loader2, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { ActiveTab, DocumentStudioRequest, FinancialDirection, Language, ProjectState, ReportDocumentData } from '../types';
import { formatCurrency } from '../utils/calculations';
import { exportDocumentToLuxuryExcel, exportDocumentToLuxuryWord } from '../utils/luxuryExporters';
import { SectionHeader } from './ui/ArchitecturalKit';
import { DateRangeFilter, inDateRange, SearchBox } from './ui/DataBits';
import { useFeedback } from './ui/Feedback';

interface ReportsModuleProps {
  state: ProjectState;
  lang: Language;
  generatedReports: ReportDocumentData[];
  onSaveReport: (doc: ReportDocumentData) => void;
  onDeleteReport: (id: string) => void;
  onOpenStudio: (req: DocumentStudioRequest) => void;
  onPrintDocument: (doc: ReportDocumentData) => void;
  onExportReportLogged: (reportNumber: 1 | 2 | 3 | 4) => void;
  onNavigate?: (tab: ActiveTab) => void;
}

const SOURCE_LABELS: Record<ActiveTab, { ar: string; en: string }> = {
  overview: { ar: 'لوحة التحكم', en: 'Dashboard' },
  boq: { ar: 'جدول الكميات', en: 'BOQ' },
  supply: { ar: 'المواد والمعدات', en: 'Materials & Equipment' },
  progress: { ar: 'الإنجاز', en: 'Progress' },
  pettyCash: { ar: 'العهد', en: 'Petty Cash' },
  accounts: { ar: 'الحسابات', en: 'Accounts' },
  reports: { ar: 'الأرشيف', en: 'Archive' },
  audit: { ar: 'الإعدادات', en: 'Settings' },
};

export function ReportsModule({
  state,
  lang,
  generatedReports,
  onSaveReport,
  onDeleteReport,
  onOpenStudio,
  onPrintDocument,
  onExportReportLogged,
  onNavigate,
}: ReportsModuleProps) {
  const { confirm, toast } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);

  // Archive filters
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveSource, setArchiveSource] = useState<ActiveTab | 'all'>('all');
  const [archiveDirection, setArchiveDirection] = useState<'all' | FinancialDirection>('all');
  const [archiveFrom, setArchiveFrom] = useState('');
  const [archiveTo, setArchiveTo] = useState('');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  const resolveDocDirection = (doc: ReportDocumentData): FinancialDirection => {
    if (doc.financialDirection) return doc.financialDirection;
    if (
      doc.kind === 'client_claim' ||
      doc.kind === 'contractor_recovery_claim' ||
      doc.kind === 'supplier_recovery_claim'
    ) {
      return 'receivable';
    }
    if (doc.kind === 'contractor_statement' || doc.kind === 'supplier_statement') {
      return 'payable';
    }
    return 'internal';
  };

  // Unified real-time feed: Archived snapshots + Live-synced section & clearance reports
  const allReportsFeed = useMemo(() => {
    const merged = [...generatedReports];
    return merged.sort((a, b) => {
      const dateCmp = (b.issueDate || '').localeCompare(a.issueDate || '');
      if (dateCmp !== 0) return dateCmp;
      // Show explicit archived letters/clearances above generic live summaries on same date
      if (!a.isLiveSynced && b.isLiveSynced) return -1;
      if (a.isLiveSynced && !b.isLiveSynced) return 1;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [generatedReports]);

  const filteredArchive = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return allReportsFeed.filter((doc) => {
      if (archiveSource !== 'all' && doc.sourceTab !== archiveSource) return false;
      if (archiveDirection !== 'all' && resolveDocDirection(doc) !== archiveDirection) return false;
      if (!inDateRange(doc.issueDate, archiveFrom, archiveTo)) return false;
      if (q) {
        const hay = `${doc.refNumber} ${doc.title} ${doc.subtitle} ${doc.recipientName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allReportsFeed, archiveSource, archiveDirection, archiveFrom, archiveTo, archiveSearch]);

  const handleArchiveDownload = async (doc: ReportDocumentData, format: 'excel' | 'word' | 'pdf') => {
    if (format === 'pdf') {
      onPrintDocument(doc);
      return;
    }
    setBusyDocId(`${doc.id}-${format}`);
    try {
      if (format === 'excel') {
        await exportDocumentToLuxuryExcel(doc);
        toast(L('تم تنزيل ملف Excel.', 'Excel downloaded.'));
      } else {
        await exportDocumentToLuxuryWord(doc);
        toast(L('تم تنزيل ملف Word (.docx).', 'Word (.docx) downloaded.'));
      }
    } catch {
      toast(L('تعذر التصدير.', 'Export failed.'), { type: 'error' });
    } finally {
      setBusyDocId(null);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'reportsTitle')}
        meta={
          <>
            <span className="font-mono-num font-semibold text-teal-800">
              {state.projectInfo.quotationRef}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {allReportsFeed.length} {L('مستند', 'documents')}
            </span>
          </>
        }
      />

      {/* ==================== TAB 1: GENERATED REPORTS ARCHIVE ==================== */}
      {(
        <div className="space-y-4">
          {/* Archive Filter Bar */}
          {allReportsFeed.length > 0 && (
          <div className="no-print bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <SearchBox
                value={archiveSearch}
                onChange={setArchiveSearch}
                placeholder={L('بحث بالعنوان، الرقم المرجعي، أو الجهة...', 'Search title, ref #, or recipient...')}
              />
              <select
                value={archiveSource}
                onChange={(e) => setArchiveSource(e.target.value as ActiveTab | 'all')}
                className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">{L('كل الأقسام', 'All Sections')}</option>
                {(
                  ['overview', 'boq', 'supply', 'progress', 'pettyCash', 'accounts', 'reports'] as ActiveTab[]
                ).map((tab) => (
                  <option key={tab} value={tab}>
                    {L(SOURCE_LABELS[tab].ar, SOURCE_LABELS[tab].en)}
                  </option>
                ))}
              </select>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
                {(
                  [
                    { id: 'all', label: L('الكل', 'All') },
                    { id: 'receivable', label: L('مطالبات (لنا)', 'Claims (In)') },
                    { id: 'payable', label: L('استحقاقات (علينا)', 'Payables (Out)') },
                    { id: 'internal', label: L('تقارير داخلية', 'Internal') },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setArchiveDirection(c.id)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap ${
                      archiveDirection === c.id
                        ? 'bg-white text-slate-900 border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              {(archiveSearch || archiveSource !== 'all' || archiveDirection !== 'all' || archiveFrom || archiveTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setArchiveSearch('');
                    setArchiveSource('all');
                    setArchiveDirection('all');
                    setArchiveFrom('');
                    setArchiveTo('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t(lang, 'clearFilters')}</span>
                </button>
              )}
            </div>
            <DateRangeFilter
              lang={lang}
              from={archiveFrom}
              to={archiveTo}
              onChange={(f, tt) => {
                setArchiveFrom(f);
                setArchiveTo(tt);
              }}
            />
          </div>
          )}

          {/* Archive Ledger Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredArchive.length === 0 ? (
              <div className="p-10 text-center">
                <div className="text-sm font-semibold text-slate-600">
                  {allReportsFeed.length === 0
                    ? L('لم يُصدر أي مستند بعد. كل خطاب أو تقرير تصدره من الأقسام يُحفظ هنا.', 'No documents yet. Every letter or report you issue is kept here.')
                    : L('لا توجد مستندات مطابقة للفلترة', 'No documents match your filters')}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-start border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 text-start">{L('المرجع', 'Ref #')}</th>
                      <th className="py-3 px-4 text-start">{L('العنوان والمستفيد', 'Title & Recipient')}</th>
                      <th className="py-3 px-4 text-start">{L('القسم', 'Section')}</th>
                      <th className="py-3 px-4 text-start">{L('التاريخ', 'Date')}</th>
                      <th className="py-3 px-4 text-end">{L('القيمة', 'Amount')}</th>
                      <th className="py-3 px-4 text-end">{L('تنزيل ومعاينة', 'Preview & Export')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredArchive.map((doc) => {
                      const src = SOURCE_LABELS[doc.sourceTab] ?? SOURCE_LABELS.reports;
                      const dir = resolveDocDirection(doc);
                      const dirLabel =
                        dir === 'receivable'
                          ? L('مطالبة مالية (لنا)', 'Claim (Receivable)')
                          : dir === 'payable'
                          ? L('إشعار استحقاق (علينا)', 'Payable Notice')
                          : L('تقرير داخلي', 'Internal Report');
                      return (
                        <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4 font-mono-num text-xs font-bold text-teal-800 whitespace-nowrap">
                            {doc.refNumber}
                          </td>
                          <td className="py-3 px-4 min-w-[220px]">
                            <div className="font-bold text-slate-900 text-xs sm:text-sm leading-snug flex flex-wrap items-center gap-1.5">
                              <span>{doc.title}</span>
                              {doc.isLiveSynced && (
                                <span className="text-[10px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                                  {L('محدّث فورياً', 'Live')}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className={
                                  dir === 'receivable'
                                    ? 'font-semibold text-emerald-700'
                                    : dir === 'payable'
                                    ? 'font-semibold text-slate-700'
                                    : ''
                                }
                              >
                                {dirLabel}
                              </span>
                              {doc.recipientName && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{doc.recipientName}</span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                            {L(src.ar, src.en)}
                          </td>
                          <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                            {doc.issueDate}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num text-xs font-bold text-slate-900 whitespace-nowrap">
                            {doc.grandTotalValue !== undefined
                              ? formatCurrency(doc.grandTotalValue, doc.currency)
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-end whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenStudio({ kind: 'preview', document: doc })}
                                title={L('معاينة', 'Preview')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{L('معاينة', 'View')}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyDocId !== null}
                                onClick={() => handleArchiveDownload(doc, 'word')}
                                title="Word (.docx)"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-md disabled:opacity-50"
                              >
                                {busyDocId === `${doc.id}-word` ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <FileText className="w-3 h-3" />
                                )}
                                <span>Word</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyDocId !== null}
                                onClick={() => handleArchiveDownload(doc, 'excel')}
                                title="Excel (.xlsx)"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md disabled:opacity-50"
                              >
                                {busyDocId === `${doc.id}-excel` ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <FileSpreadsheet className="w-3 h-3" />
                                )}
                                <span>Excel</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleArchiveDownload(doc, 'pdf')}
                                title="PDF"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
                              >
                                <Printer className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                              {!doc.isLiveSynced && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const ok = await confirm({
                                      title: L('حذف المستند من الأرشيف؟', 'Delete document from archive?'),
                                      message: doc.title,
                                      confirmLabel: t(lang, 'delete'),
                                      danger: true,
                                    });
                                    if (ok) onDeleteReport(doc.id);
                                  }}
                                  aria-label={t(lang, 'delete')}
                                  className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
