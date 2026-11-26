import { Language, ProjectState } from '../types';
import {
  computeAllBoqMetrics,
  computePettyCashSummary,
  computeSupplyMetrics,
  formatCurrency,
  formatNumber,
  expenseInclVat,
  getPartnerVatRate,
  getSubcontractorRateForItem,
  round2,
  VAT_RATE_DEFAULT,
} from './calculations';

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
  metrics: [ImpactMetricRow, ImpactMetricRow, ImpactMetricRow];
  status: 'safe' | 'warning' | 'critical';
  warningMessage?: string;
}

export function computeSupplyImpactPreview(
  state: ProjectState,
  lang: Language,
  input: {
    boqItemId: string;
    materialId: string;
    deliveredQty: number;
    actualUnitPriceExclVat: number;
    supplierName: string;
    initialPaidInclVat?: number;
  }
): ImpactPreviewResult | null {
  const boq = state.boqItems.find((b) => b.id === input.boqItemId);
  const mat = state.materialRecipes.find((m) => m.id === input.materialId);
  if (!boq || !mat) return null;

  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const currency = state.projectInfo.currency || 'SAR';
  const qty = Math.max(0, Number(input.deliveredQty) || 0);
  const unitPrice = Math.max(0, Number(input.actualUnitPriceExclVat) || 0);
  const initialPaid = Math.max(0, Number(input.initialPaidInclVat) || 0);

  const boqMetric = computeAllBoqMetrics(state).find((m) => m.boqItem.id === boq.id);
  const workPct = boqMetric?.completionPct ?? 0;

  const totalRequired = round2(boq.contractQty * mat.qtyPerBoqUnit);
  const prevDelivered = round2(
    state.supplyDeliveries
      .filter((d) => d.materialId === mat.id)
      .reduce((s, d) => s + d.deliveredQty, 0)
  );
  const afterDelivered = round2(prevDelivered + qty);

  const beforeSupplyPct =
    totalRequired > 0 ? round2((prevDelivered / totalRequired) * 100) : 0;
  const afterSupplyPct =
    totalRequired > 0 ? round2((afterDelivered / totalRequired) * 100) : 0;

  const beforeRemaining = round2(Math.max(0, totalRequired - prevDelivered));
  const afterRemaining = round2(totalRequired - afterDelivered);

  // Supplier net balance due across all deliveries for this supplier
  const supplierKey = (input.supplierName || mat.assignedSupplierName || boq.primarySupplierName || '').trim();
  const supplyMetrics = computeSupplyMetrics(state);
  const beforeSupplierDue = round2(
    supplyMetrics
      .filter((sm) => sm.delivery.supplierName.trim() === supplierKey)
      .reduce((s, sm) => s + sm.remainingBalanceInclVat, 0)
  );

  const newInvoiceIncl = round2(qty * unitPrice * (1 + getPartnerVatRate(state, 'supplier', supplierKey)));
  const netInvoiceDue = round2(Math.max(0, newInvoiceIncl - initialPaid));
  const afterSupplierDue = round2(beforeSupplierDue + netInvoiceDue);

  const isOverConsumed = afterSupplyPct > workPct + 5;
  const isOverContractQty = totalRequired > 0 && afterDelivered > totalRequired + 0.01;
  const isPriceOverrun =
    mat.approvedUnitPriceExclVat > 0 && unitPrice > mat.approvedUnitPriceExclVat + 0.01;

  let status: ImpactPreviewResult['status'] = 'safe';
  const warnings: string[] = [];

  if (isOverContractQty) {
    status = 'critical';
    warnings.push(
      lang === 'ar'
        ? `الكمية التراكمية (${formatNumber(afterDelivered)} ${mat.unit}) تتجاوز احتياج العقد (${formatNumber(totalRequired)} ${mat.unit}).`
        : `Cumulative qty (${formatNumber(afterDelivered)} ${mat.unit}) exceeds contract need (${formatNumber(totalRequired)} ${mat.unit}).`
    );
  }
  if (isOverConsumed) {
    status = 'critical';
    warnings.push(
      lang === 'ar'
        ? `نسبة التوريد (${afterSupplyPct}%) ستتجاوز إنجاز البند (${workPct}%) بأكثر من 5% (تنبيه هدر).`
        : `Supply (${afterSupplyPct}%) will exceed site progress (${workPct}%) by > 5% (waste alert).`
    );
  }
  if (isPriceOverrun) {
    if (status === 'safe') status = 'warning';
    warnings.push(
      lang === 'ar'
        ? `سعر الشراء (${formatCurrency(unitPrice, currency)}) أعلى من السعر المعتمد (${formatCurrency(mat.approvedUnitPriceExclVat, currency)}).`
        : `Unit price (${formatCurrency(unitPrice, currency)}) exceeds approved recipe rate (${formatCurrency(mat.approvedUnitPriceExclVat, currency)}).`
    );
  }

  return {
    title: `${boq.itemCode} — ${mat.materialName}`,
    subtitle:
      lang === 'ar'
        ? `إنجاز البند الحالي ${workPct}% · المورد: ${supplierKey || 'غير محدد'}`
        : `Current item progress ${workPct}% · Supplier: ${supplierKey || 'Unassigned'}`,
    status,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'نسبة توريد المادة مقابل الإنجاز' : 'Material Supply % vs. Progress',
        before: `${beforeSupplyPct}%`,
        after: `${afterSupplyPct}%`,
        deltaLabel:
          lang === 'ar'
            ? `الإنجاز الفعلي ${workPct}%`
            : `Work progress ${workPct}%`,
        tone: isOverConsumed ? 'red' : afterSupplyPct > beforeSupplyPct ? 'teal' : 'default',
      },
      {
        label: lang === 'ar' ? 'المتبقي من احتياج العقد' : 'Remaining Contract Material Qty',
        before: `${formatNumber(beforeRemaining)} ${mat.unit}`,
        after: `${formatNumber(afterRemaining)} ${mat.unit}`,
        deltaLabel: qty > 0 ? `-${formatNumber(qty)} ${mat.unit}` : undefined,
        tone: isOverContractQty ? 'red' : 'default',
      },
      {
        label: lang === 'ar' ? 'رصيد المورد المستحق (شامل الضريبة)' : 'Supplier Net Due (Incl. VAT)',
        before: formatCurrency(beforeSupplierDue, currency),
        after: formatCurrency(afterSupplierDue, currency),
        deltaLabel:
          netInvoiceDue > 0 ? `+${formatCurrency(netInvoiceDue, currency)}` : undefined,
        tone: netInvoiceDue > 0 ? 'amber' : 'emerald',
      },
    ],
  };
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
        label: lang === 'ar' ? 'نسبة إنجاز البند' : 'BOQ Item Completion %',
        before: `${beforePct}%`,
        after: `${rawAfterPct > 100 ? rawAfterPct : afterPct}%`,
        deltaLabel:
          newQty > 0 && boq.contractQty > 0
            ? `+${round2((newQty / boq.contractQty) * 100)}%`
            : undefined,
        tone: isOverContract ? 'red' : newQty > 0 ? 'teal' : 'default',
      },
      {
        label: lang === 'ar' ? 'الكمية المتبقية في العقد' : 'Remaining Contract Qty',
        before: `${formatNumber(beforeRemaining)} ${boq.unit}`,
        after: `${formatNumber(afterRemaining)} ${boq.unit}`,
        deltaLabel: newQty > 0 ? `-${formatNumber(newQty)} ${boq.unit}` : undefined,
        tone: isOverContract ? 'red' : 'default',
      },
      {
        label: lang === 'ar' ? 'صافي رصيد المقاول المستحق (شامل 15%)' : 'Contractor Net Due (Incl. VAT)',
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
  }
): ImpactPreviewResult | null {
  const contractor = input.subcontractorName.trim();
  if (!contractor) return null;

  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const currency = state.projectInfo.currency || 'SAR';
  const paymentAmount = Math.max(0, Number(input.amountInclVat) || 0);

  const contractorVat = getPartnerVatRate(state, 'subcontractor', contractor);
  let earnedIncl = 0;
  for (const pm of state.progressMeasurements) {
    if (pm.subcontractorName.trim() !== contractor) continue;
    const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
    const rate = boq ? getSubcontractorRateForItem(boq, contractor) : 0;
    earnedIncl = round2(earnedIncl + pm.newlyExecutedQty * rate * (1 + contractorVat));
  }

  const beforePaid = round2(
    (state.subcontractorPayments ?? [])
      .filter((p) => p.subcontractorName.trim() === contractor)
      .reduce((s, p) => s + p.amountInclVat, 0)
  );
  const afterPaid = round2(beforePaid + paymentAmount);
  const beforeDue = round2(earnedIncl - beforePaid);
  const afterDue = round2(earnedIncl - afterPaid);

  const beforePayRatio = earnedIncl > 0 ? round2((beforePaid / earnedIncl) * 100) : 0;
  const afterPayRatio = earnedIncl > 0 ? round2((afterPaid / earnedIncl) * 100) : 0;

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
        label: lang === 'ar' ? 'نسبة السداد من المستحق' : 'Settlement Ratio vs. Earned',
        before: `${beforePayRatio}%`,
        after: `${afterPayRatio}%`,
        deltaLabel:
          earnedIncl > 0 && paymentAmount > 0
            ? `+${round2((paymentAmount / earnedIncl) * 100)}%`
            : undefined,
        tone: isOverpaid ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'إجمالي المدفوع للمقاول' : 'Cumulative Paid to Contractor',
        before: formatCurrency(beforePaid, currency),
        after: formatCurrency(afterPaid, currency),
        deltaLabel: paymentAmount > 0 ? `+${formatCurrency(paymentAmount, currency)}` : undefined,
        tone: 'emerald',
      },
      {
        label: lang === 'ar' ? 'الرصيد المتبقي للصرف' : 'Net Balance Due',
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
        label: lang === 'ar' ? 'المتبقي على هذه الفاتورة' : 'Selected Invoice Balance',
        before: formatCurrency(beforeInvoiceRemaining, currency),
        after: formatCurrency(Math.max(0, afterInvoiceRemaining), currency),
        deltaLabel: payAmt > 0 ? `-${formatCurrency(payAmt, currency)}` : undefined,
        tone: isOverInvoice ? 'amber' : afterInvoiceRemaining <= 0.05 ? 'emerald' : 'teal',
      },
      {
        label: lang === 'ar' ? 'إجمالي المسدد للمورد' : 'Total Paid to Supplier',
        before: formatCurrency(beforeSupplierPaid, currency),
        after: formatCurrency(afterSupplierPaid, currency),
        deltaLabel: payAmt > 0 ? `+${formatCurrency(payAmt, currency)}` : undefined,
        tone: 'emerald',
      },
      {
        label: lang === 'ar' ? 'إجمالي رصيد المورد المتبقي' : 'Total Supplier Net Due',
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
        label: lang === 'ar' ? 'رصيد العهد النشطة المتاح' : 'Active Custody Balance',
        before: formatCurrency(beforeActiveRemaining, currency),
        after: formatCurrency(afterActiveRemaining, currency),
        deltaLabel: amount > 0 ? `+${formatCurrency(amount, currency)}` : undefined,
        tone: 'teal',
      },
      {
        label: lang === 'ar' ? 'نسبة استهلاك سقف المرحلة' : 'Phase Cap Usage %',
        before: `${beforeCapPct}%`,
        after: `${afterCapPct}%`,
        deltaLabel:
          cap > 0 && amount > 0 ? `+${round2((amount / cap) * 100)}%` : undefined,
        tone: isOverCap ? 'red' : isNearCap ? 'amber' : 'default',
      },
      {
        label: lang === 'ar' ? 'المتاح تحت السقف المعتمد' : 'Remaining Headroom Under Cap',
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
        label: lang === 'ar' ? 'رصيد العهدة المختارة' : 'Selected Custody Balance',
        before: formatCurrency(custodyRemainingBefore, currency),
        after: formatCurrency(custodyRemainingAfter, currency),
        deltaLabel: expenseIncl > 0 ? `-${formatCurrency(expenseIncl, currency)}` : undefined,
        tone: isExceedingCustody ? 'red' : isLowCustody ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'إجمالي المصروفات النثرية (شامل 15%)' : 'Cumulative Petty Cash Spent',
        before: formatCurrency(totalSpentBefore, currency),
        after: formatCurrency(totalSpentAfter, currency),
        deltaLabel: expenseIncl > 0 ? `+${formatCurrency(expenseIncl, currency)}` : undefined,
        tone: 'default',
      },
      {
        label: lang === 'ar' ? 'المنصرف من سقف النثريات' : 'Spent vs. Phase Cap %',
        before: `${spentCapPctBefore}%`,
        after: `${spentCapPctAfter}%`,
        deltaLabel:
          cap > 0 && expenseIncl > 0 ? `+${round2((expenseIncl / cap) * 100)}%` : undefined,
        tone: spentCapPctAfter > 100 ? 'red' : spentCapPctAfter >= 85 ? 'amber' : 'emerald',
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
    pettyCashUnitAllowance: number;
  }
): ImpactPreviewResult {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const currency = state.projectInfo.currency || 'SAR';
  const allMetrics = computeAllBoqMetrics(state);

  const beforeTotalSellIncl = round2(
    allMetrics.reduce((s, m) => s + m.totalSellInclVat, 0)
  );
  // Profit is shown before VAT (VAT is not profit)
  const beforeTotalProfitIncl = round2(
    allMetrics.reduce((s, m) => s + m.expectedProfitExclVat, 0)
  );

  const existingMetric = input.editingBoqId
    ? allMetrics.find((m) => m.boqItem.id === input.editingBoqId)
    : undefined;

  const isLaborOnly =
    state.projectInfo.projectMode === 'Labor Only' || input.scopeType === 'Labor Only';
  const matUnitCost = isLaborOnly ? 0 : existingMetric?.materialUnitCost ?? 0;

  const qty = Math.max(0, Number(input.contractQty) || 0);
  const sellRate = Math.max(0, Number(input.sellRateExclVat) || 0);
  const laborRate = Math.max(0, Number(input.laborUnitRate) || 0);
  const pettyRate = Math.max(0, Number(input.pettyCashUnitAllowance) || 0);

  const directUnitCost = round2(matUnitCost + laborRate + pettyRate);
  const afterCostRatio =
    sellRate > 0 ? round2((directUnitCost / sellRate) * 100) : directUnitCost > 0 ? 999 : 0;
  const beforeCostRatio = existingMetric?.costRatioPct ?? 0;

  const newSellIncl = round2(qty * sellRate * (1 + vatRate));

  const newProfitIncl = round2(qty * sellRate - qty * directUnitCost);

  const afterTotalSellIncl = round2(
    beforeTotalSellIncl - (existingMetric?.totalSellInclVat ?? 0) + newSellIncl
  );
  const afterTotalProfitIncl = round2(
    beforeTotalProfitIncl - (existingMetric?.expectedProfitExclVat ?? 0) + newProfitIncl
  );

  const isLoss = afterCostRatio > 100;
  const isHighRisk = !isLoss && afterCostRatio > 85;
  const status: ImpactPreviewResult['status'] = isLoss
    ? 'critical'
    : isHighRisk
    ? 'warning'
    : 'safe';

  return {
    title: input.itemCode.trim() || (lang === 'ar' ? 'بند جديد' : 'New BOQ Item'),
    subtitle:
      lang === 'ar'
        ? `التكلفة المباشرة للوحدة: ${formatCurrency(directUnitCost, currency)} · البيع: ${formatCurrency(sellRate, currency)}`
        : `Direct unit cost: ${formatCurrency(directUnitCost, currency)} · Sell rate: ${formatCurrency(sellRate, currency)}`,
    status,
    warningMessage: isLoss
      ? lang === 'ar'
        ? `التكلفة المباشرة تتجاوز سعر البيع (${afterCostRatio}%) مما يحقق خسارة على البند.`
        : `Direct cost exceeds sell rate (${afterCostRatio}%), making this item loss-making.`
      : isHighRisk
      ? lang === 'ar'
        ? `نسبة التكلفة المباشرة مرتفعة (${afterCostRatio}%) وتقترب من هامش الخطر.`
        : `Direct cost ratio is high (${afterCostRatio}%) with a narrow profit margin.`
      : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'نسبة التكلفة المباشرة للبند' : 'Item Direct Cost Ratio',
        before: existingMetric ? `${beforeCostRatio}%` : '—',
        after: `${afterCostRatio}%`,
        tone: isLoss ? 'red' : isHighRisk ? 'amber' : 'emerald',
      },
      {
        label: lang === 'ar' ? 'إجمالي عقد المشروع (شامل 15%)' : 'Project Contract Value (Incl. VAT)',
        before: formatCurrency(beforeTotalSellIncl, currency),
        after: formatCurrency(afterTotalSellIncl, currency),
        tone: 'teal',
      },
      {
        label: lang === 'ar' ? 'الربح المتوقع للمشروع (قبل الضريبة)' : 'Expected Project Profit (excl. VAT)',
        before: formatCurrency(beforeTotalProfitIncl, currency),
        after: formatCurrency(afterTotalProfitIncl, currency),
        tone: afterTotalProfitIncl < 0 ? 'red' : 'emerald',
      },
    ],
  };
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
    approvedUnitPriceExclVat: number;
  }
): ImpactPreviewResult | null {
  const boq = state.boqItems.find((b) => b.id === input.boqItemId);
  if (!boq) return null;

  const currency = state.projectInfo.currency || 'SAR';
  const boqMetric = computeAllBoqMetrics(state).find((m) => m.boqItem.id === boq.id);
  if (!boqMetric) return null;

  const existingMat = input.editingMatId
    ? state.materialRecipes.find((m) => m.id === input.editingMatId)
    : undefined;
  const oldLineCost = existingMat
    ? round2(existingMat.qtyPerBoqUnit * existingMat.approvedUnitPriceExclVat)
    : 0;
  const newLineCost = round2(
    Math.max(0, Number(input.qtyPerBoqUnit) || 0) *
      Math.max(0, Number(input.approvedUnitPriceExclVat) || 0)
  );

  const beforeMatUnitCost = boqMetric.materialUnitCost;
  const afterMatUnitCost = round2(Math.max(0, beforeMatUnitCost - oldLineCost + newLineCost));

  const beforeDirectUnitCost = boqMetric.totalDirectUnitCost;
  const afterDirectUnitCost = round2(
    Math.max(0, beforeDirectUnitCost - oldLineCost + newLineCost)
  );

  const beforeCostRatio = boqMetric.costRatioPct;
  const afterCostRatio =
    boq.sellRateExclVat > 0
      ? round2((afterDirectUnitCost / boq.sellRateExclVat) * 100)
      : afterDirectUnitCost > 0
      ? 999
      : 0;

  const oldTotalReq = existingMat ? round2(boq.contractQty * existingMat.qtyPerBoqUnit) : 0;
  const newTotalReq = round2(boq.contractQty * Math.max(0, Number(input.qtyPerBoqUnit) || 0));

  const isLoss = afterCostRatio > 100;
  const isHighRisk = !isLoss && afterCostRatio > 85;
  const status: ImpactPreviewResult['status'] = isLoss
    ? 'critical'
    : isHighRisk
    ? 'warning'
    : 'safe';

  return {
    title: `${boq.itemCode} — ${input.materialName.trim() || (lang === 'ar' ? 'مادة جديدة' : 'New Material')}`,
    subtitle:
      lang === 'ar'
        ? `تكلفة المادة لكل ${boq.unit}: ${formatCurrency(newLineCost, currency)}`
        : `Material cost per ${boq.unit}: ${formatCurrency(newLineCost, currency)}`,
    status,
    warningMessage: isLoss
      ? lang === 'ar'
        ? `تعديل هذه المادة يرفع نسبة تكلفة البند إلى ${afterCostRatio}% (خسارة).`
        : `This material raises item cost ratio to ${afterCostRatio}% (loss-making).`
      : isHighRisk
      ? lang === 'ar'
        ? `تعديل هذه المادة يرفع نسبة تكلفة البند إلى ${afterCostRatio}% (مخاطرة عالية).`
        : `This material raises item cost ratio to ${afterCostRatio}% (high cost risk).`
      : undefined,
    metrics: [
      {
        label: lang === 'ar' ? `تكلفة المواد لكل ${boq.unit}` : `Material Cost / ${boq.unit}`,
        before: formatCurrency(beforeMatUnitCost, currency),
        after: formatCurrency(afterMatUnitCost, currency),
        tone: afterMatUnitCost > beforeMatUnitCost ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'نسبة التكلفة المباشرة للبند' : 'BOQ Item Cost Ratio %',
        before: `${beforeCostRatio}%`,
        after: `${afterCostRatio}%`,
        tone: isLoss ? 'red' : isHighRisk ? 'amber' : 'emerald',
      },
      {
        label: lang === 'ar' ? 'إجمالي احتياج العقد من المادة' : 'Total Contract Material Need',
        before: existingMat ? `${formatNumber(oldTotalReq)} ${existingMat.unit}` : '0',
        after: `${formatNumber(newTotalReq)} ${input.unit || 'Unit'}`,
        tone: 'default',
      },
    ],
  };
}
