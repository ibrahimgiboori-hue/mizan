import {
  Archive,
  Check,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActiveTab,
  CompanyProfile,
  DocumentStudioRequest,
  Language,
  ProjectState,
  ReportDocumentData,
} from '../types';
import { formatCurrency, round2 } from '../utils/calculations';
import {
  buildClientClaimDocument,
  buildContractorStatementDocument,
  buildRecoveryClaimDocument,
  buildSuggestedSupplierWasteItems,
  buildSupplierStatementDocument,
  extractBankDetails,
  extractCompanyDetails,
  makeDocRef,
  RecoveryClaimLineItem,
} from '../utils/documentBuilder';
import { DEFAULT_COMPANY_PROFILE } from '../utils/storage';
import { todayLocal } from '../utils/date';
import {
  exportDocumentToLuxuryExcel,
  exportDocumentToLuxuryWord,
} from '../utils/luxuryExporters';
import { computeReportEligibility } from '../utils/reportEligibility';
import { formatInstallmentLabel } from '../utils/settlementLedger';
import { INPUT_CLS, LABEL_CLS } from './ui/ArchitecturalKit';
import { useFeedback } from './ui/Feedback';
import { LuxuryDocumentSheet } from './ui/LuxuryDocumentSheet';

interface DocumentStudioModalProps {
  request: DocumentStudioRequest | null;
  state: ProjectState;
  lang: Language;
  existingReports: ReportDocumentData[];
  onClose: () => void;
  onSaveToArchive: (doc: ReportDocumentData) => void;
  onPrintDocument: (doc: ReportDocumentData) => void;
  onUpdateCompanyName?: (nameAr: string, nameEn: string) => void;
  onSaveCompanyProfile?: (profile: CompanyProfile) => void;
  onNavigate?: (tab: ActiveTab) => void;
}

const EMPTY_LINE: RecoveryClaimLineItem = {
  description: '',
  unit: '',
  qty: 1,
  unitPrice: 0,
};

export function DocumentStudioModal({
  request,
  state,
  lang,
  existingReports,
  onClose,
  onSaveToArchive,
  onPrintDocument,
  onUpdateCompanyName,
  onSaveCompanyProfile,
}: DocumentStudioModalProps) {
  const { toast } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);

  const existingRefs = useMemo(
    () => existingReports.map((r) => r.refNumber),
    [existingReports]
  );

  // Shared composer fields
  const [senderName, setSenderName] = useState('');
  const [issueDate, setIssueDate] = useState(todayLocal());
  const [refNumber, setRefNumber] = useState('');
  const [notes, setNotes] = useState('');

  // Client Claim specific
  const [claimMode, setClaimMode] = useState<'phase' | 'cumulative'>('phase');
  const [selectedPhase, setSelectedPhase] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [includeVat, setIncludeVat] = useState(true);
  const [customIntro, setCustomIntro] = useState('');

  // Party Statement & Recovery Claim specific
  const [selectedParty, setSelectedParty] = useState('');
  const [selectedContractorPhase, setSelectedContractorPhase] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [reasonTitle, setReasonTitle] = useState('');
  const [claimLines, setClaimLines] = useState<RecoveryClaimLineItem[]>([{ ...EMPTY_LINE }]);

  // Payment / Bank details (editable inline for claims, seeded from companyProfile)
  const [bankName, setBankName] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [iban, setIban] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [bankSavedFlash, setBankSavedFlash] = useState(false);

  // Pre-printed stationery / letterhead print mode (persisted in localStorage)
  const [letterheadMode, setLetterheadMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('mizan_letterhead_mode') === '1';
    } catch {
      return false;
    }
  });

  const toggleLetterheadMode = () => {
    setLetterheadMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('mizan_letterhead_mode', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const [busyFormat, setBusyFormat] = useState<'excel' | 'word' | 'pdf' | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const currency = state.projectInfo.currency || 'SAR';
  const eligibility = useMemo(() => computeReportEligibility(state), [state]);

  const eligiblePhases = eligibility.clientClaim.eligiblePhases;
  const eligibleContractorRecovery = eligibility.contractorRecoveryClaim.eligibleParties;
  const eligibleSupplierRecovery = eligibility.supplierRecoveryClaim.eligibleParties;
  const eligibleContractorStatements = eligibility.contractorStatement.eligibleParties;
  const eligibleSupplierStatements = eligibility.supplierStatement.eligibleParties;

  const selectedContractorEligiblePhases = useMemo(() => {
    const match = eligibleContractorStatements.find((p) => p.name === selectedParty);
    return match?.eligiblePhases ?? [];
  }, [eligibleContractorStatements, selectedParty]);

  const suggestedWasteItems = useMemo(
    () =>
      request?.kind === 'supplier_recovery_claim' && selectedParty
        ? buildSuggestedSupplierWasteItems(state, selectedParty)
        : [],
    [request?.kind, state, selectedParty]
  );

  const buildAutoRecoveryLines = (
    kind: 'contractor_recovery_claim' | 'supplier_recovery_claim',
    party: string
  ): RecoveryClaimLineItem[] => {
    if (!party) return [{ ...EMPTY_LINE }];
    if (kind === 'contractor_recovery_claim') {
      const match = eligibleContractorRecovery.find((p) => p.name === party);
      if (match && match.amount > 0.01) {
        const vatRate = state.projectInfo.vatRate ?? 0.15;
        const exclRate = round2(match.amount / (1 + vatRate));
        return [
          {
            description: L(
              `تسوية فرق دفعات زائدة عن الإنجاز الفعلي — ${party}`,
              `Overpayment recovery exceeding executed progress — ${party}`
            ),
            unit: L('بند', 'LS'),
            qty: 1,
            unitPrice: exclRate,
          },
        ];
      }
      return [{ ...EMPTY_LINE }];
    }
    const wasteLines = buildSuggestedSupplierWasteItems(state, party);
    const match = eligibleSupplierRecovery.find((p) => p.name === party);
    if (match && (match.overpaidAmount ?? 0) > 0.01) {
      const vatRate = state.projectInfo.vatRate ?? 0.15;
      wasteLines.push({
        description: L(
          `رد فرق دفعات زائدة عن قيمة التوريدات — ${party}`,
          `Overpayment refund exceeding billed supplies — ${party}`
        ),
        unit: L('بند', 'LS'),
        qty: 1,
        unitPrice: round2((match.overpaidAmount ?? 0) / (1 + vatRate)),
      });
    }
    return wasteLines.length > 0 ? wasteLines : [{ ...EMPTY_LINE }];
  };

  const hasCompanyBankDetails = Boolean(iban.trim() || bankName.trim() || accountNumber.trim());

  useEffect(() => {
    if (!request) return;
    const today = todayLocal();
    setSavedId(request.kind === 'preview' ? request.document.id : null);
    setIssueDate(today);
    setNotes('');
    setCustomIntro('');
    setDateFrom('');
    setDateTo('');
    setReasonTitle('');
    setBankName(state.companyProfile?.bankName || DEFAULT_COMPANY_PROFILE.bankName);
    setBeneficiaryName(
      state.companyProfile?.beneficiaryName ||
        state.companyProfile?.tradeNameAr ||
        state.projectInfo.companyNameAr ||
        DEFAULT_COMPANY_PROFILE.beneficiaryName
    );
    setAccountNumber(
      state.companyProfile?.accountNumber || DEFAULT_COMPANY_PROFILE.accountNumber || ''
    );
    setIban(state.companyProfile?.iban || DEFAULT_COMPANY_PROFILE.iban);
    setVatNumber(state.companyProfile?.vatNumber ?? '');
    setPaymentTerms('');
    setBankSavedFlash(false);
    setSenderName(
      lang === 'ar'
        ? state.companyProfile?.tradeNameAr?.trim() ||
            state.projectInfo.companyNameAr ||
            DEFAULT_COMPANY_PROFILE.tradeNameAr
        : state.companyProfile?.tradeNameEn?.trim() ||
            state.companyProfile?.tradeNameAr?.trim() ||
            state.projectInfo.companyNameEn ||
            DEFAULT_COMPANY_PROFILE.tradeNameEn
    );

    if (request.kind === 'client_claim') {
      setClaimMode(eligiblePhases.length > 0 ? 'phase' : 'cumulative');
      const presetValid =
        request.presetPhase && eligiblePhases.some((p) => p.phaseName === request.presetPhase)
          ? request.presetPhase
          : eligiblePhases[0]?.phaseName || '';
      setSelectedPhase(presetValid);
      setRecipientName(state.projectInfo.clientName || '');
      setIncludeVat(true);
      setRefNumber(makeDocRef('CLM', existingReports.length, existingRefs, today));
    } else if (request.kind === 'contractor_recovery_claim') {
      const party =
        request.presetParty && eligibleContractorRecovery.some((p) => p.name === request.presetParty)
          ? request.presetParty
          : eligibleContractorRecovery[0]?.name || '';
      setSelectedParty(party);
      setIncludeVat(true);
      setReasonTitle(L('تعويض خسائر / تسوية دفعات زائدة', 'Back-Charge / Overpayment Recovery'));
      setClaimLines(buildAutoRecoveryLines('contractor_recovery_claim', party));
      setRefNumber(makeDocRef('REC', existingReports.length, existingRefs, today));
    } else if (request.kind === 'supplier_recovery_claim') {
      const party =
        request.presetParty && eligibleSupplierRecovery.some((p) => p.name === request.presetParty)
          ? request.presetParty
          : eligibleSupplierRecovery[0]?.name || '';
      setSelectedParty(party);
      setIncludeVat(true);
      setReasonTitle(L('مطالبة بقيمة هالك / فروقات مواد', 'Excess / Waste Material Refund'));
      setClaimLines(buildAutoRecoveryLines('supplier_recovery_claim', party));
      setRefNumber(makeDocRef('REC', existingReports.length, existingRefs, today));
    } else if (request.kind === 'contractor_statement') {
      const party =
        request.presetParty && eligibleContractorStatements.some((p) => p.name === request.presetParty)
          ? request.presetParty
          : eligibleContractorStatements[0]?.name || '';
      setSelectedParty(party);
      const partyPhases =
        eligibleContractorStatements.find((p) => p.name === party)?.eligiblePhases ?? [];
      const presetPhaseValid =
        request.presetPhase && partyPhases.some((ph) => ph.phaseName === request.presetPhase)
          ? request.presetPhase
          : '';
      setSelectedContractorPhase(presetPhaseValid);
      setRefNumber(makeDocRef('STL', existingReports.length, existingRefs, today));
    } else if (request.kind === 'supplier_statement') {
      const party =
        request.presetParty && eligibleSupplierStatements.some((p) => p.name === request.presetParty)
          ? request.presetParty
          : eligibleSupplierStatements[0]?.name || '';
      setSelectedParty(party);
      setSelectedContractorPhase('');
      setRefNumber(makeDocRef('STL', existingReports.length, existingRefs, today));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, onClose]);

  // Strict non-zero availability guard per document type
  const isUnavailable = useMemo(() => {
    if (!request || request.kind === 'preview') return false;
    if (request.kind === 'client_claim') return !eligibility.clientClaim.available;
    if (request.kind === 'contractor_recovery_claim') return !eligibility.contractorRecoveryClaim.available;
    if (request.kind === 'supplier_recovery_claim') return !eligibility.supplierRecoveryClaim.available;
    if (request.kind === 'contractor_statement') return !eligibility.contractorStatement.available;
    if (request.kind === 'supplier_statement') return !eligibility.supplierStatement.available;
    return false;
  }, [request, eligibility]);

  const liveDocument: ReportDocumentData | null = useMemo(() => {
    if (!request || isUnavailable) return null;
    const withLetterhead = (doc: ReportDocumentData): ReportDocumentData => {
      const needsBank =
        doc.financialDirection === 'receivable' ||
        doc.kind === 'client_claim' ||
        doc.kind === 'contractor_recovery_claim' ||
        doc.kind === 'supplier_recovery_claim' ||
        (doc.kind === 'supervisor_clearance' && (doc.grandTotalValue ?? 0) > 0.01);
      const hydratedBank =
        needsBank && !doc.paymentBankDetails?.iban
          ? extractBankDetails(state, {
              ...doc.paymentBankDetails,
              transferRef: doc.paymentBankDetails?.transferRef || doc.refNumber,
            })
          : doc.paymentBankDetails;
      const hydratedCompany =
        needsBank && !doc.companyDetails?.crNumber
          ? extractCompanyDetails(state, doc.lang)
          : doc.companyDetails;
      return {
        ...doc,
        letterheadMode,
        companyDetails: hydratedCompany,
        paymentBankDetails: hydratedBank,
      };
    };
    if (request.kind === 'preview') return withLetterhead(request.document);
    const bankOverride = {
      bankName,
      beneficiaryName,
      accountNumber,
      iban,
      paymentTerms,
    };
    if (request.kind === 'client_claim') {
      return withLetterhead(
        buildClientClaimDocument(state, lang, {
          mode: claimMode,
          phaseName: claimMode === 'phase' ? selectedPhase : undefined,
          claimNumber:
            refNumber.trim() || makeDocRef('CLM', existingReports.length, existingRefs, issueDate),
          issueDate,
          recipientName,
          senderName,
          includeVat,
          introText: customIntro,
          notes,
          sourceTab: request.sourceTab,
          bankOverride,
          vatNumberOverride: vatNumber,
        })
      );
    }
    if (
      request.kind === 'contractor_recovery_claim' ||
      request.kind === 'supplier_recovery_claim'
    ) {
      if (!selectedParty) return null;
      return withLetterhead(
        buildRecoveryClaimDocument(state, lang, {
          kind: request.kind,
          partyName: selectedParty,
          refNumber:
            refNumber.trim() || makeDocRef('REC', existingReports.length, existingRefs, issueDate),
          issueDate,
          senderName,
          reasonTitle,
          items: claimLines,
          includeVat,
          introText: customIntro,
          notes,
          sourceTab: request.sourceTab,
          bankOverride,
          vatNumberOverride: vatNumber,
        })
      );
    }
    if (request.kind === 'contractor_statement') {
      if (!selectedParty) return null;
      return withLetterhead(
        buildContractorStatementDocument(state, lang, {
          partyName: selectedParty,
          phaseName: selectedContractorPhase || undefined,
          refNumber:
            refNumber.trim() || makeDocRef('STL', existingReports.length, existingRefs, issueDate),
          issueDate,
          senderName,
          dateFrom,
          dateTo,
          notes,
          sourceTab: request.sourceTab,
        })
      );
    }
    if (!selectedParty) return null;
    return withLetterhead(
      buildSupplierStatementDocument(state, lang, {
        partyName: selectedParty,
        refNumber:
          refNumber.trim() || makeDocRef('STL', existingReports.length, existingRefs, issueDate),
        issueDate,
        senderName,
        dateFrom,
        dateTo,
        notes,
        sourceTab: request.sourceTab,
      })
    );
  }, [
    request,
    isUnavailable,
    letterheadMode,
    state,
    lang,
    claimMode,
    selectedPhase,
    refNumber,
    existingReports.length,
    existingRefs,
    issueDate,
    recipientName,
    senderName,
    includeVat,
    customIntro,
    notes,
    selectedParty,
    selectedContractorPhase,
    dateFrom,
    dateTo,
    reasonTitle,
    claimLines,
    bankName,
    beneficiaryName,
    accountNumber,
    iban,
    vatNumber,
    paymentTerms,
  ]);

  if (!request) return null;

  const isReceivableRequest =
    request.kind === 'client_claim' ||
    request.kind === 'contractor_recovery_claim' ||
    request.kind === 'supplier_recovery_claim';

  const persistCompanyIfChanged = () => {
    const trimmed = senderName.trim();
    if (!trimmed || !onUpdateCompanyName) return;
    const current = lang === 'ar' ? state.projectInfo.companyNameAr : state.projectInfo.companyNameEn;
    if (trimmed !== current && !trimmed.includes('ميزان') && !trimmed.includes('Mizan')) {
      onUpdateCompanyName(
        lang === 'ar' ? trimmed : state.projectInfo.companyNameAr || trimmed,
        lang === 'en' ? trimmed : state.projectInfo.companyNameEn || trimmed
      );
    }
  };

  const ensureArchived = (doc: ReportDocumentData) => {
    if (request.kind !== 'preview' && !savedId) {
      onSaveToArchive(doc);
      setSavedId(doc.id);
      persistCompanyIfChanged();
    }
  };

  const handleSaveArchiveOnly = () => {
    if (!liveDocument) return;
    onSaveToArchive(liveDocument);
    setSavedId(liveDocument.id);
    persistCompanyIfChanged();
    toast(L('تم حفظ المستند في أرشيف التقارير.', 'Saved to Reports Archive.'));
  };

  const handleExportExcel = async () => {
    if (!liveDocument) return;
    setBusyFormat('excel');
    try {
      ensureArchived(liveDocument);
      await exportDocumentToLuxuryExcel(liveDocument);
      toast(L('تم تصدير ملف Excel الفاخر بنجاح.', 'Luxury Excel exported.'));
    } catch {
      toast(L('تعذر تصدير ملف Excel.', 'Excel export failed.'), { type: 'error' });
    } finally {
      setBusyFormat(null);
    }
  };

  const handleExportWord = async () => {
    if (!liveDocument) return;
    setBusyFormat('word');
    try {
      ensureArchived(liveDocument);
      await exportDocumentToLuxuryWord(liveDocument);
      toast(L('تم تصدير ملف Word (.docx) بنجاح.', 'Word (.docx) exported.'));
    } catch {
      toast(L('تعذر تصدير ملف Word.', 'Word export failed.'), { type: 'error' });
    } finally {
      setBusyFormat(null);
    }
  };

  const handleExportPdf = () => {
    if (!liveDocument) return;
    ensureArchived(liveDocument);
    onPrintDocument(liveDocument);
  };

  const updateLine = (idx: number, patch: Partial<RecoveryClaimLineItem>) => {
    setClaimLines((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const isComposer = request.kind !== 'preview' && !isUnavailable;
  const isZeroFinancialDoc =
    request.kind !== 'preview' &&
    liveDocument !== null &&
    liveDocument.grandTotalValue !== undefined &&
    liveDocument.grandTotalValue <= 0.005;

  const modalTitle =
    request.kind === 'client_claim'
      ? L('مطالبة مالية للمالك (مستخلص)', 'Client Financial Claim (IPC)')
      : request.kind === 'contractor_recovery_claim'
      ? L('مطالبة مالية لتعويض / خصم مقاول', 'Contractor Back-Charge Claim')
      : request.kind === 'supplier_recovery_claim'
      ? L('مطالبة مالية بقيمة هالك / مرتجع لمورد', 'Supplier Waste / Refund Claim')
      : request.kind === 'contractor_statement'
      ? L('إشعار استحقاق وكشف حساب مقاول', 'Contractor Payable Notice & Statement')
      : request.kind === 'supplier_statement'
      ? L('إشعار استحقاق وكشف حساب مورد / مؤجّر', 'Supplier Payable Notice & Statement')
      : request.document.title;

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={modalTitle}
        className="w-full max-w-6xl h-[92vh] bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden flex flex-col shadow-2xl"
      >
        {/* Top Action Bar */}
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">{modalTitle}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLetterheadMode}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-lg transition-colors whitespace-nowrap ${
                letterheadMode
                  ? 'text-slate-900 bg-slate-200 border-slate-400'
                  : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-100'
              }`}
            >
              {letterheadMode && <Check className="w-3.5 h-3.5" />}
              <span>{L('ورق رسمي (بدون ترويسة)', 'Letterhead Mode')}</span>
            </button>
            {isComposer && liveDocument && !isZeroFinancialDoc && (
              <button
                type="button"
                onClick={handleSaveArchiveOnly}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap"
              >
                {savedId ? <Check className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                <span>{savedId ? L('محفوظ بالأرشيف', 'Archived') : L('حفظ بالأرشيف', 'Save to Archive')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={!liveDocument || isZeroFinancialDoc || busyFormat !== null}
              onClick={handleExportWord}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {busyFormat === 'word' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>Word (.docx)</span>
            </button>
            <button
              type="button"
              disabled={!liveDocument || isZeroFinancialDoc || busyFormat !== null}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {busyFormat === 'excel' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={!liveDocument || isZeroFinancialDoc}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{L('طباعة / PDF', 'Print / PDF')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={L('إغلاق', 'Close')}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {isUnavailable ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-sm w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
              <div className="text-sm font-bold text-slate-900">
                {L('لا توجد بيانات متاحة حالياً', 'No data currently available')}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {L('إغلاق', 'Close')}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {isComposer && (
              <div className="w-full lg:w-[360px] bg-white border-b lg:border-b-0 lg:border-e border-slate-200 p-5 overflow-y-auto space-y-4 shrink-0">
                {/* Inline Payment & Bank Transfer Details Editor for Receivable Claims */}
                {isReceivableRequest && (
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <Landmark className="w-3.5 h-3.5 text-slate-700" />
                        <span>{L('بيانات الدفع والتحويل البنكي', 'Bank Transfer Details')}</span>
                      </div>
                      {onSaveCompanyProfile && hasCompanyBankDetails && (
                        <button
                          type="button"
                          onClick={() => {
                            const cleanedIban = iban.toUpperCase().replace(/\s+/g, '');
                            onSaveCompanyProfile({
                              tradeNameAr:
                                state.companyProfile?.tradeNameAr ||
                                state.projectInfo.companyNameAr ||
                                (lang === 'ar' ? senderName.trim() : ''),
                              tradeNameEn:
                                state.companyProfile?.tradeNameEn ||
                                state.projectInfo.companyNameEn ||
                                (lang === 'en' ? senderName.trim() : ''),
                              companyCode: state.companyProfile?.companyCode || 'ARK',
                              crNumber: state.companyProfile?.crNumber || '',
                              vatNumber: vatNumber.trim(),
                              nationalAddress: state.companyProfile?.nationalAddress || '',
                              generalManager: state.companyProfile?.generalManager || '',
                              bankName: bankName.trim(),
                              beneficiaryName: beneficiaryName.trim() || senderName.trim(),
                              accountNumber: accountNumber.trim(),
                              iban: cleanedIban,
                            });
                            setIban(cleanedIban);
                            setBankSavedFlash(true);
                            window.setTimeout(() => setBankSavedFlash(false), 2000);
                            toast(L('تم حفظ بيانات التحويل كافتراضي للشركة.', 'Saved as company default.'));
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md whitespace-nowrap"
                        >
                          {bankSavedFlash && <Check className="w-3 h-3" />}
                          <span>{bankSavedFlash ? L('تم الحفظ', 'Saved') : L('حفظ كافتراضي', 'Save Default')}</span>
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {L('اسم البنك', 'Bank Name')}
                        </label>
                        <input
                          type="text"
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder={L('الراجحي / الأهلي', 'Al Rajhi / SNB')}
                          className={`${INPUT_CLS} text-xs py-1.5 bg-white`}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {L('اسم المستفيد', 'Beneficiary')}
                        </label>
                        <input
                          type="text"
                          value={beneficiaryName}
                          onChange={(e) => setBeneficiaryName(e.target.value)}
                          placeholder={L('اسم الحساب', 'Account Holder')}
                          className={`${INPUT_CLS} text-xs py-1.5 bg-white`}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {L('رقم الآيبان (IBAN)', 'IBAN')}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={iban}
                        onChange={(e) => setIban(e.target.value.toUpperCase())}
                        placeholder="SA00 0000 0000 0000 0000 0000"
                        className={`${INPUT_CLS} text-xs py-1.5 font-mono-num uppercase bg-white`}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {L('رقم الحساب', 'Account No.')}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          placeholder="000000000000"
                          className={`${INPUT_CLS} text-xs py-1.5 font-mono-num bg-white`}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {L('الرقم الضريبي', 'VAT No.')}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={vatNumber}
                          onChange={(e) => setVatNumber(e.target.value)}
                          placeholder="300XXXXXXXXX003"
                          className={`${INPUT_CLS} text-xs py-1.5 font-mono-num bg-white`}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {L('شروط / مهلة السداد (اختياري)', 'Payment Terms (Optional)')}
                      </label>
                      <input
                        type="text"
                        value={paymentTerms}
                        onChange={(e) => setPaymentTerms(e.target.value)}
                        placeholder={L('مثال: خلال 7 أيام عمل من تاريخ المطالبة', 'e.g. Within 7 business days')}
                        className={`${INPUT_CLS} text-xs py-1.5 bg-white`}
                      />
                    </div>
                  </div>
                )}

                {request.kind === 'client_claim' && (
                  <>
                    <div>
                      <label className={LABEL_CLS}>{L('نوع المستخلص', 'Claim Basis')}</label>
                      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setClaimMode('phase')}
                          className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                            claimMode === 'phase'
                              ? 'bg-white text-slate-900 border border-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {L('مرحلي (برقم المرحلة)', 'Phase / Interim')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setClaimMode('cumulative')}
                          className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                            claimMode === 'cumulative'
                              ? 'bg-white text-slate-900 border border-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {L('تراكمي حتى تاريخه', 'Cumulative')}
                        </button>
                      </div>
                    </div>

                    {claimMode === 'phase' && (
                      <div>
                        <label className={LABEL_CLS}>{L('المرحلة المراد المطالبة بها', 'Phase to Bill')}</label>
                        {eligiblePhases.length > 0 ? (
                          <select
                            value={selectedPhase}
                            onChange={(e) => setSelectedPhase(e.target.value)}
                            className={INPUT_CLS}
                          >
                            {eligiblePhases.map((p) => {
                              const remainingAmt = includeVat ? p.remainingInclVat : p.remainingExclVat;
                              const instSuffix = p.isPartialFollowUp
                                ? ` · ${formatInstallmentLabel(p.nextInstallmentNumber, lang)}`
                                : '';
                              return (
                                <option key={p.phaseName} value={p.phaseName}>
                                  {p.phaseName}
                                  {instSuffix} ({formatCurrency(remainingAmt, currency)})
                                </option>
                              );
                            })}
                          </select>
                        ) : (
                          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                            {L('لا توجد بيانات متاحة حالياً', 'No data currently available')}
                          </p>
                        )}
                      </div>
                    )}

                    <div>
                      <label className={LABEL_CLS}>{L('موجّه إلى (المالك)', 'Addressed To (Owner)')}</label>
                      <input
                        type="text"
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        placeholder={L('اسم المالك / الجهة المالكة', 'Client / Owner name')}
                        className={INPUT_CLS}
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={includeVat}
                        onChange={(e) => setIncludeVat(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      <span>{L('تضمين ضريبة القيمة المضافة 15%', 'Include 15% VAT')}</span>
                    </label>
                  </>
                )}

                {(request.kind === 'contractor_recovery_claim' ||
                  request.kind === 'supplier_recovery_claim') && (
                  <>
                    <div>
                      <label className={LABEL_CLS}>
                        {request.kind === 'contractor_recovery_claim'
                          ? L('المقاول المستحق عليه المطالبة', 'Eligible Contractor')
                          : L('المورد المستحق عليه المطالبة', 'Eligible Supplier')}
                      </label>
                      <select
                        value={selectedParty}
                        onChange={(e) => {
                          const next = e.target.value;
                          setSelectedParty(next);
                          if (
                            request.kind === 'contractor_recovery_claim' ||
                            request.kind === 'supplier_recovery_claim'
                          ) {
                            setClaimLines(buildAutoRecoveryLines(request.kind, next));
                          }
                        }}
                        className={INPUT_CLS}
                      >
                        {(request.kind === 'contractor_recovery_claim'
                          ? eligibleContractorRecovery
                          : eligibleSupplierRecovery
                        ).map((opt) => (
                          <option key={opt.name} value={opt.name}>
                            {opt.name} — {formatCurrency(opt.amount, currency)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className={LABEL_CLS}>{L('عنوان / سبب المطالبة', 'Claim Subject / Reason')}</label>
                      <input
                        type="text"
                        value={reasonTitle}
                        onChange={(e) => setReasonTitle(e.target.value)}
                        className={INPUT_CLS}
                      />
                    </div>

                    {request.kind === 'supplier_recovery_claim' && suggestedWasteItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setClaimLines(suggestedWasteItems)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {L(
                            `جلب بنود الهالك (${suggestedWasteItems.length})`,
                            `Fill Waste Items (${suggestedWasteItems.length})`
                          )}
                        </span>
                      </button>
                    )}

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label className={`${LABEL_CLS} mb-0`}>{L('بنود المطالبة المالية', 'Claim Line Items')}</label>
                        <button
                          type="button"
                          onClick={() =>
                            setClaimLines((prev) => [
                              ...prev,
                              { description: '', unit: L('بند', 'LS'), qty: 1, unitPrice: 0 },
                            ])
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 hover:underline"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{L('إضافة بند', 'Add Line')}</span>
                        </button>
                      </div>

                      {claimLines.map((line, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2"
                        >
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={line.description}
                              onChange={(e) => updateLine(idx, { description: e.target.value })}
                              placeholder={
                                request.kind === 'contractor_recovery_claim'
                                  ? L('وصف التلف أو التعويض...', 'Damage / deduction description...')
                                  : L('اسم المادة الهالكة أو التالفة...', 'Waste / defective material...')
                              }
                              className={`${INPUT_CLS} text-xs bg-white`}
                            />
                            {claimLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setClaimLines((prev) => prev.filter((_, i) => i !== idx))
                                }
                                aria-label={L('حذف البند', 'Remove line')}
                                className="p-1.5 text-slate-400 hover:text-red-700"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              value={line.unit}
                              onChange={(e) => updateLine(idx, { unit: e.target.value })}
                              placeholder={L('الوحدة', 'Unit')}
                              className={`${INPUT_CLS} text-xs bg-white`}
                            />
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={line.qty}
                              onChange={(e) => updateLine(idx, { qty: Number(e.target.value) || 0 })}
                              placeholder={L('الكمية', 'Qty')}
                              className={`${INPUT_CLS} text-xs font-mono-num bg-white`}
                            />
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={line.unitPrice}
                              onChange={(e) =>
                                updateLine(idx, { unitPrice: Number(e.target.value) || 0 })
                              }
                              placeholder={L('السعر', 'Rate')}
                              className={`${INPUT_CLS} text-xs font-mono-num bg-white`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={includeVat}
                        onChange={(e) => setIncludeVat(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      <span>{L('تضمين ضريبة القيمة المضافة 15%', 'Include 15% VAT')}</span>
                    </label>
                  </>
                )}

                {(request.kind === 'contractor_statement' || request.kind === 'supplier_statement') && (
                  <>
                    <div>
                      <label className={LABEL_CLS}>
                        {request.kind === 'contractor_statement'
                          ? L('المقاول المستحق للصرف', 'Payable Contractor')
                          : L('المورد / المؤجّر المستحق للصرف', 'Payable Supplier / Lessor')}
                      </label>
                      <select
                        value={selectedParty}
                        onChange={(e) => {
                          setSelectedParty(e.target.value);
                          setSelectedContractorPhase('');
                        }}
                        className={INPUT_CLS}
                      >
                        {(request.kind === 'contractor_statement'
                          ? eligibleContractorStatements
                          : eligibleSupplierStatements
                        ).map((opt) => {
                          const instTag =
                            (opt.paymentsCount ?? 0) > 0
                              ? ` · ${formatInstallmentLabel(opt.nextInstallmentNumber ?? 2, lang)}`
                              : '';
                          return (
                            <option key={opt.name} value={opt.name}>
                              {opt.name}
                              {instTag} — {formatCurrency(opt.amount, currency)}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {request.kind === 'contractor_statement' && selectedContractorEligiblePhases.length > 0 && (
                      <div>
                        <label className={LABEL_CLS}>{L('المرحلة المستحقة', 'Pending Phase')}</label>
                        <select
                          value={selectedContractorPhase}
                          onChange={(e) => setSelectedContractorPhase(e.target.value)}
                          className={INPUT_CLS}
                        >
                          <option value="">
                            {L('كل المراحل المستحقة (الرصيد الإجمالي)', 'All Pending Phases (Total Due)')}
                          </option>
                          {selectedContractorEligiblePhases.map((ph) => {
                            const instTag = ph.isPartialFollowUp
                              ? ` · ${formatInstallmentLabel(ph.nextInstallmentNumber, lang)}`
                              : '';
                            return (
                              <option key={ph.phaseName} value={ph.phaseName}>
                                {ph.phaseName}
                                {instTag} — {formatCurrency(ph.remainingInclVat, currency)}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className={LABEL_CLS}>{L('من تاريخ', 'From')}</label>
                        <input
                          type="date"
                          value={dateFrom}
                          onChange={(e) => setDateFrom(e.target.value)}
                          className={`${INPUT_CLS} font-mono-num text-xs`}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>{L('إلى تاريخ', 'To')}</label>
                        <input
                          type="date"
                          value={dateTo}
                          onChange={(e) => setDateTo(e.target.value)}
                          className={`${INPUT_CLS} font-mono-num text-xs`}
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>{L('الرقم المرجعي', 'Document Ref #')}</label>
                    <input
                      type="text"
                      value={refNumber}
                      onChange={(e) => setRefNumber(e.target.value)}
                      className={`${INPUT_CLS} font-mono-num text-xs`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>{L('تاريخ الإصدار', 'Issue Date')}</label>
                    <input
                      type="date"
                      value={issueDate}
                      onChange={(e) => {
                        const d = e.target.value;
                        setIssueDate(d);
                        // An auto-generated reference carries the date; keep it in step with the issue date
                        const m = /^([A-Z]{3})-\d{4}-\d{4}-(\d{4})$/.exec(refNumber.trim());
                        const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
                        if (m && dm) setRefNumber(`${m[1]}-${dm[1]}-${dm[2]}${dm[3]}-${m[2]}`);
                      }}
                      className={`${INPUT_CLS} font-mono-num text-xs`}
                    />
                  </div>
                </div>

                <div>
                  <label className={LABEL_CLS}>{L('اسم الجهة المرسلة (الترويسة)', 'Sender / Company Name')}</label>
                  <input
                    type="text"
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>

                {isReceivableRequest && (
                  <div>
                    <label className={LABEL_CLS}>{L('نص مقدمة الخطاب (اختياري)', 'Custom Intro (Optional)')}</label>
                    <textarea
                      rows={3}
                      value={customIntro}
                      onChange={(e) => setCustomIntro(e.target.value)}
                      placeholder={L('يُترك فارغاً لاستخدام الصيغة الرسمية التلقائية...', 'Leave blank for formal default text...')}
                      className={`${INPUT_CLS} text-xs`}
                    />
                  </div>
                )}

                <div>
                  <label className={LABEL_CLS}>{L('ملاحظات إضافية (اختياري)', 'Notes (Optional)')}</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={L('شروط سداد أو ملاحظات ختامية...', 'Payment terms or final notes...')}
                    className={`${INPUT_CLS} text-xs`}
                  />
                </div>
              </div>
            )}

            {/* Live A4 Sheet Preview Area */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/80">
              <div className="max-w-4xl mx-auto">
                {liveDocument ? (
                  <LuxuryDocumentSheet doc={liveDocument} />
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                    {L('اختر الطرف من القائمة الجانبية لمعاينة الخطاب الرسمي.', 'Select a party to preview the official letter.')}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
