import { BoqItem, LaborSplit, Language, MaterialRecipeItem, ProjectState, RentalRateType } from '../types';
import {
  computeAllBoqMetrics,
  computeBoqItemMetrics,
  computeBudgetControlSummary,
  syncAutoLaborRates,
  computeEquipmentRentalMetrics,
  computePettyCashSummary,
  computeSupplyMetrics,
  expenseInclVat,
  formatCurrency,
  formatNumber,
  getEffectiveBudgetPolicy,
  getPartnerVatRate,
  getSubcontractorPayableFactor,
  getSubcontractorRateForItem,
  round2,
  VAT_RATE_DEFAULT,
  formatUnitPrice,
  lineAmounts,
} from './calculations';
import { todayLocal } from './date';

export type ImpactTone = 'default' | 'teal' | 'emerald' | 'amber' | 'red';

export interface ImpactMetricRow {
  label: string;
  before: string;
  after: string;
  deltaLabel?: string;
  tone?: ImpactTone;
}

export interface ImpactPreviewResult {
  title: string;
  subtitle: string;
  metrics: ImpactMetricRow[];
  status: 'safe' | 'warning' | 'critical';
  warningMessage?: string;
}

export function computeProgressImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    boqItemId: string;
    subcontractorName: string;
    newlyExecutedQty: number;
  }
): ImpactPreviewResult | null {
  const boq = state.boqItems.find((b) => b.id === input.boqItemId);
  if (!boq) return null;

  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const currency = state.projectInfo.currency || 'SAR';
  const newQty = Math.max(0, Number(input.newlyExecutedQty) || 0);
  const contractor = (input.subcontractorName || boq.laborSubcontractorName || '').trim();

  const boqMetric = computeAllBoqMetrics(state).find((m) => m.boqItem.id === boq.id);
  const beforeExecuted = boqMetric?.cumulativeExecutedQty ?? 0;
  const afterExecuted = round2(beforeExecuted + newQty);

  const beforePct = boqMetric?.completionPct ?? 0;
  const afterPct =
    boq.contractQty > 0
      ? round2(Math.min(100, (afterExecuted / boq.contractQty) * 100))
      : 0;
  const rawAfterPct =
    boq.contractQty > 0 ? round2((afterExecuted / boq.contractQty) * 100) : 0;

  const beforeRemaining = round2(Math.max(0, boq.contractQty - beforeExecuted));
  const afterRemaining = round2(boq.contractQty - afterExecuted);

  // Contractor net balance across the whole project
  const unitRate = getSubcontractorRateForItem(boq, contractor);
  const contractorVat = getPartnerVatRate(state, 'subcontractor', contractor);
  const newlyEarnedIncl = round2(newQty * unitRate * (1 + contractorVat));

  let beforeEarnedIncl = 0;
  for (const pm of state.progressMeasurements) {
    if (pm.subcontractorName.trim() !== contractor) continue;
    const item = state.boqItems.find((b) => b.id === pm.boqItemId);
    const rate = item ? getSubcontractorRateForItem(item, contractor) : 0;
    beforeEarnedIncl = round2(beforeEarnedIncl + pm.newlyExecutedQty * rate * (1 + contractorVat));
  }
  const beforePaidIncl = round2(
    (state.subcontractorPayments ?? [])
      .filter((p) => p.subcontractorName.trim() === contractor)
      .reduce((s, p) => s + p.amountInclVat, 0)
  );
  const beforeBalanceDue = round2(beforeEarnedIncl - beforePaidIncl);
  const afterBalanceDue = round2(beforeBalanceDue + newlyEarnedIncl);

  // Check split allocation overflow if laborSplits exist
  let splitExceededMsg: string | undefined;
  if (boq.laborSplits && boq.laborSplits.length > 0 && contractor) {
    const split = boq.laborSplits.find((sp) => sp.subcontractorName.trim() === contractor);
    if (split) {
      const prevContractorQty = round2(
        state.progressMeasurements
          .filter((p) => p.boqItemId === boq.id && p.subcontractorName.trim() === contractor)
          .reduce((s, p) => s + p.newlyExecutedQty, 0)
      );
      if (prevContractorQty + newQty > split.allocatedQty + 0.01) {
        splitExceededMsg =
          lang === 'ar'
            ? `كمية المقاول (${formatNumber(prevContractorQty + newQty)} ${boq.unit}) تتجاوز حصته المسندة (${formatNumber(split.allocatedQty)} ${boq.unit}).`
            : `Contractor qty (${formatNumber(prevContractorQty + newQty)} ${boq.unit}) exceeds allocated split (${formatNumber(split.allocatedQty)} ${boq.unit}).`;
      }
    }
  }

  const isOverContract = boq.contractQty > 0 && afterExecuted > boq.contractQty + 0.01;
  let status: ImpactPreviewResult['status'] = 'safe';
  const warnings: string[] = [];

  if (isOverContract) {
    status = 'critical';
    warnings.push(
      lang === 'ar'
        ? `المنجز التراكمي (${formatNumber(afterExecuted)} ${boq.unit}) يتجاوز كمية العقد (${formatNumber(boq.contractQty)} ${boq.unit}).`
        : `Cumulative executed (${formatNumber(afterExecuted)} ${boq.unit}) exceeds contract qty (${formatNumber(boq.contractQty)} ${boq.unit}).`
    );
  }
  if (splitExceededMsg) {
    if (status === 'safe') status = 'warning';
    warnings.push(splitExceededMsg);
  }

  return {
    title: `${boq.itemCode} — ${lang === 'ar' ? boq.descriptionAr : boq.descriptionEn}`,
    subtitle:
      lang === 'ar'
        ? `المقاول: ${contractor || 'غير محدد'} · فئة المصنعية ${formatCurrency(unitRate, currency)}/${boq.unit}`
        : `Subcontractor: ${contractor || 'Unassigned'} · Rate ${formatCurrency(unitRate, currency)}/${boq.unit}`,
    status,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'نسبة الإنجاز' : 'Item Progress',
        before: `${beforePct}%`,
        after: `${rawAfterPct > 100 ? rawAfterPct : afterPct}%`,
        deltaLabel:
          newQty > 0 && boq.contractQty > 0
            ? `+${round2((newQty / boq.contractQty) * 100)}%`
            : undefined,
        tone: isOverContract ? 'red' : newQty > 0 ? 'teal' : 'default',
      },
      {
        label: lang === 'ar' ? 'الكمية المتبقية' : 'Remaining Qty',
        before: `${formatNumber(beforeRemaining)} ${boq.unit}`,
        after: `${formatNumber(afterRemaining)} ${boq.unit}`,
        deltaLabel: newQty > 0 ? `-${formatNumber(newQty)} ${boq.unit}` : undefined,
        tone: isOverContract ? 'red' : 'default',
      },
      {
        label: lang === 'ar' ? 'رصيد المقاول' : 'Contractor Balance',
        before: formatCurrency(beforeBalanceDue, currency),
        after: formatCurrency(afterBalanceDue, currency),
        deltaLabel:
          newlyEarnedIncl > 0 ? `+${formatCurrency(newlyEarnedIncl, currency)}` : undefined,
        tone: newlyEarnedIncl > 0 ? 'emerald' : 'default',
      },
    ],
  };
}

export function computeContractorPaymentImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    subcontractorName: string;
    amountInclVat: number;
    boqItemId?: string;
    editingPaymentId?: string | null;
  }
): ImpactPreviewResult | null {
  const contractor = input.subcontractorName.trim();
  if (!contractor) return null;

  const currency = state.projectInfo.currency || 'SAR';
  const paymentAmount = Math.max(0, Number(input.amountInclVat) || 0);
  const selectedBoq = input.boqItemId
    ? state.boqItems.find((b) => b.id === input.boqItemId)
    : undefined;

  const contractorVat = getPartnerVatRate(state, 'subcontractor', contractor);
  let earnedIncl = 0;
  let itemEarnedIncl = 0;
  let itemExecutedQty = 0;
  for (const pm of state.progressMeasurements) {
    if (pm.subcontractorName.trim() !== contractor) continue;
    const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
    const rate = boq ? getSubcontractorRateForItem(boq, contractor) : 0;
    const rowIncl = round2(pm.newlyExecutedQty * rate * (1 + contractorVat));
    earnedIncl = round2(earnedIncl + rowIncl);
    if (selectedBoq && pm.boqItemId === selectedBoq.id) {
      itemEarnedIncl = round2(itemEarnedIncl + rowIncl);
      itemExecutedQty = round2(itemExecutedQty + pm.newlyExecutedQty);
    }
  }
  // Retention withheld from the contractor is not payable yet
  const payableFactor = getSubcontractorPayableFactor(state);
  earnedIncl = round2(earnedIncl * payableFactor);
  itemEarnedIncl = round2(itemEarnedIncl * payableFactor);

  const allContractorPayments = (state.subcontractorPayments ?? []).filter(
    (p) => p.subcontractorName.trim() === contractor && p.id !== input.editingPaymentId
  );

  const beforePaid = round2(allContractorPayments.reduce((s, p) => s + p.amountInclVat, 0));
  const afterPaid = round2(beforePaid + paymentAmount);
  const beforeDue = round2(earnedIncl - beforePaid);
  const afterDue = round2(earnedIncl - afterPaid);

  const beforePayRatio = earnedIncl > 0 ? round2((beforePaid / earnedIncl) * 100) : 0;
  const afterPayRatio = earnedIncl > 0 ? round2((afterPaid / earnedIncl) * 100) : 0;

  if (selectedBoq) {
    const itemDesc =
      (lang === 'ar' ? selectedBoq.descriptionAr : selectedBoq.descriptionEn) || selectedBoq.itemCode;
    const itemBeforePaid = round2(
      allContractorPayments
        .filter((p) => p.boqItemId === selectedBoq.id)
        .reduce((s, p) => s + p.amountInclVat, 0)
    );
    const itemAfterPaid = round2(itemBeforePaid + paymentAmount);
    const itemBeforeDue = round2(itemEarnedIncl - itemBeforePaid);
    const itemAfterDue = round2(itemEarnedIncl - itemAfterPaid);

    const isItemOverpaid = itemAfterDue < -0.05;
    const isOverallOverpaid = afterDue < -0.05;
    const status: ImpactPreviewResult['status'] =
      isItemOverpaid || isOverallOverpaid ? 'warning' : 'safe';

    const warningMessage = isItemOverpaid
      ? lang === 'ar'
        ? `مبلغ الدفعة يتجاوز المتبقي على هذا البند بمقدار ${formatCurrency(Math.abs(itemAfterDue), currency)} (دفعة مقدمة على البند).`
        : `Payment exceeds this item's remaining due by ${formatCurrency(Math.abs(itemAfterDue), currency)} (advance on item).`
      : isOverallOverpaid
      ? lang === 'ar'
        ? `إجمالي المدفوع للمقاول سيتجاوز مستحقاته الكلية بمقدار ${formatCurrency(Math.abs(afterDue), currency)}.`
        : `Total paid to contractor will exceed overall earned work by ${formatCurrency(Math.abs(afterDue), currency)}.`
      : undefined;

    return {
      title: `${itemDesc}`,
      subtitle:
        lang === 'ar'
          ? `${contractor} · المنجز: ${formatNumber(itemExecutedQty)} ${selectedBoq.unit} (${formatCurrency(itemEarnedIncl, currency)})`
          : `${contractor} · Executed: ${formatNumber(itemExecutedQty)} ${selectedBoq.unit} (${formatCurrency(itemEarnedIncl, currency)})`,
      status,
      warningMessage,
      metrics: [
        {
          label: lang === 'ar' ? 'المدفوع على هذا البند' : 'Paid on Selected Item',
          before: formatCurrency(itemBeforePaid, currency),
          after: formatCurrency(itemAfterPaid, currency),
          deltaLabel: paymentAmount > 0 ? `+${formatCurrency(paymentAmount, currency)}` : undefined,
          tone: 'emerald',
        },
        {
          label: lang === 'ar' ? 'المتبقي على هذا البند' : 'Remaining on Selected Item',
          before: formatCurrency(itemBeforeDue, currency),
          after: formatCurrency(itemAfterDue, currency),
          deltaLabel: paymentAmount > 0 ? `-${formatCurrency(paymentAmount, currency)}` : undefined,
          tone: isItemOverpaid ? 'amber' : itemAfterDue <= 0.05 ? 'emerald' : 'teal',
        },
        {
          label: lang === 'ar' ? 'إجمالي المتبقي للمقاول (كل البنود)' : 'Contractor Overall Balance',
          before: formatCurrency(beforeDue, currency),
          after: formatCurrency(afterDue, currency),
          deltaLabel: paymentAmount > 0 ? `-${formatCurrency(paymentAmount, currency)}` : undefined,
          tone: isOverallOverpaid ? 'amber' : afterDue <= 0.05 ? 'emerald' : 'default',
        },
      ],
    };
  }

  const isOverpaid = afterDue < -0.05;
  const status: ImpactPreviewResult['status'] = isOverpaid ? 'warning' : 'safe';

  return {
    title: contractor,
    subtitle:
      lang === 'ar'
        ? `إجمالي المستحق عن الإنجاز الفعلي: ${formatCurrency(earnedIncl, currency)}`
        : `Total earned from executed work: ${formatCurrency(earnedIncl, currency)}`,
    status,
    warningMessage: isOverpaid
      ? lang === 'ar'
        ? `هذه الدفعة تجعل المدفوع للمقاول أعلى من المستحق الفعلي بمقدار ${formatCurrency(Math.abs(afterDue), currency)} (دفعة مقدمة).`
        : `This payment exceeds earned work by ${formatCurrency(Math.abs(afterDue), currency)} (advance payment).`
      : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'نسبة السداد' : 'Paid Ratio',
        before: `${beforePayRatio}%`,
        after: `${afterPayRatio}%`,
        deltaLabel:
          earnedIncl > 0 && paymentAmount > 0
            ? `+${round2((paymentAmount / earnedIncl) * 100)}%`
            : undefined,
        tone: isOverpaid ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'إجمالي المدفوع' : 'Total Paid',
        before: formatCurrency(beforePaid, currency),
        after: formatCurrency(afterPaid, currency),
        deltaLabel: paymentAmount > 0 ? `+${formatCurrency(paymentAmount, currency)}` : undefined,
        tone: 'emerald',
      },
      {
        label: lang === 'ar' ? 'الرصيد المتبقي' : 'Balance Due',
        before: formatCurrency(beforeDue, currency),
        after: formatCurrency(afterDue, currency),
        deltaLabel: paymentAmount > 0 ? `-${formatCurrency(paymentAmount, currency)}` : undefined,
        tone: isOverpaid ? 'amber' : afterDue <= 0.05 ? 'emerald' : 'default',
      },
    ],
  };
}

export function computeSupplierPaymentImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    deliveryId: string;
    amountInclVat: number;
  }
): ImpactPreviewResult | null {
  const supplyMetrics = computeSupplyMetrics(state);
  const target = supplyMetrics.find((sm) => sm.delivery.id === input.deliveryId);
  if (!target) return null;

  const currency = state.projectInfo.currency || 'SAR';
  const payAmt = Math.max(0, Number(input.amountInclVat) || 0);
  const supplierKey = target.delivery.supplierName.trim();

  const beforeInvoiceRemaining = target.remainingBalanceInclVat;
  const afterInvoiceRemaining = round2(beforeInvoiceRemaining - payAmt);

  const beforeSupplierPaid = round2(
    supplyMetrics
      .filter((sm) => sm.delivery.supplierName.trim() === supplierKey)
      .reduce((s, sm) => s + sm.paidAmountInclVat, 0)
  );
  const afterSupplierPaid = round2(beforeSupplierPaid + payAmt);

  const beforeSupplierDue = round2(
    supplyMetrics
      .filter((sm) => sm.delivery.supplierName.trim() === supplierKey)
      .reduce((s, sm) => s + sm.remainingBalanceInclVat, 0)
  );
  const afterSupplierDue = round2(beforeSupplierDue - payAmt);

  const isOverInvoice = afterInvoiceRemaining < -0.05;
  const status: ImpactPreviewResult['status'] = isOverInvoice ? 'warning' : 'safe';

  return {
    title: `${supplierKey} — ${target.material?.materialName ?? ''}`,
    subtitle:
      lang === 'ar'
        ? `فاتورة بتاريخ ${target.delivery.date} · الإجمالي ${formatCurrency(target.totalInclVat, currency)}`
        : `Invoice ${target.delivery.date} · Total ${formatCurrency(target.totalInclVat, currency)}`,
    status,
    warningMessage: isOverInvoice
      ? lang === 'ar'
        ? `مبلغ السداد يتجاوز المتبقي على هذه الفاتورة بمقدار ${formatCurrency(Math.abs(afterInvoiceRemaining), currency)}.`
        : `Payment amount exceeds this invoice's remaining balance by ${formatCurrency(Math.abs(afterInvoiceRemaining), currency)}.`
      : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'متبقي الفاتورة' : 'Invoice Balance',
        before: formatCurrency(beforeInvoiceRemaining, currency),
        after: formatCurrency(Math.max(0, afterInvoiceRemaining), currency),
        deltaLabel: payAmt > 0 ? `-${formatCurrency(payAmt, currency)}` : undefined,
        tone: isOverInvoice ? 'amber' : afterInvoiceRemaining <= 0.05 ? 'emerald' : 'teal',
      },
      {
        label: lang === 'ar' ? 'المسدد للمورد' : 'Paid to Supplier',
        before: formatCurrency(beforeSupplierPaid, currency),
        after: formatCurrency(afterSupplierPaid, currency),
        deltaLabel: payAmt > 0 ? `+${formatCurrency(payAmt, currency)}` : undefined,
        tone: 'emerald',
      },
      {
        label: lang === 'ar' ? 'رصيد المورد' : 'Supplier Balance',
        before: formatCurrency(beforeSupplierDue, currency),
        after: formatCurrency(afterSupplierDue, currency),
        deltaLabel: payAmt > 0 ? `-${formatCurrency(payAmt, currency)}` : undefined,
        tone: afterSupplierDue <= 0.05 ? 'emerald' : 'default',
      },
    ],
  };
}

export function computeCustodyImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    issuedAmountInclVat: number;
    supervisorName?: string;
  }
): ImpactPreviewResult {
  const currency = state.projectInfo.currency || 'SAR';
  const summary = computePettyCashSummary(state);
  const amount = Math.max(0, Number(input.issuedAmountInclVat) || 0);

  const beforeActiveRemaining = summary.activeCustodyRemaining;
  const afterActiveRemaining = round2(beforeActiveRemaining + amount);

  const beforeExposure = summary.totalExposureAgainstPhase;
  const afterExposure = round2(beforeExposure + amount);

  const cap = summary.maxPhaseInclVat;
  const beforeCapPct = cap > 0 ? round2((beforeExposure / cap) * 100) : 0;
  const afterCapPct = cap > 0 ? round2((afterExposure / cap) * 100) : 0;

  const beforeHeadroom = round2(cap - beforeExposure);
  const afterHeadroom = round2(cap - afterExposure);

  const isOverCap = cap > 0 && afterExposure > cap + 0.01;
  const isNearCap = !isOverCap && cap > 0 && afterCapPct >= 85;
  const status: ImpactPreviewResult['status'] = isOverCap
    ? 'critical'
    : isNearCap
    ? 'warning'
    : 'safe';

  return {
    title:
      lang === 'ar'
        ? `عهدة المشرف: ${input.supervisorName?.trim() || state.projectInfo.siteSupervisor || 'الموقع'}`
        : `Custody: ${input.supervisorName?.trim() || state.projectInfo.siteSupervisor || 'Site'}`,
    subtitle:
      lang === 'ar'
        ? `السقف المعتمد للنثريات بالمشروع: ${formatCurrency(cap, currency)}`
        : `Approved project petty cash ceiling: ${formatCurrency(cap, currency)}`,
    status,
    warningMessage: isOverCap
      ? lang === 'ar'
        ? `إصدار هذه العهدة سيتجاوز السقف المعتمد بمقدار ${formatCurrency(Math.abs(afterHeadroom), currency)}.`
        : `Issuing this custody breaches the approved ceiling by ${formatCurrency(Math.abs(afterHeadroom), currency)}.`
      : isNearCap
      ? lang === 'ar'
        ? `وصلت نسبة استهلاك سقف العهد إلى ${afterCapPct}% — يرجى مراجعة التصفية.`
        : `Petty cash cap usage will reach ${afterCapPct}% — consider settling open custodies.`
      : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'رصيد العهد النشط' : 'Active Custody',
        before: formatCurrency(beforeActiveRemaining, currency),
        after: formatCurrency(afterActiveRemaining, currency),
        deltaLabel: amount > 0 ? `+${formatCurrency(amount, currency)}` : undefined,
        tone: 'teal',
      },
      {
        label: lang === 'ar' ? 'استهلاك السقف' : 'Cap Usage',
        before: `${beforeCapPct}%`,
        after: `${afterCapPct}%`,
        deltaLabel:
          cap > 0 && amount > 0 ? `+${round2((amount / cap) * 100)}%` : undefined,
        tone: isOverCap ? 'red' : isNearCap ? 'amber' : 'default',
      },
      {
        label: lang === 'ar' ? 'المتاح بالسقف' : 'Remaining Cap',
        before: formatCurrency(beforeHeadroom, currency),
        after: formatCurrency(afterHeadroom, currency),
        deltaLabel: amount > 0 ? `-${formatCurrency(amount, currency)}` : undefined,
        tone: isOverCap ? 'red' : 'emerald',
      },
    ],
  };
}

export function computeExpenseImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    custodyId: string;
    amountExclVat: number;
    /** When provided (VAT-inclusive / no-VAT receipts) this exact total is used */
    amountInclVat?: number;
  }
): ImpactPreviewResult | null {
  const custody = state.pettyCashCustodies.find((c) => c.id === input.custodyId);
  if (!custody) return null;

  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const currency = state.projectInfo.currency || 'SAR';
  const summary = computePettyCashSummary(state);

  const excl = Math.max(0, Number(input.amountExclVat) || 0);
  const expenseIncl =
    typeof input.amountInclVat === 'number'
      ? round2(Math.max(0, input.amountInclVat))
      : round2(excl * (1 + vatRate));

  const custodySpentBefore = round2(
    state.pettyCashExpenses
      .filter((e) => e.custodyId === custody.id)
      .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
  );
  const custodyRemainingBefore = round2(custody.issuedAmountInclVat - custodySpentBefore);
  const custodyRemainingAfter = round2(custodyRemainingBefore - expenseIncl);

  const totalSpentBefore = summary.totalSpentInclVat;
  const totalSpentAfter = round2(totalSpentBefore + expenseIncl);

  const cap = summary.maxPhaseInclVat;
  const spentCapPctBefore = cap > 0 ? round2((totalSpentBefore / cap) * 100) : 0;
  const spentCapPctAfter = cap > 0 ? round2((totalSpentAfter / cap) * 100) : 0;

  const isExceedingCustody = custodyRemainingAfter < -0.05;
  const isLowCustody =
    !isExceedingCustody &&
    custody.issuedAmountInclVat > 0 &&
    custodyRemainingAfter <= custody.issuedAmountInclVat * 0.15;

  const status: ImpactPreviewResult['status'] = isExceedingCustody
    ? 'critical'
    : isLowCustody
    ? 'warning'
    : 'safe';

  return {
    title: `${custody.custodyRef} — ${custody.supervisorName}`,
    subtitle:
      lang === 'ar'
        ? `المصروف شامل الضريبة (15%): ${formatCurrency(expenseIncl, currency)}`
        : `Expense Incl. 15% VAT: ${formatCurrency(expenseIncl, currency)}`,
    status,
    warningMessage: isExceedingCustody
      ? lang === 'ar'
        ? `المصروف يتجاوز الرصيد المتبقي في العهدة بمقدار ${formatCurrency(Math.abs(custodyRemainingAfter), currency)}.`
        : `Expense exceeds selected custody balance by ${formatCurrency(Math.abs(custodyRemainingAfter), currency)}.`
      : isLowCustody
      ? lang === 'ar'
        ? `سيتبقى أقل من 15% من رصيد العهدة (${formatCurrency(custodyRemainingAfter, currency)}).`
        : `Less than 15% of custody balance will remain (${formatCurrency(custodyRemainingAfter, currency)}).`
      : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'رصيد العهدة' : 'Custody Balance',
        before: formatCurrency(custodyRemainingBefore, currency),
        after: formatCurrency(custodyRemainingAfter, currency),
        deltaLabel: expenseIncl > 0 ? `-${formatCurrency(expenseIncl, currency)}` : undefined,
        tone: isExceedingCustody ? 'red' : isLowCustody ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'إجمالي المصروفات' : 'Total Spent',
        before: formatCurrency(totalSpentBefore, currency),
        after: formatCurrency(totalSpentAfter, currency),
        deltaLabel: expenseIncl > 0 ? `+${formatCurrency(expenseIncl, currency)}` : undefined,
        tone: 'default',
      },
      {
        label: lang === 'ar' ? 'المنصرف من السقف' : 'Spent vs. Cap',
        before: `${spentCapPctBefore}%`,
        after: `${spentCapPctAfter}%`,
        deltaLabel:
          cap > 0 && expenseIncl > 0 ? `+${round2((expenseIncl / cap) * 100)}%` : undefined,
        tone: spentCapPctAfter > 100 ? 'red' : spentCapPctAfter >= 85 ? 'amber' : 'emerald',
      },
    ],
  };
}

/**
 * The economics of one BOQ item before and after a change: what the owner pays, what it costs us,
 * the item margin against the target profit, and the project's expected profit.
 * Materials and labor budgets are what was priced in the BOQ — not fixed percentages.
 */
function itemEconomicsPreview(
  before: ProjectState,
  afterRaw: ProjectState,
  itemId: string,
  lang: Language,
  title: string,
  subtitle: string
): ImpactPreviewResult {
  const ar = lang === 'ar';
  // Auto contractor rates re-price with the change, exactly as they will once saved
  const after = syncAutoLaborRates(afterRaw);
  const policy = getEffectiveBudgetPolicy(after);
  const target = policy.minProfitPct;
  const item = (st: ProjectState) => {
    const b = st.boqItems.find((x) => x.id === itemId);
    return b ? computeBoqItemMetrics(b, st) : undefined;
  };
  const mb = item(before);
  const ma = item(after);
  const marginPct = (m?: ReturnType<typeof computeBoqItemMetrics>) =>
    m && m.totalSellExclVat > 0 ? round2((m.expectedProfitExclVat / m.totalSellExclVat) * 100) : 0;
  const money = (n: number) => formatNumber(n);
  const marginText = (m?: ReturnType<typeof computeBoqItemMetrics>) =>
    m ? `${money(m.expectedProfitExclVat)} · ${marginPct(m).toFixed(0)}%` : '—';
  const budgetBefore = computeBudgetControlSummary(before);
  const budgetAfter = computeBudgetControlSummary(after);
  const projBefore = budgetBefore.projectedProfitExclVat;
  const projAfter = budgetAfter.projectedProfitExclVat;
  // Against the approved budget: does this price fit the materials / labor budget?
  const budgetLines: ImpactPreviewResult['metrics'] = [];
  const budgetWarnings: string[] = [];
  if (budgetAfter.policy.approvedAt) {
    for (const key of ['materials', 'labor'] as const) {
      const b0 = budgetBefore.buckets.find((b) => b.key === key);
      const b1 = budgetAfter.buckets.find((b) => b.key === key);
      if (!b0 || !b1) continue;
      const planned = (b: typeof b1) => b.actualAmountExclVat + b.reservedRemainingExclVat;
      if (Math.abs(planned(b1) - planned(b0)) < 0.005 && planned(b1) <= b1.capAmountExclVat + 0.01) continue;
      const over = planned(b1) - b1.capAmountExclVat;
      const name = key === 'materials' ? (ar ? 'المواد' : 'Materials') : ar ? 'المصنعية' : 'Labor';
      budgetLines.push({
        label: ar ? `${name} مقابل ميزانيتها (${money(b1.capAmountExclVat)})` : `${name} vs budget (${money(b1.capAmountExclVat)})`,
        before: money(planned(b0)),
        after: money(planned(b1)),
        tone: b1.isExceeded ? 'red' : over > 0.01 ? 'amber' : 'emerald',
      });
      if (over > 0.01 && planned(b1) > planned(b0) + 0.005) {
        budgetWarnings.push(
          b1.isExceeded
            ? ar
              ? `${name} تتجاوز ميزانيتها بـ ${money(over)}، ولا يغطيها وفر في البند الآخر؛ ينخفض الهامش.`
              : `${name} exceed their budget by ${money(over)} with no offset; profit drops.`
            : ar
            ? `${name} أعلى من ميزانيتها بـ ${money(over)}، ويغطيها وفر في ${key === 'materials' ? 'المصنعية' : 'المواد'}.`
            : `${name} are ${money(over)} above budget, offset by savings in ${key === 'materials' ? 'labor' : 'materials'}.`
        );
      }
    }
  }

  const afterPct = marginPct(ma);
  const isLoss = !!ma && ma.expectedProfitExclVat < -0.005;
  const belowTarget = !!ma && ma.totalSellExclVat > 0 && !isLoss && afterPct < target - 0.05;
  const warnings: string[] = [];
  if (isLoss && ma) {
    warnings.push(
      ar
        ? `البند خاسر: التكلفة أعلى من قيمة المالك بـ ${money(-ma.expectedProfitExclVat)}.`
        : `Loss-making: cost exceeds the owner's value by ${money(-ma.expectedProfitExclVat)}.`
    );
  } else if (belowTarget) {
    warnings.push(
      ar
        ? `هامش البند ${afterPct.toFixed(0)}% أقل من الهامش المستهدف ${round2(target)}%.`
        : `Item margin ${afterPct.toFixed(0)}% is below the ${round2(target)}% target.`
    );
  }
  warnings.push(...budgetWarnings);
  return {
    title,
    subtitle,
    status: isLoss ? 'critical' : belowTarget || budgetWarnings.length > 0 ? 'warning' : 'safe',
    warningMessage: warnings.length ? warnings.join(' ') : undefined,
    metrics: [
      {
        label: ar ? 'قيمة البند للمالك شامل الضريبة' : "Owner's value incl. VAT",
        before: mb ? money(mb.totalSellInclVat) : '—',
        after: ma ? money(ma.totalSellInclVat) : '—',
      },
      {
        label: ar ? 'تكلفة البند شامل الضريبة (مواد + مصنعية)' : 'Item cost incl. VAT (materials + labor)',
        before: mb ? money(mb.totalDirectCostInclVat) : '—',
        after: ma ? money(ma.totalDirectCostInclVat) : '—',
      },
      {
        label: ar ? 'هامش البند (قبل الضريبة)' : 'Item margin (before VAT)',
        before: marginText(mb),
        after: marginText(ma),
        tone: isLoss ? 'red' : belowTarget ? 'amber' : 'emerald',
      },
      ...budgetLines,
      {
        label: ar ? 'صافي الهامش التقديري للمشروع' : 'Estimated project net profit',
        before: money(projBefore),
        after: money(projAfter),
        tone: projAfter < 0 ? 'red' : 'default',
      },
    ],
  };
}

export function computeBoqItemImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    editingBoqId: string | null;
    itemCode: string;
    scopeType: 'Supply & Install' | 'Labor Only';
    contractQty: number;
    sellRateExclVat: number;
    laborUnitRate: number;
    /** 'auto' keeps following the ceiling; a typed price is 'agreed' */
    laborRateMode?: 'auto' | 'agreed';
    pettyCashUnitAllowance?: number;
    /** Materials as typed in the item form (they replace the item's saved materials) */
    draftMaterials?: MaterialRecipeItem[];
  }
): ImpactPreviewResult {
  const vatP = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const ar = lang === 'ar';
  const id = input.editingBoqId ?? '__new_item__';
  const existing = state.boqItems.find((b) => b.id === id);
  const draft: BoqItem = {
    ...(existing ?? {
      id,
      descriptionAr: '',
      descriptionEn: '',
      unit: '',
      laborSubcontractorName: '',
      primarySupplierName: '',
      pettyCashUnitAllowance: 0,
    }),
    id,
    itemCode: input.itemCode,
    scopeType: input.scopeType,
    contractQty: Math.max(0, Number(input.contractQty) || 0),
    sellRateExclVat: Math.max(0, Number(input.sellRateExclVat) || 0),
    laborUnitRate: Math.max(0, Number(input.laborUnitRate) || 0),
    laborRateMode: input.laborRateMode ?? 'agreed',
    // the form's rate already blends any split
    laborSplits: undefined,
  };
  const after: ProjectState = {
    ...state,
    boqItems: existing ? state.boqItems.map((b) => (b.id === id ? draft : b)) : [...state.boqItems, draft],
    materialRecipes: input.draftMaterials
      ? [
          ...state.materialRecipes.filter((m) => m.boqItemId !== id),
          ...input.draftMaterials.map((m) => ({ ...m, boqItemId: id })),
        ]
      : state.materialRecipes,
  };
  return itemEconomicsPreview(
    state,
    after,
    id,
    lang,
    input.itemCode || (ar ? 'بند جديد' : 'New item'),
    ar
      ? `المالك ${formatUnitPrice(draft.sellRateExclVat, vatP)} · المقاول ${formatUnitPrice(draft.laborUnitRate, vatP)} للوحدة شامل الضريبة`
      : `Owner ${formatUnitPrice(draft.sellRateExclVat, vatP)} · Contractor ${formatUnitPrice(draft.laborUnitRate, vatP)} per unit incl. VAT`
  );
}
export function computeMaterialRecipeImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    boqItemId: string;
    editingMatId: string | null;
    materialName: string;
    unit: string;
    qtyPerBoqUnit: number;
    totalQty?: number;
    approvedUnitPriceExclVat: number;
  }
): ImpactPreviewResult | null {
  const boq = state.boqItems.find((b) => b.id === input.boqItemId);
  if (!boq) return null;
  const id = input.editingMatId ?? '__new_mat__';
  const existing = state.materialRecipes.find((m) => m.id === id);
  const draft = {
    ...(existing ?? { id, boqItemId: boq.id }),
    id,
    boqItemId: boq.id,
    materialName: input.materialName,
    unit: input.unit,
    qtyPerBoqUnit: Math.max(0, Number(input.qtyPerBoqUnit) || 0),
    approvedUnitPriceExclVat: Math.max(0, Number(input.approvedUnitPriceExclVat) || 0),
  };
  const after: ProjectState = {
    ...state,
    materialRecipes: existing
      ? state.materialRecipes.map((m) => (m.id === id ? draft : m))
      : [...state.materialRecipes, draft],
  };
  const ar = lang === 'ar';
  const value = lineAmounts(boq.contractQty * draft.qtyPerBoqUnit, draft.approvedUnitPriceExclVat, state.projectInfo.vatRate ?? VAT_RATE_DEFAULT).incl;
  return itemEconomicsPreview(
    state,
    after,
    boq.id,
    lang,
    `${boq.itemCode} — ${input.materialName || (ar ? 'مادة' : 'Material')}`,
    ar ? `قيمة المادة في البند شامل الضريبة ${formatNumber(value)}` : `Material value on item incl. VAT ${formatNumber(value)}`
  );
}
export function computeBulkAssignImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    boqItemIds: string[];
    laborUnitRate?: number;
    laborSplits?: LaborSplit[];
    clearSplits?: boolean;
  }
): ImpactPreviewResult | null {
  if (input.boqItemIds.length === 0) return null;
  const ids = new Set(input.boqItemIds);
  const after: ProjectState = {
    ...state,
    boqItems: state.boqItems.map((b) => {
      if (!ids.has(b.id)) return b;
      let next = { ...b };
      if (input.laborSplits && input.laborSplits.length > 0) next = { ...next, laborSplits: input.laborSplits };
      else if (input.clearSplits) next = { ...next, laborSplits: undefined };
      if (input.laborUnitRate !== undefined) next = { ...next, laborUnitRate: input.laborUnitRate };
      return next;
    }),
  };
  const ar = lang === 'ar';
  if (input.boqItemIds.length === 1) {
    const b = state.boqItems.find((x) => x.id === input.boqItemIds[0]);
    if (!b) return null;
    return itemEconomicsPreview(state, after, b.id, lang, b.itemCode, ar ? 'إسناد المقاول والمورد' : 'Partner assignment');
  }
  const profit = (st: ProjectState) => computeBudgetControlSummary(st).projectedProfitExclVat;
  const before = profit(state);
  const afterProfit = profit(after);
  return {
    title: ar ? `${input.boqItemIds.length} بنود` : `${input.boqItemIds.length} items`,
    subtitle: '',
    status: afterProfit < 0 ? 'critical' : 'safe',
    metrics: [
      {
        label: ar ? 'صافي الهامش التقديري للمشروع' : 'Estimated project net profit',
        before: formatNumber(before),
        after: formatNumber(afterProfit),
        tone: afterProfit < before - 0.005 ? 'amber' : 'default',
      },
    ],
  };
}
export function computeEquipmentRentalImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    editingRentalId: string | null;
    equipmentName: string;
    lessorName: string;
    rateType: RentalRateType;
    rateExclVat: number;
    startDate: string;
    returnDate?: string;
  }
): ImpactPreviewResult {
  const currency = state.projectInfo.currency || 'SAR';
  const policy = getEffectiveBudgetPolicy(state);
  const todayIso = todayLocal();

  const contractValueExcl = round2(
    state.boqItems.reduce((s, b) => s + b.contractQty * b.sellRateExclVat, 0)
  );
  const equipmentBudget = round2(contractValueExcl * (policy.equipmentCapPct / 100));

  const allRentals = computeEquipmentRentalMetrics(state, todayIso);
  const existing = input.editingRentalId
    ? allRentals.find((r) => r.rental.id === input.editingRentalId)
    : undefined;
  const beforeEquipmentExcl = round2(allRentals.reduce((s, r) => s + r.totalExclVat, 0));

  const rateNum = Math.max(0, Number(input.rateExclVat) || 0);
  const dailyRateExcl = input.rateType === 'monthly' ? round2(rateNum / 30) : round2(rateNum);
  const vatRate = input.lessorName.trim()
    ? getPartnerVatRate(state, 'supplier', input.lessorName.trim())
    : state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const dailyIncl = round2(dailyRateExcl * (1 + vatRate));

  const effectiveEnd = input.returnDate?.trim() || todayIso;
  const startMs = Date.parse(input.startDate);
  const endMs = Date.parse(effectiveEnd);
  const activeDays =
    Number.isNaN(startMs) || Number.isNaN(endMs)
      ? 1
      : Math.max(1, Math.floor((endMs - startMs) / 86400000) + 1);
  const newRentalExcl =
    input.rateType === 'monthly' ? round2((activeDays * rateNum) / 30) : round2(activeDays * rateNum);

  const afterEquipmentExcl = round2(
    Math.max(0, beforeEquipmentExcl - (existing?.totalExclVat ?? 0) + newRentalExcl)
  );
  const beforeRem = round2(equipmentBudget - beforeEquipmentExcl);
  const afterRem = round2(equipmentBudget - afterEquipmentExcl);
  const afterBudgetPct =
    equipmentBudget > 0
      ? round2((afterEquipmentExcl / equipmentBudget) * 100)
      : afterEquipmentExcl > 0
      ? 999
      : 0;

  const isExceeded = equipmentBudget > 0 && afterEquipmentExcl > equipmentBudget + 0.01;
  const isNear = !isExceeded && equipmentBudget > 0 && afterBudgetPct >= 85 && newRentalExcl > 0;
  const status: ImpactPreviewResult['status'] = isExceeded
    ? 'critical'
    : isNear
    ? 'warning'
    : 'safe';

  const warnings: string[] = [];
  if (isExceeded) {
    warnings.push(
      lang === 'ar'
        ? `تجاوز مخصص تأجير المعدات بمقدار ${formatCurrency(afterEquipmentExcl - equipmentBudget, currency)} — إجمالي المعدات سيصبح ${formatCurrency(afterEquipmentExcl, currency)} مقابل المخصص ${formatCurrency(equipmentBudget, currency)} (${afterBudgetPct}%).`
        : `Equipment budget exceeded by ${formatCurrency(afterEquipmentExcl - equipmentBudget, currency)} — total rentals will reach ${formatCurrency(afterEquipmentExcl, currency)} vs. ${formatCurrency(equipmentBudget, currency)} (${afterBudgetPct}%).`
    );
  } else if (isNear) {
    warnings.push(
      lang === 'ar'
        ? `استهلاك مخصص تأجير المعدات سيصل إلى ${afterBudgetPct}% (المتبقي ${formatCurrency(afterRem, currency)}).`
        : `Equipment budget usage will reach ${afterBudgetPct}% (${formatCurrency(afterRem, currency)} remaining).`
    );
  }

  return {
    title: input.equipmentName.trim() || (lang === 'ar' ? 'تأجير معدة' : 'Equipment Rental'),
    subtitle:
      lang === 'ar'
        ? `أجر اليوم شامل الضريبة: ${formatCurrency(dailyIncl, currency)} · مخصص المعدات (${policy.equipmentCapPct}%): ${formatCurrency(equipmentBudget, currency)}`
        : `Daily rate incl. VAT: ${formatCurrency(dailyIncl, currency)} · Equipment budget (${policy.equipmentCapPct}%): ${formatCurrency(equipmentBudget, currency)}`,
    status,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'استهلاك مخصص المعدات' : 'Equipment Budget Used',
        before: formatCurrency(beforeEquipmentExcl, currency),
        after: formatCurrency(afterEquipmentExcl, currency),
        deltaLabel:
          equipmentBudget > 0
            ? lang === 'ar'
              ? `${afterBudgetPct}% من ${formatCurrency(equipmentBudget, currency)}`
              : `${afterBudgetPct}% of ${formatCurrency(equipmentBudget, currency)}`
            : undefined,
        tone: isExceeded ? 'red' : isNear ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'المتبقي من مخصص المعدات' : 'Remaining Equipment Budget',
        before: formatCurrency(beforeRem, currency),
        after: formatCurrency(afterRem, currency),
        tone: isExceeded ? 'red' : isNear ? 'amber' : 'emerald',
      },
      {
        label: lang === 'ar' ? `تكلفة هذه المعدة (${activeDays} يوم)` : `This Rental (${activeDays}d)`,
        before: formatCurrency(existing?.totalExclVat ?? 0, currency),
        after: formatCurrency(newRentalExcl, currency),
        deltaLabel:
          input.rateType === 'monthly'
            ? lang === 'ar'
              ? `${formatCurrency(dailyRateExcl, currency)}/يوم`
              : `${formatCurrency(dailyRateExcl, currency)}/day`
            : undefined,
        tone: 'default',
      },
    ],
  };
}
