import {
  Archive,
  Check,
  FileSpreadsheet,
  FileText,
  Filter,
  Landmark,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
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
  ModuleReportKind,
  ProjectState,
  ReportDocumentData,
  ReportFilter,
} from '../types';
import { formatCurrency, round2 } from '../utils/calculations';
import { localizeCategory } from '../utils/categories';
import {
  buildClientClaimDocument,
  buildContractorStatementDocument,
  buildModuleReportDocument,
  buildRecoveryClaimDocument,
  buildSuggestedSupplierWasteItems,
  buildSupplierStatementDocument,
  extractBankDetails,
  extractCompanyDetails,
  makeDocRef,
  RecoveryClaimLineItem,
} from '../utils/documentBuilder';
import { getProjectPartnerNames } from '../utils/partners';
import { DEFAULT_COMPANY_PROFILE } from '../utils/storage';
import { todayLocal } from '../utils/date';
import {
  exportDocumentToLuxuryExcel,
  exportDocumentToLuxuryWord,
} from '../utils/luxuryExporters';
import { computeReportEligibility } from '../utils/reportEligibility';
import { formatInstallmentLabel } from '../utils/settlementLedger';
import { getAllProjectSupervisors } from './SupervisorsManagerDrawer';
import { INPUT_CLS, LABEL_CLS } from './ui/ArchitecturalKit';
import { useFeedback } from './ui/Feedback';
import { LuxuryDocumentSheet } from './ui/LuxuryDocumentSheet';
import { NumberInput } from './ui/NumberInput';
import { getLetterheadMode, setLetterheadMode as storeLetterheadMode } from '../utils/printLayout';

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

  // Module Report Pre-Generation Filters
  const [filterBoqItemId, setFilterBoqItemId] = useState('');
  const [filterMaterialId, setFilterMaterialId] = useState('');
  const [filterPhaseName, setFilterPhaseName] = useState('');
  const [filterSupplierName, setFilterSupplierName] = useState('');
  const [filterSubcontractorName, setFilterSubcontractorName] = useState('');
  const [filterSupervisorName, setFilterSupervisorName] = useState('');
  const [filterExpenseCategory, setFilterExpenseCategory] = useState('');
  const [filterExpenseScope, setFilterExpenseScope] = useState<'all' | 'custody' | 'direct'>('all');
  const [filterPaymentStatus, setFilterPaymentStatus] = useState<'all' | 'paid' | 'unpaid' | 'partial'>('all');
  const [filterScopeType, setFilterScopeType] = useState<'all' | 'Supply & Install' | 'Labor Only'>('all');
  const [filterOnlyAnomalies, setFilterOnlyAnomalies] = useState(false);
  const [filterDetailLevel, setFilterDetailLevel] = useState<'summary' | 'detailed'>('detailed');

  // Payment / Bank details (editable inline for claims, seeded from companyProfile)
  const [bankName, setBankName] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [iban, setIban] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [bankSavedFlash, setBankSavedFlash] = useState(false);

  // Pre-printed stationery / letterhead print mode (persisted in localStorage)
  const [letterheadMode, setLetterheadModeState] = useState<boolean>(() => getLetterheadMode());

  const toggleLetterheadMode = () => {
    setLetterheadModeState((prev) => {
      const next = !prev;
      storeLetterheadMode(next);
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
        return [
          {
            description: L(
              `تسوية فرق دفعات زائدة عن الإنجاز الفعلي — ${party}`,
              `Overpayment recovery exceeding executed progress — ${party}`
            ),
            unit: L('بند', 'LS'),
            qty: 1,
            unitPrice: round2(match.amount),
          },
        ];
      }
      return [{ ...EMPTY_LINE }];
    }
    const wasteLines = buildSuggestedSupplierWasteItems(state, party);
    const match = eligibleSupplierRecovery.find((p) => p.name === party);
    if (match && (match.overpaidAmount ?? 0) > 0.01) {
      wasteLines.push({
        description: L(
          `رد فرق دفعات زائدة عن قيمة التوريدات — ${party}`,
          `Overpayment refund exceeding billed supplies — ${party}`
        ),
        unit: L('بند', 'LS'),
        qty: 1,
        unitPrice: round2(match.overpaidAmount ?? 0),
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
    setFilterBoqItemId('');
    setFilterMaterialId('');
    setFilterPhaseName('');
    setFilterSupplierName('');
    setFilterSubcontractorName('');
    setFilterSupervisorName('');
    setFilterExpenseCategory('');
    setFilterExpenseScope('all');
    setFilterPaymentStatus('all');
    setFilterScopeType('all');
    setFilterOnlyAnomalies(false);
    setFilterDetailLevel('detailed');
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
    } else if (request.kind === 'module_report') {
      setRefNumber(makeDocRef('RPT', existingReports.length, existingRefs, today));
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
    if (request.kind === 'module_report') return !eligibility.moduleReports[request.reportKind]?.available;
    if (request.kind === 'client_claim') return !eligibility.clientClaim.available;
    if (request.kind === 'contractor_recovery_claim') return !eligibility.contractorRecoveryClaim.available;
    if (request.kind === 'supplier_recovery_claim') return !eligibility.supplierRecoveryClaim.available;
    if (request.kind === 'contractor_statement') return !eligibility.contractorStatement.available;
    if (request.kind === 'supplier_statement') return !eligibility.supplierStatement.available;
    return false;
  }, [request, eligibility]);

  // Options for Module Report pre-generation filters
  const reportFilterOptions = useMemo(() => {
    const suppliers = getProjectPartnerNames(state, 'supplier');
    const subcontractors = getProjectPartnerNames(state, 'subcontractor');
    const phases = Array.from(
      new Set(state.progressMeasurements.map((p) => p.phaseName.trim()).filter(Boolean))
    );
    const supervisors = getAllProjectSupervisors(state).map((s) => s.name);
    const categories = Array.from(
      new Set(
        [
          ...state.pettyCashExpenses.map((e) => localizeCategory(e.category, lang)),
          ...(state.directExpenses ?? []).map((e) => localizeCategory(e.category, lang)),
        ].filter(Boolean)
      )
    );
    const materials = filterBoqItemId
      ? state.materialRecipes.filter((m) => m.boqItemId === filterBoqItemId)
      : state.materialRecipes;
    return { suppliers, subcontractors, phases, supervisors, categories, materials };
  }, [state, lang, filterBoqItemId]);

  const activeModuleFilter: ReportFilter = useMemo(
    () => ({
      specificDate: '',
      dateFrom,
      dateTo,
      boqItemId: filterBoqItemId,
      materialId: filterMaterialId || undefined,
      phaseName: filterPhaseName || undefined,
      supplierName: filterSupplierName,
      subcontractorName: filterSubcontractorName,
      supervisorName: filterSupervisorName || undefined,
      expenseCategory: filterExpenseCategory || undefined,
      expenseScope: filterExpenseScope,
      paymentStatus: filterPaymentStatus,
      scopeType: filterScopeType,
      onlyAnomalies: filterOnlyAnomalies || undefined,
      detailLevel: filterDetailLevel,
    }),
    [
      dateFrom,
      dateTo,
      filterBoqItemId,
      filterMaterialId,
      filterPhaseName,
      filterSupplierName,
      filterSubcontractorName,
      filterSupervisorName,
      filterExpenseCategory,
      filterExpenseScope,
      filterPaymentStatus,
      filterScopeType,
      filterOnlyAnomalies,
      filterDetailLevel,
    ]
  );

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (dateFrom || dateTo) n++;
    if (filterBoqItemId) n++;
    if (filterMaterialId) n++;
    if (filterPhaseName) n++;
    if (filterSupplierName) n++;
    if (filterSubcontractorName) n++;
    if (filterSupervisorName) n++;
    if (filterExpenseCategory) n++;
    if (filterExpenseScope !== 'all') n++;
    if (filterPaymentStatus !== 'all') n++;
    if (filterScopeType !== 'all') n++;
    if (filterOnlyAnomalies) n++;
    if (filterDetailLevel === 'summary') n++;
    return n;
  }, [
    dateFrom,
    dateTo,
    filterBoqItemId,
    filterMaterialId,
    filterPhaseName,
    filterSupplierName,
    filterSubcontractorName,
    filterSupervisorName,
    filterExpenseCategory,
    filterExpenseScope,
    filterPaymentStatus,
    filterScopeType,
    filterOnlyAnomalies,
    filterDetailLevel,
  ]);

  const resetModuleFilters = () => {
    setDateFrom('');
    setDateTo('');
    setFilterBoqItemId('');
    setFilterMaterialId('');
    setFilterPhaseName('');
    setFilterSupplierName('');
    setFilterSubcontractorName('');
    setFilterSupervisorName('');
    setFilterExpenseCategory('');
    setFilterExpenseScope('all');
    setFilterPaymentStatus('all');
    setFilterScopeType('all');
    setFilterOnlyAnomalies(false);
    setFilterDetailLevel('detailed');
    setSavedId(null);
  };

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
    if (request.kind === 'module_report') {
      return withLetterhead(
        buildModuleReportDocument(
          state,
          lang,
          request.reportKind,
          request.sourceTab,
          refNumber.trim() || makeDocRef('RPT', existingReports.length, existingRefs, issueDate),
          activeModuleFilter,
          { issueDate, senderName, notes }
        )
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
    activeModuleFilter,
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
    request.kind !== 'module_report' &&
    liveDocument !== null &&
    liveDocument.grandTotalValue !== undefined &&
    liveDocument.grandTotalValue <= 0.005;

  const moduleReportTitle = (k: ModuleReportKind): string => {
    switch (k) {
      case 'executive_summary':
        return L('التقرير التنفيذي للمشروع', 'Executive Project Report');
      case 'boq_profitability':
        return L('تقرير جدول الكميات وتحليل الهوامش', 'BOQ & Margin Analysis Report');
      case 'materials_plan':
        return L('جدول احتياجات المواد المعتمدة', 'Approved Materials Plan');
      case 'supply_ledger':
        return L('تقرير المواد والمعدات والموردين', 'Materials, Equipment & Suppliers Report');
      case 'supply_variance':
        return L('تقرير فروقات الاستهلاك وهدر المواد', 'Consumption Variance Report');
      case 'progress_report':
        return L('تقرير الإنجاز ومستحقات المقاولين', 'Progress & Subcontractors Report');
      case 'petty_cash_report':
        return L('تقرير العهد والمصاريف المباشرة', 'Petty Cash & Direct Expenses Report');
      case 'accounts_summary':
        return L('ملخص الحسابات والأرصدة', 'Accounts & Balances Summary');
    }
  };

  const modalTitle =
    request.kind === 'module_report'
      ? moduleReportTitle(request.reportKind)
      : request.kind === 'client_claim'
      ? L('مستخلص المالك', 'Client Progress Certificate (IPC)')
      : request.kind === 'contractor_recovery_claim'
      ? L('مطالبة مالية لتعويض / خصم مقاول', 'Contractor Back-Charge Claim')
      : request.kind === 'supplier_recovery_claim'
      ? L('مطالبة مالية بقيمة هالك / مرتجع لمورد', 'Supplier Waste / Refund Claim')
      : request.kind === 'contractor_statement'
      ? L('إشعار استحقاق مقاول الباطن', 'Subcontractor Payable Notice & Statement')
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
            <h2 className="t-section truncate">{modalTitle}</h2>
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
              <span>{L('ورق المطبوعات', 'Letterhead paper')}</span>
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
                          {L('مستخلص واحد', 'One certificate')}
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
                        <label className={LABEL_CLS}>{L('المستخلص', 'Certificate')}</label>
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
                            <NumberInput
                              min="0"
                              step="any"
                              value={line.qty}
                              onChange={(e) => updateLine(idx, { qty: Number(e.target.value) || 0 })}
                              placeholder={L('الكمية', 'Qty')}
                              className={`${INPUT_CLS} text-xs font-mono-num bg-white`}
                            />
                            <NumberInput
                              min="0"
                              step="any"
                              value={line.unitPrice}
                              onChange={(e) =>
                                updateLine(idx, { unitPrice: Number(e.target.value) || 0 })
                              }
                              placeholder={L('السعر شامل الضريبة', 'Rate incl. VAT')}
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
                        <label className={LABEL_CLS}>{L('المستخلص', 'Certificate')}</label>
                        <select
                          value={selectedContractorPhase}
                          onChange={(e) => setSelectedContractorPhase(e.target.value)}
                          className={INPUT_CLS}
                        >
                          <option value="">
                            {L('كل المستخلصات (الرصيد الإجمالي)', 'All certificates (total due)')}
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

                {request.kind === 'module_report' && (() => {
                  const rk = request.reportKind;
                  const showDates =
                    rk === 'supply_ledger' ||
                    rk === 'supply_variance' ||
                    rk === 'progress_report' ||
                    rk === 'petty_cash_report' ||
                    rk === 'accounts_summary';
                  const showBoq =
                    rk === 'executive_summary' ||
                    rk === 'boq_profitability' ||
                    rk === 'materials_plan' ||
                    rk === 'supply_ledger' ||
                    rk === 'supply_variance' ||
                    rk === 'progress_report';
                  const showMaterial =
                    (rk === 'materials_plan' || rk === 'supply_ledger' || rk === 'supply_variance') &&
                    reportFilterOptions.materials.length > 0;
                  const showPhase =
                    (rk === 'progress_report' || rk === 'accounts_summary') &&
                    reportFilterOptions.phases.length > 0;
                  const showSupplier =
                    (rk === 'executive_summary' ||
                      rk === 'boq_profitability' ||
                      rk === 'materials_plan' ||
                      rk === 'supply_ledger' ||
                      rk === 'supply_variance' ||
                      rk === 'accounts_summary') &&
                    reportFilterOptions.suppliers.length > 0;
                  const showSubcontractor =
                    (rk === 'executive_summary' ||
                      rk === 'boq_profitability' ||
                      rk === 'progress_report' ||
                      rk === 'accounts_summary') &&
                    reportFilterOptions.subcontractors.length > 0;
                  const showSupervisor =
                    rk === 'petty_cash_report' && reportFilterOptions.supervisors.length > 0;
                  const showExpenseScope = rk === 'petty_cash_report';
                  const showExpenseCat =
                    rk === 'petty_cash_report' && reportFilterOptions.categories.length > 0;
                  const showPaymentStatus =
                    rk === 'supply_ledger' || rk === 'petty_cash_report' || rk === 'accounts_summary';
                  const showScopeType =
                    state.projectInfo.projectMode !== 'Labor Only' &&
                    (rk === 'executive_summary' || rk === 'boq_profitability' || rk === 'progress_report');
                  const showAnomalies =
                    rk === 'executive_summary' ||
                    rk === 'boq_profitability' ||
                    rk === 'materials_plan' ||
                    rk === 'supply_ledger' ||
                    rk === 'supply_variance' ||
                    rk === 'accounts_summary';
                  const anomalyLabel =
                    rk === 'supply_variance'
                      ? L('المواد المتجاوزة للاستهلاك فقط', 'Over-consumed materials only')
                      : rk === 'accounts_summary'
                      ? L('الأرصدة المفتوحة (غير الصفرية) فقط', 'Open non-zero balances only')
                      : rk === 'boq_profitability'
                      ? L('البنود عالية التكلفة / الخطورة فقط', 'High-cost / high-risk items only')
                      : rk === 'materials_plan'
                      ? L('المواد بدون مورد أو سعر معتمد فقط', 'Unassigned / unpriced materials only')
                      : rk === 'supply_ledger'
                      ? L('الفواتير غير المسددة أو المرفوضة أو الأغلى سعراً', 'Unpaid, rejected, or price-overrun entries only')
                      : L('التجاوزات والتنبيهات الحرجة فقط', 'Overruns & critical alerts only');

                  const applyDatePreset = (preset: 'all' | 'month' | 'quarter' | 'last90' | 'project') => {
                    const now = new Date();
                    const iso = (d: Date) =>
                      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                    const end = todayLocal();
                    if (preset === 'all') {
                      setDateFrom('');
                      setDateTo('');
                    } else if (preset === 'month') {
                      setDateFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
                      setDateTo(end);
                    } else if (preset === 'quarter') {
                      const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
                      setDateFrom(`${now.getFullYear()}-${String(qStartMonth + 1).padStart(2, '0')}-01`);
                      setDateTo(end);
                    } else if (preset === 'last90') {
                      const d = new Date(now);
                      d.setDate(d.getDate() - 90);
                      setDateFrom(iso(d));
                      setDateTo(end);
                    } else {
                      setDateFrom(state.projectInfo.startDate || '');
                      setDateTo(end);
                    }
                    setSavedId(null);
                  };

                  return (
                    <div className="p-3.5 rounded-xl border border-teal-200/80 bg-teal-50/35 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-900">
                          <Filter className="w-3.5 h-3.5 text-teal-700" />
                          <span>{L('فلترة التقرير قبل الإصدار', 'Filter Before Generating')}</span>
                          {activeFilterCount > 0 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono-num font-bold bg-teal-700 text-white rounded">
                              {activeFilterCount}
                            </span>
                          )}
                        </div>
                        {activeFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={resetModuleFilters}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 hover:text-teal-950"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{L('مسح', 'Reset')}</span>
                          </button>
                        )}
                      </div>

                      {/* Summary vs Detailed view toggle */}
                      <div>
                        <label className={LABEL_CLS}>{L('مستوى التفاصيل', 'Detail Level')}</label>
                        <div className="grid grid-cols-2 gap-1 p-1 bg-white rounded-lg border border-slate-200">
                          <button
                            type="button"
                            onClick={() => { setFilterDetailLevel('detailed'); setSavedId(null); }}
                            className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                              filterDetailLevel === 'detailed'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {L('تفصيلي', 'Detailed')}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setFilterDetailLevel('summary'); setSavedId(null); }}
                            className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                              filterDetailLevel === 'summary'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {L('ملخص تنفيذي', 'Summary')}
                          </button>
                        </div>
                      </div>

                      {/* Date range + presets */}
                      {showDates && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1">
                            {(
                              [
                                ['all', L('الكل', 'All')],
                                ['month', L('هذا الشهر', 'This month')],
                                ['quarter', L('الربع الحالي', 'Quarter')],
                                ['last90', L('90 يوم', '90d')],
                                ['project', L('منذ البداية', 'Since start')],
                              ] as const
                            ).map(([id, label]) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => applyDatePreset(id)}
                                className="px-2 py-0.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:border-teal-500 hover:text-teal-800 rounded"
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                {L('من تاريخ', 'From')}
                              </label>
                              <input
                                type="date"
                                value={dateFrom}
                                onChange={(e) => { setDateFrom(e.target.value); setSavedId(null); }}
                                className={`${INPUT_CLS} font-mono-num text-xs bg-white py-1.5`}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                {L('إلى تاريخ', 'To')}
                              </label>
                              <input
                                type="date"
                                value={dateTo}
                                onChange={(e) => { setDateTo(e.target.value); setSavedId(null); }}
                                className={`${INPUT_CLS} font-mono-num text-xs bg-white py-1.5`}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {showBoq && state.boqItems.length > 0 && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('بند جدول الكميات', 'BOQ Item')}
                          </label>
                          <select
                            value={filterBoqItemId}
                            onChange={(e) => {
                              setFilterBoqItemId(e.target.value);
                              setFilterMaterialId('');
                              setSavedId(null);
                            }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="">{L('كل البنود', 'All BOQ items')}</option>
                            {state.boqItems.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.itemCode} — {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {showMaterial && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('المادة', 'Material')}
                          </label>
                          <select
                            value={filterMaterialId}
                            onChange={(e) => { setFilterMaterialId(e.target.value); setSavedId(null); }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="">{L('كل المواد', 'All materials')}</option>
                            {reportFilterOptions.materials.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.materialName} ({m.unit})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {showPhase && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('المستخلص', 'Certificate')}
                          </label>
                          <select
                            value={filterPhaseName}
                            onChange={(e) => { setFilterPhaseName(e.target.value); setSavedId(null); }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="">{L('كل المستخلصات', 'All certificates')}</option>
                            {reportFilterOptions.phases.map((ph) => (
                              <option key={ph} value={ph}>
                                {ph}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {showSupplier && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('المورد / المؤجّر', 'Supplier / Lessor')}
                          </label>
                          <select
                            value={filterSupplierName}
                            onChange={(e) => { setFilterSupplierName(e.target.value); setSavedId(null); }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="">{L('كل الموردين والمؤجّرين', 'All suppliers & lessors')}</option>
                            {reportFilterOptions.suppliers.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {showSubcontractor && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('مقاول الباطن', 'Subcontractor')}
                          </label>
                          <select
                            value={filterSubcontractorName}
                            onChange={(e) => { setFilterSubcontractorName(e.target.value); setSavedId(null); }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="">{L('كل المقاولين', 'All subcontractors')}</option>
                            {reportFilterOptions.subcontractors.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {showExpenseScope && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('نطاق المصروفات', 'Expense Scope')}
                          </label>
                          <select
                            value={filterExpenseScope}
                            onChange={(e) => {
                              setFilterExpenseScope(e.target.value as 'all' | 'custody' | 'direct');
                              setSavedId(null);
                            }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="all">{L('الكل (العهد + المباشرة)', 'All (Custodies + Direct)')}</option>
                            <option value="custody">{L('عهد المشرفين فقط', 'Site custodies only')}</option>
                            <option value="direct">{L('المصاريف المباشرة والإدارية فقط', 'Direct & admin overhead only')}</option>
                          </select>
                        </div>
                      )}

                      {showSupervisor && filterExpenseScope !== 'direct' && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('مشرف الموقع', 'Site Supervisor')}
                          </label>
                          <select
                            value={filterSupervisorName}
                            onChange={(e) => { setFilterSupervisorName(e.target.value); setSavedId(null); }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="">{L('كل المشرفين', 'All supervisors')}</option>
                            {reportFilterOptions.supervisors.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {showExpenseCat && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('تصنيف المصروف', 'Expense Category')}
                          </label>
                          <select
                            value={filterExpenseCategory}
                            onChange={(e) => { setFilterExpenseCategory(e.target.value); setSavedId(null); }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="">{L('كل التصنيفات', 'All categories')}</option>
                            {reportFilterOptions.categories.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {showScopeType && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {L('طبيعة البند', 'Item Scope')}
                          </label>
                          <select
                            value={filterScopeType}
                            onChange={(e) => {
                              setFilterScopeType(e.target.value as 'all' | 'Supply & Install' | 'Labor Only');
                              setSavedId(null);
                            }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="all">{L('الكل', 'All')}</option>
                            <option value="Supply & Install">{L('توريد وتركيب', 'Supply & Install')}</option>
                            <option value="Labor Only">{L('مصنعية فقط', 'Labor Only')}</option>
                          </select>
                        </div>
                      )}

                      {showPaymentStatus && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {rk === 'petty_cash_report'
                              ? L('حالة العهدة', 'Custody Status')
                              : L('حالة السداد', 'Payment Status')}
                          </label>
                          <select
                            value={filterPaymentStatus}
                            onChange={(e) => {
                              setFilterPaymentStatus(e.target.value as 'all' | 'paid' | 'unpaid' | 'partial');
                              setSavedId(null);
                            }}
                            className={`${INPUT_CLS} text-xs bg-white py-1.5`}
                          >
                            <option value="all">{L('الكل', 'All')}</option>
                            <option value="unpaid">
                              {rk === 'petty_cash_report' ? L('نشطة', 'Active') : L('غير مسدّد', 'Unpaid')}
                            </option>
                            <option value="partial">
                              {rk === 'petty_cash_report' ? L('مرحّلة', 'Carried Forward') : L('سداد جزئي', 'Partial')}
                            </option>
                            <option value="paid">
                              {rk === 'petty_cash_report' ? L('مصفّاة', 'Settled') : L('مسدّد بالكامل', 'Fully paid')}
                            </option>
                          </select>
                        </div>
                      )}

                      {showAnomalies && (
                        <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer pt-1">
                          <input
                            type="checkbox"
                            checked={filterOnlyAnomalies}
                            onChange={(e) => { setFilterOnlyAnomalies(e.target.checked); setSavedId(null); }}
                            className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                          />
                          <span>{anomalyLabel}</span>
                        </label>
                      )}
                    </div>
                  );
                })()}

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
                      placeholder={L('اتركه فارغاً لاستخدام الصيغة الرسمية', 'Leave blank for the standard wording')}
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
