import {
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  ActiveTab,
  DocumentStudioRequest,
  FinancialDirection,
  Language,
  ProjectState,
  ReportDocumentData,
  ReportFilter,
} from '../types';
import {
  computeAllBoqMetrics,
  computePettyCashSummary,
  computeSupplyMetrics,
  expenseInclVat,
  formatCurrency,
  formatNumber,
  getMeasurementPayable,
  getSubcontractorRateForItem,
  round2,
} from '../utils/calculations';
import { localizeCategory } from '../utils/categories';
import {
  buildLiveProjectReports,
  buildModuleReportDocument,
  makeDocRef,
} from '../utils/documentBuilder';
import {
  exportDocumentToLuxuryExcel,
  exportDocumentToLuxuryWord,
} from '../utils/luxuryExporters';
import { computeReportEligibility } from '../utils/reportEligibility';
import { buildDynamicReportTitle, matchesDateFilter } from '../utils/reportUtils';
import { RiskBadge } from './RiskBadge';
import { SectionHeader } from './ui/ArchitecturalKit';
import { DateRangeFilter, inDateRange, PrintHeader, SearchBox } from './ui/DataBits';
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

const EMPTY_FILTER: ReportFilter = {
  specificDate: '',
  dateFrom: '',
  dateTo: '',
  boqItemId: '',
  supplierName: '',
  subcontractorName: '',
};

const SOURCE_LABELS: Record<ActiveTab, { ar: string; en: string }> = {
  overview: { ar: 'لوحة التحكم', en: 'Dashboard' },
  boq: { ar: 'جدول الكميات', en: 'BOQ' },
  supply: { ar: 'المواد والمعدات', en: 'Materials & Equipment' },
  progress: { ar: 'الإنجاز', en: 'Progress' },
  pettyCash: { ar: 'العهد', en: 'Petty Cash' },
  accounts: { ar: 'الحسابات', en: 'Accounts' },
  reports: { ar: 'التقارير', en: 'Reports' },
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
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;

  const [viewMode, setViewMode] = useState<'archive' | 'builder'>('archive');

  // Archive filters
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveSource, setArchiveSource] = useState<ActiveTab | 'all'>('all');
  const [archiveDirection, setArchiveDirection] = useState<'all' | FinancialDirection>('all');
  const [archiveFrom, setArchiveFrom] = useState('');
  const [archiveTo, setArchiveTo] = useState('');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  // Builder filters
  const [filter, setFilter] = useState<ReportFilter>(EMPTY_FILTER);
  const [activeReport, setActiveReport] = useState<1 | 2 | 3 | 4>(1);

  const eligibility = useMemo(() => computeReportEligibility(state), [state]);
  const uniqueSuppliers = eligibility.activeSuppliersWithActivity;
  const uniqueSubcontractors = eligibility.activeContractorsWithActivity;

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

  const requestFinancialDoc = (
    kind:
      | 'client_claim'
      | 'contractor_recovery_claim'
      | 'supplier_recovery_claim'
      | 'contractor_statement'
      | 'supplier_statement'
  ) => {
    const isAvailable =
      kind === 'client_claim'
        ? eligibility.clientClaim.available
        : kind === 'contractor_recovery_claim'
        ? eligibility.contractorRecoveryClaim.available
        : kind === 'supplier_recovery_claim'
        ? eligibility.supplierRecoveryClaim.available
        : kind === 'contractor_statement'
        ? eligibility.contractorStatement.available
        : eligibility.supplierStatement.available;

    if (!isAvailable) {
      toast(L('لا توجد بيانات متاحة حالياً.', 'No data currently available.'), { type: 'info' });
      return;
    }
    onOpenStudio({ kind, sourceTab: 'reports' });
  };

  // Real-time live-synced reports (auto-updated immediately from project state)
  const liveSyncedReports = useMemo(
    () => buildLiveProjectReports(state, lang, generatedReports),
    [state, lang, generatedReports]
  );

  // Unified real-time feed: Archived snapshots + Live-synced section & clearance reports
  const allReportsFeed = useMemo(() => {
    const merged = [...generatedReports, ...liveSyncedReports];
    return merged.sort((a, b) => {
      const dateCmp = (b.issueDate || '').localeCompare(a.issueDate || '');
      if (dateCmp !== 0) return dateCmp;
      // Show explicit archived letters/clearances above generic live summaries on same date
      if (!a.isLiveSynced && b.isLiveSynced) return -1;
      if (a.isLiveSynced && !b.isLiveSynced) return 1;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [generatedReports, liveSyncedReports]);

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

  const filteredBoq = useMemo(() => {
    return computeAllBoqMetrics(state).filter((m) => {
      if (filter.boqItemId && m.boqItem.id !== filter.boqItemId) return false;
      if (filter.supplierName && m.boqItem.primarySupplierName !== filter.supplierName) return false;
      if (filter.subcontractorName) {
        const matchesMain = m.boqItem.laborSubcontractorName === filter.subcontractorName;
        const matchesSplit = m.boqItem.laborSplits?.some(
          (sp) => sp.subcontractorName === filter.subcontractorName
        );
        if (!matchesMain && !matchesSplit) return false;
      }
      return true;
    });
  }, [state, filter]);

  const filteredMeasurements = useMemo(() => {
    return state.progressMeasurements.filter((p) => {
      if (!matchesDateFilter(p.date, filter)) return false;
      if (filter.boqItemId && p.boqItemId !== filter.boqItemId) return false;
      if (filter.subcontractorName && p.subcontractorName !== filter.subcontractorName) return false;
      return true;
    });
  }, [state.progressMeasurements, filter]);

  const filteredSupplies = useMemo(() => {
    return computeSupplyMetrics(state).filter((s) => {
      if (!matchesDateFilter(s.delivery.date, filter)) return false;
      if (filter.boqItemId && s.delivery.boqItemId !== filter.boqItemId) return false;
      if (filter.supplierName && s.delivery.supplierName !== filter.supplierName) return false;
      return true;
    });
  }, [state, filter]);

  const filteredExpenses = useMemo(() => {
    return state.pettyCashExpenses.filter((e) => matchesDateFilter(e.date, filter));
  }, [state.pettyCashExpenses, filter]);

  const pettySummary = computePettyCashSummary(state);

  const buildReportDocFromNumber = (reportNum: 1 | 2 | 3 | 4): ReportDocumentData => {
    const kindMap = {
      1: 'boq_profitability',
      2: 'progress_report',
      3: 'supply_ledger',
      4: 'petty_cash_report',
    } as const;
    const prefixMap = { 1: 'RPT', 2: 'PRG', 3: 'SUP', 4: 'TXN' } as const;
    const doc = buildModuleReportDocument(
      state,
      lang,
      kindMap[reportNum],
      'reports',
      makeDocRef(
        prefixMap[reportNum],
        generatedReports.length,
        generatedReports.map((r) => r.refNumber)
      ),
      filter
    );
    doc.title = buildDynamicReportTitle(reportNum, state, filter, lang);
    return doc;
  };

  const builderAvailability = useMemo(() => {
    const boqVal = round2(filteredBoq.reduce((s, m) => s + m.totalSellInclVat, 0));
    const progVal = round2(
      filteredMeasurements.reduce((s, p) => s + getMeasurementPayable(state, p).incl, 0)
    );
    const supVal = round2(filteredSupplies.reduce((s, x) => s + x.totalInclVat, 0));
    const expVal = round2(filteredExpenses.reduce((s, e) => s + expenseInclVat(e, vatRate), 0));
    const hasDateFilter = Boolean(filter.dateFrom || filter.dateTo || filter.specificDate);
    return {
      1: boqVal > 0.01,
      2: progVal > 0.01,
      3: supVal > 0.01,
      4: expVal > 0.01 || (!hasDateFilter && pettySummary.totalIssuedInclVat > 0.01),
    } as Record<1 | 2 | 3 | 4, boolean>;
  }, [filteredBoq, filteredMeasurements, filteredSupplies, filteredExpenses, state, vatRate, filter, pettySummary.totalIssuedInclVat]);

  const handleBuilderExport = async (
    reportNum: 1 | 2 | 3 | 4,
    format: 'excel' | 'word' | 'pdf' | 'preview'
  ) => {
    if (!builderAvailability[reportNum]) {
      toast(L('لا توجد بيانات متاحة حالياً.', 'No data currently available.'), { type: 'info' });
      return;
    }
    const doc = buildReportDocFromNumber(reportNum);
    if (format === 'preview') {
      onSaveReport(doc);
      onOpenStudio({ kind: 'preview', document: doc });
      return;
    }
    setBusyDocId(`builder-${reportNum}-${format}`);
    try {
      onSaveReport(doc);
      if (format === 'excel') {
        await exportDocumentToLuxuryExcel(doc);
        onExportReportLogged(reportNum);
        toast(L('تم حفظ التقرير بالأرشيف وتصديره بصيغة Excel.', 'Report archived and exported to Excel.'));
      } else if (format === 'word') {
        await exportDocumentToLuxuryWord(doc);
        toast(L('تم حفظ التقرير بالأرشيف وتصديره بصيغة Word.', 'Report archived and exported to Word.'));
      } else {
        onPrintDocument(doc);
      }
    } catch {
      toast(L('تعذر تصدير التقرير.', 'Export failed.'), { type: 'error' });
    } finally {
      setBusyDocId(null);
    }
  };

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

  const reportCards: Array<{ num: 1 | 2 | 3 | 4; title: string; countLabel: string; available: boolean }> = [
    {
      num: 1,
      title: buildDynamicReportTitle(1, state, filter, lang),
      countLabel: builderAvailability[1]
        ? `${filteredBoq.length} ${L('بند', 'items')}`
        : L('لا توجد بيانات متاحة حالياً', 'No data currently available'),
      available: builderAvailability[1],
    },
    {
      num: 2,
      title: buildDynamicReportTitle(2, state, filter, lang),
      countLabel: builderAvailability[2]
        ? `${filteredMeasurements.length} ${L('قياس', 'entries')}`
        : L('لا توجد بيانات متاحة حالياً', 'No data currently available'),
      available: builderAvailability[2],
    },
    {
      num: 3,
      title: buildDynamicReportTitle(3, state, filter, lang),
      countLabel: builderAvailability[3]
        ? `${filteredSupplies.length} ${L('توريد', 'deliveries')}`
        : L('لا توجد بيانات متاحة حالياً', 'No data currently available'),
      available: builderAvailability[3],
    },
    {
      num: 4,
      title: buildDynamicReportTitle(4, state, filter, lang),
      countLabel: builderAvailability[4]
        ? `${filteredExpenses.length} ${L('مصروف', 'expenses')}`
        : L('لا توجد بيانات متاحة حالياً', 'No data currently available'),
      available: builderAvailability[4],
    },
  ];

  const anyReceivableAvailable =
    eligibility.clientClaim.available ||
    eligibility.contractorRecoveryClaim.available ||
    eligibility.supplierRecoveryClaim.available;
  const anyPayableAvailable =
    eligibility.contractorStatement.available || eligibility.supplierStatement.available;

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
              {allReportsFeed.length} {L('تقرير ومستند', 'reports & documents')}
            </span>
          </>
        }
      />

      {/* Two-Pillar Financial Documents Panel: Receivable (لنا) vs Payable (علينا) */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Pillar 1: Financial Claims (Receivable — لنا / تحصيل) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
              <ArrowDownLeft className="w-4 h-4 text-teal-700" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {L('مطالبات مالية (تحصيل لنا)', 'Financial Claims (Receivable)')}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => requestFinancialDoc('client_claim')}
              title={
                eligibility.clientClaim.available
                  ? undefined
                  : L('لا توجد بيانات متاحة حالياً', 'No data currently available')
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                eligibility.clientClaim.available
                  ? 'text-white bg-teal-700 hover:bg-teal-800'
                  : 'text-slate-400 bg-slate-50 border border-slate-200 cursor-not-allowed'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{L('مطالبة مستخلص للمالك', 'Client Progress Claim')}</span>
            </button>
            <button
              type="button"
              onClick={() => requestFinancialDoc('contractor_recovery_claim')}
              title={
                eligibility.contractorRecoveryClaim.available
                  ? undefined
                  : L('لا توجد بيانات متاحة حالياً', 'No data currently available')
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                eligibility.contractorRecoveryClaim.available
                  ? 'text-slate-800 bg-white border border-slate-300 hover:bg-slate-100'
                  : 'text-slate-400 bg-slate-50 border border-slate-200 cursor-not-allowed'
              }`}
            >
              <span>
                {L('مطالبة تعويض مقاول', 'Contractor Back-Charge')}
                {eligibility.contractorRecoveryClaim.eligibleParties.length > 0
                  ? ` (${eligibility.contractorRecoveryClaim.eligibleParties.length})`
                  : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => requestFinancialDoc('supplier_recovery_claim')}
              title={
                eligibility.supplierRecoveryClaim.available
                  ? undefined
                  : L('لا توجد بيانات متاحة حالياً', 'No data currently available')
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                eligibility.supplierRecoveryClaim.available
                  ? 'text-slate-800 bg-white border border-slate-300 hover:bg-slate-100'
                  : 'text-slate-400 bg-slate-50 border border-slate-200 cursor-not-allowed'
              }`}
            >
              <span>
                {L('مطالبة هالك لمورد', 'Supplier Waste Claim')}
                {eligibility.supplierRecoveryClaim.eligibleParties.length > 0
                  ? ` (${eligibility.supplierRecoveryClaim.eligibleParties.length})`
                  : ''}
              </span>
            </button>
          </div>
          {!anyReceivableAvailable && (
            <div className="text-[11px] text-slate-500">
              {L('لا توجد بيانات متاحة حالياً', 'No data currently available')}
            </div>
          )}
        </div>

        {/* Pillar 2: Payable Notices & Statements (Outgoing — علينا / صرف) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <ArrowUpRight className="w-4 h-4 text-slate-700" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {L('إشعارات استحقاق وسداد (صرف علينا)', 'Payable Notices & Statements (Outgoing)')}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => requestFinancialDoc('contractor_statement')}
              title={
                eligibility.contractorStatement.available
                  ? undefined
                  : L('لا توجد بيانات متاحة حالياً', 'No data currently available')
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                eligibility.contractorStatement.available
                  ? 'text-white bg-slate-900 hover:bg-slate-800'
                  : 'text-slate-400 bg-slate-50 border border-slate-200 cursor-not-allowed'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                {L('إشعار استحقاق وكشف حساب مقاول', 'Contractor Payable Notice')}
                {eligibility.contractorStatement.eligibleParties.length > 0
                  ? ` (${eligibility.contractorStatement.eligibleParties.length})`
                  : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => requestFinancialDoc('supplier_statement')}
              title={
                eligibility.supplierStatement.available
                  ? undefined
                  : L('لا توجد بيانات متاحة حالياً', 'No data currently available')
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                eligibility.supplierStatement.available
                  ? 'text-slate-900 bg-white border border-slate-300 hover:bg-slate-100'
                  : 'text-slate-400 bg-slate-50 border border-slate-200 cursor-not-allowed'
              }`}
            >
              <span>
                {L('إشعار استحقاق وكشف حساب مورد', 'Supplier Payable Notice')}
                {eligibility.supplierStatement.eligibleParties.length > 0
                  ? ` (${eligibility.supplierStatement.eligibleParties.length})`
                  : ''}
              </span>
            </button>
          </div>
          {!anyPayableAvailable && (
            <div className="text-[11px] text-slate-500">
              {L('لا توجد بيانات متاحة حالياً', 'No data currently available')}
            </div>
          )}
        </div>
      </div>

      {/* Mode Switcher: Archive vs Report Builder */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode('archive')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              viewMode === 'archive'
                ? 'bg-white text-slate-900 border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>
              {L('التقارير والأرشيف الفوري', 'Live Reports & Archive')} ({allReportsFeed.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('builder')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              viewMode === 'builder'
                ? 'bg-white text-slate-900 border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{L('إنشاء تقرير مخصص', 'Custom Report Builder')}</span>
          </button>
        </div>
      </div>

      {/* ==================== TAB 1: GENERATED REPORTS ARCHIVE ==================== */}
      {viewMode === 'archive' && (
        <div className="space-y-4">
          {/* Archive Filter Bar */}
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

          {/* Archive Ledger Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredArchive.length === 0 ? (
              <div className="p-10 text-center">
                <div className="text-sm font-semibold text-slate-600">
                  {allReportsFeed.length === 0
                    ? L('لا توجد بيانات متاحة حالياً', 'No data currently available')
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
                                    ? 'font-semibold text-teal-800'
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

      {/* ==================== TAB 2: CUSTOM REPORT BUILDER ==================== */}
      {viewMode === 'builder' && (
        <div className="space-y-5">
          <PrintHeader
            title={buildDynamicReportTitle(activeReport, state, filter, lang)}
            subtitle={state.projectInfo.quotationRef}
          />
          <div className="no-print bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DateRangeFilter
                lang={lang}
                from={filter.dateFrom}
                to={filter.dateTo}
                onChange={(f, tt) => setFilter({ ...filter, specificDate: '', dateFrom: f, dateTo: tt })}
              />
              <button
                type="button"
                onClick={() => setFilter(EMPTY_FILTER)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t(lang, 'clearFilters')}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t(lang, 'filterBoqItem')}
                </label>
                <select
                  value={filter.boqItemId}
                  onChange={(e) => setFilter({ ...filter, boqItemId: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">{t(lang, 'allItems')}</option>
                  {state.boqItems.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.itemCode} — {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t(lang, 'filterSupplier')}
                </label>
                <select
                  value={filter.supplierName}
                  onChange={(e) => setFilter({ ...filter, supplierName: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">{t(lang, 'allSuppliers')}</option>
                  {uniqueSuppliers.map((sup) => (
                    <option key={sup} value={sup}>
                      {sup}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t(lang, 'filterSubcontractor')}
                </label>
                <select
                  value={filter.subcontractorName}
                  onChange={(e) => setFilter({ ...filter, subcontractorName: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">{t(lang, 'allSubcontractors')}</option>
                  {uniqueSubcontractors.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 4 Dynamic Report Selector Cards */}
          <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4">
            {reportCards.map((rc) => {
              const isSelected = activeReport === rc.num;
              return (
                <div
                  key={rc.num}
                  className={`border rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors ${
                    !rc.available
                      ? 'bg-slate-50/70 border-slate-200 opacity-70'
                      : isSelected
                      ? 'bg-teal-50/40 border-teal-600'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveReport(rc.num)}
                    className="text-start w-full"
                  >
                    <div className="text-sm font-bold text-slate-900 leading-snug">{rc.title}</div>
                    <div className={`text-xs font-mono-num mt-1 ${rc.available ? 'text-slate-500' : 'text-slate-400'}`}>
                      {rc.countLabel}
                    </div>
                  </button>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={!rc.available}
                      onClick={() => handleBuilderExport(rc.num, 'preview')}
                      className="text-xs font-semibold text-teal-800 hover:underline disabled:text-slate-400 disabled:no-underline disabled:cursor-not-allowed"
                    >
                      {L('معاينة وحفظ', 'Preview & Save')}
                    </button>
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!rc.available || busyDocId !== null}
                        onClick={() => handleBuilderExport(rc.num, 'word')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <FileText className="w-3 h-3" />
                        <span>Word</span>
                      </button>
                      <button
                        type="button"
                        disabled={!rc.available || busyDocId !== null}
                        onClick={() => handleBuilderExport(rc.num, 'excel')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <FileSpreadsheet className="w-3 h-3" />
                        <span>Excel</span>
                      </button>
                      <button
                        type="button"
                        disabled={!rc.available}
                        onClick={() => handleBuilderExport(rc.num, 'pdf')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Printer className="w-3 h-3" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Preview Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900">
                {reportCards.find((r) => r.num === activeReport)?.title}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!builderAvailability[activeReport] || busyDocId !== null}
                  onClick={() => handleBuilderExport(activeReport, 'word')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-lg whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Word (.docx)</span>
                </button>
                <button
                  type="button"
                  disabled={!builderAvailability[activeReport] || busyDocId !== null}
                  onClick={() => handleBuilderExport(activeReport, 'excel')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  disabled={!builderAvailability[activeReport]}
                  onClick={() => handleBuilderExport(activeReport, 'pdf')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              {activeReport === 1 && (
                <table className="w-full text-sm text-start border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 text-start">{t(lang, 'itemCode')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'description')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'totalDirectUnitCost')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'riskRating')}</th>
                      <th className="py-3 px-4 text-end">
                        {t(lang, 'contractRevenue')} ({t(lang, 'inclVat')})
                      </th>
                      <th className="py-3 px-4 text-end">
                        {t(lang, 'expectedProfit')} ({t(lang, 'exclVat')})
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBoq.map((m) => (
                      <tr key={m.boqItem.id}>
                        <td className="py-3 px-4 font-mono-num font-semibold">{m.boqItem.itemCode}</td>
                        <td className="py-3 px-4">
                          {lang === 'ar' ? m.boqItem.descriptionAr : m.boqItem.descriptionEn}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num">
                          {formatCurrency(m.totalDirectUnitCost, currency)}
                        </td>
                        <td className="py-3 px-4">
                          <RiskBadge level={m.riskLevel} ratioPct={m.costRatioPct} lang={lang} />
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num">
                          {formatCurrency(m.totalSellInclVat, currency)}
                        </td>
                        <td
                          className={`py-3 px-4 text-end font-mono-num font-semibold ${
                            m.expectedProfitExclVat >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatCurrency(m.expectedProfitExclVat, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {filteredBoq.length > 0 && (
                    <tfoot>
                      <tr className="bg-slate-50 border-t border-slate-200 font-bold text-xs">
                        <td colSpan={4} className="py-3 px-4 text-start text-slate-700">
                          {t(lang, 'total')}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num text-slate-900">
                          {formatCurrency(
                            round2(filteredBoq.reduce((s, m) => s + m.totalSellInclVat, 0)),
                            currency
                          )}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num text-emerald-700">
                          {formatCurrency(
                            round2(filteredBoq.reduce((s, m) => s + m.expectedProfitExclVat, 0)),
                            currency
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              )}

              {activeReport === 2 && (
                <table className="w-full text-sm text-start border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'boqItem')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'subcontractor')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'newlyExecutedQty')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'exclVat')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'inclVat')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMeasurements.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                          {t(lang, 'noData')}
                        </td>
                      </tr>
                    ) : (
                      filteredMeasurements.map((p) => {
                        const boq = state.boqItems.find((b) => b.id === p.boqItemId);
                        const rate = boq ? getSubcontractorRateForItem(boq, p.subcontractorName) : 0;
                        const excl = round2(p.newlyExecutedQty * rate);
                        const boqTitle = boq
                          ? (lang === 'ar' ? boq.descriptionAr : boq.descriptionEn) || boq.itemCode
                          : '—';
                        return (
                          <tr key={p.id}>
                            <td className="py-3 px-4 font-mono-num text-xs">{p.date}</td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900 leading-snug">{boqTitle}</div>
                              {boq?.itemCode && (
                                <div className="text-[10px] font-mono-num text-slate-400">{boq.itemCode}</div>
                              )}
                            </td>
                            <td className="py-3 px-4">{p.subcontractorName}</td>
                            <td className="py-3 px-4 text-end font-mono-num">
                              {formatNumber(p.newlyExecutedQty)} {boq?.unit}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num">
                              {formatCurrency(excl, currency)}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num font-semibold">
                              {formatCurrency(getMeasurementPayable(state, p).incl, currency)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}

              {activeReport === 3 && (
                <table className="w-full text-sm text-start border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'material')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'supplier')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'inclVat')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'paidAmount')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'remainingBalance')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSupplies.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                          {t(lang, 'noData')}
                        </td>
                      </tr>
                    ) : (
                      filteredSupplies.map((s) => (
                        <tr key={s.delivery.id}>
                          <td className="py-3 px-4 font-mono-num text-xs">{s.delivery.date}</td>
                          <td className="py-3 px-4">{s.material?.materialName}</td>
                          <td className="py-3 px-4">{s.delivery.supplierName}</td>
                          <td className="py-3 px-4 text-end font-mono-num">
                            {formatCurrency(s.totalInclVat, currency)}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num text-emerald-700">
                            {formatCurrency(s.paidAmountInclVat, currency)}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num text-red-700 font-semibold">
                            {formatCurrency(s.remainingBalanceInclVat, currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {activeReport === 4 && (
                <div>
                  <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-6 text-xs">
                    <span>
                      {t(lang, 'phasePettyCashLimit')}:{' '}
                      <strong className="font-mono-num">
                        {formatCurrency(pettySummary.maxPhaseInclVat, currency)}
                      </strong>
                    </span>
                    <span>
                      {t(lang, 'issuedAmount')}:{' '}
                      <strong className="font-mono-num">
                        {formatCurrency(pettySummary.totalIssuedInclVat, currency)}
                      </strong>
                    </span>
                    <span>
                      {t(lang, 'statusCarriedForward')}:{' '}
                      <strong className="font-mono-num text-amber-700">
                        {formatCurrency(pettySummary.totalCarriedForwardInclVat, currency)}
                      </strong>
                    </span>
                  </div>
                  <table className="w-full text-sm text-start border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                        <th className="py-3 px-4 text-start">{t(lang, 'expenseDescription')}</th>
                        <th className="py-3 px-4 text-start">{t(lang, 'expenseCategory')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'amountExclVat')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'amountInclVat')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredExpenses.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                            {t(lang, 'noData')}
                          </td>
                        </tr>
                      ) : (
                        filteredExpenses.map((e) => (
                          <tr key={e.id}>
                            <td className="py-3 px-4 font-mono-num text-xs">{e.date}</td>
                            <td className="py-3 px-4">{e.description}</td>
                            <td className="py-3 px-4 text-xs text-slate-600">
                              {localizeCategory(e.category, lang)}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num">
                              {formatCurrency(e.amountExclVat, currency)}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num font-semibold">
                              {formatCurrency(expenseInclVat(e, vatRate), currency)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
