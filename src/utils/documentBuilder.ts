import {
  ActiveTab,
  GeneratedReportKind,
  Language,
  ProjectState,
  ReportDocumentBankDetails,
  ReportDocumentCompanyDetails,
  ReportDocumentData,
  ReportDocumentTable,
  ReportFilter,
  SiteSupervisor,
} from '../types';
import {
  computeAllBoqMetrics,
  computeBudgetControlSummary,
  computeEquipmentRentalMetrics,
  computeMaterialVariances,
  computePettyCashSummary,
  computeProjectAlerts,
  computeSupplyMetrics,
  expenseInclVat,
  formatCurrency,
  formatNumber,
  getBillableQtyMap,
  getContractTerms,
  getEffectiveLaborUnitRate,
  getExpenseAmounts,
  getMeasurementPayable,
  getPartnerVatRate,
  getSubcontractorRateForItem,
  inclUnitPrice,
  lineAmounts,
  round2,
} from './calculations';
import { localizeCategory } from './categories';
import { todayLocal } from './date';
import { amountToWords } from './numberToWords';
import { findPartnerProfile, formatPartnerSummary, getProjectPartnerNames } from './partners';
import { matchesDateFilter } from './reportUtils';
import { formatSerialDateStamp } from './serials';
import {
  computeClientCollectionsSummary,
  computeContractorSettlementSummary,
  countSupplierPayments,
  formatInstallmentLabel,
} from './settlementLedger';
import { DEFAULT_COMPANY_PROFILE } from './storage';

export function defaultSenderName(state: ProjectState, lang: Language): string {
  if (lang === 'ar') {
    return (
      state.companyProfile?.tradeNameAr?.trim() ||
      state.projectInfo.companyNameAr?.trim() ||
      DEFAULT_COMPANY_PROFILE.tradeNameAr
    );
  }
  return (
    state.companyProfile?.tradeNameEn?.trim() ||
    state.companyProfile?.tradeNameAr?.trim() ||
    state.projectInfo.companyNameEn?.trim() ||
    DEFAULT_COMPANY_PROFILE.tradeNameEn
  );
}

export function formatIbanDisplay(raw?: string): string | undefined {
  const clean = raw?.toUpperCase().replace(/\s+/g, '').trim();
  if (!clean) return undefined;
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
}

export function extractCompanyDetails(
  state: ProjectState,
  lang: Language,
  overrides?: { vatNumber?: string }
): ReportDocumentCompanyDetails | undefined {
  const cp = state.companyProfile;
  const tradeName =
    lang === 'ar'
      ? cp?.tradeNameAr?.trim() || cp?.tradeNameEn?.trim() || DEFAULT_COMPANY_PROFILE.tradeNameAr
      : cp?.tradeNameEn?.trim() || cp?.tradeNameAr?.trim() || DEFAULT_COMPANY_PROFILE.tradeNameEn;
  const crNumber = cp?.crNumber?.trim() || DEFAULT_COMPANY_PROFILE.crNumber || undefined;
  const vatNumber = overrides?.vatNumber?.trim() || cp?.vatNumber?.trim() || undefined;
  const nationalAddress = cp?.nationalAddress?.trim() || undefined;
  const generalManager = cp?.generalManager?.trim() || undefined;
  if (!tradeName && !crNumber && !vatNumber && !nationalAddress && !generalManager) return undefined;
  return { tradeName, crNumber, vatNumber, nationalAddress, generalManager };
}

export function extractBankDetails(
  state: ProjectState,
  overrides?: ReportDocumentBankDetails
): ReportDocumentBankDetails | undefined {
  const cp = state.companyProfile;
  const bankName =
    overrides?.bankName?.trim() || cp?.bankName?.trim() || DEFAULT_COMPANY_PROFILE.bankName || undefined;
  const beneficiaryName =
    overrides?.beneficiaryName?.trim() ||
    cp?.beneficiaryName?.trim() ||
    DEFAULT_COMPANY_PROFILE.beneficiaryName ||
    undefined;
  const accountNumber =
    overrides?.accountNumber?.trim() ||
    cp?.accountNumber?.trim() ||
    DEFAULT_COMPANY_PROFILE.accountNumber ||
    undefined;
  const rawIban =
    overrides?.iban?.trim() || cp?.iban?.trim() || DEFAULT_COMPANY_PROFILE.iban || undefined;
  const iban = formatIbanDisplay(rawIban);
  const paymentTerms = overrides?.paymentTerms?.trim() || undefined;
  const transferRef = overrides?.transferRef?.trim() || undefined;
  if (!bankName && !beneficiaryName && !accountNumber && !iban) return undefined;
  return { bankName, beneficiaryName, accountNumber, iban, paymentTerms, transferRef };
}

export function projectNameOf(state: ProjectState, lang: Language): string {
  return lang === 'ar'
    ? state.projectInfo.projectNameAr || state.projectInfo.projectNameEn
    : state.projectInfo.projectNameEn || state.projectInfo.projectNameAr;
}

export function makeDocRef(
  prefix: string,
  existingCount: number,
  existingRefs?: Array<string | undefined | null>,
  dateInput?: string | Date
): string {
  const cleanPrefix = prefix.trim().toUpperCase() || 'RPT';
  const stamp = formatSerialDateStamp(dateInput);
  const head = `${cleanPrefix}-${stamp}-`;

  if (existingRefs && existingRefs.length > 0) {
    let maxSeq = 0;
    for (const ref of existingRefs) {
      if (!ref) continue;
      const up = ref.trim().toUpperCase();
      if (up.startsWith(head)) {
        const n = parseInt(up.slice(head.length), 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    if (maxSeq > 0) return `${head}${String(maxSeq + 1).padStart(4, '0')}`;
  }

  return `${head}${String(existingCount + 1).padStart(4, '0')}`;
}

export function defaultSignatures(
  lang: Language,
  state?: ProjectState
): Array<{ role: string; name?: string }> {
  const gm = state?.companyProfile?.generalManager?.trim() || undefined;
  if (lang === 'ar') {
    return [
      { role: 'إعداد المهندس / حصر الكميات' },
      { role: 'مراجعة الإدارة المالية' },
      { role: gm ? 'المدير العام — الاعتماد والختم الرسمي' : 'الاعتماد والختم الرسمي', name: gm },
    ];
  }
  return [
    { role: 'Prepared By (QS / Engineer)' },
    { role: 'Reviewed By (Finance)' },
    { role: gm ? 'General Manager — Approval & Stamp' : 'Approved By (Management)', name: gm },
  ];
}

// =============================================================================
// 1. CLIENT PROGRESS CLAIM LETTER (مستخلص المالك — مرحلي / تراكمي)
// =============================================================================

export interface ClientClaimOptions {
  mode: 'phase' | 'cumulative';
  phaseName?: string;
  claimNumber: string;
  issueDate: string;
  recipientName: string;
  senderName?: string;
  includeVat: boolean;
  introText?: string;
  closingText?: string;
  notes?: string;
  sourceTab?: ActiveTab;
  bankOverride?: ReportDocumentBankDetails;
  vatNumberOverride?: string;
}

export function buildClientClaimDocument(
  state: ProjectState,
  lang: Language,
  opts: ClientClaimOptions
): ReportDocumentData {
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = opts.includeVat ? state.projectInfo.vatRate ?? 0.15 : 0;
  const isAr = lang === 'ar';
  const senderName = opts.senderName?.trim() || defaultSenderName(state, lang);
  const recipientName =
    opts.recipientName.trim() || state.projectInfo.clientName || (isAr ? 'مالك المشروع' : 'Project Owner');
  const projectName = projectNameOf(state, lang);
  const targetPhase = opts.phaseName?.trim() || '';

  // Determine chronological order of measurements so "previous" vs "current phase" is exact
  const billable = getBillableQtyMap(state);
  const allMeasurements = [...state.progressMeasurements]
    .map((p) => ({ ...p, newlyExecutedQty: billable.get(p.id) ?? 0 }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  // Find earliest date of targetPhase (if phase mode) to split prior vs current
  const targetPhaseEntries = targetPhase
    ? allMeasurements.filter((p) => p.phaseName.trim() === targetPhase)
    : [];
  const targetFirstDate = targetPhaseEntries[0]?.date ?? '9999-99-99';

  let totalContractExcl = 0;
  let totalPrevExcl = 0;
  let totalCurrentExcl = 0;
  let totalCurrentIncl = 0;
  let totalCumulativeExcl = 0;
  let totalContractIncl = 0;
  let totalCumulativeIncl = 0;

  const rows: Array<Record<string, string | number>> = [];

  for (const boq of state.boqItems) {
    const itemAll = allMeasurements.filter((p) => p.boqItemId === boq.id);
    const totalExec = round2(itemAll.reduce((s, p) => s + p.newlyExecutedQty, 0));

    let prevQty = 0;
    let currentQty = totalExec;

    if (opts.mode === 'phase' && targetPhase) {
      currentQty = round2(
        itemAll
          .filter((p) => p.phaseName.trim() === targetPhase)
          .reduce((s, p) => s + p.newlyExecutedQty, 0)
      );
      prevQty = round2(
        itemAll
          .filter(
            (p) =>
              p.phaseName.trim() !== targetPhase &&
              p.date <= targetFirstDate
          )
          .reduce((s, p) => s + p.newlyExecutedQty, 0)
      );
    }

    const cumQty = opts.mode === 'phase' && targetPhase ? round2(prevQty + currentQty) : totalExec;
    const billedQty = opts.mode === 'phase' ? currentQty : cumQty;

    // Contract rates are VAT-inclusive; each line's inclusive value is exact and its net is taken out of it
    const rate = boq.sellRateExclVat;
    const contractAmt = lineAmounts(boq.contractQty, rate, vatRate);
    const contractVal = contractAmt.excl;
    const prevVal = lineAmounts(prevQty, rate, vatRate).excl;
    const current = lineAmounts(billedQty, rate, vatRate);
    const currentVal = current.excl;
    const cumAmt = lineAmounts(cumQty, rate, vatRate);
    const cumVal = cumAmt.excl;
    const pct = boq.contractQty > 0 ? round2((cumQty / boq.contractQty) * 100) : 0;

    totalContractExcl = round2(totalContractExcl + contractVal);
    totalPrevExcl = round2(totalPrevExcl + prevVal);
    totalCurrentExcl = round2(totalCurrentExcl + currentVal);
    totalCurrentIncl = round2(totalCurrentIncl + current.incl);
    totalCumulativeExcl = round2(totalCumulativeExcl + cumVal);
    totalContractIncl = round2(totalContractIncl + contractAmt.incl);
    totalCumulativeIncl = round2(totalCumulativeIncl + cumAmt.incl);

    if (billedQty > 0 || cumQty > 0) {
      rows.push({
        code: boq.itemCode,
        desc: isAr ? boq.descriptionAr : boq.descriptionEn,
        unit: boq.unit,
        contractQty: boq.contractQty,
        prevQty,
        currentQty: billedQty,
        cumQty,
        pct,
        rate: opts.includeVat ? inclUnitPrice(rate, vatRate) : rate,
        claimExcl: opts.includeVat ? current.incl : currentVal,
      });
    }
  }

  const grossClaimExcl = totalCurrentExcl;
  const grossClaimIncl = totalCurrentIncl;
  const grossClaimVat = round2(grossClaimIncl - grossClaimExcl);
  const overallPct =
    totalContractExcl > 0 ? round2((totalCumulativeExcl / totalContractExcl) * 100) : 0;

  // Automatic deduction of prior client collections + automatic installment numbering
  const clientCollections = computeClientCollectionsSummary(state);
  const matchedPhaseStatus =
    opts.mode === 'phase' && targetPhase
      ? clientCollections.phases.find((p) => p.phaseName === targetPhase)
      : undefined;

  const priorCollectedIncl =
    opts.mode === 'phase' && matchedPhaseStatus
      ? matchedPhaseStatus.collectedInclVat
      : opts.mode === 'cumulative'
      ? clientCollections.totalCollectedInclVat
      : 0;
  const priorPaymentsCount =
    opts.mode === 'phase' && matchedPhaseStatus
      ? matchedPhaseStatus.paymentsCount
      : opts.mode === 'cumulative'
      ? clientCollections.totalReceiptsCount
      : 0;
  const effectivePriorCollected = opts.includeVat
    ? priorCollectedIncl
    : round2(priorCollectedIncl / (1 + (state.projectInfo.vatRate ?? 0.15)));
  // Contract deductions: retention and advance-payment recovery
  const terms = getContractTerms(state);
  const toDocBasis = (incl: number) =>
    opts.includeVat ? incl : round2(incl / (1 + (state.projectInfo.vatRate ?? 0.15)));
  const retentionDeduction =
    opts.mode === 'phase'
      ? matchedPhaseStatus
        ? toDocBasis(matchedPhaseStatus.retentionInclVat)
        : round2((grossClaimIncl * terms.clientRetentionPct) / 100)
      : terms.retentionReleased
      ? 0
      : toDocBasis(clientCollections.totalRetentionInclVat);
  const advanceDeduction =
    opts.mode === 'phase'
      ? matchedPhaseStatus
        ? toDocBasis(matchedPhaseStatus.advanceRecoveryInclVat)
        : 0
      : toDocBasis(clientCollections.totalAdvanceRecoveredInclVat);
  const hasDeductions =
    retentionDeduction > 0.01 || advanceDeduction > 0.01 || effectivePriorCollected > 0.01;
  const netClaimDue = round2(
    Math.max(0, grossClaimIncl - retentionDeduction - advanceDeduction - effectivePriorCollected)
  );
  const installmentNumber = priorPaymentsCount + 1;
  const installmentLabel = formatInstallmentLabel(installmentNumber, lang);
  const isFollowUpInstallment = priorPaymentsCount > 0;

  const title = isAr
    ? opts.mode === 'phase'
      ? isFollowUpInstallment
        ? `خطاب مطالبة مالية — مستخلص مرحلي (${installmentLabel} — ${targetPhase || opts.claimNumber})`
        : `خطاب مطالبة مالية — مستخلص مرحلي (${opts.claimNumber})`
      : isFollowUpInstallment
      ? `خطاب مطالبة مالية — مستخلص تراكمي (${installmentLabel})`
      : `خطاب مطالبة مالية — مستخلص تراكمي (${opts.claimNumber})`
    : opts.mode === 'phase'
    ? isFollowUpInstallment
      ? `Interim Payment Certificate — ${installmentLabel} (${targetPhase || opts.claimNumber})`
      : `Interim Payment Certificate (${opts.claimNumber})`
    : isFollowUpInstallment
    ? `Cumulative Payment Certificate — ${installmentLabel}`
    : `Cumulative Payment Certificate (${opts.claimNumber})`;

  const subtitle = isAr
    ? `${projectName} · العقد ${state.projectInfo.quotationRef}${
        opts.mode === 'phase' && targetPhase ? ` · ${targetPhase}` : ' · حتى تاريخه'
      }${isFollowUpInstallment ? ` · ${installmentLabel}` : ''}`
    : `${projectName} · Contract ${state.projectInfo.quotationRef}${
        opts.mode === 'phase' && targetPhase ? ` · Phase: ${targetPhase}` : ' · Cumulative to Date'
      }${isFollowUpInstallment ? ` · ${installmentLabel}` : ''}`;

  const defaultIntro = isAr
    ? opts.mode === 'phase'
      ? isFollowUpInstallment
        ? `تحية طيبة وبعد،،، نرفع لسعادتكم مطالبة «${installmentLabel}» من مستخلص الأعمال المنفذة (${targetPhase || opts.claimNumber}) بمشروع «${projectName}» وفق العقد رقم (${state.projectInfo.quotationRef})، حيث بلغت قيمة المستخلص شامل الضريبة ${formatCurrency(grossClaimIncl, currency)} وتم تحصيل ${formatCurrency(effectivePriorCollected, currency)} سابقاً (${priorPaymentsCount} دفعة)، ونأمل اعتماد صرف الرصيد المتبقي وقدره ${formatCurrency(netClaimDue, currency)}.`
        : `تحية طيبة وبعد،،، نرفع لسعادتكم مستخلص الأعمال المنفذة (${targetPhase || opts.claimNumber}) بمشروع «${projectName}» وفق بنود وأسعار العقد المعتمد رقم (${state.projectInfo.quotationRef})، ونأمل التكرم بالمراجعة واعتماد صرف القيمة المستحقة أدناه.`
      : isFollowUpInstallment
      ? `تحية طيبة وبعد،،، نرفع لسعادتكم مطالبة «${installmentLabel}» من المستخلص التراكمي للأعمال المنفذة حتى تاريخ ${opts.issueDate} بمشروع «${projectName}» وفق العقد رقم (${state.projectInfo.quotationRef}) بعد خصم الدفعات المحصّلة سابقاً (${formatCurrency(effectivePriorCollected, currency)})، ونأمل اعتماد صرف صافي المتبقي وقدره ${formatCurrency(netClaimDue, currency)}.`
      : `تحية طيبة وبعد،،، نرفع لسعادتكم المستخلص التراكمي للأعمال المنفذة حتى تاريخ ${opts.issueDate} بمشروع «${projectName}» وفق بنود وأسعار العقد المعتمد رقم (${state.projectInfo.quotationRef})، ونأمل التكرم بالمراجعة واعتماد الصرف.`
    : opts.mode === 'phase'
    ? isFollowUpInstallment
      ? `Dear Sir/Madam, please find enclosed ${installmentLabel} under Interim Payment Certificate (${opts.claimNumber}) for phase "${targetPhase || opts.claimNumber}" on project "${projectName}" (Contract ${state.projectInfo.quotationRef}). Gross certified value is ${formatCurrency(grossClaimIncl, currency)}, less ${formatCurrency(effectivePriorCollected, currency)} previously received (${priorPaymentsCount} payment(s)), leaving a net payable balance of ${formatCurrency(netClaimDue, currency)}.`
      : `Dear Sir/Madam, please find enclosed Interim Payment Certificate (${opts.claimNumber}) for executed works during phase "${targetPhase || opts.claimNumber}" on project "${projectName}" under contract ${state.projectInfo.quotationRef}, valued at the agreed BOQ contract rates.`
    : isFollowUpInstallment
    ? `Dear Sir/Madam, please find enclosed ${installmentLabel} under Cumulative Payment Certificate (${opts.claimNumber}) up to ${opts.issueDate} on project "${projectName}" (Contract ${state.projectInfo.quotationRef}), deducting ${formatCurrency(effectivePriorCollected, currency)} previously received for a net balance due of ${formatCurrency(netClaimDue, currency)}.`
    : `Dear Sir/Madam, please find enclosed Cumulative Payment Certificate (${opts.claimNumber}) for all works executed up to ${opts.issueDate} on project "${projectName}" under contract ${state.projectInfo.quotationRef}, valued at the agreed BOQ contract rates.`;

  const defaultClosing = isAr
    ? 'وتفضلوا بقبول فائق الاحترام والتقدير،،،'
    : 'Yours faithfully,';

  const rateLabel = isAr ? 'سعر الوحدة' : 'Rate';
  const valueLabel = isAr ? 'القيمة' : 'Value';
  const columns =
    opts.mode === 'phase'
      ? [
          { key: 'code', label: isAr ? 'البند' : 'Code', align: 'start' as const },
          { key: 'desc', label: isAr ? 'بيان الأعمال' : 'Work Description', align: 'start' as const },
          { key: 'unit', label: isAr ? 'الوحدة' : 'Unit', align: 'center' as const },
          { key: 'contractQty', label: isAr ? 'كمية العقد' : 'Contract Qty', align: 'end' as const, format: 'number' as const },
          { key: 'prevQty', label: isAr ? 'سابق' : 'Previous', align: 'end' as const, format: 'number' as const },
          { key: 'currentQty', label: isAr ? 'الحالي' : 'Current', align: 'end' as const, format: 'number' as const },
          { key: 'cumQty', label: isAr ? 'التراكمي' : 'Cumulative', align: 'end' as const, format: 'number' as const },
          { key: 'pct', label: isAr ? 'الإنجاز %' : 'Done %', align: 'end' as const, format: 'percent' as const },
          { key: 'rate', label: rateLabel, align: 'end' as const, format: 'currency' as const },
          { key: 'claimExcl', label: valueLabel, align: 'end' as const, format: 'currency' as const },
        ]
      : [
          { key: 'code', label: isAr ? 'البند' : 'Code', align: 'start' as const },
          { key: 'desc', label: isAr ? 'بيان الأعمال' : 'Work Description', align: 'start' as const },
          { key: 'unit', label: isAr ? 'الوحدة' : 'Unit', align: 'center' as const },
          { key: 'contractQty', label: isAr ? 'كمية العقد' : 'Contract Qty', align: 'end' as const, format: 'number' as const },
          { key: 'cumQty', label: isAr ? 'المنفذ التراكمي' : 'Executed Qty', align: 'end' as const, format: 'number' as const },
          { key: 'pct', label: isAr ? 'الإنجاز %' : 'Done %', align: 'end' as const, format: 'percent' as const },
          { key: 'rate', label: rateLabel, align: 'end' as const, format: 'currency' as const },
          { key: 'claimExcl', label: valueLabel, align: 'end' as const, format: 'currency' as const },
        ];

  const tables: ReportDocumentTable[] = [
    {
      title: opts.includeVat
        ? isAr
          ? 'حصر الأعمال المنفذة بأسعار العقد (شاملة الضريبة)'
          : 'Executed works at contract rates (incl. VAT)'
        : isAr
        ? 'حصر الأعمال المنفذة بأسعار العقد (قبل الضريبة)'
        : 'Executed works at contract rates (excl. VAT)',
      columns,
      rows,
      totalsRow: {
        code: opts.includeVat ? (isAr ? 'الإجمالي شامل الضريبة' : 'Total incl. VAT') : isAr ? 'الإجمالي قبل الضريبة' : 'Subtotal Excl. VAT',
        desc: '',
        claimExcl: opts.includeVat ? grossClaimIncl : grossClaimExcl,
      },
    },
    {
      title: isAr ? 'ملخص المطالبة المالية' : 'Payment Claim Summary',
      columns: [
        { key: 'item', label: isAr ? 'البيان المالي' : 'Financial Summary Item', align: 'start' },
        { key: 'amount', label: isAr ? `القيمة (${currency})` : `Amount (${currency})`, align: 'end', format: 'currency' },
      ],
      rows: [
        {
          item: isAr ? 'إجمالي قيمة الأعمال المنفذة (قبل الضريبة)' : 'Gross Certified Work Value (Excl. VAT)',
          amount: grossClaimExcl,
        },
        ...(opts.includeVat
          ? [
              {
                item: isAr
                  ? `ضريبة القيمة المضافة (${Math.round(vatRate * 100)}%)`
                  : `Value Added Tax (${Math.round(vatRate * 100)}%)`,
                amount: grossClaimVat,
              },
            ]
          : []),
        ...(opts.includeVat
          ? [
              {
                item: isAr ? 'الإجمالي شامل الضريبة' : 'Total incl. VAT',
                amount: grossClaimIncl,
              },
            ]
          : []),
        ...(retentionDeduction > 0.01
          ? [
              {
                item: isAr
                  ? `يُخصم: محتجزات ضمان (${terms.clientRetentionPct}%)`
                  : `Less: Retention (${terms.clientRetentionPct}%)`,
                amount: -retentionDeduction,
              },
            ]
          : []),
        ...(advanceDeduction > 0.01
          ? [
              {
                item: isAr
                  ? `يُخصم: استرداد الدفعة المقدمة (${terms.advanceRecoveryPct}%)`
                  : `Less: Advance Recovery (${terms.advanceRecoveryPct}%)`,
                amount: -advanceDeduction,
              },
            ]
          : []),
        ...(effectivePriorCollected > 0.01
          ? [
              {
                item: isAr
                  ? `يُخصم: الدفعات المحصّلة سابقاً (${priorPaymentsCount} دفعة)`
                  : `Less: Previously Collected (${priorPaymentsCount} payment(s))`,
                amount: -effectivePriorCollected,
              },
            ]
          : []),
      ],
      totalsRow: {
        item: isAr
          ? isFollowUpInstallment
            ? `صافي المتبقي المستحق للصرف (${installmentLabel})`
            : 'صافي المبلغ المستحق للصرف (شامل الضريبة)'
          : isFollowUpInstallment
          ? `Net Remaining Due (${installmentLabel})`
          : 'Net Amount Due for Payment',
        amount: netClaimDue,
      },
    },
  ];

  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    refNumber: opts.claimNumber,
    kind: 'client_claim',
    category: 'letter',
    financialDirection: 'receivable',
    sourceTab: opts.sourceTab ?? 'progress',
    createdAt: new Date().toISOString(),
    issueDate: opts.issueDate,
    lang,
    title,
    subtitle,
    currency,
    projectName,
    quotationRef: state.projectInfo.quotationRef,
    senderName,
    companyDetails: extractCompanyDetails(state, lang, { vatNumber: opts.vatNumberOverride }),
    paymentBankDetails: extractBankDetails(state, {
      ...opts.bankOverride,
      transferRef: opts.bankOverride?.transferRef || opts.claimNumber,
    }),
    recipientName,
    recipientMeta: state.projectInfo.location || undefined,
    claimMode: opts.mode,
    claimNumber: opts.claimNumber,
    phaseLabel:
      opts.mode === 'phase'
        ? `${targetPhase || opts.claimNumber}${isFollowUpInstallment ? ` — ${installmentLabel}` : ''}`
        : isFollowUpInstallment
        ? `${isAr ? 'تراكمي' : 'Cumulative'} — ${installmentLabel}`
        : isAr
        ? 'تراكمي'
        : 'Cumulative',
    letterSalutation: isAr
      ? `السادة / ${recipientName} المحترمين`
      : `Attention: ${recipientName}`,
    letterIntro: opts.introText?.trim() || defaultIntro,
    letterClosing: opts.closingText?.trim() || defaultClosing,
    kpis: [
      {
        label: isAr ? 'قيمة العقد شامل الضريبة' : 'Contract value incl. VAT',
        value: formatCurrency(totalContractIncl, currency),
        subValue: isAr ? `قبل الضريبة ${formatCurrency(totalContractExcl, currency)}` : `Excl. VAT ${formatCurrency(totalContractExcl, currency)}`,
      },
      {
        label: isAr ? 'الإنجاز التراكمي' : 'Cumulative Progress',
        value: `${overallPct}%`,
        subValue: formatCurrency(totalCumulativeIncl, currency),
        tone: 'teal',
      },
      {
        label:
          effectivePriorCollected > 0.01
            ? isAr
              ? 'المحصّل سابقاً'
              : 'Previously Collected'
            : isAr
            ? 'قيمة المستخلص شامل الضريبة'
            : 'Certificate value incl. VAT',
        value: formatCurrency(
          effectivePriorCollected > 0.01 ? effectivePriorCollected : grossClaimIncl,
          currency
        ),
        subValue:
          effectivePriorCollected > 0.01
            ? `${priorPaymentsCount} ${isAr ? 'دفعة' : 'payment(s)'}`
            : isAr
            ? `قبل الضريبة ${formatCurrency(grossClaimExcl, currency)} · الضريبة ${formatCurrency(grossClaimVat, currency)}`
            : `Excl. VAT ${formatCurrency(grossClaimExcl, currency)} · VAT ${formatCurrency(grossClaimVat, currency)}`,
      },
      {
        label: isAr
          ? isFollowUpInstallment
            ? `صافي المتبقي — ${installmentLabel}`
            : 'المبلغ المستحق'
          : isFollowUpInstallment
          ? `Net Remaining (${installmentLabel})`
          : 'Total Payable (Incl. VAT)',
        value: formatCurrency(netClaimDue, currency),
        tone: 'emerald',
      },
    ],
    tables,
    grandTotalValue: netClaimDue,
    grandTotalLabel: isAr
      ? isFollowUpInstallment
        ? `صافي المستحق — ${installmentLabel}`
        : 'صافي المستحق للمطالبة'
      : isFollowUpInstallment
      ? `Net Certified Claim — ${installmentLabel}`
      : 'Net Certified Claim',
    amountInWords: amountToWords(netClaimDue, currency, lang),
    notes: opts.notes?.trim() || undefined,
    signatures: defaultSignatures(lang, state),
  };
}

// =============================================================================
// 1B. RECOVERY / BACK-CHARGE FINANCIAL CLAIMS (مطالبة تعويض مقاول / هالك مورد)
// =============================================================================

export interface RecoveryClaimLineItem {
  description: string;
  unit: string;
  qty: number;
  unitPrice: number;
}

export interface RecoveryClaimOptions {
  kind: 'contractor_recovery_claim' | 'supplier_recovery_claim';
  partyName: string;
  refNumber: string;
  issueDate: string;
  senderName?: string;
  reasonTitle?: string;
  items: RecoveryClaimLineItem[];
  includeVat: boolean;
  introText?: string;
  notes?: string;
  sourceTab?: ActiveTab;
  bankOverride?: ReportDocumentBankDetails;
  vatNumberOverride?: string;
}

/**
 * Inspects material variance alerts to pre-populate excess/waste recovery items
 * for a supplier claim when materials exceeded executed work progress.
 */
export function buildSuggestedSupplierWasteItems(
  state: ProjectState,
  supplierName?: string
): RecoveryClaimLineItem[] {
  const alerts = computeMaterialVariances(state).filter((a) => a.isOverConsumed && a.excessQty > 0);
  const deliveries = state.supplyDeliveries;
  const trimmedSup = supplierName?.trim() || '';

  const result: RecoveryClaimLineItem[] = [];
  for (const alert of alerts) {
    const matchingDeliveries = deliveries.filter(
      (d) =>
        d.materialId === alert.materialId &&
        (!trimmedSup || d.supplierName.trim() === trimmedSup)
    );
    if (trimmedSup && matchingDeliveries.length === 0) continue;

    // Suggested unit price incl. VAT (prices are VAT-inclusive throughout)
    const vat = state.projectInfo.vatRate ?? 0.15;
    const totalQty = matchingDeliveries.reduce((s, d) => s + d.deliveredQty, 0);
    const weightedPrice =
      totalQty > 0
        ? round2(
            matchingDeliveries.reduce((s, d) => s + d.deliveredQty * inclUnitPrice(d.actualUnitPriceExclVat, vat), 0) /
              totalQty
          )
        : round2(inclUnitPrice(state.materialRecipes.find((m) => m.id === alert.materialId)?.approvedUnitPriceExclVat ?? 0, vat));

    result.push({
      description: `${alert.materialName} (${alert.itemCode})`,
      unit: alert.unit,
      qty: round2(alert.excessQty),
      unitPrice: weightedPrice,
    });
  }
  return result;
}

export function buildRecoveryClaimDocument(
  state: ProjectState,
  lang: Language,
  opts: RecoveryClaimOptions
): ReportDocumentData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = opts.includeVat ? state.projectInfo.vatRate ?? 0.15 : 0;
  const senderName = opts.senderName?.trim() || defaultSenderName(state, lang);
  const projectName = projectNameOf(state, lang);
  const partyName = opts.partyName.trim();
  const isContractor = opts.kind === 'contractor_recovery_claim';
  const profile = findPartnerProfile(state, isContractor ? 'subcontractor' : 'supplier', partyName);

  const validItems = opts.items.filter(
    (it) => it.description.trim().length > 0 && (Number(it.qty) || 0) > 0 && (Number(it.unitPrice) || 0) >= 0
  );

  const rows = validItems.map((it, i) => {
    const qty = round2(Number(it.qty) || 0);
    const unitPrice = round2(Number(it.unitPrice) || 0);
    const lineTotal = round2(qty * unitPrice);
    return {
      idx: String(i + 1),
      desc: it.description.trim(),
      unit: it.unit.trim() || (isAr ? 'بند' : 'LS'),
      qty,
      unitPrice,
      lineTotal,
    };
  });

  // Unit prices are entered VAT-inclusive; the net and VAT are taken out of the total
  const totalIncl = round2(rows.reduce((s, r) => s + r.lineTotal, 0));
  const subtotalExcl = vatRate > 0 ? round2(totalIncl / (1 + vatRate)) : totalIncl;
  const vatAmount = round2(totalIncl - subtotalExcl);

  const defaultReason = isContractor
    ? isAr
      ? 'مطالبة مالية بتعويض خسائر / خصومات تنفيذ'
      : 'Back-Charge & Damages Compensation Claim'
    : isAr
    ? 'مطالبة مالية بقيمة هالك / فروقات مواد موردة'
    : 'Excess / Defective Material Refund Claim';

  const reasonLabel = opts.reasonTitle?.trim() || defaultReason;

  const title = isAr
    ? isContractor
      ? `خطاب مطالبة مالية (تعويض / خصم) — ${partyName}`
      : `خطاب مطالبة مالية (قيمة هالك / مرتجع مواد) — ${partyName}`
    : isContractor
    ? `Financial Recovery Claim (Back-Charge) — ${partyName}`
    : `Material Waste / Refund Claim — ${partyName}`;

  const subtitle = `${projectName} · ${state.projectInfo.quotationRef} · ${reasonLabel}`;

  const defaultIntro = isAr
    ? isContractor
      ? `تحية طيبة وبعد،،، إشارةً إلى أعمالكم المنفذة بمشروع «${projectName}» (عقد رقم ${state.projectInfo.quotationRef})، نفيدكم برصد الأضرار / الخسائر الموضحة في الجدول أدناه، ونأمل التكرم بسداد أو تسوية قيمة المطالبة المالية المستحقة لنا على حسابنا البنكي الموضح أدناه خلال 7 أيام عمل.`
      : `تحية طيبة وبعد،،، إشارةً إلى التوريدات والدفعات المسددة لكم بمشروع «${projectName}» (عقد رقم ${state.projectInfo.quotationRef})، نفيدكم بثبوت وجود هالك / فروقات مواد وفق البيان الموضح أدناه، ونأمل التكرم برد القيمة المستحقة لنا على حسابنا البنكي الموضح أدناه خلال 7 أيام عمل.`
    : isContractor
    ? `Dear Partner, with reference to your works on project "${projectName}" (Contract ${state.projectInfo.quotationRef}), we hereby submit this formal financial claim for the damages/back-charges itemized below. Kindly arrange settlement to our bank account detailed below within 7 business days.`
    : `Dear Supplier, with reference to materials supplied and paid for project "${projectName}" (Contract ${state.projectInfo.quotationRef}), we hereby submit this formal claim for material waste/defective discrepancies itemized below. Kindly arrange refund to our bank account detailed below within 7 business days.`;

  const tables: ReportDocumentTable[] = [
    {
      title: isAr ? 'بيان بنود المطالبة المالية' : 'Itemized Financial Recovery Schedule',
      columns: [
        { key: 'idx', label: '#', align: 'center' },
        { key: 'desc', label: isAr ? 'البيان / سبب المطالبة' : 'Claim Description', align: 'start' },
        { key: 'unit', label: isAr ? 'الوحدة' : 'Unit', align: 'center' },
        { key: 'qty', label: isAr ? 'الكمية' : 'Qty', align: 'end', format: 'number' },
        { key: 'unitPrice', label: opts.includeVat ? (isAr ? 'سعر الوحدة شامل الضريبة' : 'Rate incl. VAT') : isAr ? 'سعر الوحدة' : 'Unit Rate', align: 'end', format: 'currency' },
        { key: 'lineTotal', label: opts.includeVat ? (isAr ? 'الإجمالي شامل الضريبة' : 'Amount incl. VAT') : isAr ? 'الإجمالي' : 'Amount', align: 'end', format: 'currency' },
      ],
      rows,
      totalsRow: {
        idx: '',
        desc: opts.includeVat ? (isAr ? 'الإجمالي شامل الضريبة' : 'Total incl. VAT') : isAr ? 'الإجمالي' : 'Total',
        lineTotal: totalIncl,
      },
    },
    {
      title: isAr ? 'ملخص المبلغ المطلوب سداده لنا' : 'Total Receivable Claim Summary',
      columns: [
        { key: 'item', label: isAr ? 'البيان المالي' : 'Summary Item', align: 'start' },
        { key: 'amount', label: isAr ? `القيمة (${currency})` : `Amount (${currency})`, align: 'end', format: 'currency' },
      ],
      rows: [
        {
          item: isAr ? 'الإجمالي قبل الضريبة' : 'Total before VAT',
          amount: subtotalExcl,
        },
        ...(opts.includeVat
          ? [
              {
                item: isAr
                  ? `ضريبة القيمة المضافة (${Math.round(vatRate * 100)}%)`
                  : `VAT (${Math.round(vatRate * 100)}%)`,
                amount: vatAmount,
              },
            ]
          : []),
      ],
      totalsRow: {
        item: isAr ? 'صافي المبلغ المطلوب سداده لنا' : 'Net Claim Amount Due to Us',
        amount: totalIncl,
      },
    },
  ];

  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    refNumber: opts.refNumber,
    kind: opts.kind,
    category: 'letter',
    financialDirection: 'receivable',
    sourceTab: opts.sourceTab ?? 'reports',
    createdAt: new Date().toISOString(),
    issueDate: opts.issueDate,
    lang,
    title,
    subtitle,
    currency,
    projectName,
    quotationRef: state.projectInfo.quotationRef,
    senderName,
    companyDetails: extractCompanyDetails(state, lang, { vatNumber: opts.vatNumberOverride }),
    paymentBankDetails: extractBankDetails(state, {
      ...opts.bankOverride,
      transferRef: opts.bankOverride?.transferRef || opts.refNumber,
    }),
    recipientName: partyName,
    recipientMeta: formatPartnerSummary(profile, lang) || reasonLabel,
    phaseLabel: reasonLabel,
    letterSalutation: isAr ? `السادة / ${partyName} المحترمين` : `Attention: ${partyName}`,
    letterIntro: opts.introText?.trim() || defaultIntro,
    letterClosing: isAr
      ? 'نأمل سرعة التجاوب والتسوية، وتفضلوا بقبول فائق الاحترام،،،'
      : 'We appreciate your prompt settlement. Yours faithfully,',
    kpis: [
      {
        label: isAr ? 'عدد بنود المطالبة' : 'Claim Lines',
        value: String(rows.length),
      },
      {
        label: isAr ? 'القيمة قبل الضريبة' : 'Subtotal (Excl. VAT)',
        value: formatCurrency(subtotalExcl, currency),
      },
      {
        label: isAr ? 'الضريبة' : 'VAT',
        value: formatCurrency(vatAmount, currency),
      },
      {
        label: isAr ? 'صافي المطالبة المستحقة لنا' : 'Net Receivable Claim',
        value: formatCurrency(totalIncl, currency),
        tone: 'teal',
      },
    ],
    tables,
    grandTotalValue: totalIncl,
    grandTotalLabel: isAr ? 'صافي المطالبة المالية (لنا)' : 'Net Receivable Claim',
    amountInWords: amountToWords(totalIncl, currency, lang),
    notes: opts.notes?.trim() || undefined,
    signatures: defaultSignatures(lang, state),
  };
}

// =============================================================================
// 2. SUBCONTRACTOR ACCOUNT STATEMENT LETTER (خطاب كشف حساب مقاول)
// =============================================================================

export interface PartyStatementOptions {
  partyName: string;
  /** Optional phase scope for subcontractor payable notices */
  phaseName?: string;
  refNumber: string;
  issueDate: string;
  senderName?: string;
  dateFrom?: string;
  dateTo?: string;
  notes?: string;
  sourceTab?: ActiveTab;
}

export function buildContractorStatementDocument(
  state: ProjectState,
  lang: Language,
  opts: PartyStatementOptions
): ReportDocumentData {
  const currency = state.projectInfo.currency || 'SAR';
  const isAr = lang === 'ar';
  const name = opts.partyName.trim();
  const targetPhase = opts.phaseName?.trim() || '';
  const profile = findPartnerProfile(state, 'subcontractor', name);
  const partnerVat = getPartnerVatRate(state, 'subcontractor', name);
  const senderName = opts.senderName?.trim() || defaultSenderName(state, lang);
  const projectName = projectNameOf(state, lang);
  const filter: ReportFilter = {
    specificDate: '',
    dateFrom: opts.dateFrom ?? '',
    dateTo: opts.dateTo ?? '',
    boqItemId: '',
    supplierName: '',
    subcontractorName: name,
  };

  const settlement = computeContractorSettlementSummary(state, name);
  const phaseStatus = targetPhase
    ? settlement.phases.find((p) => p.phaseName === targetPhase)
    : undefined;

  const measurements = state.progressMeasurements.filter(
    (p) =>
      p.subcontractorName.trim() === name &&
      matchesDateFilter(p.date, filter) &&
      (!targetPhase || p.phaseName.trim() === targetPhase)
  );

  // Itemized BOQ summary for this contractor (scoped to phase if selected)
  const itemRows: Array<Record<string, string | number>> = [];
  let totalEarnedExcl = 0;
  let totalEarnedIncl = 0;

  for (const boq of state.boqItems) {
    const itemMs = measurements.filter((m) => m.boqItemId === boq.id);
    const execQty = round2(itemMs.reduce((s, m) => s + m.newlyExecutedQty, 0));
    const isAssigned =
      !targetPhase &&
      (boq.laborSubcontractorName.trim() === name ||
        Boolean(boq.laborSplits?.some((sp) => sp.subcontractorName.trim() === name)));
    if (!isAssigned && execQty === 0) continue;

    const rate = getSubcontractorRateForItem(boq, name);
    const earned = lineAmounts(execQty, rate, partnerVat);
    const earnedExcl = earned.excl;
    const earnedIncl = earned.incl;
    totalEarnedExcl = round2(totalEarnedExcl + earnedExcl);
    totalEarnedIncl = round2(totalEarnedIncl + earnedIncl);

    itemRows.push({
      code: boq.itemCode,
      desc: isAr ? boq.descriptionAr : boq.descriptionEn,
      unit: boq.unit,
      execQty,
      rate: inclUnitPrice(rate, partnerVat),
      earnedExcl,
      earnedVat: earned.vat,
      earnedIncl,
    });
  }

  // Payments matching scope (phase-allocated when a specific phase is chosen, or full contractor payments)
  const scopedPayments = targetPhase && phaseStatus
    ? phaseStatus.allocatedPayments
        .filter((ap) => matchesDateFilter(ap.date, filter))
        .map((ap) => ({
          date: ap.date,
          boqItemId: ap.boqItemId,
          amountInclVat: ap.amountInclVat,
          note: ap.note,
        }))
    : (state.subcontractorPayments ?? [])
        .filter((p) => p.subcontractorName.trim() === name && matchesDateFilter(p.date, filter))
        .map((p) => ({
          date: p.date,
          boqItemId: p.boqItemId,
          amountInclVat: p.amountInclVat,
          note: p.note,
        }));

  const totalPaid = round2(scopedPayments.reduce((s, p) => s + p.amountInclVat, 0));
  const netBalance = round2(totalEarnedIncl - totalPaid);

  const priorPaymentsCount =
    targetPhase && phaseStatus ? phaseStatus.paymentsCount : settlement.totalPaymentsCount;
  const installmentNumber = priorPaymentsCount + 1;
  const installmentLabel = formatInstallmentLabel(installmentNumber, lang);
  const isFollowUpInstallment = priorPaymentsCount > 0;

  // Chronological Ledger (Credits = earned progress, Debits = payments)
  type LedgerRow = { date: string; type: string; ref: string; earned: number; paid: number; notes: string };
  const rawLedger: LedgerRow[] = [
    ...measurements.map((m) => {
      const boq = state.boqItems.find((b) => b.id === m.boqItemId);
      const boqLabel = boq
        ? `${isAr ? boq.descriptionAr : boq.descriptionEn} (${boq.itemCode})`
        : '';
      const payable = getMeasurementPayable(state, m);
      return {
        date: m.date,
        type: isAr ? 'قياس إنجاز' : 'Progress',
        ref: `${boqLabel}${m.phaseName ? ` · ${m.phaseName}` : ''}`,
        earned: payable.incl,
        paid: 0,
        notes: `${formatNumber(m.newlyExecutedQty)} ${boq?.unit ?? ''}${m.notes ? ` — ${m.notes}` : ''}`,
      };
    }),
    ...scopedPayments.map((p, idx) => {
      const boq = p.boqItemId ? state.boqItems.find((b) => b.id === p.boqItemId) : undefined;
      const boqLabel = boq
        ? `${isAr ? boq.descriptionAr : boq.descriptionEn} (${boq.itemCode})`
        : targetPhase || (isAr ? 'دفعة عامة' : 'General');
      return {
        date: p.date,
        type: `${isAr ? 'دفعة منصرفة' : 'Payment'} (${formatInstallmentLabel(idx + 1, lang)})`,
        ref: boqLabel,
        earned: 0,
        paid: p.amountInclVat,
        notes: p.note || '—',
      };
    }),
  ].sort((a, b) => a.date.localeCompare(b.date));

  let running = 0;
  const ledgerRows = rawLedger.map((r) => {
    running = round2(running + r.earned - r.paid);
    return {
      date: r.date,
      type: r.type,
      ref: r.ref,
      earned: r.earned,
      paid: r.paid,
      balance: running,
      notes: r.notes,
    };
  });

  const title = isAr
    ? targetPhase
      ? `إشعار استحقاق (${installmentLabel} — ${targetPhase}) — ${name}`
      : isFollowUpInstallment
      ? `إشعار استحقاق وكشف حساب مقاول (${installmentLabel}) — ${name}`
      : `إشعار استحقاق وكشف حساب مقاول — ${name}`
    : targetPhase
    ? `Payable Notice (${installmentLabel} — ${targetPhase}) — ${name}`
    : isFollowUpInstallment
    ? `Payable Notice & Statement (${installmentLabel}) — ${name}`
    : `Payable Notice & Subcontractor Statement — ${name}`;

  const subtitle = isAr
    ? `${projectName} · ${state.projectInfo.quotationRef}${
        targetPhase ? ` · ${targetPhase}` : ''
      }${isFollowUpInstallment ? ` · ${installmentLabel}` : ''}${
        partnerVat === 0 ? ' · معفي من الضريبة' : ' · شامل 15% ضريبة'
      }`
    : `${projectName} · ${state.projectInfo.quotationRef}${
        targetPhase ? ` · Phase: ${targetPhase}` : ''
      }${isFollowUpInstallment ? ` · ${installmentLabel}` : ''}${
        partnerVat === 0 ? ' · VAT Exempt' : ' · Incl. 15% VAT'
      }`;

  const letterIntro = isAr
    ? targetPhase
      ? isFollowUpInstallment
        ? `تحية طيبة وبعد،،، نفيدكم باستحقاق «${installmentLabel}» عن أعمال المستخلص (${targetPhase}) بمشروع «${projectName}» وفق سجل الدفعات المعتمد حتى تاريخ ${opts.issueDate}؛ حيث بلغ إجمالي المستحق عن المستخلص ${formatCurrency(totalEarnedIncl, currency)}، وتم سداد مبلغ ${formatCurrency(totalPaid, currency)} سابقاً (${priorPaymentsCount} دفعة)، ليكون صافي الرصيد المتبقي للصرف هو ${formatCurrency(netBalance, currency)}.`
        : `تحية طيبة وبعد،،، نفيدكم باستحقاق «${installmentLabel}» عن أعمال المستخلص (${targetPhase}) بمشروع «${projectName}» حتى تاريخ ${opts.issueDate} بإجمالي مستحق قدره ${formatCurrency(netBalance, currency)}، ونأمل مراجعة البيان أدناه ومطابقته.`
      : isFollowUpInstallment
      ? `تحية طيبة وبعد،،، نرفق لكم إشعار الاستحقاق («${installmentLabel}») وكشف الحساب الرسمي للأعمال المنفذة والدفعات المنصرفة بمشروع «${projectName}» حتى تاريخ ${opts.issueDate}؛ حيث تم سداد ${formatCurrency(totalPaid, currency)} سابقاً (${priorPaymentsCount} دفعة) ويتبقى رصيد مستحق قدره ${formatCurrency(netBalance, currency)}.`
      : `تحية طيبة وبعد،،، نرفق لكم كشف الحساب الرسمي المعتمد للأعمال المنفذة والدفعات المنصرفة بمشروع «${projectName}» حتى تاريخ ${opts.issueDate}، ونأمل مراجعته ومطابقته.`
    : targetPhase
    ? isFollowUpInstallment
      ? `Dear Partner, this notice confirms ${installmentLabel} due for phase "${targetPhase}" on project "${projectName}" as of ${opts.issueDate}. Total earned for this phase is ${formatCurrency(totalEarnedIncl, currency)}, less ${formatCurrency(totalPaid, currency)} previously paid (${priorPaymentsCount} payment(s)), leaving a net payable balance of ${formatCurrency(netBalance, currency)}.`
      : `Dear Partner, this notice confirms ${installmentLabel} due for executed works under phase "${targetPhase}" on project "${projectName}" as of ${opts.issueDate}, totaling ${formatCurrency(netBalance, currency)}.`
    : isFollowUpInstallment
    ? `Dear Partner, please find enclosed ${installmentLabel} payable notice and account statement for project "${projectName}" as of ${opts.issueDate}. Total previously paid is ${formatCurrency(totalPaid, currency)} (${priorPaymentsCount} payment(s)), leaving a net payable balance of ${formatCurrency(netBalance, currency)}.`
    : `Dear Partner, please find below your official account statement detailing executed works, earned payables, and payments disbursed on project "${projectName}" as of ${opts.issueDate}.`;

  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    refNumber: opts.refNumber,
    kind: 'contractor_statement',
    category: 'letter',
    financialDirection: 'payable',
    sourceTab: opts.sourceTab ?? 'accounts',
    createdAt: new Date().toISOString(),
    issueDate: opts.issueDate,
    lang,
    title,
    subtitle,
    currency,
    projectName,
    quotationRef: state.projectInfo.quotationRef,
    senderName,
    companyDetails: extractCompanyDetails(state, lang),
    recipientName: name,
    recipientMeta: formatPartnerSummary(profile, lang) || undefined,
    phaseLabel: targetPhase
      ? `${targetPhase} — ${installmentLabel}`
      : isFollowUpInstallment
      ? installmentLabel
      : undefined,
    letterSalutation: isAr ? `السادة / ${name} المحترمين` : `To: ${name}`,
    letterIntro,
    letterClosing: isAr
      ? 'في حال وجود أي ملاحظة يرجى إشعارنا خلال 5 أيام عمل. وتقبلوا خالص التحية،،،'
      : 'Please notify us within 5 business days of any discrepancy. Yours sincerely,',
    kpis: [
      {
        label: isAr ? 'إجمالي المستحق' : 'Total Earned',
        value: formatCurrency(totalEarnedIncl, currency),
        lines: [
          { label: isAr ? 'بدون الضريبة' : 'Excl. VAT', value: formatCurrency(totalEarnedExcl, currency) },
        ],
        tone: 'teal',
      },
      {
        label: isAr ? 'المدفوع سابقاً' : 'Previously Paid',
        value: formatCurrency(totalPaid, currency),
        subValue:
          priorPaymentsCount > 0
            ? `${priorPaymentsCount} ${isAr ? 'دفعة' : 'payment(s)'}`
            : undefined,
        tone: 'emerald',
      },
      {
        label: isAr ? `المتبقي للصرف — ${installmentLabel}` : `Balance Due — ${installmentLabel}`,
        value: formatCurrency(netBalance, currency),
        tone: netBalance > 0 ? 'red' : 'emerald',
      },
    ],
    tables: [
      {
        title: isAr
          ? targetPhase
            ? `ملخص الأعمال المنفذة — ${targetPhase} (الأسعار شاملة الضريبة)`
            : 'ملخص الأعمال المنفذة حسب البنود (الأسعار شاملة الضريبة)'
          : targetPhase
          ? `Executed Works — Phase: ${targetPhase}`
          : 'Executed Works by BOQ Item',
        columns: [
          { key: 'code', label: isAr ? 'البند' : 'Code', align: 'start' },
          { key: 'desc', label: isAr ? 'الوصف' : 'Description', align: 'start' },
          { key: 'unit', label: isAr ? 'الوحدة' : 'Unit', align: 'center' },
          { key: 'execQty', label: isAr ? 'المنفذ' : 'Executed', align: 'end', format: 'number' },
          { key: 'rate', label: isAr ? 'سعر المقاول' : 'Rate', align: 'end', format: 'currency' },
          { key: 'earnedExcl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
          { key: 'earnedVat', label: isAr ? 'الضريبة' : 'VAT', align: 'end', format: 'currency' },
          { key: 'earnedIncl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
        ],
        rows: itemRows,
        totalsRow: {
          code: isAr ? 'الإجمالي' : 'Total',
          earnedExcl: totalEarnedExcl,
          earnedVat: round2(totalEarnedIncl - totalEarnedExcl),
          earnedIncl: totalEarnedIncl,
        },
      },
      {
        title: isAr ? 'سجل حركات كشف الحساب التفصيلي' : 'Detailed Account Ledger',
        columns: [
          { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
          { key: 'type', label: isAr ? 'الحركة' : 'Type', align: 'start' },
          { key: 'ref', label: isAr ? 'المرجع' : 'Ref', align: 'start' },
          { key: 'earned', label: isAr ? 'المستحق (+)' : 'Earned (+)', align: 'end', format: 'currency' },
          { key: 'paid', label: isAr ? 'المدفوع (-)' : 'Paid (-)', align: 'end', format: 'currency' },
          { key: 'balance', label: isAr ? 'الرصيد' : 'Balance', align: 'end', format: 'currency' },
          { key: 'notes', label: isAr ? 'البيان' : 'Details', align: 'start' },
        ],
        rows: ledgerRows,
        totalsRow: {
          date: isAr ? 'الرصيد الختامي' : 'Closing Balance',
          earned: totalEarnedIncl,
          paid: totalPaid,
          balance: netBalance,
        },
      },
    ],
    grandTotalValue: netBalance,
    grandTotalLabel: isAr
      ? `صافي المستحق للصرف (${installmentLabel})`
      : `Net Payable (${installmentLabel})`,
    amountInWords: amountToWords(netBalance, currency, lang),
    notes: opts.notes?.trim() || undefined,
    signatures: defaultSignatures(lang, state),
  };
}

// =============================================================================
// 3. SUPPLIER ACCOUNT STATEMENT LETTER (خطاب كشف حساب مورد)
// =============================================================================

export function buildSupplierStatementDocument(
  state: ProjectState,
  lang: Language,
  opts: PartyStatementOptions
): ReportDocumentData {
  const currency = state.projectInfo.currency || 'SAR';
  const isAr = lang === 'ar';
  const name = opts.partyName.trim();
  const profile = findPartnerProfile(state, 'supplier', name);
  const partnerVat = getPartnerVatRate(state, 'supplier', name);
  const senderName = opts.senderName?.trim() || defaultSenderName(state, lang);
  const projectName = projectNameOf(state, lang);
  const filter: ReportFilter = {
    specificDate: '',
    dateFrom: opts.dateFrom ?? '',
    dateTo: opts.dateTo ?? '',
    boqItemId: '',
    supplierName: name,
    subcontractorName: '',
  };

  const supplies = computeSupplyMetrics(state).filter(
    (sm) => sm.delivery.supplierName.trim() === name && matchesDateFilter(sm.delivery.date, filter)
  );
  const rentals = computeEquipmentRentalMetrics(state).filter(
    (rm) => rm.rental.lessorName.trim() === name && matchesDateFilter(rm.rental.startDate, filter)
  );

  const totalExcl = round2(
    supplies.reduce((s, sm) => s + sm.totalExclVat, 0) +
      rentals.reduce((s, rm) => s + rm.totalExclVat, 0)
  );
  const totalVat = round2(
    supplies.reduce((s, sm) => s + sm.vatAmount, 0) +
      rentals.reduce((s, rm) => s + rm.vatAmount, 0)
  );
  const totalIncl = round2(
    supplies.reduce((s, sm) => s + sm.totalInclVat, 0) +
      rentals.reduce((s, rm) => s + rm.totalInclVat, 0)
  );
  const totalPaid = round2(
    supplies.reduce((s, sm) => s + sm.paidAmountInclVat, 0) +
      rentals.reduce((s, rm) => s + rm.paidAmountInclVat, 0)
  );
  const netBalance = round2(
    supplies.reduce((s, sm) => s + sm.remainingBalanceInclVat, 0) +
      rentals.reduce((s, rm) => s + rm.remainingBalanceInclVat, 0)
  );

  const invoiceRows = supplies.map((sm) => ({
    date: sm.delivery.date,
    code: sm.boqItem?.itemCode ?? '',
    material: sm.material?.materialName ?? '',
    qty: sm.delivery.deliveredQty,
    rate: inclUnitPrice(sm.delivery.actualUnitPriceExclVat, state.projectInfo.vatRate ?? 0.15),
    excl: sm.totalExclVat,
    incl: sm.totalInclVat,
    paid: sm.paidAmountInclVat,
    rem: sm.remainingBalanceInclVat,
  }));

  const rentalRows = rentals.map((rm) => ({
    startDate: rm.rental.startDate,
    endDate: rm.rental.returnDate || (isAr ? 'بالموقع حتى اليوم' : 'On site (accruing)'),
    equipment: rm.rental.equipmentName,
    days: rm.activeDays,
    dailyRate: round2(rm.dailyRateExclVat * (1 + (state.projectInfo.vatRate ?? 0.15))),
    excl: rm.totalExclVat,
    incl: rm.totalInclVat,
    paid: rm.paidAmountInclVat,
    rem: rm.remainingBalanceInclVat,
  }));

  // Payments log across invoices & equipment rentals
  const paymentRows: Array<Record<string, string | number>> = [];
  supplies.forEach((sm) => {
    sm.delivery.payments.forEach((p) => {
      paymentRows.push({
        date: p.date,
        code: sm.boqItem?.itemCode ?? '',
        material: sm.material?.materialName ?? '',
        amount: p.amountInclVat,
        note: p.note || '—',
      });
    });
  });
  rentals.forEach((rm) => {
    rm.rental.payments.forEach((p) => {
      paymentRows.push({
        date: p.date,
        code: rm.boqItem?.itemCode ?? (isAr ? 'معدة' : 'EQUIP'),
        material: rm.rental.equipmentName,
        amount: p.amountInclVat,
        note: p.note || '—',
      });
    });
  });
  paymentRows.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const priorPaymentsCount = countSupplierPayments(state, name);
  const installmentNumber = priorPaymentsCount + 1;
  const installmentLabel = formatInstallmentLabel(installmentNumber, lang);
  const isFollowUpInstallment = priorPaymentsCount > 0;

  const title = isAr
    ? isFollowUpInstallment
      ? `إشعار استحقاق وكشف حساب مورد / مؤجّر (${installmentLabel}) — ${name}`
      : `إشعار استحقاق وكشف حساب مورد / مؤجّر — ${name}`
    : isFollowUpInstallment
    ? `Payable Notice & Statement (${installmentLabel}) — ${name}`
    : `Payable Notice & Supplier / Lessor Statement — ${name}`;

  const subtitle = isAr
    ? `${projectName} · ${state.projectInfo.quotationRef}${
        isFollowUpInstallment ? ` · ${installmentLabel}` : ''
      }${partnerVat === 0 ? ' · غير خاضع للضريبة' : ' · شامل 15% ضريبة'}`
    : `${projectName} · ${state.projectInfo.quotationRef}${
        isFollowUpInstallment ? ` · ${installmentLabel}` : ''
      }${partnerVat === 0 ? ' · VAT Exempt' : ' · Incl. 15% VAT'}`;

  const tables: ReportDocumentTable[] = [];
  if (invoiceRows.length > 0 || rentalRows.length === 0) {
    tables.push({
      title: isAr ? 'كشف فواتير وتوريدات المواد (الأسعار شاملة الضريبة)' : 'Material deliveries & invoices (prices incl. VAT)',
      columns: [
        { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
        { key: 'code', label: isAr ? 'البند' : 'BOQ', align: 'start' },
        { key: 'material', label: isAr ? 'المادة' : 'Material', align: 'start' },
        { key: 'qty', label: isAr ? 'الكمية' : 'Qty', align: 'end', format: 'number' },
        { key: 'rate', label: isAr ? 'سعر الوحدة' : 'Rate', align: 'end', format: 'currency' },
        { key: 'excl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
        { key: 'incl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
        { key: 'paid', label: isAr ? 'المدفوع' : 'Paid', align: 'end', format: 'currency' },
        { key: 'rem', label: isAr ? 'المتبقي' : 'Balance', align: 'end', format: 'currency' },
      ],
      rows: invoiceRows,
      totalsRow: {
        date: isAr ? 'الإجمالي' : 'Total',
        excl: round2(supplies.reduce((s, sm) => s + sm.totalExclVat, 0)),
        incl: round2(supplies.reduce((s, sm) => s + sm.totalInclVat, 0)),
        paid: round2(supplies.reduce((s, sm) => s + sm.paidAmountInclVat, 0)),
        rem: round2(supplies.reduce((s, sm) => s + sm.remainingBalanceInclVat, 0)),
      },
    });
  }
  if (rentalRows.length > 0) {
    tables.push({
      title: isAr ? 'كشف إيجار المعدات المستحق (الأسعار شاملة الضريبة)' : 'Equipment rentals (rates incl. VAT)',
      columns: [
        { key: 'startDate', label: isAr ? 'من تاريخ' : 'Start', align: 'start' },
        { key: 'endDate', label: isAr ? 'حتى' : 'Until', align: 'start' },
        { key: 'equipment', label: isAr ? 'المعدة' : 'Equipment', align: 'start' },
        { key: 'days', label: isAr ? 'الأيام' : 'Days', align: 'end', format: 'number' },
        { key: 'dailyRate', label: isAr ? 'الأجر اليومي' : 'Daily rate', align: 'end', format: 'currency' },
        { key: 'excl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
        { key: 'incl', label: isAr ? 'شامل الضريبة' : 'Incl. VAT', align: 'end', format: 'currency' },
        { key: 'paid', label: isAr ? 'المدفوع' : 'Paid', align: 'end', format: 'currency' },
        { key: 'rem', label: isAr ? 'المتبقي' : 'Balance', align: 'end', format: 'currency' },
      ],
      rows: rentalRows,
      totalsRow: {
        startDate: isAr ? 'الإجمالي' : 'Total',
        excl: round2(rentals.reduce((s, rm) => s + rm.totalExclVat, 0)),
        incl: round2(rentals.reduce((s, rm) => s + rm.totalInclVat, 0)),
        paid: round2(rentals.reduce((s, rm) => s + rm.paidAmountInclVat, 0)),
        rem: round2(rentals.reduce((s, rm) => s + rm.remainingBalanceInclVat, 0)),
      },
    });
  }

  if (paymentRows.length > 0) {
    tables.push({
      title: isAr ? 'كشف الدفعات المسددة للمورد' : 'Payments Disbursed to Supplier',
      columns: [
        { key: 'date', label: isAr ? 'تاريخ الدفعة' : 'Payment Date', align: 'start' },
        { key: 'code', label: isAr ? 'البند' : 'BOQ', align: 'start' },
        { key: 'material', label: isAr ? 'المادة' : 'Material', align: 'start' },
        { key: 'amount', label: isAr ? 'المبلغ المدفوع' : 'Amount Paid', align: 'end', format: 'currency' },
        { key: 'note', label: isAr ? 'البيان / المرجع' : 'Reference / Note', align: 'start' },
      ],
      rows: paymentRows,
      totalsRow: {
        date: isAr ? 'إجمالي المدفوعات' : 'Total Payments',
        amount: totalPaid,
      },
    });
  }

  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    refNumber: opts.refNumber,
    kind: 'supplier_statement',
    category: 'letter',
    financialDirection: 'payable',
    sourceTab: opts.sourceTab ?? 'accounts',
    createdAt: new Date().toISOString(),
    issueDate: opts.issueDate,
    lang,
    title,
    subtitle,
    currency,
    projectName,
    quotationRef: state.projectInfo.quotationRef,
    senderName,
    companyDetails: extractCompanyDetails(state, lang),
    recipientName: name,
    recipientMeta: formatPartnerSummary(profile, lang) || undefined,
    phaseLabel: isFollowUpInstallment ? installmentLabel : undefined,
    letterSalutation: isAr ? `السادة / ${name} المحترمين` : `To: ${name}`,
    letterIntro: isAr
      ? isFollowUpInstallment
        ? `تحية طيبة وبعد،،، نرفق لكم إشعار الاستحقاق («${installmentLabel}») وكشف الحساب الرسمي لتوريدات المواد والمعدات بمشروع «${projectName}» حتى تاريخ ${opts.issueDate}؛ حيث تم سداد مبلغ ${formatCurrency(totalPaid, currency)} سابقاً (${priorPaymentsCount} دفعة) ويتبقى صافي مستحق قدره ${formatCurrency(netBalance, currency)}.`
        : `تحية طيبة وبعد،،، نرفق لكم كشف الحساب الرسمي لتوريدات المواد والدفعات المسددة بمشروع «${projectName}» حتى تاريخ ${opts.issueDate}، وذلك للمراجعة والمطابقة.`
      : isFollowUpInstallment
      ? `Dear Supplier, please find enclosed ${installmentLabel} payable notice and statement for project "${projectName}" as of ${opts.issueDate}. Total previously paid is ${formatCurrency(totalPaid, currency)} (${priorPaymentsCount} payment(s)), leaving a net payable balance of ${formatCurrency(netBalance, currency)}.`
      : `Dear Supplier, please find enclosed your official account statement summarizing material deliveries, invoices, and payments for project "${projectName}" as of ${opts.issueDate}.`,
    letterClosing: isAr
      ? 'نأمل مطابقة الرصيد وإشعارنا بأي فروقات خلال 5 أيام عمل. وتقبلوا فائق التقدير،،،'
      : 'Kindly reconcile and advise of any discrepancy within 5 business days. Yours faithfully,',
    kpis: [
      {
        label: isAr ? 'إجمالي الفواتير' : 'Total Billed',
        value: formatCurrency(totalIncl, currency),
        lines: [
          ...(totalVat > 0
            ? [{ label: isAr ? 'ضريبة القيمة المضافة' : 'VAT', value: formatCurrency(totalVat, currency) }]
            : []),
          { label: isAr ? 'بدون الضريبة' : 'Excl. VAT', value: formatCurrency(totalExcl, currency) },
        ],
        tone: 'teal',
      },
      {
        label: isAr ? 'المدفوع سابقاً' : 'Previously Paid',
        value: formatCurrency(totalPaid, currency),
        subValue:
          priorPaymentsCount > 0
            ? `${priorPaymentsCount} ${isAr ? 'دفعة' : 'payment(s)'}`
            : undefined,
        tone: 'emerald',
      },
      {
        label: isAr
          ? isFollowUpInstallment
            ? `المتبقي للصرف — ${installmentLabel}`
            : 'الرصيد المتبقي'
          : isFollowUpInstallment
          ? `Balance Due — ${installmentLabel}`
          : 'Net Balance Due',
        value: formatCurrency(netBalance, currency),
        tone: netBalance > 0 ? 'red' : 'emerald',
      },
    ],
    tables,
    grandTotalValue: netBalance,
    grandTotalLabel: isAr
      ? isFollowUpInstallment
        ? `صافي المستحق للصرف (${installmentLabel})`
        : 'صافي الرصيد المستحق للصرف للمورد'
      : isFollowUpInstallment
      ? `Net Payable (${installmentLabel})`
      : 'Net Balance Payable to Supplier',
    amountInWords: amountToWords(netBalance, currency, lang),
    notes: opts.notes?.trim() || undefined,
    signatures: defaultSignatures(lang, state),
  };
}

// =============================================================================
// 4. CONTEXTUAL MODULE REPORTS (تقارير كل قسم من أقسام القائمة)
// =============================================================================

export type ModuleReportKind = Exclude<
  GeneratedReportKind,
  | 'client_claim'
  | 'contractor_recovery_claim'
  | 'supplier_recovery_claim'
  | 'contractor_statement'
  | 'supplier_statement'
  | 'supervisor_clearance'
  | 'custody_settlement'
  | 'procurement_request'
  | 'supply_order'
>;

export interface ModuleReportOptions {
  issueDate?: string;
  senderName?: string;
  notes?: string;
}

function describeActiveFilters(state: ProjectState, filter: ReportFilter | undefined, lang: Language): string {
  if (!filter) return '';
  const isAr = lang === 'ar';
  const parts: string[] = [];
  if (filter.specificDate) {
    parts.push(isAr ? `التاريخ: ${filter.specificDate}` : `Date: ${filter.specificDate}`);
  } else if (filter.dateFrom || filter.dateTo) {
    parts.push(
      isAr
        ? `الفترة: ${filter.dateFrom || 'البداية'} → ${filter.dateTo || 'اليوم'}`
        : `Period: ${filter.dateFrom || 'Start'} → ${filter.dateTo || 'Today'}`
    );
  }
  if (filter.boqItemId) {
    const boq = state.boqItems.find((b) => b.id === filter.boqItemId);
    parts.push(isAr ? `البند: ${boq?.itemCode ?? filter.boqItemId}` : `BOQ: ${boq?.itemCode ?? filter.boqItemId}`);
  }
  if (filter.materialId) {
    const mat = state.materialRecipes.find((m) => m.id === filter.materialId);
    parts.push(isAr ? `المادة: ${mat?.materialName ?? filter.materialId}` : `Material: ${mat?.materialName ?? filter.materialId}`);
  }
  if (filter.phaseName) {
    parts.push(isAr ? `المستخلص: ${filter.phaseName}` : `Certificate: ${filter.phaseName}`);
  }
  if (filter.supplierName) {
    parts.push(isAr ? `المورد: ${filter.supplierName}` : `Supplier: ${filter.supplierName}`);
  }
  if (filter.subcontractorName) {
    parts.push(isAr ? `المقاول: ${filter.subcontractorName}` : `Contractor: ${filter.subcontractorName}`);
  }
  if (filter.supervisorName) {
    parts.push(isAr ? `المشرف: ${filter.supervisorName}` : `Supervisor: ${filter.supervisorName}`);
  }
  if (filter.expenseCategory) {
    parts.push(isAr ? `التصنيف: ${localizeCategory(filter.expenseCategory, lang)}` : `Category: ${localizeCategory(filter.expenseCategory, lang)}`);
  }
  if (filter.expenseScope && filter.expenseScope !== 'all') {
    parts.push(
      filter.expenseScope === 'custody'
        ? isAr ? 'النطاق: عهد المشرفين' : 'Scope: Site Custodies'
        : isAr ? 'النطاق: المصاريف المباشرة' : 'Scope: Direct Expenses'
    );
  }
  if (filter.scopeType && filter.scopeType !== 'all') {
    parts.push(
      filter.scopeType === 'Labor Only'
        ? isAr ? 'الطبيعة: مصنعية فقط' : 'Type: Labor Only'
        : isAr ? 'الطبيعة: توريد وتركيب' : 'Type: Supply & Install'
    );
  }
  if (filter.paymentStatus && filter.paymentStatus !== 'all') {
    const statusMap = {
      paid: isAr ? 'الحالة: مسدّد' : 'Status: Paid',
      unpaid: isAr ? 'الحالة: غير مسدّد' : 'Status: Unpaid',
      partial: isAr ? 'الحالة: جزئي' : 'Status: Partial',
    };
    parts.push(statusMap[filter.paymentStatus]);
  }
  if (filter.onlyAnomalies) {
    parts.push(isAr ? 'تجاوزات / حالات متأثرة فقط' : 'Anomalies / Overruns Only');
  }
  if (filter.detailLevel === 'summary') {
    parts.push(isAr ? 'عرض ملخص' : 'Summary View');
  }
  return parts.join(' · ');
}

function matchesPaymentStatus(
  paid: number,
  remaining: number,
  status?: 'all' | 'paid' | 'unpaid' | 'partial'
): boolean {
  if (!status || status === 'all') return true;
  if (status === 'paid') return remaining <= 0.01;
  if (status === 'unpaid') return paid <= 0.01 && remaining > 0.01;
  if (status === 'partial') return paid > 0.01 && remaining > 0.01;
  return true;
}

export function buildModuleReportDocument(
  state: ProjectState,
  lang: Language,
  kind: ModuleReportKind,
  sourceTab: ActiveTab,
  refNumber: string,
  filter?: ReportFilter,
  opts?: ModuleReportOptions
): ReportDocumentData {
  const doc = buildModuleReportDocumentRaw(state, lang, kind, sourceTab, refNumber, filter, opts);
  const filterLine = describeActiveFilters(state, filter, lang);
  return {
    ...doc,
    subtitle: filterLine ? `${doc.subtitle} · ${filterLine}` : doc.subtitle,
    notes: opts?.notes?.trim() ? opts.notes.trim() : doc.notes,
    financialDirection: 'internal',
    companyDetails: extractCompanyDetails(state, lang),
    signatures: defaultSignatures(lang, state),
  };
}

function buildModuleReportDocumentRaw(
  state: ProjectState,
  lang: Language,
  kind: ModuleReportKind,
  sourceTab: ActiveTab,
  refNumber: string,
  filter?: ReportFilter,
  opts?: ModuleReportOptions
): ReportDocumentData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const senderName = opts?.senderName?.trim() || defaultSenderName(state, lang);
  const projectName = projectNameOf(state, lang);
  const issueDate = opts?.issueDate || todayLocal();
  const isSummary = filter?.detailLevel === 'summary';

  const boqMetrics = computeAllBoqMetrics(state).filter((m) => {
    if (!filter) return true;
    if (filter.boqItemId && m.boqItem.id !== filter.boqItemId) return false;
    if (filter.scopeType && filter.scopeType !== 'all') {
      const effectiveScope = state.projectInfo.projectMode === 'Labor Only' ? 'Labor Only' : m.boqItem.scopeType;
      if (effectiveScope !== filter.scopeType) return false;
    }
    if (filter.supplierName) {
      const primaryMatch = m.boqItem.primarySupplierName === filter.supplierName;
      const matMatch = m.materials.some((r) => r.assignedSupplierName === filter.supplierName);
      if (!primaryMatch && !matMatch) return false;
    }
    if (filter.subcontractorName) {
      const main = m.boqItem.laborSubcontractorName === filter.subcontractorName;
      const split = m.boqItem.laborSplits?.some((s) => s.subcontractorName === filter.subcontractorName);
      if (!main && !split) return false;
    }
    if (filter.onlyAnomalies && (kind === 'boq_profitability' || kind === 'executive_summary')) {
      if (m.riskLevel !== 'high' && m.expectedProfitExclVat >= 0 && m.costRatioPct < 80) return false;
    }
    return true;
  });

  if (kind === 'executive_summary') {
    const totalSellExcl = round2(boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0));
    const totalSellIncl = round2(boqMetrics.reduce((s, m) => s + m.totalSellInclVat, 0));
    const totalDirectCostExcl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostExclVat, 0));
    const totalDirectSpreadExcl = round2(totalSellExcl - totalDirectCostExcl);
    const budget = computeBudgetControlSummary(state);
    const progressPct =
      totalSellExcl > 0
        ? round2(boqMetrics.reduce((s, m) => s + m.completionPct * m.totalSellExclVat, 0) / totalSellExcl)
        : 0;
    const alerts = computeProjectAlerts(state).filter((a) => !filter?.onlyAnomalies || a.severity === 'critical');

    const bucketLabels: Record<string, { ar: string; en: string }> = {
      materials: { ar: 'المواد والتوريدات', en: 'Materials & Supply' },
      labor: { ar: 'المصنعية والمقاولين', en: 'Labor & Subcontractors' },
      equipment: { ar: 'تأجير المعدات', en: 'Equipment Rentals' },
      pettyCash: { ar: 'العهد التشغيلية', en: 'Operating Petty Cash' },
      overhead: { ar: 'المصاريف الإدارية والرواتب', en: 'Admin, Salaries & Overhead' },
      other: { ar: 'مصروفات أخرى / احتياطي', en: 'Other / Contingency' },
    };

    const visibleBuckets = budget.buckets.filter(
      (b) =>
        !(state.projectInfo.projectMode === 'Labor Only' && b.key === 'materials') &&
        (!filter?.onlyAnomalies || b.overrunAmountExclVat > 0.01 || b.isExceeded || b.isWarning)
    );

    const tables: ReportDocumentTable[] = [
      {
        title: isAr
          ? budget.isProjectClosed
            ? 'تسوية الميزانية والتكاليف الفعلية (مشروع مغلق)'
            : 'ملخص الميزانية والتكاليف المحجوزة'
          : budget.isProjectClosed
          ? 'Final Budget & Actual Cost Settlement (Closed Project)'
          : 'Budget & Reserved Cost Summary',
        columns: [
          { key: 'bucket', label: isAr ? 'بند التكلفة' : 'Cost Category', align: 'start' },
          { key: 'budget', label: isAr ? 'المخصص بالميزانية' : 'Budgeted Cap', align: 'end', format: 'currency' },
          { key: 'actual', label: isAr ? 'المسجل / الفعلي' : 'Actual / Committed', align: 'end', format: 'currency' },
          {
            key: 'reserved',
            label: isAr
              ? budget.isProjectClosed
                ? 'الفائض المحرّر'
                : 'المحجوز المتبقي'
              : budget.isProjectClosed
              ? 'Released Savings'
              : 'Reserved Remaining',
            align: 'end',
            format: 'currency',
          },
          { key: 'overrun', label: isAr ? 'التجاوز' : 'Overrun', align: 'end', format: 'currency' },
        ],
        rows: visibleBuckets.map((b) => ({
          bucket: isAr ? (bucketLabels[b.key]?.ar ?? b.key) : (bucketLabels[b.key]?.en ?? b.key),
          budget: b.capAmountExclVat,
          actual: b.actualAmountExclVat,
          reserved: budget.isProjectClosed
            ? round2(Math.max(0, b.capAmountExclVat - b.actualAmountExclVat))
            : b.reservedRemainingExclVat,
          overrun: b.overrunAmountExclVat,
        })),
        totalsRow: {
          bucket: isAr ? 'إجمالي التكاليف' : 'Total Costs',
          budget: budget.maxCostAmountExclVat,
          actual: budget.actualTotalCostExclVat,
          reserved: budget.isProjectClosed
            ? budget.releasedSurplusExclVat
            : budget.reservedUnspentCostExclVat,
          overrun: budget.totalOverrunsExclVat,
        },
      },
    ];

    if (!isSummary) {
      tables.push({
        title: isAr ? 'ملخص بنود العقد والتكلفة المباشرة والإنجاز' : 'BOQ Direct Cost & Execution Summary',
        columns: [
          { key: 'code', label: isAr ? 'البند' : 'Code', align: 'start' },
          { key: 'desc', label: isAr ? 'الوصف' : 'Description', align: 'start' },
          { key: 'sell', label: isAr ? 'قيمة العقد' : 'Contract Value', align: 'end', format: 'currency' },
          { key: 'cost', label: isAr ? 'التكلفة المباشرة' : 'Direct Cost', align: 'end', format: 'currency' },
          { key: 'profit', label: isAr ? 'فائض البند المباشر' : 'Item Direct Spread', align: 'end', format: 'currency' },
          { key: 'pct', label: isAr ? 'الإنجاز %' : 'Progress %', align: 'end', format: 'percent' },
        ],
        rows: boqMetrics.map((m) => ({
          code: m.boqItem.itemCode,
          desc: isAr ? m.boqItem.descriptionAr : m.boqItem.descriptionEn,
          sell: m.totalSellExclVat,
          cost: m.totalDirectCostExclVat,
          profit: m.expectedProfitExclVat,
          pct: m.completionPct,
        })),
        totalsRow: {
          code: isAr ? 'الإجمالي' : 'Total',
          sell: totalSellExcl,
          cost: totalDirectCostExcl,
          profit: totalDirectSpreadExcl,
          pct: progressPct,
        },
      });
    }

    if (alerts.length > 0) {
      tables.push({
        title: isAr ? 'التنبيهات والمخاطر التشغيلية النشطة' : 'Active Operational Risks & Alerts',
        columns: [
          { key: 'severity', label: isAr ? 'الأولوية' : 'Severity', align: 'center' },
          { key: 'ref', label: isAr ? 'المرجع' : 'Ref', align: 'start' },
          { key: 'title', label: isAr ? 'التنبيه' : 'Alert', align: 'start' },
          { key: 'detail', label: isAr ? 'التفاصيل' : 'Detail', align: 'start' },
        ],
        rows: alerts.map((a) => ({
          severity: a.severity === 'critical' ? (isAr ? 'حرج' : 'Critical') : isAr ? 'تنبيه' : 'Warning',
          ref: a.refCode,
          title: isAr ? a.titleAr : a.titleEn,
          detail: isAr ? a.detailAr : a.detailEn,
        })),
      });
    }

    return {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      refNumber,
      kind,
      category: 'report',
      sourceTab,
      createdAt: new Date().toISOString(),
      issueDate,
      lang,
      title: isAr ? 'التقرير التنفيذي الشامل للمشروع' : 'Executive Project Status Report',
      subtitle: `${projectName} · ${state.projectInfo.quotationRef} · ${state.projectInfo.clientName}`,
      currency,
      projectName,
      quotationRef: state.projectInfo.quotationRef,
      senderName,
      recipientName: state.projectInfo.clientName || undefined,
      kpis: (() => {
        const totalSellVat = round2(totalSellIncl - totalSellExcl);
        const forecastCostIncl = round2(budget.forecastTotalCostExclVat * (1 + vatRate));
        const forecastCostVat = round2(forecastCostIncl - budget.forecastTotalCostExclVat);
        return [
          {
            label: isAr ? 'إجمالي العقد' : 'Total Contract',
            value: formatCurrency(totalSellIncl, currency),
            lines: [
              {
                label: isAr ? 'ضريبة القيمة المضافة' : 'VAT',
                value: formatCurrency(totalSellVat, currency),
              },
              {
                label: isAr ? 'بدون الضريبة' : 'Excl. VAT',
                value: formatCurrency(totalSellExcl, currency),
              },
            ],
          },
          {
            label: isAr
              ? budget.isProjectClosed
                ? 'إجمالي التكاليف الفعلية'
                : 'إجمالي التكاليف'
              : budget.isProjectClosed
              ? 'Total Actual Costs'
              : 'Total Costs',
            value: formatCurrency(forecastCostIncl, currency),
            lines: [
              {
                label: isAr ? 'ضريبة القيمة المضافة' : 'VAT',
                value: formatCurrency(forecastCostVat, currency),
              },
              {
                label: isAr ? 'بدون الضريبة' : 'Excl. VAT',
                value: formatCurrency(budget.forecastTotalCostExclVat, currency),
              },
            ],
            tone: budget.isTotalCostExceeded ? 'red' : 'default',
          },
          {
            label: isAr ? 'نسبة الإنجاز حتى تاريخه' : 'Progress to Date',
            value: `${progressPct}%`,
            tone: 'teal',
          },
          {
            label: isAr
              ? budget.isProjectClosed
                ? 'صافي الهامش الفعلي'
                : 'صافي الهامش التقديري'
              : budget.isProjectClosed
              ? 'Final Realized Margin'
              : 'Estimated Net Margin',
            value: formatCurrency(budget.projectedProfitExclVat, currency),
            lines: [
              {
                label: isAr ? 'نسبة صافي الهامش' : 'Net margin %',
                value: `${budget.projectedProfitPct}%`,
              },
              ...(budget.isProjectClosed && budget.releasedSurplusExclVat > 0
                ? [
                    {
                      label: isAr ? 'فائض تكاليف محرّر' : 'Released Savings',
                      value: `+${formatCurrency(budget.releasedSurplusExclVat, currency)}`,
                    },
                  ]
                : []),
            ],
            tone: budget.isProfitBelowTarget ? 'red' : 'emerald',
          },
        ];
      })(),
      tables,
      grandTotalValue: totalSellIncl,
      grandTotalLabel: isAr ? 'إجمالي قيمة العقد' : 'Total Contract Value',
      signatures: defaultSignatures(lang),
    };
  }

  if (kind === 'boq_profitability') {
    const totalSellIncl = round2(boqMetrics.reduce((s, m) => s + m.totalSellInclVat, 0));
    const totalSellExcl = round2(boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0));
    const totalCostExcl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostExclVat, 0));
    const totalCostIncl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostInclVat, 0));
    const totalProfitExcl = round2(boqMetrics.reduce((s, m) => s + m.expectedProfitExclVat, 0));
    const totalSellVat = round2(totalSellIncl - totalSellExcl);

    const boqTable: ReportDocumentTable = isSummary
      ? {
          title: isAr ? 'ملخص هوامش البنود' : 'BOQ Margins Summary',
          columns: [
            { key: 'code', label: isAr ? 'البند' : 'Code', align: 'start' },
            { key: 'desc', label: isAr ? 'الوصف' : 'Description', align: 'start' },
            { key: 'ratio', label: isAr ? 'التكلفة %' : 'Cost %', align: 'end', format: 'percent' },
            { key: 'totalSell', label: isAr ? 'إجمالي العقد' : 'Total', align: 'end', format: 'currency' },
            { key: 'profit', label: isAr ? 'الهامش (قبل الضريبة)' : 'Margin (before VAT)', align: 'end', format: 'currency' },
          ],
          rows: boqMetrics.map((m) => ({
            code: m.boqItem.itemCode,
            desc: isAr ? m.boqItem.descriptionAr : m.boqItem.descriptionEn,
            ratio: m.costRatioPct,
            totalSell: m.totalSellInclVat,
            profit: m.expectedProfitExclVat,
          })),
          totalsRow: {
            code: isAr ? 'الإجمالي' : 'Total',
            totalSell: totalSellIncl,
            profit: totalProfitExcl,
          },
        }
      : {
          title: isAr ? 'تحليل تكاليف وهوامش البنود (الأسعار شاملة الضريبة)' : 'Item costs and margins (prices incl. VAT)',
          columns: [
            { key: 'code', label: isAr ? 'البند' : 'Code', align: 'start' },
            { key: 'desc', label: isAr ? 'الوصف' : 'Description', align: 'start' },
            { key: 'unit', label: isAr ? 'الوحدة' : 'Unit', align: 'center' },
            { key: 'qty', label: isAr ? 'الكمية' : 'Qty', align: 'end', format: 'number' },
            { key: 'sellRate', label: isAr ? 'سعر المالك' : 'Owner rate', align: 'end', format: 'currency' },
            { key: 'unitCost', label: isAr ? 'تكلفة الوحدة' : 'Unit cost', align: 'end', format: 'currency' },
            { key: 'ratio', label: isAr ? 'التكلفة %' : 'Cost %', align: 'end', format: 'percent' },
            { key: 'totalSell', label: isAr ? 'إجمالي العقد' : 'Total', align: 'end', format: 'currency' },
            { key: 'profit', label: isAr ? 'الهامش (قبل الضريبة)' : 'Margin (before VAT)', align: 'end', format: 'currency' },
          ],
          rows: boqMetrics.map((m) => ({
            code: m.boqItem.itemCode,
            desc: isAr ? m.boqItem.descriptionAr : m.boqItem.descriptionEn,
            unit: m.boqItem.unit,
            qty: m.boqItem.contractQty,
            sellRate: inclUnitPrice(m.boqItem.sellRateExclVat, vatRate),
            unitCost: round2(m.totalDirectUnitCost * (1 + vatRate)),
            ratio: m.costRatioPct,
            totalSell: m.totalSellInclVat,
            profit: m.expectedProfitExclVat,
          })),
          totalsRow: {
            code: isAr ? 'الإجمالي' : 'Total',
            totalSell: totalSellIncl,
            profit: totalProfitExcl,
          },
        };

    return {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      refNumber,
      kind,
      category: 'report',
      sourceTab,
      createdAt: new Date().toISOString(),
      issueDate,
      lang,
      title: isAr ? 'تقرير جدول الكميات وتحليل الهوامش' : 'BOQ & Margin Analysis Report',
      subtitle: `${projectName} · ${state.projectInfo.quotationRef}`,
      currency,
      projectName,
      quotationRef: state.projectInfo.quotationRef,
      senderName,
      kpis: [
        {
          label: isAr ? 'إجمالي العقد' : 'Total Contract',
          value: formatCurrency(totalSellIncl, currency),
          lines: [
            { label: isAr ? 'ضريبة القيمة المضافة' : 'VAT', value: formatCurrency(totalSellVat, currency) },
            { label: isAr ? 'بدون الضريبة' : 'Excl. VAT', value: formatCurrency(totalSellExcl, currency) },
          ],
        },
        {
          label: isAr ? 'التكلفة المباشرة' : 'Direct Cost',
          value: formatCurrency(totalCostIncl, currency),
          lines: [
            { label: isAr ? 'ضريبة القيمة المضافة' : 'VAT', value: formatCurrency(round2(totalCostIncl - totalCostExcl), currency) },
            { label: isAr ? 'بدون الضريبة' : 'Excl. VAT', value: formatCurrency(totalCostExcl, currency) },
          ],
        },
        {
          label: isAr ? 'عدد البنود' : 'BOQ Items',
          value: String(boqMetrics.length),
          tone: 'teal',
        },
        {
          label: isAr ? 'الهامش الإجمالي المخطط' : 'Planned gross margin',
          value: formatCurrency(totalProfitExcl, currency),
          lines: [
            {
              label: isAr ? 'نسبة الهامش الإجمالي' : 'Gross margin %',
              value: totalSellExcl > 0 ? `${round2((totalProfitExcl / totalSellExcl) * 100)}%` : '0%',
            },
          ],
          tone: totalProfitExcl >= 0 ? 'emerald' : 'red',
        },
      ],
      tables: [boqTable],
      grandTotalValue: totalProfitExcl,
      grandTotalLabel: isAr ? 'مجموع الهامش الإجمالي المخطط' : 'Total planned gross margin',
      signatures: defaultSignatures(lang),
    };
  }

  if (kind === 'materials_plan') {
    const filteredIds = new Set(boqMetrics.map((m) => m.boqItem.id));
    const matRows = state.materialRecipes
      .filter((r) => {
        if (!filteredIds.has(r.boqItemId)) return false;
        if (filter?.materialId && r.id !== filter.materialId) return false;
        const boq = state.boqItems.find((b) => b.id === r.boqItemId);
        const effSupplier = (r.assignedSupplierName || boq?.primarySupplierName || '').trim();
        if (filter?.supplierName && effSupplier !== filter.supplierName) return false;
        if (filter?.onlyAnomalies && effSupplier && r.approvedUnitPriceExclVat > 0) return false;
        return true;
      })
      .map((r) => {
        const boq = state.boqItems.find((b) => b.id === r.boqItemId);
        const totalQty = round2((boq?.contractQty ?? 0) * r.qtyPerBoqUnit);
        const est = lineAmounts(totalQty, r.approvedUnitPriceExclVat, vatRate);
        return {
          code: boq?.itemCode ?? '',
          material: r.materialName,
          supplier: r.assignedSupplierName || boq?.primarySupplierName || '—',
          unit: r.unit,
          perUnit: r.qtyPerBoqUnit,
          totalQty,
          rate: inclUnitPrice(r.approvedUnitPriceExclVat, vatRate),
          totalEst: est.incl,
          estExcl: est.excl,
        };
      });
    const totalEstIncl = round2(matRows.reduce((s, r) => s + r.totalEst, 0));
    const totalEstSum = round2(matRows.reduce((s, r) => s + r.estExcl, 0));

    return {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      refNumber,
      kind,
      category: 'report',
      sourceTab,
      createdAt: new Date().toISOString(),
      issueDate,
      lang,
      title: isAr ? 'جدول احتياجات المواد المعتمدة' : 'Approved Materials Requirement Schedule',
      subtitle: `${projectName} · ${state.projectInfo.quotationRef}`,
      currency,
      projectName,
      quotationRef: state.projectInfo.quotationRef,
      senderName,
      kpis: [
        { label: isAr ? 'عدد المواد' : 'Materials Count', value: String(matRows.length) },
        {
          label: isAr ? 'التكلفة التقديرية شامل الضريبة' : 'Est. cost incl. VAT',
          value: formatCurrency(totalEstIncl, currency),
          lines: [
            { label: isAr ? 'قبل الضريبة' : 'Excl. VAT', value: formatCurrency(totalEstSum, currency) },
            { label: isAr ? 'ضريبة القيمة المضافة' : 'VAT', value: formatCurrency(round2(totalEstIncl - totalEstSum), currency) },
          ],
          tone: 'teal',
        },
      ],
      tables: [
        {
          title: isAr ? 'تفصيل كميات وأسعار المواد (الأسعار شاملة الضريبة)' : 'Material quantities and approved rates (incl. VAT)',
          columns: isSummary
            ? [
                { key: 'code', label: isAr ? 'البند' : 'BOQ', align: 'start' },
                { key: 'material', label: isAr ? 'المادة' : 'Material', align: 'start' },
                { key: 'supplier', label: isAr ? 'المورد' : 'Supplier', align: 'start' },
                { key: 'totalQty', label: isAr ? 'إجمالي الاحتياج' : 'Total Needed', align: 'end', format: 'number' },
                { key: 'totalEst', label: isAr ? 'القيمة' : 'Total', align: 'end', format: 'currency' },
              ]
            : [
                { key: 'code', label: isAr ? 'البند' : 'BOQ', align: 'start' },
                { key: 'material', label: isAr ? 'المادة' : 'Material', align: 'start' },
                { key: 'supplier', label: isAr ? 'المورد' : 'Supplier', align: 'start' },
                { key: 'unit', label: isAr ? 'الوحدة' : 'Unit', align: 'center' },
                { key: 'perUnit', label: isAr ? 'المعامل' : 'Per Unit', align: 'end', format: 'number' },
                { key: 'totalQty', label: isAr ? 'إجمالي الاحتياج' : 'Total Needed', align: 'end', format: 'number' },
                { key: 'rate', label: isAr ? 'السعر المعتمد' : 'Approved rate', align: 'end', format: 'currency' },
                { key: 'totalEst', label: isAr ? 'القيمة' : 'Total', align: 'end', format: 'currency' },
              ],
          rows: matRows,
          totalsRow: {
            code: isAr ? 'الإجمالي' : 'Total',
            totalEst: totalEstIncl,
          },
        },
      ],
      grandTotalValue: totalEstIncl,
      grandTotalLabel: isAr ? 'إجمالي ميزانية المواد' : 'Total Materials Budget',
      signatures: defaultSignatures(lang),
    };
  }

  if (kind === 'supply_ledger' || kind === 'supply_variance') {
    const supplies = computeSupplyMetrics(state).filter((sm) => {
      if (!filter) return true;
      if (!matchesDateFilter(sm.delivery.date, filter)) return false;
      if (filter.boqItemId && sm.delivery.boqItemId !== filter.boqItemId) return false;
      if (filter.materialId && sm.delivery.materialId !== filter.materialId) return false;
      if (filter.supplierName && sm.delivery.supplierName !== filter.supplierName) return false;
      if (!matchesPaymentStatus(sm.paidAmountInclVat, sm.remainingBalanceInclVat, filter.paymentStatus)) return false;
      if (filter.onlyAnomalies) {
        const priceOver =
          sm.material && sm.delivery.actualUnitPriceExclVat > sm.material.approvedUnitPriceExclVat + 0.01;
        const isRej = (sm.delivery.rejectedQty ?? 0) > 0;
        if (!priceOver && !isRej && sm.remainingBalanceInclVat <= 0.01) return false;
      }
      return true;
    });
    const rentals = computeEquipmentRentalMetrics(state).filter((rm) => {
      if (!filter) return true;
      if (!matchesDateFilter(rm.rental.startDate, filter)) return false;
      if (filter.boqItemId && rm.rental.boqItemId !== filter.boqItemId) return false;
      if (filter.materialId) return false; // material filter applies to material deliveries only
      if (filter.supplierName && rm.rental.lessorName !== filter.supplierName) return false;
      if (!matchesPaymentStatus(rm.paidAmountInclVat, rm.remainingBalanceInclVat, filter.paymentStatus)) return false;
      if (filter.onlyAnomalies && rm.remainingBalanceInclVat <= 0.01 && !rm.isActive) return false;
      return true;
    });
    const variances = computeMaterialVariances(state).filter((v) => {
      if (filter?.boqItemId && v.boqItemId !== filter.boqItemId) return false;
      if (filter?.materialId && v.materialId !== filter.materialId) return false;
      if (filter?.supplierName) {
        const mat = state.materialRecipes.find((r) => r.id === v.materialId);
        const boq = state.boqItems.find((b) => b.id === v.boqItemId);
        const effSup = mat?.assignedSupplierName || boq?.primarySupplierName;
        const deliveredBySup = state.supplyDeliveries.some(
          (d) => d.materialId === v.materialId && d.supplierName === filter.supplierName
        );
        if (effSup !== filter.supplierName && !deliveredBySup) return false;
      }
      if (filter?.onlyAnomalies && !v.isOverConsumed) return false;
      return true;
    });
    const totalSupplyIncl = round2(supplies.reduce((s, r) => s + r.totalInclVat, 0));
    const totalSupplyPaid = round2(supplies.reduce((s, r) => s + r.paidAmountInclVat, 0));
    const totalSupplyRem = round2(supplies.reduce((s, r) => s + r.remainingBalanceInclVat, 0));
    const totalRentalsIncl = round2(rentals.reduce((s, r) => s + r.totalInclVat, 0));
    const totalRentalsPaid = round2(rentals.reduce((s, r) => s + r.paidAmountInclVat, 0));
    const totalRentalsRem = round2(rentals.reduce((s, r) => s + r.remainingBalanceInclVat, 0));
    const totalIncl = round2(totalSupplyIncl + totalRentalsIncl);
    const totalPaid = round2(totalSupplyPaid + totalRentalsPaid);
    const totalRem = round2(totalSupplyRem + totalRentalsRem);
    const overCount = variances.filter((v) => v.isOverConsumed).length;

    const supplyTable: ReportDocumentTable = {
      title: isAr ? 'كشف التوريدات وسداد الموردين' : 'Supply Deliveries & Supplier Payments',
      columns: [
        { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
        { key: 'code', label: isAr ? 'البند' : 'BOQ', align: 'start' },
        { key: 'material', label: isAr ? 'المادة' : 'Material', align: 'start' },
        { key: 'supplier', label: isAr ? 'المورد' : 'Supplier', align: 'start' },
        { key: 'qty', label: isAr ? 'الكمية' : 'Qty', align: 'end', format: 'number' },
        { key: 'incl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
        { key: 'paid', label: isAr ? 'المدفوع' : 'Paid', align: 'end', format: 'currency' },
        { key: 'rem', label: isAr ? 'المتبقي' : 'Balance', align: 'end', format: 'currency' },
      ],
      rows: supplies.map((sm) => ({
        date: sm.delivery.date,
        code: sm.boqItem
          ? `${isAr ? sm.boqItem.descriptionAr : sm.boqItem.descriptionEn} (${sm.boqItem.itemCode})`
          : '—',
        material: sm.material?.materialName ?? '',
        supplier: sm.delivery.supplierName,
        qty: sm.delivery.deliveredQty,
        incl: sm.totalInclVat,
        paid: sm.paidAmountInclVat,
        rem: sm.remainingBalanceInclVat,
      })),
      totalsRow: {
        date: isAr ? 'الإجمالي' : 'Total',
        incl: totalSupplyIncl,
        paid: totalSupplyPaid,
        rem: totalSupplyRem,
      },
    };

    const rentalTable: ReportDocumentTable = {
      title: isAr ? 'كشف تأجير المعدات' : 'Equipment Rentals Ledger',
      columns: [
        { key: 'startDate', label: isAr ? 'من تاريخ' : 'Start', align: 'start' },
        { key: 'equipment', label: isAr ? 'المعدة' : 'Equipment', align: 'start' },
        { key: 'lessor', label: isAr ? 'المؤجّر' : 'Lessor', align: 'start' },
        { key: 'days', label: isAr ? 'الأيام' : 'Days', align: 'end', format: 'number' },
        { key: 'incl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
        { key: 'paid', label: isAr ? 'المدفوع' : 'Paid', align: 'end', format: 'currency' },
        { key: 'rem', label: isAr ? 'المتبقي' : 'Balance', align: 'end', format: 'currency' },
      ],
      rows: rentals.map((rm) => ({
        startDate: rm.rental.startDate,
        equipment: rm.rental.equipmentName,
        lessor: rm.rental.lessorName,
        days: rm.activeDays,
        incl: rm.totalInclVat,
        paid: rm.paidAmountInclVat,
        rem: rm.remainingBalanceInclVat,
      })),
      totalsRow: {
        startDate: isAr ? 'الإجمالي' : 'Total',
        incl: totalRentalsIncl,
        paid: totalRentalsPaid,
        rem: totalRentalsRem,
      },
    };

    const varianceTable: ReportDocumentTable = {
      title: isAr ? 'مراقبة الاستهلاك ومقارنة التوريد بالإنجاز' : 'Supply vs. Progress Consumption Variance',
      columns: [
        { key: 'code', label: isAr ? 'البند' : 'BOQ', align: 'start' },
        { key: 'material', label: isAr ? 'المادة' : 'Material', align: 'start' },
        { key: 'needed', label: isAr ? 'الاحتياج' : 'Required', align: 'end', format: 'number' },
        { key: 'delivered', label: isAr ? 'المورّد' : 'Delivered', align: 'end', format: 'number' },
        { key: 'supPct', label: isAr ? 'التوريد %' : 'Supply %', align: 'end', format: 'percent' },
        { key: 'progPct', label: isAr ? 'الإنجاز %' : 'Progress %', align: 'end', format: 'percent' },
        { key: 'diff', label: isAr ? 'الفارق %' : 'Variance %', align: 'end', format: 'percent' },
        { key: 'status', label: isAr ? 'الحالة' : 'Status', align: 'center' },
      ],
      rows: variances
        .filter((v) => v.cumulativeDeliveredQty > 0)
        .map((v) => {
          const boq = state.boqItems.find((b) => b.id === v.boqItemId);
          return {
            code: boq ? `${isAr ? boq.descriptionAr : boq.descriptionEn} (${v.itemCode})` : v.itemCode,
            material: v.materialName,
            needed: v.totalRequiredContractQty,
            delivered: v.cumulativeDeliveredQty,
            supPct: v.materialSupplyPct,
            progPct: v.itemWorkProgressPct,
            diff: v.variancePct,
            status: v.isOverConsumed ? (isAr ? 'تجاوز استهلاك' : 'Over-Consumed') : isAr ? 'متوازن' : 'Balanced',
          };
        }),
    };

    const ledgerTables: ReportDocumentTable[] = [];
    if (kind === 'supply_variance') {
      ledgerTables.push(varianceTable);
    } else if (isSummary) {
      // Group supplies + rentals by supplier/lessor for a crisp summary
      const bySupplier = new Map<string, { count: number; incl: number; paid: number; rem: number }>();
      for (const sm of supplies) {
        const key = sm.delivery.supplierName || '—';
        const cur = bySupplier.get(key) ?? { count: 0, incl: 0, paid: 0, rem: 0 };
        cur.count += 1;
        cur.incl = round2(cur.incl + sm.totalInclVat);
        cur.paid = round2(cur.paid + sm.paidAmountInclVat);
        cur.rem = round2(cur.rem + sm.remainingBalanceInclVat);
        bySupplier.set(key, cur);
      }
      for (const rm of rentals) {
        const key = rm.rental.lessorName || '—';
        const cur = bySupplier.get(key) ?? { count: 0, incl: 0, paid: 0, rem: 0 };
        cur.count += 1;
        cur.incl = round2(cur.incl + rm.totalInclVat);
        cur.paid = round2(cur.paid + rm.paidAmountInclVat);
        cur.rem = round2(cur.rem + rm.remainingBalanceInclVat);
        bySupplier.set(key, cur);
      }
      ledgerTables.push({
        title: isAr ? 'ملخص التوريدات والمعدات حسب المورد / المؤجّر' : 'Supply & Equipment Summary by Supplier / Lessor',
        columns: [
          { key: 'supplier', label: isAr ? 'المورد / المؤجّر' : 'Supplier / Lessor', align: 'start' },
          { key: 'count', label: isAr ? 'العمليات' : 'Entries', align: 'end', format: 'number' },
          { key: 'incl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
          { key: 'paid', label: isAr ? 'المدفوع' : 'Paid', align: 'end', format: 'currency' },
          { key: 'rem', label: isAr ? 'المتبقي' : 'Balance', align: 'end', format: 'currency' },
        ],
        rows: [...bySupplier.entries()].map(([supplier, v]) => ({ supplier, ...v })),
        totalsRow: {
          supplier: isAr ? 'الإجمالي' : 'Total',
          count: supplies.length + rentals.length,
          incl: totalIncl,
          paid: totalPaid,
          rem: totalRem,
        },
      });
    } else {
      if (supplies.length > 0) ledgerTables.push(supplyTable);
      if (rentals.length > 0) ledgerTables.push(rentalTable);
      if (varianceTable.rows.length > 0) ledgerTables.push(varianceTable);
    }

    return {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      refNumber,
      kind,
      category: 'report',
      sourceTab,
      createdAt: new Date().toISOString(),
      issueDate,
      lang,
      title:
        kind === 'supply_variance'
          ? isAr
            ? 'تقرير فروقات الاستهلاك وهدر المواد'
            : 'Material Consumption Variance Report'
          : isAr
          ? 'تقرير المواد والمعدات وسداد الموردين'
          : 'Materials, Equipment & Supplier Payments Report',
      subtitle: `${projectName} · ${state.projectInfo.quotationRef}`,
      currency,
      projectName,
      quotationRef: state.projectInfo.quotationRef,
      senderName,
      kpis: [
        { label: isAr ? 'إجمالي الفواتير والمعدات' : 'Total Billed', value: formatCurrency(totalIncl, currency) },
        { label: isAr ? 'المدفوع للموردين' : 'Paid to Suppliers', value: formatCurrency(totalPaid, currency), tone: 'emerald' },
        { label: isAr ? 'المتبقي للسداد' : 'Remaining Due', value: formatCurrency(totalRem, currency), tone: totalRem > 0 ? 'red' : 'emerald' },
        { label: isAr ? 'حالات تجاوز الاستهلاك' : 'Over-Consumption Alerts', value: String(overCount), tone: overCount > 0 ? 'amber' : 'teal' },
      ],
      tables: ledgerTables,
      grandTotalValue: totalIncl,
      grandTotalLabel: isAr ? 'إجمالي التوريدات والمعدات' : 'Total Supply & Rentals',
      signatures: defaultSignatures(lang),
    };
  }

  if (kind === 'progress_report') {
    const allowedBoqIds = new Set(boqMetrics.map((m) => m.boqItem.id));
    const measurements = state.progressMeasurements.filter((p) => {
      if (!filter) return true;
      if (!matchesDateFilter(p.date, filter)) return false;
      if (filter.boqItemId && p.boqItemId !== filter.boqItemId) return false;
      if (filter.scopeType && filter.scopeType !== 'all' && !allowedBoqIds.has(p.boqItemId)) return false;
      if (filter.subcontractorName && p.subcontractorName !== filter.subcontractorName) return false;
      if (filter.phaseName && p.phaseName !== filter.phaseName) return false;
      return true;
    });
    const totalPayExcl = round2(measurements.reduce((s, p) => s + getMeasurementPayable(state, p).excl, 0));
    const totalPayIncl = round2(measurements.reduce((s, p) => s + getMeasurementPayable(state, p).incl, 0));
    const totalSell = boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0);
    const weightedPct =
      totalSell > 0
        ? round2(boqMetrics.reduce((s, m) => s + m.completionPct * m.totalSellExclVat, 0) / totalSell)
        : 0;

    const progressTable: ReportDocumentTable = isSummary
      ? (() => {
          const byPhase = new Map<string, { entries: number; excl: number; incl: number }>();
          for (const p of measurements) {
            const ph = p.phaseName || (isAr ? 'عام' : 'General');
            const pay = getMeasurementPayable(state, p);
            const cur = byPhase.get(ph) ?? { entries: 0, excl: 0, incl: 0 };
            cur.entries += 1;
            cur.excl = round2(cur.excl + pay.excl);
            cur.incl = round2(cur.incl + pay.incl);
            byPhase.set(ph, cur);
          }
          return {
            title: isAr ? 'ملخص الإنجاز حسب المستخلص' : 'Progress Summary by Certificate',
            columns: [
              { key: 'phase', label: isAr ? 'المستخلص' : 'Certificate', align: 'start' },
              { key: 'entries', label: isAr ? 'عدد القياسات' : 'Measurements', align: 'end', format: 'number' },
              { key: 'excl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
              { key: 'incl', label: isAr ? 'الإجمالي المستحق' : 'Total Payable', align: 'end', format: 'currency' },
            ],
            rows: [...byPhase.entries()].map(([phase, v]) => ({ phase, ...v })),
            totalsRow: {
              phase: isAr ? 'الإجمالي' : 'Total',
              entries: measurements.length,
              excl: totalPayExcl,
              incl: totalPayIncl,
            },
          };
        })()
      : {
          title: isAr ? 'سجل قياسات الإنجاز الميداني' : 'Site Progress Measurement Log',
          columns: [
            { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
            { key: 'code', label: isAr ? 'البند' : 'BOQ', align: 'start' },
            { key: 'phase', label: isAr ? 'المستخلص' : 'Certificate', align: 'start' },
            { key: 'sub', label: isAr ? 'المقاول' : 'Subcontractor', align: 'start' },
            { key: 'qty', label: isAr ? 'الكمية المنفذة' : 'Executed Qty', align: 'end', format: 'number' },
            { key: 'excl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
            { key: 'incl', label: isAr ? 'الإجمالي المستحق' : 'Total Payable', align: 'end', format: 'currency' },
          ],
          rows: measurements.map((p) => {
            const b = state.boqItems.find((x) => x.id === p.boqItemId);
            const pay = getMeasurementPayable(state, p);
            return {
              date: p.date,
              code: b ? `${isAr ? b.descriptionAr : b.descriptionEn} (${b.itemCode})` : '—',
              phase: p.phaseName,
              sub: p.subcontractorName,
              qty: p.newlyExecutedQty,
              excl: pay.excl,
              incl: pay.incl,
            };
          }),
          totalsRow: {
            date: isAr ? 'الإجمالي' : 'Total',
            excl: totalPayExcl,
            incl: totalPayIncl,
          },
        };

    return {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      refNumber,
      kind,
      category: 'report',
      sourceTab,
      createdAt: new Date().toISOString(),
      issueDate,
      lang,
      title: isAr ? 'تقرير الإنجاز ومستحقات المقاولين' : 'Site Progress & Subcontractor Payables Report',
      subtitle: `${projectName} · ${state.projectInfo.quotationRef}`,
      currency,
      projectName,
      quotationRef: state.projectInfo.quotationRef,
      senderName,
      kpis: [
        { label: isAr ? 'نسبة الإنجاز' : 'Weighted Progress', value: `${weightedPct}%`, tone: 'teal' },
        { label: isAr ? 'عدد القياسات' : 'Measurements', value: String(measurements.length) },
        { label: isAr ? 'المستحق (قبل الضريبة)' : 'Payables (Excl. VAT)', value: formatCurrency(totalPayExcl, currency) },
        { label: isAr ? 'إجمالي مستحق المقاولين' : 'Total Payables', value: formatCurrency(totalPayIncl, currency), tone: 'emerald' },
      ],
      tables: [progressTable],
      grandTotalValue: totalPayIncl,
      grandTotalLabel: isAr ? 'إجمالي مستحقات المقاولين' : 'Total Subcontractor Payables',
      signatures: defaultSignatures(lang),
    };
  }

  if (kind === 'petty_cash_report') {
    const summary = computePettyCashSummary(state);
    const scope = filter?.expenseScope ?? 'all';
    const filteredCustodies = state.pettyCashCustodies.filter((c) => {
      if (scope === 'direct') return false;
      if (filter && !matchesDateFilter(c.date, filter)) return false;
      if (filter?.supervisorName && c.supervisorName.trim() !== filter.supervisorName.trim()) return false;
      if (filter?.paymentStatus && filter.paymentStatus !== 'all') {
        if (filter.paymentStatus === 'paid' && c.status !== 'Settled') return false;
        if (filter.paymentStatus === 'unpaid' && c.status !== 'Active') return false;
        if (filter.paymentStatus === 'partial' && c.status !== 'Carried Forward') return false;
      }
      return true;
    });
    const allowedCustodyIds = new Set(filteredCustodies.map((c) => c.id));
    const hasCustodyStatusOrSupFilter = Boolean(
      filter?.supervisorName || (filter?.paymentStatus && filter.paymentStatus !== 'all')
    );

    const expenses = scope === 'direct'
      ? []
      : state.pettyCashExpenses.filter((e) => {
          if (filter && !matchesDateFilter(e.date, filter)) return false;
          if (hasCustodyStatusOrSupFilter && !allowedCustodyIds.has(e.custodyId)) return false;
          if (filter?.expenseCategory && localizeCategory(e.category, lang) !== localizeCategory(filter.expenseCategory, lang)) {
            return false;
          }
          return true;
        });

    const directExpenses = scope === 'custody' || filter?.supervisorName
      ? []
      : (state.directExpenses ?? []).filter((e) => {
          if (filter && !matchesDateFilter(e.date, filter)) return false;
          if (filter?.expenseCategory && localizeCategory(e.category, lang) !== localizeCategory(filter.expenseCategory, lang)) {
            return false;
          }
          return true;
        });

    const totalIssuedFiltered = round2(filteredCustodies.reduce((s, c) => s + c.issuedAmountInclVat, 0));
    const totalExpExcl = round2(expenses.reduce((s, e) => s + e.amountExclVat, 0));
    const totalExpIncl = round2(expenses.reduce((s, e) => s + expenseInclVat(e, vatRate), 0));
    const totalDirectExcl = round2(directExpenses.reduce((s, e) => s + e.amountExclVat, 0));
    const totalDirectIncl = round2(directExpenses.reduce((s, e) => s + expenseInclVat(e, vatRate), 0));
    const grandSpentIncl = round2(totalExpIncl + totalDirectIncl);
    const supervisors = (state.supervisors ?? []).filter(
      (s) => !filter?.supervisorName || s.name.trim() === filter.supervisorName.trim()
    );

    const tables: ReportDocumentTable[] = [];

    if (scope !== 'direct' && filteredCustodies.length > 0) {
      tables.push({
        title: isAr ? 'سجل العهد المصدرة' : 'Issued Custodies Ledger',
        columns: [
          { key: 'ref', label: isAr ? 'رقم العهدة' : 'Custody Ref', align: 'start' },
          { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
          { key: 'sup', label: isAr ? 'المشرف' : 'Supervisor', align: 'start' },
          { key: 'issued', label: isAr ? 'قيمة العهدة' : 'Issued', align: 'end', format: 'currency' },
          { key: 'spent', label: isAr ? 'المصروف' : 'Spent', align: 'end', format: 'currency' },
          { key: 'status', label: isAr ? 'الحالة' : 'Status', align: 'center' },
          { key: 'notes', label: isAr ? 'ملاحظات' : 'Notes', align: 'start' },
        ],
        rows: filteredCustodies.map((c) => {
          const sp = round2(
            state.pettyCashExpenses
              .filter((e) => e.custodyId === c.id)
              .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
          );
          return {
            ref: c.custodyRef,
            date: c.date,
            sup: c.supervisorName,
            issued: c.issuedAmountInclVat,
            spent: sp,
            status:
              c.status === 'Active'
                ? isAr ? 'نشطة' : 'Active'
                : c.status === 'Settled'
                ? isAr ? 'مصفاة' : 'Settled'
                : isAr ? 'مرحّلة' : 'Carried Forward',
            notes: c.notes || '—',
          };
        }),
        totalsRow: {
          ref: isAr ? 'الإجمالي' : 'Total',
          issued: totalIssuedFiltered,
          spent: totalExpIncl,
        },
      });
    }

    if (isSummary) {
      // Group all filtered expenses (custody + direct) by category
      const byCat = new Map<string, { count: number; excl: number; incl: number }>();
      for (const e of [...expenses, ...directExpenses]) {
        const cat = localizeCategory(e.category, lang);
        const amt = getExpenseAmounts(e, vatRate);
        const cur = byCat.get(cat) ?? { count: 0, excl: 0, incl: 0 };
        cur.count += 1;
        cur.excl = round2(cur.excl + amt.excl);
        cur.incl = round2(cur.incl + amt.incl);
        byCat.set(cat, cur);
      }
      if (byCat.size > 0) {
        tables.push({
          title: isAr ? 'ملخص المصروفات حسب التصنيف' : 'Expenses Summary by Category',
          columns: [
            { key: 'cat', label: isAr ? 'التصنيف' : 'Category', align: 'start' },
            { key: 'count', label: isAr ? 'العدد' : 'Count', align: 'end', format: 'number' },
            { key: 'excl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
            { key: 'incl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
          ],
          rows: [...byCat.entries()].map(([cat, v]) => ({ cat, ...v })),
          totalsRow: {
            cat: isAr ? 'الإجمالي' : 'Total',
            count: expenses.length + directExpenses.length,
            excl: round2(totalExpExcl + totalDirectExcl),
            incl: grandSpentIncl,
          },
        });
      }
    } else {
      if (scope !== 'direct' && expenses.length > 0) {
        tables.push({
          title: isAr ? 'تفصيل المصروفات النثرية' : 'Itemized Petty Cash Expenses',
          columns: [
            { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
            { key: 'custRef', label: isAr ? 'العهدة' : 'Custody', align: 'start' },
            { key: 'desc', label: isAr ? 'البيان' : 'Description', align: 'start' },
            { key: 'cat', label: isAr ? 'التصنيف' : 'Category', align: 'start' },
            { key: 'receipt', label: isAr ? 'الإيصال' : 'Receipt', align: 'start' },
            { key: 'excl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
            { key: 'incl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
          ],
          rows: expenses.map((e) => {
            const c = state.pettyCashCustodies.find((x) => x.id === e.custodyId);
            const amt = getExpenseAmounts(e, vatRate);
            return {
              date: e.date,
              custRef: c?.custodyRef ?? '—',
              desc: e.description,
              cat: localizeCategory(e.category, lang),
              receipt: e.receiptRef || '—',
              excl: amt.excl,
              incl: amt.incl,
            };
          }),
          totalsRow: {
            date: isAr ? 'الإجمالي' : 'Total',
            excl: totalExpExcl,
            incl: totalExpIncl,
          },
        });
      }

      if (scope !== 'direct' && supervisors.length > 0) {
        tables.push({
          title: isAr ? 'سجل المشرفين وتصفيات العهد' : 'Supervisors & Clearance Register',
          columns: [
            { key: 'name', label: isAr ? 'المشرف' : 'Supervisor', align: 'start' },
            { key: 'status', label: isAr ? 'الحالة' : 'Status', align: 'center' },
            { key: 'joined', label: isAr ? 'تاريخ التعيين' : 'Joined', align: 'start' },
            { key: 'cleared', label: isAr ? 'تاريخ التصفية' : 'Clearance Date', align: 'start' },
            { key: 'issued', label: isAr ? 'إجمالي العهد' : 'Total Custodies', align: 'end', format: 'currency' },
            { key: 'spent', label: isAr ? 'المصروف' : 'Spent', align: 'end', format: 'currency' },
            { key: 'notes', label: isAr ? 'ملاحظات' : 'Notes', align: 'start' },
          ],
          rows: supervisors.map((s) => {
            const supCusts = state.pettyCashCustodies.filter(
              (c) => c.supervisorName.trim() === s.name.trim()
            );
            const supCustIds = new Set(supCusts.map((c) => c.id));
            const supIssued = round2(supCusts.reduce((sum, c) => sum + c.issuedAmountInclVat, 0));
            const supSpent = round2(
              state.pettyCashExpenses
                .filter((e) => supCustIds.has(e.custodyId))
                .reduce((sum, e) => sum + expenseInclVat(e, vatRate), 0)
            );
            return {
              name: s.name,
              status:
                s.status === 'cleared'
                  ? isAr ? 'تم إخلاء الطرف نهائياً' : 'Final Clearance'
                  : s.status === 'preliminary_cleared'
                  ? isAr
                    ? `تصفية مبدئية (بذمته ${formatCurrency(s.outstandingDebtInclVat ?? 0, currency)})`
                    : `Preliminary (Owes ${formatCurrency(s.outstandingDebtInclVat ?? 0, currency)})`
                  : s.status === 'on_leave'
                  ? isAr ? 'في إجازة' : 'On Leave'
                  : isAr ? 'نشط' : 'Active',
              joined: s.joinedDate || '—',
              cleared: s.clearanceDate || '—',
              issued: supIssued,
              spent: supSpent,
              notes: s.notes || '—',
            };
          }),
        });
      }

      if (directExpenses.length > 0) {
        tables.push({
          title: isAr ? 'المصاريف المباشرة والإدارية والرواتب' : 'Direct, Admin & Overhead Expenses',
          columns: [
            { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
            { key: 'desc', label: isAr ? 'البيان' : 'Description', align: 'start' },
            { key: 'cat', label: isAr ? 'التصنيف' : 'Category', align: 'start' },
            { key: 'payee', label: isAr ? 'المستفيد' : 'Payee', align: 'start' },
            { key: 'receipt', label: isAr ? 'المرجع' : 'Ref', align: 'start' },
            { key: 'excl', label: isAr ? 'قبل الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
            { key: 'incl', label: isAr ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
          ],
          rows: directExpenses.map((e) => {
            const amt = getExpenseAmounts(e, vatRate);
            return {
              date: e.date,
              desc: e.description,
              cat: localizeCategory(e.category, lang),
              payee: e.payee || '—',
              receipt: e.receiptRef || '—',
              excl: amt.excl,
              incl: amt.incl,
            };
          }),
          totalsRow: {
            date: isAr ? 'الإجمالي' : 'Total',
            excl: totalDirectExcl,
            incl: totalDirectIncl,
          },
        });
      }
    }

    return {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      refNumber,
      kind,
      category: 'report',
      sourceTab,
      createdAt: new Date().toISOString(),
      issueDate,
      lang,
      title: isAr ? 'تقرير العهد والمصروفات المباشرة وتصفيات المشرفين' : 'Petty Cash, Direct Expenses & Clearances Report',
      subtitle: `${projectName} · ${state.projectInfo.quotationRef}`,
      currency,
      projectName,
      quotationRef: state.projectInfo.quotationRef,
      senderName,
      kpis: [
        { label: isAr ? 'إجمالي العهد المصدرة' : 'Total Issued', value: formatCurrency(totalIssuedFiltered, currency), tone: 'teal' },
        { label: isAr ? 'مصروفات العهد' : 'Custody Expenses', value: formatCurrency(totalExpIncl, currency) },
        { label: isAr ? 'المصاريف المباشرة والإدارية' : 'Direct & Admin Expenses', value: formatCurrency(totalDirectIncl, currency) },
        { label: isAr ? 'الرصيد النشط / المرحّل' : 'Active / Carried Balance', value: formatCurrency(summary.activeCustodyRemaining, currency), tone: summary.isOverPhaseLimit ? 'red' : 'emerald' },
      ],
      tables,
      grandTotalValue: grandSpentIncl > 0.01 ? grandSpentIncl : totalIssuedFiltered,
      grandTotalLabel:
        grandSpentIncl > 0.01
          ? isAr
            ? 'إجمالي المصروفات (العهد + المباشرة)'
            : 'Total Expenses (Custody + Direct)'
          : isAr
          ? 'إجمالي العهد المصدرة'
          : 'Total Custodies Issued',
      signatures: defaultSignatures(lang),
    };
  }

  // accounts_summary
  const contractorNames = getProjectPartnerNames(state, 'subcontractor').filter(
    (n) => !filter?.subcontractorName || n === filter.subcontractorName
  );
  const supplierNames = getProjectPartnerNames(state, 'supplier').filter(
    (n) => !filter?.supplierName || n === filter.supplierName
  );
  const supplies = computeSupplyMetrics(state).filter(
    (sm) => !filter || matchesDateFilter(sm.delivery.date, filter)
  );
  const rentals = computeEquipmentRentalMetrics(state).filter(
    (rm) => !filter || matchesDateFilter(rm.rental.startDate, filter)
  );
  const clientSummary = computeClientCollectionsSummary(state);

  const subRows = filter?.supplierName && !filter?.subcontractorName
    ? []
    : contractorNames
        .map((name) => {
          const earned = round2(
            state.progressMeasurements
              .filter(
                (p) =>
                  p.subcontractorName.trim() === name &&
                  (!filter || matchesDateFilter(p.date, filter)) &&
                  (!filter?.phaseName || p.phaseName === filter.phaseName)
              )
              .reduce((s, p) => s + getMeasurementPayable(state, p).incl, 0)
          );
          const paid = round2(
            (state.subcontractorPayments ?? [])
              .filter(
                (p) =>
                  p.subcontractorName.trim() === name &&
                  (!filter || matchesDateFilter(p.date, filter)) &&
                  (!filter?.phaseName || p.phaseName === filter.phaseName)
              )
              .reduce((s, p) => s + p.amountInclVat, 0)
          );
          return { name, earned, paid, balance: round2(earned - paid) };
        })
        .filter((r) => {
          if (!(r.earned > 0.01 || r.paid > 0.01 || Math.abs(r.balance) > 0.01)) return false;
          if (!matchesPaymentStatus(r.paid, Math.max(0, r.balance), filter?.paymentStatus)) return false;
          if (filter?.onlyAnomalies && Math.abs(r.balance) <= 0.01) return false;
          return true;
        });

  const supRows = filter?.subcontractorName && !filter?.supplierName
    ? []
    : supplierNames
        .map((name) => {
          const list = supplies.filter((sm) => sm.delivery.supplierName.trim() === name);
          const rentList = rentals.filter((rm) => rm.rental.lessorName.trim() === name);
          const billed = round2(
            list.reduce((s, sm) => s + sm.totalInclVat, 0) +
              rentList.reduce((s, rm) => s + rm.totalInclVat, 0)
          );
          const paid = round2(
            list.reduce((s, sm) => s + sm.paidAmountInclVat, 0) +
              rentList.reduce((s, rm) => s + rm.paidAmountInclVat, 0)
          );
          return { name, billed, paid, balance: round2(billed - paid) };
        })
        .filter((r) => {
          if (!(r.billed > 0.01 || r.paid > 0.01 || Math.abs(r.balance) > 0.01)) return false;
          if (!matchesPaymentStatus(r.paid, Math.max(0, r.balance), filter?.paymentStatus)) return false;
          if (filter?.onlyAnomalies && Math.abs(r.balance) <= 0.01) return false;
          return true;
        });

  const subDue = round2(subRows.reduce((s, r) => s + r.balance, 0));
  const supDue = round2(supRows.reduce((s, r) => s + r.balance, 0));
  const totalDue = round2(subDue + supDue);

  const accountTables: ReportDocumentTable[] = [];

  // Client collections overview table when not narrowed to a specific supplier/contractor
  if (!filter?.supplierName && !filter?.subcontractorName && (clientSummary.totalGrossInclVat > 0.01 || clientSummary.totalCollectedInclVat > 0.01)) {
    const clientPhases = clientSummary.phases.filter((ph) => {
      if (filter?.phaseName && ph.phaseName !== filter.phaseName) return false;
      if (!matchesPaymentStatus(ph.collectedInclVat, ph.remainingInclVat, filter?.paymentStatus)) return false;
      if (filter?.onlyAnomalies && ph.remainingInclVat <= 0.01) return false;
      return true;
    });
    if (clientPhases.length > 0) {
      accountTables.push({
        title: isAr ? 'تحصيلات المالك والمستخلصات' : 'Client Certificates & Collections',
        columns: [
          { key: 'phase', label: isAr ? 'المستخلص' : 'Certificate', align: 'start' },
          { key: 'billed', label: isAr ? 'قيمة المستخلص' : 'Certificate Value', align: 'end', format: 'currency' },
          { key: 'collected', label: isAr ? 'المحصّل' : 'Collected', align: 'end', format: 'currency' },
          { key: 'remaining', label: isAr ? 'المتبقي' : 'Remaining', align: 'end', format: 'currency' },
        ],
        rows: clientPhases.map((ph) => ({
          phase: ph.phaseName,
          billed: ph.netInclVat,
          collected: ph.collectedInclVat,
          remaining: ph.remainingInclVat,
        })),
        totalsRow: {
          phase: isAr ? 'الإجمالي' : 'Total',
          billed: round2(clientPhases.reduce((s, p) => s + p.netInclVat, 0)),
          collected: round2(clientPhases.reduce((s, p) => s + p.collectedInclVat, 0)),
          remaining: round2(clientPhases.reduce((s, p) => s + p.remainingInclVat, 0)),
        },
      });
    }
  }

  if (subRows.length > 0) {
    accountTables.push({
      title: isAr ? 'أرصدة مقاولي الباطن' : 'Subcontractor Balances',
      columns: [
        { key: 'name', label: isAr ? 'المقاول' : 'Subcontractor', align: 'start' },
        { key: 'earned', label: isAr ? 'المستحق' : 'Earned', align: 'end', format: 'currency' },
        { key: 'paid', label: isAr ? 'المدفوع' : 'Paid', align: 'end', format: 'currency' },
        { key: 'balance', label: isAr ? 'المتبقي' : 'Balance Due', align: 'end', format: 'currency' },
      ],
      rows: subRows,
      totalsRow: {
        name: isAr ? 'الإجمالي' : 'Total',
        earned: round2(subRows.reduce((s, r) => s + r.earned, 0)),
        paid: round2(subRows.reduce((s, r) => s + r.paid, 0)),
        balance: subDue,
      },
    });
  }
  if (supRows.length > 0) {
    accountTables.push({
      title: isAr ? 'أرصدة الموردين والمؤجّرين' : 'Supplier & Lessor Balances',
      columns: [
        { key: 'name', label: isAr ? 'المورد / المؤجّر' : 'Supplier / Lessor', align: 'start' },
        { key: 'billed', label: isAr ? 'الفواتير' : 'Billed', align: 'end', format: 'currency' },
        { key: 'paid', label: isAr ? 'المدفوع' : 'Paid', align: 'end', format: 'currency' },
        { key: 'balance', label: isAr ? 'المتبقي' : 'Balance Due', align: 'end', format: 'currency' },
      ],
      rows: supRows,
      totalsRow: {
        name: isAr ? 'الإجمالي' : 'Total',
        billed: round2(supRows.reduce((s, r) => s + r.billed, 0)),
        paid: round2(supRows.reduce((s, r) => s + r.paid, 0)),
        balance: supDue,
      },
    });
  }

  const hasReceivableFromParties =
    subRows.some((r) => r.balance < -0.01) || supRows.some((r) => r.balance < -0.01);

  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    refNumber,
    kind: 'accounts_summary',
    category: 'report',
    sourceTab,
    createdAt: new Date().toISOString(),
    issueDate,
    lang,
    title: isAr ? 'ملخص حسابات المالك والمقاولين والموردين' : 'Client, Subcontractors & Suppliers Accounts Summary',
    subtitle: `${projectName} · ${state.projectInfo.quotationRef}`,
    currency,
    projectName,
    quotationRef: state.projectInfo.quotationRef,
    senderName,
    companyDetails: extractCompanyDetails(state, lang),
    paymentBankDetails: hasReceivableFromParties
      ? extractBankDetails(state, { transferRef: refNumber })
      : undefined,
    kpis: [
      {
        label: isAr ? 'المحصّل من المالك' : 'Collected from Client',
        value: formatCurrency(clientSummary.totalCollectedInclVat, currency),
        tone: clientSummary.totalRemainingInclVat <= 0.01 ? 'emerald' : 'teal',
      },
      { label: isAr ? 'ذمم المقاولين المتبقية' : 'Subcontractors Due', value: formatCurrency(subDue, currency), tone: subDue > 0 ? 'amber' : 'emerald' },
      { label: isAr ? 'ذمم الموردين المتبقية' : 'Suppliers Due', value: formatCurrency(supDue, currency), tone: supDue > 0 ? 'amber' : 'emerald' },
      { label: isAr ? 'إجمالي الالتزامات المتبقية' : 'Total Payables Due', value: formatCurrency(totalDue, currency), tone: totalDue > 0 ? 'red' : 'emerald' },
    ],
    tables: accountTables,
    grandTotalValue: totalDue,
    grandTotalLabel: isAr ? 'إجمالي الأرصدة المستحقة' : 'Total Outstanding Payables',
    amountInWords: totalDue > 0.01 ? amountToWords(totalDue, currency, lang) : undefined,
    signatures: defaultSignatures(lang),
  };
}

// =============================================================================
// 5. SUPERVISOR CLEARANCE CERTIFICATE (محضر تصفية مشرف وإخلاء طرف عهدة)
// =============================================================================

export function buildSupervisorClearanceDocument(
  state: ProjectState,
  lang: Language,
  supervisor: SiteSupervisor,
  refNumber: string,
  opts?: {
    clearanceStage?: 'preliminary' | 'final';
    outstandingDebtInclVat?: number;
    transferToSupervisorName?: string;
    clearanceDate?: string;
    settledAmountInclVat?: number;
    notes?: string;
    id?: string;
    isLiveSynced?: boolean;
  }
): ReportDocumentData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const projectName = isAr ? state.projectInfo.projectNameAr : state.projectInfo.projectNameEn;
  const senderName = defaultSenderName(state, lang);
  const supName = supervisor.name.trim();

  const supCustodies = state.pettyCashCustodies.filter(
    (c) => c.supervisorName.trim() === supName
  );
  const supCustIds = new Set(supCustodies.map((c) => c.id));
  const supExpenses = state.pettyCashExpenses.filter((e) => supCustIds.has(e.custodyId));

  const totalIssued = round2(supCustodies.reduce((s, c) => s + c.issuedAmountInclVat, 0));
  const totalSpent = round2(supExpenses.reduce((s, e) => s + expenseInclVat(e, vatRate), 0));
  const computedRemainder = round2(Math.max(0, totalIssued - totalSpent));

  const stage: 'preliminary' | 'final' =
    opts?.clearanceStage ||
    supervisor.clearanceStage ||
    (supervisor.status === 'preliminary_cleared' ? 'preliminary' : 'final');

  const outstandingDebt =
    stage === 'preliminary'
      ? round2(
          opts?.outstandingDebtInclVat ??
            supervisor.outstandingDebtInclVat ??
            computedRemainder
        )
      : 0;

  const isPreliminary = stage === 'preliminary' || outstandingDebt > 0.01;
  const clearanceDate =
    opts?.clearanceDate ||
    (isPreliminary ? supervisor.clearanceDate : supervisor.finalClearanceDate || supervisor.clearanceDate) ||
    todayLocal();

  const transferTo =
    opts?.transferToSupervisorName?.trim() || supervisor.transferredToSupervisor?.trim();
  const settledCashAmount = isPreliminary
    ? 0
    : round2(
        opts?.settledAmountInclVat ??
          (transferTo ? supervisor.transferredAmountInclVat : supervisor.returnedAmountInclVat) ??
          computedRemainder
      );
  const gmName = state.companyProfile?.generalManager?.trim() || undefined;

  const tables: ReportDocumentTable[] = [
    {
      title: isAr
        ? isPreliminary
          ? 'بيان العهد محل الجرد والمراجعة (تصفية مبدئية)'
          : 'ملخص العهد المصفّاة والمُخلى طرفها نهائياً'
        : isPreliminary
        ? 'Audited Custodies Breakdown (Preliminary Statement)'
        : 'Cleared & Settled Supervisor Custodies Summary',
      columns: [
        { key: 'ref', label: isAr ? 'رقم العهدة' : 'Custody Ref', align: 'start' },
        { key: 'date', label: isAr ? 'تاريخ الصرف' : 'Issue Date', align: 'start' },
        { key: 'issued', label: isAr ? 'قيمة العهدة' : 'Issued', align: 'end', format: 'currency' },
        { key: 'spent', label: isAr ? 'المصروف المعتمد' : 'Approved Spend', align: 'end', format: 'currency' },
        {
          key: 'balance',
          label: isPreliminary
            ? isAr
              ? 'المتبقي بذمة المشرف'
              : 'Balance Owed'
            : isAr
            ? 'المُسلَّم / المعاد للخزينة'
            : 'Returned / Handed Over',
          align: 'end',
          format: 'currency',
        },
        { key: 'notes', label: isAr ? 'البيان' : 'Details', align: 'start' },
      ],
      rows:
        supCustodies.length > 0
          ? supCustodies.map((c) => {
              const sp = round2(
                supExpenses
                  .filter((e) => e.custodyId === c.id)
                  .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
              );
              const bal = round2(Math.max(0, c.issuedAmountInclVat - sp));
              return {
                ref: c.custodyRef,
                date: c.date,
                issued: c.issuedAmountInclVat,
                spent: sp,
                balance: bal,
                notes: c.notes || '—',
              };
            })
          : [
              {
                ref: '—',
                date: clearanceDate,
                issued: 0,
                spent: 0,
                balance: 0,
                notes: isAr ? 'لا توجد عهد مالية مسجلة على المشرف' : 'No custodies issued to supervisor',
              },
            ],
      totalsRow: {
        ref: isAr ? 'الإجمالي' : 'Total',
        issued: totalIssued,
        spent: totalSpent,
        balance: isPreliminary ? outstandingDebt : settledCashAmount,
      },
    },
  ];

  if (supExpenses.length > 0) {
    tables.push({
      title: isAr ? 'تفصيل المصروفات المقدمة من المشرف' : 'Itemized Expenses Submitted by Supervisor',
      columns: [
        { key: 'date', label: isAr ? 'التاريخ' : 'Date', align: 'start' },
        { key: 'desc', label: isAr ? 'البيان' : 'Description', align: 'start' },
        { key: 'cat', label: isAr ? 'التصنيف' : 'Category', align: 'start' },
        { key: 'receipt', label: isAr ? 'رقم الإيصال' : 'Receipt #', align: 'start' },
        { key: 'incl', label: isAr ? 'المبلغ الإجمالي' : 'Total Amount', align: 'end', format: 'currency' },
      ],
      rows: supExpenses.map((e) => ({
        date: e.date,
        desc: e.description,
        cat: localizeCategory(e.category, lang),
        receipt: e.receiptRef || '—',
        incl: expenseInclVat(e, vatRate),
      })),
      totalsRow: {
        date: isAr ? 'الإجمالي' : 'Total',
        incl: totalSpent,
      },
    });
  }

  const title = isPreliminary
    ? isAr
      ? `محضر تصفية عهدة مبدئي (عليه ذمة مالية — غير مُخلٍ للطرف) — ${supName}`
      : `Preliminary Custody Statement (Balance Owed — Not a Clearance) — ${supName}`
    : isAr
    ? `محضر تصفية نهائي وإخلاء طرف عهدة — ${supName}`
    : `Final Custody Clearance & Release Certificate — ${supName}`;

  const letterSalutation = isPreliminary
    ? isAr
      ? `محضر جرد وتصفية مبدئي وإثبات ذمة مالية على السيد / ${supName}`
      : `Preliminary Custody Audit & Balance Due Notice — ${supName}`
    : isAr
    ? `محضر تصفية نهائي وإخلاء طرف عهدة للسيد / ${supName}`
    : `Final Custody Clearance & Release Certificate — ${supName}`;

  const letterIntro = isPreliminary
    ? isAr
      ? `نقر بأنه تم بتاريخ ${clearanceDate} جرد ومراجعة كافة العهد والمصروفات المسجلة على المشرف «${supName}» بمشروع «${projectName}»، وتبيّن وجود رصيد نقدي متبقٍ لا يزال في ذمته المالية لصالح الشركة وقدره ${formatCurrency(outstandingDebt, currency)} (${amountToWords(outstandingDebt, currency, lang)}). ويُعد هذا المحضر مبدئياً لإثبات المبلغ المستحق في ذمة الموظف فقط، ولا يُعتبر إخلاء طرف أو براءة ذمة إلا بعد سداد كامل المبلغ وإصدار محضر التصفية النهائي.`
      : `This certifies that on ${clearanceDate}, all custodies and expenses under supervisor "${supName}" on project "${projectName}" were audited, showing an outstanding cash balance of ${formatCurrency(outstandingDebt, currency)} still owed to the company. This is a PRELIMINARY statement only and does NOT constitute a custody clearance or release of liability until full repayment and issuance of the Final Clearance Certificate.`
    : isAr
    ? transferTo && settledCashAmount > 0.01
      ? `نقر بأنه تم بتاريخ ${clearanceDate} مراجعة وتصفية كافة العهد والمصروفات المسجلة بذمة المشرف «${supName}» بمشروع «${projectName}»، وتم استلام وتسليم صافي الرصيد المتبقي وقدره ${formatCurrency(settledCashAmount, currency)} فعلياً إلى المشرف البديل «${transferTo}»، وبذلك تصفّرت ذمة المذكور بالكامل (0.00 ${currency}) وتم إخلاء طرفه نهائياً من عهدة المشروع.`
      : settledCashAmount > 0.01
      ? `نقر بأنه تم بتاريخ ${clearanceDate} مراجعة وتصفية كافة العهد والمصروفات المسجلة بذمة المشرف «${supName}» بمشروع «${projectName}»، وقد قام المذكور بتوريد وإعادة صافي الرصيد المتبقي وقدره ${formatCurrency(settledCashAmount, currency)} فعلياً إلى الخزينة قبل إصدار هذا المحضر، وبذلك تصفّرت ذمته المالية بالكامل (0.00 ${currency}) وتم إخلاء طرفه نهائياً من عهدة المشروع.`
      : `نقر بأنه تم بتاريخ ${clearanceDate} مراجعة وتصفية كافة العهد والمصروفات المسجلة بذمة المشرف «${supName}» بمشروع «${projectName}»، واتضح مطابقة المصروفات لقيمة العهد بالكامل دون أي مبالغ متبقية (0.00 ${currency})، وبذلك تم إخلاء طرفه نهائياً من عهدة المشروع.`
    : transferTo && settledCashAmount > 0.01
    ? `This certifies that on ${clearanceDate}, all custodies under "${supName}" on project "${projectName}" were reconciled and the remaining balance of ${formatCurrency(settledCashAmount, currency)} was physically handed over to "${transferTo}". The supervisor's custody balance is now 0.00 and full clearance is granted.`
    : settledCashAmount > 0.01
    ? `This certifies that on ${clearanceDate}, all custodies under "${supName}" on project "${projectName}" were reconciled and the remaining balance of ${formatCurrency(settledCashAmount, currency)} was physically returned to company treasury. The supervisor's balance is now 0.00 and full clearance is granted.`
    : `This certifies that on ${clearanceDate}, all custodies under "${supName}" on project "${projectName}" were reconciled with zero remaining balance (0.00). Full custody clearance is hereby granted.`;

  const letterClosing = isPreliminary
    ? isAr
      ? 'تنبيه هام: يبقى هذا المحضر مبدئياً ويبقى المبلغ الموضح أعلاه في ذمة الموظف لحين سداده للخزينة أو تسليمه رسمياً وإصدار محضر التصفية النهائي وإخلاء الطرف.'
      : 'Important Notice: This document is preliminary only. The stated amount remains owed by the employee until repaid and replaced by a Final Clearance Certificate.'
    : isAr
    ? 'وبناءً عليه تم اعتماد هذا المحضر النهائي لإخلاء طرف المذكور من العهدة وحفظه ضمن أرشيف المشروع.'
    : 'Accordingly, this Final Clearance Certificate is approved and archived for project records.';

  const kpis: ReportDocumentData['kpis'] = isPreliminary
    ? [
        { label: isAr ? 'إجمالي العهد المستلمة' : 'Total Custodies Issued', value: formatCurrency(totalIssued, currency) },
        { label: isAr ? 'إجمالي المصروفات المعتمدة' : 'Approved Expenses', value: formatCurrency(totalSpent, currency), tone: 'teal' },
        {
          label: isAr ? 'المبلغ المتبقي في ذمة المشرف' : 'Balance Still Owed',
          value: formatCurrency(outstandingDebt, currency),
          tone: 'red',
        },
        {
          label: isAr ? 'حالة إخلاء الطرف' : 'Clearance Status',
          value: isAr ? 'مبدئي — لم يُخلَ طرفه' : 'Preliminary — Not Cleared',
          tone: 'amber',
        },
      ]
    : [
        { label: isAr ? 'إجمالي العهد المستلمة' : 'Total Custodies Issued', value: formatCurrency(totalIssued, currency) },
        { label: isAr ? 'إجمالي المصروفات المعتمدة' : 'Approved Expenses', value: formatCurrency(totalSpent, currency), tone: 'teal' },
        {
          label: transferTo
            ? isAr
              ? `المسلَّم فعلياً إلى ${transferTo}`
              : `Handed Over to ${transferTo}`
            : isAr
            ? 'المعاد فعلياً للخزينة'
            : 'Returned to Treasury',
          value: formatCurrency(settledCashAmount, currency),
          tone: 'emerald',
        },
        {
          label: isAr ? 'الرصيد المتبقي في الذمة' : 'Remaining Liability',
          value: isAr ? `0.00 ${currency} (مصفّرة)` : `0.00 ${currency} (Cleared)`,
          tone: 'emerald',
        },
      ];

  return {
    id: opts?.id || `doc-clr-${stage}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    refNumber,
    kind: 'supervisor_clearance',
    category: 'letter',
    financialDirection: 'internal',
    sourceTab: 'pettyCash',
    createdAt: new Date().toISOString(),
    issueDate: clearanceDate,
    isLiveSynced: opts?.isLiveSynced,
    lang,
    title,
    subtitle: `${projectName} · ${state.projectInfo.quotationRef}`,
    currency,
    projectName,
    quotationRef: state.projectInfo.quotationRef,
    senderName,
    companyDetails: extractCompanyDetails(state, lang),
    paymentBankDetails:
      isPreliminary && outstandingDebt > 0.01
        ? extractBankDetails(state, { transferRef: refNumber })
        : undefined,
    recipientName: supName,
    recipientMeta: [supervisor.roleTitle, supervisor.mobile].filter(Boolean).join(' · ') || undefined,
    letterSalutation,
    letterIntro,
    letterClosing,
    kpis,
    tables,
    grandTotalValue: isPreliminary ? outstandingDebt : 0,
    grandTotalLabel: isPreliminary
      ? isAr
        ? 'المبلغ المتبقي في ذمة المشرف (مستحق السداد للشركة)'
        : 'Outstanding Balance Owed by Supervisor'
      : isAr
      ? 'الرصيد المتبقي في ذمة المشرف بعد التصفية النهائية'
      : 'Remaining Balance After Final Clearance',
    amountInWords: isPreliminary
      ? amountToWords(outstandingDebt, currency, lang)
      : isAr
      ? 'صفر — تم إخلاء الطرف وتصفير الذمة بالكامل'
      : 'Zero — Fully Settled & Cleared',
    notes: opts?.notes || supervisor.notes || undefined,
    signatures: isAr
      ? [
          { role: isPreliminary ? 'توقيع المشرف (المُقرّ بالذمة)' : 'المشرف المُخلى طرفه', name: supName },
          { role: transferTo && !isPreliminary ? 'المشرف المستلم / المحاسب' : 'المحاسب / أمين الصندوق', name: !isPreliminary ? transferTo || undefined : undefined },
          { role: 'المدير العام', name: gmName },
        ]
      : [
          { role: isPreliminary ? 'Supervisor (Acknowledging Balance)' : 'Cleared Supervisor', name: supName },
          { role: transferTo && !isPreliminary ? 'Receiving Supervisor / Accountant' : 'Accountant / Cashier', name: !isPreliminary ? transferTo || undefined : undefined },
          { role: 'General Manager', name: gmName },
        ],
  };
}

// =============================================================================
// 6. REAL-TIME LIVE SYNCED REPORTS GENERATOR (الربط الفوري للتقارير)
// =============================================================================

function latestDate(dates: Array<string | undefined>, fallback: string): string {
  const valid = dates.filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d)));
  if (valid.length === 0) return fallback;
  return valid.sort().at(-1) || fallback;
}

export function buildLiveProjectReports(
  state: ProjectState,
  lang: Language,
  archivedReports: ReportDocumentData[]
): ReportDocumentData[] {
  const today = todayLocal();
  const liveDocs: ReportDocumentData[] = [];

  // 1. Live Supervisor Clearance Certificates for any preliminary or final cleared supervisor not yet archived
  const clearedSupervisors = (state.supervisors ?? []).filter(
    (s) => s.status === 'cleared' || s.status === 'preliminary_cleared'
  );
  clearedSupervisors.forEach((sup, idx) => {
    const isPrelim = sup.status === 'preliminary_cleared';
    const expectedId = isPrelim ? `doc-clr-prelim-${sup.id}` : `doc-clr-final-${sup.id}`;
    const alreadyArchived = archivedReports.some(
      (r) =>
        r.kind === 'supervisor_clearance' &&
        (r.id === expectedId ||
          r.id === `doc-clr-${sup.id}` ||
          (r.recipientName?.trim() === sup.name.trim() &&
            ((isPrelim && (r.grandTotalValue ?? 0) > 0.01) ||
              (!isPrelim && (r.grandTotalValue ?? 0) <= 0.01))))
    );
    if (!alreadyArchived) {
      const dateStr = (isPrelim ? sup.clearanceDate : sup.finalClearanceDate || sup.clearanceDate) || today;
      const refNo = `TXN-${formatSerialDateStamp(dateStr)}-${String(idx + 1).padStart(4, '0')}`;
      liveDocs.push(
        buildSupervisorClearanceDocument(state, lang, sup, refNo, {
          id: `live-clearance-${isPrelim ? 'prelim' : 'final'}-${sup.id}`,
          clearanceStage: isPrelim ? 'preliminary' : 'final',
          clearanceDate: dateStr,
          isLiveSynced: true,
        })
      );
    }
  });

  // 2. Live Petty Cash, Direct Expenses & Clearances Report (only when financial value > 0)
  const pcSummary = computePettyCashSummary(state);
  const directExpList = state.directExpenses ?? [];
  if (pcSummary.totalIssuedInclVat > 0.01 || pcSummary.totalSpentInclVat > 0.01 || directExpList.length > 0) {
    const pcDate = latestDate(
      [
        ...state.pettyCashCustodies.map((c) => c.settlementDate || c.date),
        ...state.pettyCashExpenses.map((e) => e.date),
        ...directExpList.map((e) => e.date),
        ...clearedSupervisors.map((s) => s.clearanceDate),
      ],
      today
    );
    const doc = buildModuleReportDocument(
      state,
      lang,
      'petty_cash_report',
      'pettyCash',
      `TXN-${formatSerialDateStamp(pcDate)}-LIVE`
    );
    if ((doc.grandTotalValue ?? 0) > 0.01) {
      liveDocs.push({
        ...doc,
        id: 'live-petty-cash',
        issueDate: pcDate,
        isLiveSynced: true,
      });
    }
  }

  // 3. Live Site Progress Report (only when financial value > 0)
  if (state.progressMeasurements.length > 0) {
    const prgDate = latestDate(
      state.progressMeasurements.map((m) => m.date),
      today
    );
    const doc = buildModuleReportDocument(
      state,
      lang,
      'progress_report',
      'progress',
      `PRG-${formatSerialDateStamp(prgDate)}-LIVE`
    );
    if ((doc.grandTotalValue ?? 0) > 0.01) {
      liveDocs.push({
        ...doc,
        id: 'live-progress',
        issueDate: prgDate,
        isLiveSynced: true,
      });
    }
  }

  // 4. Live Materials & Equipment Supply Report (only when financial value > 0)
  if (state.supplyDeliveries.length > 0 || (state.equipmentRentals ?? []).length > 0) {
    const supDate = latestDate(
      [
        ...state.supplyDeliveries.map((d) => d.date),
        ...(state.equipmentRentals ?? []).map((r) => r.returnDate || r.startDate),
      ],
      today
    );
    const doc = buildModuleReportDocument(
      state,
      lang,
      'supply_ledger',
      'supply',
      `SUP-${formatSerialDateStamp(supDate)}-LIVE`
    );
    if ((doc.grandTotalValue ?? 0) > 0.01) {
      liveDocs.push({
        ...doc,
        id: 'live-supply',
        issueDate: supDate,
        isLiveSynced: true,
      });
    }
  }

  // 5. Live Accounts Summary Report (only when outstanding payables > 0)
  const hasAccountsActivity =
    state.progressMeasurements.length > 0 ||
    (state.subcontractorPayments ?? []).length > 0 ||
    state.supplyDeliveries.length > 0 ||
    (state.equipmentRentals ?? []).length > 0;
  if (hasAccountsActivity) {
    const accDate = latestDate(
      [
        ...state.progressMeasurements.map((m) => m.date),
        ...(state.subcontractorPayments ?? []).map((p) => p.date),
        ...state.supplyDeliveries.map((d) => d.date),
        ...(state.equipmentRentals ?? []).map((r) => r.returnDate || r.startDate),
      ],
      today
    );
    const doc = buildModuleReportDocument(
      state,
      lang,
      'accounts_summary',
      'accounts',
      `RPT-${formatSerialDateStamp(accDate)}-LIVE`
    );
    if ((doc.grandTotalValue ?? 0) > 0.01) {
      liveDocs.push({
        ...doc,
        id: 'live-accounts',
        issueDate: accDate,
        isLiveSynced: true,
      });
    }
  }

  // 6. Live BOQ & Profitability Report (only when contract value > 0)
  const boqTotalSell = round2(
    state.boqItems.reduce((s, b) => s + lineAmounts(b.contractQty, b.sellRateExclVat, state.projectInfo.vatRate ?? 0.15).excl, 0)
  );
  if (boqTotalSell > 0.01) {
    const doc = buildModuleReportDocument(
      state,
      lang,
      'boq_profitability',
      'boq',
      `RPT-${formatSerialDateStamp(today)}-LIVE`
    );
    liveDocs.push({
      ...doc,
      id: 'live-boq',
      issueDate: today,
      isLiveSynced: true,
    });
  }

  return liveDocs;
}

