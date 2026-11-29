import { LaborSplit, Language, ProjectState, RentalRateType } from '../types';
import {
  computeAllBoqMetrics,
  computeEquipmentRentalMetrics,
  computePettyCashSummary,
  computeSupplyMetrics,
  expenseInclVat,
  formatCurrency,
  formatNumber,
  getEffectiveBudgetPolicy,
  getEffectiveLaborUnitRate,
  getPartnerVatRate,
  getSubcontractorPayableFactor,
  getSubcontractorRateForItem,
  round2,
  VAT_RATE_DEFAULT,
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

  // Project-level materials budget check (actual deliveries Excl. VAT vs materialsCapPct of contract)
  const policy = getEffectiveBudgetPolicy(state);
  const contractValueExcl = round2(
    state.boqItems.reduce((s, b) => s + b.contractQty * b.sellRateExclVat, 0)
  );
  const materialsBudget = round2(contractValueExcl * (policy.materialsCapPct / 100));
  const beforeActualSuppliedExcl = round2(
    supplyMetrics.reduce((s, sm) => s + sm.totalExclVat, 0)
  );
  const newDeliveryExcl = round2(qty * unitPrice);
  const afterActualSuppliedExcl = round2(beforeActualSuppliedExcl + newDeliveryExcl);
  const afterMaterialsBudgetPct =
    materialsBudget > 0 ? round2((afterActualSuppliedExcl / materialsBudget) * 100) : 0;
  const isOverMaterialsBudget =
    materialsBudget > 0 && afterActualSuppliedExcl > materialsBudget + 0.01;

  let status: ImpactPreviewResult['status'] = 'safe';
  const warnings: string[] = [];

  if (isOverMaterialsBudget) {
    status = 'critical';
    warnings.push(
      lang === 'ar'
        ? `توريد هذه الدفعة يرفع إجمالي المواد الموردة إلى ${formatCurrency(afterActualSuppliedExcl, currency)} متجاوزاً مخصص المواد (${formatCurrency(materialsBudget, currency)}) بمقدار ${formatCurrency(afterActualSuppliedExcl - materialsBudget, currency)}.`
        : `This delivery brings supplied materials to ${formatCurrency(afterActualSuppliedExcl, currency)}, exceeding the materials budget (${formatCurrency(materialsBudget, currency)}) by ${formatCurrency(afterActualSuppliedExcl - materialsBudget, currency)}.`
    );
  }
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

  const metrics: ImpactMetricRow[] = [
    {
      label: lang === 'ar' ? 'التوريد مقابل الإنجاز' : 'Supply vs. Progress',
      before: `${beforeSupplyPct}%`,
      after: `${afterSupplyPct}%`,
      deltaLabel: lang === 'ar' ? `الإنجاز ${workPct}%` : `Progress ${workPct}%`,
      tone: isOverConsumed ? 'red' : afterSupplyPct > beforeSupplyPct ? 'teal' : 'default',
    },
    {
      label: lang === 'ar' ? 'متبقي الاحتياج' : 'Remaining Need',
      before: `${formatNumber(beforeRemaining)} ${mat.unit}`,
      after: `${formatNumber(afterRemaining)} ${mat.unit}`,
      deltaLabel: qty > 0 ? `-${formatNumber(qty)} ${mat.unit}` : undefined,
      tone: isOverContractQty ? 'red' : 'default',
    },
    {
      label: lang === 'ar' ? 'رصيد المورد' : 'Supplier Balance',
      before: formatCurrency(beforeSupplierDue, currency),
      after: formatCurrency(afterSupplierDue, currency),
      deltaLabel:
        netInvoiceDue > 0 ? `+${formatCurrency(netInvoiceDue, currency)}` : undefined,
      tone: netInvoiceDue > 0 ? 'amber' : 'emerald',
    },
  ];

  if (materialsBudget > 0) {
    metrics.push({
      label: lang === 'ar' ? 'مخصص المواد (فعلي)' : 'Materials Budget (Actual)',
      before: formatCurrency(beforeActualSuppliedExcl, currency),
      after: formatCurrency(afterActualSuppliedExcl, currency),
      deltaLabel:
        lang === 'ar'
          ? `${afterMaterialsBudgetPct}% من ${formatCurrency(materialsBudget, currency)}`
          : `${afterMaterialsBudgetPct}% of ${formatCurrency(materialsBudget, currency)}`,
      tone: isOverMaterialsBudget
        ? 'red'
        : afterMaterialsBudgetPct >= 85
        ? 'amber'
        : 'teal',
    });
  }

  return {
    title: `${boq.itemCode} — ${mat.materialName}`,
    subtitle:
      lang === 'ar'
        ? `إنجاز البند الحالي ${workPct}% · المورد: ${supplierKey || 'غير محدد'}`
        : `Current item progress ${workPct}% · Supplier: ${supplierKey || 'Unassigned'}`,
    status,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
    metrics,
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
    pettyCashUnitAllowance?: number;
  }
): ImpactPreviewResult {
  const currency = state.projectInfo.currency || 'SAR';
  const policy = getEffectiveBudgetPolicy(state);
  const allMetrics = computeAllBoqMetrics(state);

  const beforeContractExcl = round2(
    allMetrics.reduce((s, m) => s + m.totalSellExclVat, 0)
  );
  const beforeTotalProfitExcl = round2(
    allMetrics.reduce((s, m) => s + m.expectedProfitExclVat, 0)
  );
  const beforeProjectLabor = round2(
    allMetrics.reduce(
      (s, m) => s + m.boqItem.contractQty * getEffectiveLaborUnitRate(m.boqItem),
      0
    )
  );

  const existingMetric = input.editingBoqId
    ? allMetrics.find((m) => m.boqItem.id === input.editingBoqId)
    : undefined;
  const oldItemLabor = existingMetric
    ? round2(
        existingMetric.boqItem.contractQty *
          getEffectiveLaborUnitRate(existingMetric.boqItem)
      )
    : 0;

  const isLaborOnly =
    state.projectInfo.projectMode === 'Labor Only' || input.scopeType === 'Labor Only';
  const matUnitCost = isLaborOnly ? 0 : existingMetric?.materialUnitCost ?? 0;

  const qty = Math.max(0, Number(input.contractQty) || 0);
  const sellRate = Math.max(0, Number(input.sellRateExclVat) || 0);
  const laborRate = Math.max(0, Number(input.laborUnitRate) || 0);

  const directUnitCost = round2(matUnitCost + laborRate);
  const afterCostRatio =
    sellRate > 0 ? round2((directUnitCost / sellRate) * 100) : directUnitCost > 0 ? 999 : 0;
  const beforeCostRatio = existingMetric?.costRatioPct ?? 0;

  const newSellExcl = round2(qty * sellRate);
  const newItemLabor = round2(qty * laborRate);
  const newProfitExcl = round2(newSellExcl - qty * directUnitCost);

  const afterContractExcl = round2(
    Math.max(0, beforeContractExcl - (existingMetric?.totalSellExclVat ?? 0) + newSellExcl)
  );
  const afterTotalProfitExcl = round2(
    beforeTotalProfitExcl - (existingMetric?.expectedProfitExclVat ?? 0) + newProfitExcl
  );
  const afterProjectLabor = round2(
    Math.max(0, beforeProjectLabor - oldItemLabor + newItemLabor)
  );

  // Project Labor Budget allocation (from BudgetPolicy)
  const beforeLaborBudget = round2(beforeContractExcl * (policy.laborCapPct / 100));
  const afterLaborBudget = round2(afterContractExcl * (policy.laborCapPct / 100));
  const beforeLaborRemaining = round2(beforeLaborBudget - beforeProjectLabor);
  const afterLaborRemaining = round2(afterLaborBudget - afterProjectLabor);
  const afterLaborBudgetPct =
    afterLaborBudget > 0
      ? round2((afterProjectLabor / afterLaborBudget) * 100)
      : afterProjectLabor > 0
      ? 999
      : 0;

  const isLoss = afterCostRatio > 100;
  const isHighRisk = !isLoss && afterCostRatio > 85;
  const isLaborBudgetExceeded =
    afterLaborBudget > 0 && afterProjectLabor > afterLaborBudget + 0.01;
  const isLaborBudgetNear =
    !isLaborBudgetExceeded && afterLaborBudget > 0 && afterLaborBudgetPct >= 85 && newItemLabor > 0;

  const status: ImpactPreviewResult['status'] =
    isLoss || isLaborBudgetExceeded
      ? 'critical'
      : isHighRisk || isLaborBudgetNear
      ? 'warning'
      : 'safe';

  const warnings: string[] = [];
  if (isLaborBudgetExceeded) {
    warnings.push(
      lang === 'ar'
        ? `تجاوز مخصص المصنعية بمقدار ${formatCurrency(afterProjectLabor - afterLaborBudget, currency)} — إجمالي المصنعية سيصبح ${formatCurrency(afterProjectLabor, currency)} مقابل المخصص ${formatCurrency(afterLaborBudget, currency)} (${afterLaborBudgetPct}%).`
        : `Labor budget exceeded by ${formatCurrency(afterProjectLabor - afterLaborBudget, currency)} — total labor will be ${formatCurrency(afterProjectLabor, currency)} vs. ${formatCurrency(afterLaborBudget, currency)} budget (${afterLaborBudgetPct}%).`
    );
  } else if (isLaborBudgetNear) {
    warnings.push(
      lang === 'ar'
        ? `استهلاك مخصص المصنعية سيصل إلى ${afterLaborBudgetPct}% (المتبقي ${formatCurrency(afterLaborRemaining, currency)}).`
        : `Labor budget usage will reach ${afterLaborBudgetPct}% (${formatCurrency(afterLaborRemaining, currency)} remaining).`
    );
  }
  if (isLoss) {
    warnings.push(
      lang === 'ar'
        ? `التكلفة المباشرة تتجاوز سعر البيع (${afterCostRatio}%) مما يحقق خسارة على البند.`
        : `Direct cost exceeds sell rate (${afterCostRatio}%), making this item loss-making.`
    );
  } else if (isHighRisk) {
    warnings.push(
      lang === 'ar'
        ? `نسبة التكلفة المباشرة مرتفعة (${afterCostRatio}%) وتقترب من هامش الخطر.`
        : `Direct cost ratio is high (${afterCostRatio}%) with a narrow profit margin.`
    );
  }

  return {
    title: input.itemCode.trim() || (lang === 'ar' ? 'بند جديد' : 'New BOQ Item'),
    subtitle:
      lang === 'ar'
        ? `مصنعية البند: ${formatCurrency(newItemLabor, currency)} · مخصص المصنعية بالمشروع (${policy.laborCapPct}%): ${formatCurrency(afterLaborBudget, currency)}`
        : `Item labor: ${formatCurrency(newItemLabor, currency)} · Project labor budget (${policy.laborCapPct}%): ${formatCurrency(afterLaborBudget, currency)}`,
    status,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'استهلاك مخصص المصنعية' : 'Labor Budget Used',
        before: formatCurrency(beforeProjectLabor, currency),
        after: formatCurrency(afterProjectLabor, currency),
        deltaLabel:
          afterLaborBudget > 0
            ? lang === 'ar'
              ? `${afterLaborBudgetPct}% من ${formatCurrency(afterLaborBudget, currency)}`
              : `${afterLaborBudgetPct}% of ${formatCurrency(afterLaborBudget, currency)}`
            : undefined,
        tone: isLaborBudgetExceeded ? 'red' : isLaborBudgetNear ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'المتبقي من مخصص المصنعية' : 'Remaining Labor Budget',
        before: formatCurrency(beforeLaborRemaining, currency),
        after: formatCurrency(afterLaborRemaining, currency),
        deltaLabel:
          newItemLabor !== oldItemLabor
            ? `${newItemLabor > oldItemLabor ? '-' : '+'}${formatCurrency(Math.abs(newItemLabor - oldItemLabor), currency)}`
            : undefined,
        tone: isLaborBudgetExceeded ? 'red' : isLaborBudgetNear ? 'amber' : 'emerald',
      },
      {
        label: lang === 'ar' ? 'نسبة تكلفة البند' : 'Item Cost Ratio',
        before: existingMetric ? `${beforeCostRatio}%` : '—',
        after: `${afterCostRatio}%`,
        tone: isLoss ? 'red' : isHighRisk ? 'amber' : 'emerald',
      },
      {
        label: lang === 'ar' ? 'الهامش التقديري للمشروع' : 'Project Estimated Margin',
        before: formatCurrency(beforeTotalProfitExcl, currency),
        after: formatCurrency(afterTotalProfitExcl, currency),
        tone: afterTotalProfitExcl < 0 ? 'red' : 'emerald',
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
    totalQty?: number;
    approvedUnitPriceExclVat: number;
  }
): ImpactPreviewResult | null {
  const boq = state.boqItems.find((b) => b.id === input.boqItemId);
  if (!boq) return null;

  const currency = state.projectInfo.currency || 'SAR';
  const policy = getEffectiveBudgetPolicy(state);
  const allMetrics = computeAllBoqMetrics(state);
  const boqMetric = allMetrics.find((m) => m.boqItem.id === boq.id);
  if (!boqMetric) return null;

  const existingMat = input.editingMatId
    ? state.materialRecipes.find((m) => m.id === input.editingMatId)
    : undefined;

  const oldTotalReq = existingMat ? round2(boq.contractQty * existingMat.qtyPerBoqUnit) : 0;
  const oldMatTotalExcl = existingMat
    ? round2(oldTotalReq * existingMat.approvedUnitPriceExclVat)
    : 0;
  const oldLineCost = existingMat
    ? round2(existingMat.qtyPerBoqUnit * existingMat.approvedUnitPriceExclVat)
    : 0;

  const unitPrice = Math.max(0, Number(input.approvedUnitPriceExclVat) || 0);
  const newTotalReq =
    typeof input.totalQty === 'number'
      ? round2(Math.max(0, input.totalQty))
      : round2(boq.contractQty * Math.max(0, Number(input.qtyPerBoqUnit) || 0));
  const newMatTotalExcl = round2(newTotalReq * unitPrice);
  const newLineCost =
    boq.contractQty > 0
      ? round2(newMatTotalExcl / boq.contractQty)
      : round2(Math.max(0, Number(input.qtyPerBoqUnit) || 0) * unitPrice);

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

  // Project-wide Materials Budget Allocation check
  const contractValueExcl = round2(
    allMetrics.reduce((s, m) => s + m.totalSellExclVat, 0)
  );
  const materialsBudget = round2(contractValueExcl * (policy.materialsCapPct / 100));
  const beforeProjectMaterials = round2(
    allMetrics.reduce((s, m) => {
      const isLaborOnly =
        state.projectInfo.projectMode === 'Labor Only' || m.boqItem.scopeType === 'Labor Only';
      if (isLaborOnly) return s;
      const itemMatTotal = m.materials.reduce(
        (ms, mat) => ms + m.boqItem.contractQty * mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat,
        0
      );
      return s + itemMatTotal;
    }, 0)
  );
  const afterProjectMaterials = round2(
    Math.max(0, beforeProjectMaterials - oldMatTotalExcl + newMatTotalExcl)
  );
  const beforeBudgetRem = round2(materialsBudget - beforeProjectMaterials);
  const afterBudgetRem = round2(materialsBudget - afterProjectMaterials);
  const afterBudgetPct =
    materialsBudget > 0
      ? round2((afterProjectMaterials / materialsBudget) * 100)
      : afterProjectMaterials > 0
      ? 999
      : 0;

  const isBudgetExceeded =
    materialsBudget > 0 && afterProjectMaterials > materialsBudget + 0.01;
  const isBudgetNear =
    !isBudgetExceeded && materialsBudget > 0 && afterBudgetPct >= 85 && newMatTotalExcl > 0;
  const isLoss = afterCostRatio > 100;
  const isHighRisk = !isLoss && afterCostRatio > 85;

  const status: ImpactPreviewResult['status'] =
    isBudgetExceeded || isLoss
      ? 'critical'
      : isBudgetNear || isHighRisk
      ? 'warning'
      : 'safe';

  const warnings: string[] = [];
  if (isBudgetExceeded) {
    warnings.push(
      lang === 'ar'
        ? `تجاوز مخصص المواد بمقدار ${formatCurrency(afterProjectMaterials - materialsBudget, currency)} — إجمالي المواد سيصبح ${formatCurrency(afterProjectMaterials, currency)} مقابل المخصص ${formatCurrency(materialsBudget, currency)} (${afterBudgetPct}%).`
        : `Materials budget exceeded by ${formatCurrency(afterProjectMaterials - materialsBudget, currency)} — total materials will reach ${formatCurrency(afterProjectMaterials, currency)} vs. ${formatCurrency(materialsBudget, currency)} budget (${afterBudgetPct}%).`
    );
  } else if (isBudgetNear) {
    warnings.push(
      lang === 'ar'
        ? `استهلاك مخصص المواد سيصل إلى ${afterBudgetPct}% (المتبقي ${formatCurrency(afterBudgetRem, currency)}).`
        : `Materials budget usage will reach ${afterBudgetPct}% (${formatCurrency(afterBudgetRem, currency)} remaining).`
    );
  }
  if (isLoss) {
    warnings.push(
      lang === 'ar'
        ? `إضافة هذه المادة ترفع تكلفة البند إلى ${afterCostRatio}% من سعر البيع (خسارة).`
        : `This material raises item cost ratio to ${afterCostRatio}% (loss-making).`
    );
  } else if (isHighRisk) {
    warnings.push(
      lang === 'ar'
        ? `إضافة هذه المادة ترفع نسبة تكلفة البند إلى ${afterCostRatio}% (مخاطرة عالية).`
        : `This material raises item cost ratio to ${afterCostRatio}% (high cost risk).`
    );
  }

  const unitLabel = input.unit.trim();
  const qtyBadge =
    newTotalReq > 0
      ? `${formatNumber(newTotalReq, newTotalReq % 1 === 0 ? 0 : 2)}${unitLabel ? ` ${unitLabel}` : ''}`
      : undefined;

  return {
    title: `${boq.itemCode} — ${input.materialName.trim() || (lang === 'ar' ? 'مادة جديدة' : 'New Material')}`,
    subtitle:
      lang === 'ar'
        ? `قيمة المادة: ${formatCurrency(newMatTotalExcl, currency)} · مخصص المواد (${policy.materialsCapPct}%): ${formatCurrency(materialsBudget, currency)}`
        : `Material value: ${formatCurrency(newMatTotalExcl, currency)} · Materials budget (${policy.materialsCapPct}%): ${formatCurrency(materialsBudget, currency)}`,
    status,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'استهلاك مخصص المواد' : 'Materials Budget Used',
        before: formatCurrency(beforeProjectMaterials, currency),
        after: formatCurrency(afterProjectMaterials, currency),
        deltaLabel:
          materialsBudget > 0
            ? lang === 'ar'
              ? `${afterBudgetPct}% من ${formatCurrency(materialsBudget, currency)}`
              : `${afterBudgetPct}% of ${formatCurrency(materialsBudget, currency)}`
            : undefined,
        tone: isBudgetExceeded ? 'red' : isBudgetNear ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'المتبقي من مخصص المواد' : 'Remaining Materials Budget',
        before: formatCurrency(beforeBudgetRem, currency),
        after: formatCurrency(afterBudgetRem, currency),
        deltaLabel:
          newMatTotalExcl !== oldMatTotalExcl
            ? `${newMatTotalExcl > oldMatTotalExcl ? '-' : '+'}${formatCurrency(Math.abs(newMatTotalExcl - oldMatTotalExcl), currency)}`
            : undefined,
        tone: isBudgetExceeded ? 'red' : isBudgetNear ? 'amber' : 'emerald',
      },
      {
        label: lang === 'ar' ? 'قيمة هذه المادة للبند' : 'This Material Total Cost',
        before: formatCurrency(oldMatTotalExcl, currency),
        after: formatCurrency(newMatTotalExcl, currency),
        deltaLabel: qtyBadge,
        tone: newMatTotalExcl > oldMatTotalExcl ? 'amber' : 'default',
      },
      {
        label: lang === 'ar' ? 'نسبة تكلفة البند' : 'Item Cost Ratio',
        before: `${beforeCostRatio}%`,
        after: `${afterCostRatio}%`,
        tone: isLoss ? 'red' : isHighRisk ? 'amber' : 'emerald',
      },
    ],
  };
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

  const currency = state.projectInfo.currency || 'SAR';
  const policy = getEffectiveBudgetPolicy(state);
  const allMetrics = computeAllBoqMetrics(state);
  const contractValueExcl = round2(
    allMetrics.reduce((s, m) => s + m.totalSellExclVat, 0)
  );
  const laborBudget = round2(contractValueExcl * (policy.laborCapPct / 100));

  const beforeProjectLabor = round2(
    allMetrics.reduce(
      (s, m) => s + m.boqItem.contractQty * getEffectiveLaborUnitRate(m.boqItem),
      0
    )
  );
  const beforeProfit = round2(
    allMetrics.reduce((s, m) => s + m.expectedProfitExclVat, 0)
  );

  const targetSet = new Set(input.boqItemIds);
  let afterProjectLabor = 0;
  let afterProfit = 0;
  const lossItems: string[] = [];

  for (const m of allMetrics) {
    const item = m.boqItem;
    let nextLaborRate = getEffectiveLaborUnitRate(item);

    if (targetSet.has(item.id)) {
      if (input.boqItemIds.length === 1 && input.laborSplits && input.laborSplits.length > 0) {
        const valid = input.laborSplits.filter((sp) => sp.subcontractorName.trim() !== '');
        if (valid.length > 0) {
          nextLaborRate = getEffectiveLaborUnitRate({ ...item, laborSplits: valid });
        }
      } else if (typeof input.laborUnitRate === 'number' && !Number.isNaN(input.laborUnitRate)) {
        nextLaborRate = Math.max(0, input.laborUnitRate);
      } else if (input.clearSplits) {
        nextLaborRate = item.laborUnitRate;
      }
    }

    const itemLabor = round2(item.contractQty * nextLaborRate);
    afterProjectLabor = round2(afterProjectLabor + itemLabor);

    const directUnit = round2(m.materialUnitCost + nextLaborRate);
    const itemProfit = round2(m.totalSellExclVat - item.contractQty * directUnit);
    afterProfit = round2(afterProfit + itemProfit);
    if (item.sellRateExclVat > 0 && directUnit > item.sellRateExclVat + 0.01) {
      lossItems.push(item.itemCode);
    }
  }

  const beforeRem = round2(laborBudget - beforeProjectLabor);
  const afterRem = round2(laborBudget - afterProjectLabor);
  const afterBudgetPct =
    laborBudget > 0
      ? round2((afterProjectLabor / laborBudget) * 100)
      : afterProjectLabor > 0
      ? 999
      : 0;

  const isExceeded = laborBudget > 0 && afterProjectLabor > laborBudget + 0.01;
  const isNear = !isExceeded && laborBudget > 0 && afterBudgetPct >= 85;
  const status: ImpactPreviewResult['status'] =
    isExceeded || lossItems.length > 0 ? 'critical' : isNear ? 'warning' : 'safe';

  const warnings: string[] = [];
  if (isExceeded) {
    warnings.push(
      lang === 'ar'
        ? `تجاوز مخصص المصنعية بمقدار ${formatCurrency(afterProjectLabor - laborBudget, currency)} — إجمالي المصنعية سيصبح ${formatCurrency(afterProjectLabor, currency)} مقابل المخصص ${formatCurrency(laborBudget, currency)} (${afterBudgetPct}%).`
        : `Labor budget exceeded by ${formatCurrency(afterProjectLabor - laborBudget, currency)} — total labor will reach ${formatCurrency(afterProjectLabor, currency)} vs. ${formatCurrency(laborBudget, currency)} (${afterBudgetPct}%).`
    );
  } else if (isNear) {
    warnings.push(
      lang === 'ar'
        ? `استهلاك مخصص المصنعية سيصل إلى ${afterBudgetPct}% (المتبقي ${formatCurrency(afterRem, currency)}).`
        : `Labor budget usage will reach ${afterBudgetPct}% (${formatCurrency(afterRem, currency)} remaining).`
    );
  }
  if (lossItems.length > 0) {
    warnings.push(
      lang === 'ar'
        ? `سعر المصنعية يجعل البنود التالية محققة للخسارة: ${lossItems.join('، ')}.`
        : `This labor rate makes the following item(s) loss-making: ${lossItems.join(', ')}.`
    );
  }

  return {
    title:
      lang === 'ar'
        ? `إسناد مصنعية (${input.boqItemIds.length} ${input.boqItemIds.length === 1 ? 'بند' : 'بنود'})`
        : `Labor Assignment (${input.boqItemIds.length} item${input.boqItemIds.length === 1 ? '' : 's'})`,
    subtitle:
      lang === 'ar'
        ? `مخصص المصنعية بالمشروع (${policy.laborCapPct}%): ${formatCurrency(laborBudget, currency)}`
        : `Project labor budget (${policy.laborCapPct}%): ${formatCurrency(laborBudget, currency)}`,
    status,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
    metrics: [
      {
        label: lang === 'ar' ? 'استهلاك مخصص المصنعية' : 'Labor Budget Used',
        before: formatCurrency(beforeProjectLabor, currency),
        after: formatCurrency(afterProjectLabor, currency),
        deltaLabel:
          laborBudget > 0
            ? lang === 'ar'
              ? `${afterBudgetPct}% من ${formatCurrency(laborBudget, currency)}`
              : `${afterBudgetPct}% of ${formatCurrency(laborBudget, currency)}`
            : undefined,
        tone: isExceeded ? 'red' : isNear ? 'amber' : 'teal',
      },
      {
        label: lang === 'ar' ? 'المتبقي من مخصص المصنعية' : 'Remaining Labor Budget',
        before: formatCurrency(beforeRem, currency),
        after: formatCurrency(afterRem, currency),
        tone: isExceeded ? 'red' : isNear ? 'amber' : 'emerald',
      },
      {
        label: lang === 'ar' ? 'الهامش التقديري للمشروع' : 'Project Estimated Margin',
        before: formatCurrency(beforeProfit, currency),
        after: formatCurrency(afterProfit, currency),
        tone: afterProfit < 0 ? 'red' : 'emerald',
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
