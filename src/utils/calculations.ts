import { todayLocal } from './date';
import { findPartnerProfile } from './partners';
import {
  BoqItem,
  PartnerRole,
  PettyCashExpense,
  ComputedBoqMetrics,
  ComputedSupplyMetrics,
  MaterialRecipeItem,
  MaterialVarianceAlert,
  PaymentStatus,
  ProjectAlert,
  ProjectState,
  RiskLevel,
} from '../types';

export const VAT_RATE_DEFAULT = 0.15;

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * VAT rate that actually applies to a partner. Individuals (and companies
 * marked as not VAT-registered) do not charge VAT, so their dues are not
 * grossed-up by 15%.
 */
export function getPartnerVatRate(
  state: ProjectState,
  role: PartnerRole,
  name: string
): number {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const profile = findPartnerProfile(state, role, name);
  if (!profile) return vatRate;
  const registered = profile.vatRegistered ?? profile.entityType !== 'individual';
  return registered ? vatRate : 0;
}

export function isPartnerVatExempt(state: ProjectState, role: PartnerRole, name: string): boolean {
  return getPartnerVatRate(state, role, name) === 0;
}

/** Net / VAT / gross for a petty-cash receipt, honouring its VAT mode. */
export function getExpenseAmounts(
  e: Pick<PettyCashExpense, 'amountExclVat' | 'vatMode' | 'amountInclVat'>,
  vatRate: number
): { excl: number; vat: number; incl: number } {
  const excl = round2(e.amountExclVat);
  let incl: number;
  if (e.vatMode === 'none') incl = excl;
  else if (e.vatMode === 'incl' && typeof e.amountInclVat === 'number') incl = round2(e.amountInclVat);
  else incl = round2(excl * (1 + vatRate));
  return { excl, vat: round2(incl - excl), incl };
}

export function expenseInclVat(e: PettyCashExpense, vatRate: number): number {
  return getExpenseAmounts(e, vatRate).incl;
}

/** Converts what the user typed on the receipt into the stored fields. */
export function buildExpenseAmountFields(
  enteredAmount: number,
  mode: 'excl' | 'incl' | 'none',
  vatRate: number
): Pick<PettyCashExpense, 'amountExclVat' | 'vatMode' | 'amountInclVat'> {
  const amt = round2(Math.max(0, enteredAmount));
  if (mode === 'incl') {
    return { amountExclVat: round2(amt / (1 + vatRate)), vatMode: 'incl', amountInclVat: amt };
  }
  if (mode === 'none') return { amountExclVat: amt, vatMode: 'none', amountInclVat: undefined };
  return { amountExclVat: amt, vatMode: 'excl', amountInclVat: undefined };
}

/** Earned value of one progress measurement, excl. and incl. the partner's VAT. */
export function getMeasurementPayable(
  state: ProjectState,
  pm: { boqItemId: string; subcontractorName: string; newlyExecutedQty: number }
): { excl: number; incl: number; vatRate: number } {
  const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
  const rate = boq ? getSubcontractorRateForItem(boq, pm.subcontractorName) : 0;
  const excl = round2(pm.newlyExecutedQty * rate);
  const v = getPartnerVatRate(state, 'subcontractor', pm.subcontractorName);
  return { excl, incl: round2(excl * (1 + v)), vatRate: v };
}

export function getRiskLevel(costRatioPct: number): RiskLevel {
  if (costRatioPct <= 70.0) return 'safe';
  if (costRatioPct <= 85.0) return 'medium';
  if (costRatioPct <= 100.0) return 'high';
  return 'loss';
}

export function getEffectiveLaborUnitRate(item: BoqItem): number {
  if (!item.laborSplits || item.laborSplits.length === 0) {
    return item.laborUnitRate;
  }
  const totalQty = item.laborSplits.reduce((s, sp) => s + sp.allocatedQty, 0);
  const totalCost = item.laborSplits.reduce(
    (s, sp) => s + sp.allocatedQty * sp.laborUnitRate,
    0
  );
  if (item.contractQty > 0) {
    return round2(totalCost / item.contractQty);
  }
  return totalQty > 0 ? round2(totalCost / totalQty) : item.laborUnitRate;
}

export function getSubcontractorRateForItem(
  item: BoqItem,
  subcontractorName: string
): number {
  if (item.laborSplits && item.laborSplits.length > 0) {
    const match = item.laborSplits.find(
      (sp) => sp.subcontractorName === subcontractorName
    );
    if (match) return match.laborUnitRate;
  }
  return item.laborUnitRate;
}

export function computeBoqItemMetrics(
  item: BoqItem,
  state: ProjectState
): ComputedBoqMetrics {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const isLaborOnly =
    state.projectInfo.projectMode === 'Labor Only' || item.scopeType === 'Labor Only';

  const materials = state.materialRecipes.filter((m) => m.boqItemId === item.id);

  const materialUnitCost = isLaborOnly
    ? 0
    : round2(
        materials.reduce(
          (sum, mat) => sum + mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat,
          0
        )
      );

  const effectiveLaborUnitRate = getEffectiveLaborUnitRate(item);

  const totalDirectUnitCost = round2(
    materialUnitCost + effectiveLaborUnitRate + item.pettyCashUnitAllowance
  );

  const costRatioPct =
    item.sellRateExclVat > 0
      ? round2((totalDirectUnitCost / item.sellRateExclVat) * 100)
      : totalDirectUnitCost > 0
      ? 999.9
      : 0;

  const riskLevel = getRiskLevel(costRatioPct);

  const totalSellExclVat = round2(item.contractQty * item.sellRateExclVat);
  const totalSellInclVat = round2(totalSellExclVat * (1 + vatRate));

  const totalDirectCostExclVat = round2(item.contractQty * totalDirectUnitCost);
  const totalDirectCostInclVat = round2(totalDirectCostExclVat * (1 + vatRate));

  const expectedProfitExclVat = round2(totalSellExclVat - totalDirectCostExclVat);
  const expectedProfitInclVat = round2(totalSellInclVat - totalDirectCostInclVat);

  const itemMeasurements = state.progressMeasurements.filter(
    (p) => p.boqItemId === item.id
  );
  const cumulativeExecutedQty = round2(
    itemMeasurements.reduce((sum, p) => sum + p.newlyExecutedQty, 0)
  );

  const remainingQty = round2(Math.max(0, item.contractQty - cumulativeExecutedQty));
  const completionPct =
    item.contractQty > 0
      ? round2(Math.min(100, (cumulativeExecutedQty / item.contractQty) * 100))
      : 0;

  const subcontractorPayableExclVat = round2(
    itemMeasurements.reduce(
      (sum, p) =>
        sum +
        p.newlyExecutedQty * getSubcontractorRateForItem(item, p.subcontractorName),
      0
    )
  );
  const subcontractorPayableInclVat = round2(
    itemMeasurements.reduce(
      (sum, p) =>
        sum +
        p.newlyExecutedQty *
          getSubcontractorRateForItem(item, p.subcontractorName) *
          (1 + getPartnerVatRate(state, 'subcontractor', p.subcontractorName)),
      0
    )
  );

  return {
    boqItem: item,
    materials,
    materialUnitCost,
    totalDirectUnitCost,
    costRatioPct,
    riskLevel,
    totalSellExclVat,
    totalSellInclVat,
    totalDirectCostExclVat,
    totalDirectCostInclVat,
    expectedProfitExclVat,
    expectedProfitInclVat,
    cumulativeExecutedQty,
    remainingQty,
    completionPct,
    subcontractorPayableExclVat,
    subcontractorPayableInclVat,
  };
}

export function computeAllBoqMetrics(state: ProjectState): ComputedBoqMetrics[] {
  return state.boqItems.map((item) => computeBoqItemMetrics(item, state));
}

export function computeSupplyMetrics(state: ProjectState): ComputedSupplyMetrics[] {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;

  return state.supplyDeliveries.map((delivery) => {
    const boqItem = state.boqItems.find((b) => b.id === delivery.boqItemId);
    const material = state.materialRecipes.find((m) => m.id === delivery.materialId);

    const totalExclVat = round2(delivery.deliveredQty * delivery.actualUnitPriceExclVat);
    const vatAmount = round2(
      totalExclVat * getPartnerVatRate(state, 'supplier', delivery.supplierName)
    );
    const totalInclVat = round2(totalExclVat + vatAmount);

    const paidAmountInclVat = round2(
      delivery.payments.reduce((sum, p) => sum + p.amountInclVat, 0)
    );

    const remainingBalanceInclVat = round2(
      Math.max(0, totalInclVat - paidAmountInclVat)
    );

    let paymentStatus: PaymentStatus = 'Unpaid';
    if (paidAmountInclVat >= totalInclVat - 0.05 && totalInclVat > 0) {
      paymentStatus = 'Paid in Full';
    } else if (paidAmountInclVat > 0) {
      paymentStatus = 'Partially Paid';
    }

    return {
      delivery,
      boqItem,
      material,
      totalExclVat,
      vatAmount,
      totalInclVat,
      paidAmountInclVat,
      remainingBalanceInclVat,
      paymentStatus,
    };
  });
}

export function computeMaterialVariances(state: ProjectState): MaterialVarianceAlert[] {
  const boqMetricsMap = new Map<string, ComputedBoqMetrics>();
  for (const m of computeAllBoqMetrics(state)) {
    boqMetricsMap.set(m.boqItem.id, m);
  }

  const alerts: MaterialVarianceAlert[] = [];

  for (const mat of state.materialRecipes) {
    const boqMetric = boqMetricsMap.get(mat.boqItemId);
    if (!boqMetric) continue;

    const item = boqMetric.boqItem;
    const isLaborOnly =
      state.projectInfo.projectMode === 'Labor Only' || item.scopeType === 'Labor Only';
    if (isLaborOnly) continue;

    const totalRequiredContractQty = round2(item.contractQty * mat.qtyPerBoqUnit);
    const cumulativeDeliveredQty = round2(
      state.supplyDeliveries
        .filter((d) => d.materialId === mat.id)
        .reduce((sum, d) => sum + d.deliveredQty, 0)
    );

    if (cumulativeDeliveredQty === 0) continue;

    const materialSupplyPct =
      totalRequiredContractQty > 0
        ? round2((cumulativeDeliveredQty / totalRequiredContractQty) * 100)
        : 0;

    const itemWorkProgressPct = boqMetric.completionPct;
    const variancePct = round2(materialSupplyPct - itemWorkProgressPct);
    const expectedQtyAtProgress = round2(
      totalRequiredContractQty * (itemWorkProgressPct / 100)
    );
    const excessQty = round2(Math.max(0, cumulativeDeliveredQty - expectedQtyAtProgress));
    const isOverConsumed = materialSupplyPct > itemWorkProgressPct + 5;

    alerts.push({
      boqItemId: item.id,
      itemCode: item.itemCode,
      itemDescriptionAr: item.descriptionAr,
      itemDescriptionEn: item.descriptionEn,
      materialId: mat.id,
      materialName: mat.materialName,
      unit: mat.unit,
      totalRequiredContractQty,
      cumulativeDeliveredQty,
      materialSupplyPct,
      itemWorkProgressPct,
      variancePct,
      expectedQtyAtProgress,
      excessQty,
      isOverConsumed,
    });
  }

  return alerts.sort((a, b) => Number(b.isOverConsumed) - Number(a.isOverConsumed) || b.variancePct - a.variancePct);
}

export function computeMaxPhasePettyCash(state: ProjectState): {
  exclVat: number;
  inclVat: number;
} {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const exclVat = round2(
    state.boqItems.reduce(
      (sum, item) => sum + item.contractQty * item.pettyCashUnitAllowance,
      0
    )
  );
  const inclVat = round2(exclVat * (1 + vatRate));
  return { exclVat, inclVat };
}

export function computePettyCashSummary(state: ProjectState) {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const maxPhase = computeMaxPhasePettyCash(state);
  const boqMetrics = computeAllBoqMetrics(state);
  const earnedAllowanceExclVat = round2(
    boqMetrics.reduce(
      (sum, m) => sum + m.cumulativeExecutedQty * m.boqItem.pettyCashUnitAllowance,
      0
    )
  );
  const earnedAllowanceInclVat = round2(earnedAllowanceExclVat * (1 + vatRate));

  const totalIssuedInclVat = round2(
    state.pettyCashCustodies.reduce((sum, c) => sum + c.issuedAmountInclVat, 0)
  );

  const totalSpentExclVat = round2(
    state.pettyCashExpenses.reduce((sum, e) => sum + e.amountExclVat, 0)
  );
  const totalSpentInclVat = round2(
    state.pettyCashExpenses.reduce((sum, e) => sum + expenseInclVat(e, vatRate), 0)
  );
  const totalSpentVat = round2(totalSpentInclVat - totalSpentExclVat);

  const totalSettledInclVat = round2(
    state.pettyCashCustodies
      .filter((c) => c.status === 'Settled')
      .reduce((sum, c) => sum + c.settledAmountInclVat, 0)
  );

  const totalCarriedForwardInclVat = round2(
    state.pettyCashCustodies
      .filter((c) => c.status === 'Carried Forward')
      .reduce((sum, c) => sum + c.carriedForwardAmountInclVat, 0)
  );

  const activeCustodyIssued = round2(
    state.pettyCashCustodies
      .filter((c) => c.status === 'Active')
      .reduce((sum, c) => sum + c.issuedAmountInclVat, 0)
  );

  const activeCustodySpent = round2(
    state.pettyCashExpenses
      .filter((e) => {
        const c = state.pettyCashCustodies.find((cu) => cu.id === e.custodyId);
        return c?.status === 'Active';
      })
      .reduce((sum, e) => sum + expenseInclVat(e, vatRate), 0)
  );

  const activeCustodyRemaining = round2(
    Math.max(0, activeCustodyIssued - activeCustodySpent)
  );

  const totalExposureAgainstPhase = round2(
    activeCustodyIssued + totalCarriedForwardInclVat
  );

  const isOverPhaseLimit = totalExposureAgainstPhase > maxPhase.inclVat;

  return {
    maxPhaseExclVat: maxPhase.exclVat,
    maxPhaseInclVat: maxPhase.inclVat,
    earnedAllowanceExclVat,
    earnedAllowanceInclVat,
    totalIssuedInclVat,
    totalSpentExclVat,
    totalSpentVat,
    totalSpentInclVat,
    totalSettledInclVat,
    totalCarriedForwardInclVat,
    activeCustodyIssued,
    activeCustodySpent,
    activeCustodyRemaining,
    totalExposureAgainstPhase,
    isOverPhaseLimit,
  };
}

export function formatCurrency(value: number, currency = 'SAR'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${formatted} ${currency}`;
}

export function formatNumber(value: number, decimals = 2): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

function diffDaysSafe(fromIso: string | undefined, toIso: string): number {
  if (!fromIso) return 0;
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return 0;
  return Math.max(0, Math.floor((toMs - fromMs) / 86400000));
}

export function computeProjectAlerts(
  state: ProjectState,
  referenceDate?: string
): ProjectAlert[] {
  const todayIso = referenceDate || todayLocal();
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;

  const boqMetrics = computeAllBoqMetrics(state);
  const supplyMetrics = computeSupplyMetrics(state);
  const variances = computeMaterialVariances(state);
  const pettySummary = computePettyCashSummary(state);

  const alerts: ProjectAlert[] = [];

  // 1. Over-Consumption / Waste Alerts
  for (const v of variances) {
    if (!v.isOverConsumed) continue;
    alerts.push({
      id: `waste-${v.materialId}`,
      category: 'waste',
      severity: v.variancePct >= 15 ? 'critical' : 'warning',
      refCode: v.itemCode,
      titleAr: `هدر / إفراط في التوريد: ${v.materialName}`,
      titleEn: `Over-Consumption / Waste: ${v.materialName}`,
      detailAr: `نسبة التوريد ${v.materialSupplyPct}% مقابل إنجاز فعلي ${v.itemWorkProgressPct}% (كمية زائدة ${v.excessQty} ${v.unit})`,
      detailEn: `Supplied ${v.materialSupplyPct}% vs. ${v.itemWorkProgressPct}% work progress (excess ${v.excessQty} ${v.unit})`,
      metricBadgeAr: `+${v.variancePct}% هدر`,
      metricBadgeEn: `+${v.variancePct}% Excess`,
      actionTarget: {
        tab: 'supply',
        intent: 'inspect_supply',
        boqItemId: v.boqItemId,
        actionLabelAr: 'مراجعة التوريدات',
        actionLabelEn: 'Review Supply',
      },
    });
  }

  // 2. Material Approved Price Overruns
  for (const sm of supplyMetrics) {
    const mat = sm.material;
    if (!mat || mat.approvedUnitPriceExclVat <= 0) continue;
    if (sm.delivery.actualUnitPriceExclVat > mat.approvedUnitPriceExclVat + 0.01) {
      const diffPct = round2(
        ((sm.delivery.actualUnitPriceExclVat - mat.approvedUnitPriceExclVat) /
          mat.approvedUnitPriceExclVat) *
          100
      );
      alerts.push({
        id: `price-${sm.delivery.id}`,
        category: 'boq_risk',
        severity: diffPct >= 10 ? 'critical' : 'warning',
        refCode: sm.boqItem?.itemCode || sm.delivery.date,
        titleAr: `تجاوز سعر الشراء المعتمد: ${mat.materialName}`,
        titleEn: `Approved Price Overrun: ${mat.materialName}`,
        detailAr: `المورد ${sm.delivery.supplierName} بسعر ${formatCurrency(sm.delivery.actualUnitPriceExclVat, currency)} مقابل المعتمد ${formatCurrency(mat.approvedUnitPriceExclVat, currency)}`,
        detailEn: `${sm.delivery.supplierName} billed ${formatCurrency(sm.delivery.actualUnitPriceExclVat, currency)} vs. approved ${formatCurrency(mat.approvedUnitPriceExclVat, currency)}`,
        metricBadgeAr: `+${diffPct}% سعر`,
        metricBadgeEn: `+${diffPct}% Price`,
        actionTarget: {
          tab: 'boq',
          intent: 'inspect_boq',
          boqItemId: sm.delivery.boqItemId,
          actionLabelAr: 'مراجعة السعر المعتمد',
          actionLabelEn: 'Review Recipe Price',
        },
      });
    }
  }

  // 3. BOQ Cost Risk, Loss, Unassigned Partners & Split Mismatches
  for (const m of boqMetrics) {
    const item = m.boqItem;
    if (m.riskLevel === 'loss' || m.riskLevel === 'high') {
      alerts.push({
        id: `risk-${item.id}`,
        category: 'boq_risk',
        severity: m.riskLevel === 'loss' ? 'critical' : 'warning',
        refCode: item.itemCode,
        titleAr:
          m.riskLevel === 'loss'
            ? `بند يحقق خسارة مالية: ${item.descriptionAr}`
            : `مخاطرة تكلفة مرتفعة: ${item.descriptionAr}`,
        titleEn:
          m.riskLevel === 'loss'
            ? `Loss-Making BOQ Item: ${item.descriptionEn}`
            : `High Cost Ratio Alert: ${item.descriptionEn}`,
        detailAr: `نسبة التكلفة المباشرة ${m.costRatioPct}% من سعر البيع — الربح المتوقع ${formatCurrency(m.expectedProfitExclVat, currency)}`,
        detailEn: `Direct cost is ${m.costRatioPct}% of sell rate — expected profit ${formatCurrency(m.expectedProfitExclVat, currency)}`,
        metricBadgeAr: `${m.costRatioPct}% تكلفة`,
        metricBadgeEn: `${m.costRatioPct}% Cost`,
        actionTarget: {
          tab: 'boq',
          intent: 'edit_boq',
          boqItemId: item.id,
          actionLabelAr: 'تعديل البند',
          actionLabelEn: 'Edit Item',
        },
      });
    }

    const hasLaborPartner =
      (item.laborSplits && item.laborSplits.length > 0) ||
      Boolean(item.laborSubcontractorName?.trim());
    if (!hasLaborPartner) {
      alerts.push({
        id: `unassigned-labor-${item.id}`,
        category: 'boq_risk',
        severity: 'warning',
        refCode: item.itemCode,
        titleAr: `بند بدون إسناد مقاول مصنعية: ${item.descriptionAr}`,
        titleEn: `Unassigned Labor Subcontractor: ${item.descriptionEn}`,
        detailAr: `يرجى إسناد مصنعية البند لمقاول باطن لتفادي تعطل المتابعة وكشف الحساب.`,
        detailEn: `Assign a subcontractor to this BOQ item so progress & ledger tracking stay accurate.`,
        metricBadgeAr: `بدون مقاول`,
        metricBadgeEn: `Unassigned`,
        actionTarget: {
          tab: 'boq',
          intent: 'assign_boq',
          boqItemId: item.id,
          actionLabelAr: 'إسناد مقاول / مورد',
          actionLabelEn: 'Assign Partner',
        },
      });
    }

    if (item.laborSplits && item.laborSplits.length > 0) {
      const allocatedTotal = round2(
        item.laborSplits.reduce((s, sp) => s + sp.allocatedQty, 0)
      );
      if (Math.abs(allocatedTotal - item.contractQty) > 0.01) {
        alerts.push({
          id: `split-mismatch-${item.id}`,
          category: 'boq_risk',
          severity: 'warning',
          refCode: item.itemCode,
          titleAr: `فرق في كميات تقسيم المصنعية: ${item.descriptionAr}`,
          titleEn: `Labor Split Qty Mismatch: ${item.descriptionEn}`,
          detailAr: `الكمية المسندة (${allocatedTotal} ${item.unit}) لا تطابق كمية العقد (${item.contractQty} ${item.unit}).`,
          detailEn: `Allocated split qty (${allocatedTotal} ${item.unit}) differs from contract qty (${item.contractQty} ${item.unit}).`,
          metricBadgeAr: `${allocatedTotal}/${item.contractQty}`,
          metricBadgeEn: `${allocatedTotal}/${item.contractQty}`,
          actionTarget: {
            tab: 'boq',
            intent: 'edit_boq',
            boqItemId: item.id,
            actionLabelAr: 'تعديل التقسيم',
            actionLabelEn: 'Edit Split',
          },
        });
      }
    }
  }

  // 4. Progress Delays (Not started or stalled incomplete items)
  const daysSinceProjectStart = diffDaysSafe(state.projectInfo.startDate, todayIso);
  for (const m of boqMetrics) {
    if (m.completionPct >= 100 || m.remainingQty <= 0) continue;
    const item = m.boqItem;
    const itemMeasurements = state.progressMeasurements.filter(
      (p) => p.boqItemId === item.id
    );

    if (itemMeasurements.length === 0) {
      if (daysSinceProjectStart >= 3) {
        alerts.push({
          id: `prog-not-started-${item.id}`,
          category: 'progress_delay',
          severity: daysSinceProjectStart >= 7 ? 'critical' : 'warning',
          refCode: item.itemCode,
          titleAr: `تأخر بدء تنفيذ البند: ${item.descriptionAr}`,
          titleEn: `Work Not Started: ${item.descriptionEn}`,
          detailAr: `لم يُسجل أي قياس إنجاز منذ بدء المشروع (${state.projectInfo.startDate}) — المتبقي ${m.remainingQty} ${item.unit}`,
          detailEn: `No progress logged since project start (${state.projectInfo.startDate}) — ${m.remainingQty} ${item.unit} remaining`,
          metricBadgeAr: `تأخر ${daysSinceProjectStart} يوم`,
          metricBadgeEn: `${daysSinceProjectStart}d Delayed`,
          actionTarget: {
            tab: 'progress',
            intent: 'log_progress',
            boqItemId: item.id,
            actionLabelAr: 'تسجيل قياس إنجاز',
            actionLabelEn: 'Log Progress',
          },
        });
      }
    } else {
      const latestDate = itemMeasurements
        .map((p) => p.date)
        .sort((a, b) => b.localeCompare(a))[0];
      const daysStalled = diffDaysSafe(latestDate, todayIso);
      if (daysStalled >= 5) {
        alerts.push({
          id: `prog-stalled-${item.id}`,
          category: 'progress_delay',
          severity: daysStalled >= 10 ? 'critical' : 'warning',
          refCode: item.itemCode,
          titleAr: `تباطؤ / توقف الإنجاز: ${item.descriptionAr}`,
          titleEn: `Stalled Progress: ${item.descriptionEn}`,
          detailAr: `آخر قياس بتاريخ ${latestDate} (الإنجاز ${m.completionPct}% — المتبقي ${m.remainingQty} ${item.unit})`,
          detailEn: `Last measurement on ${latestDate} (${m.completionPct}% complete — ${m.remainingQty} ${item.unit} left)`,
          metricBadgeAr: `متوقف ${daysStalled} يوم`,
          metricBadgeEn: `${daysStalled}d Stalled`,
          actionTarget: {
            tab: 'progress',
            intent: 'log_progress',
            boqItemId: item.id,
            actionLabelAr: 'تسجيل قياس إنجاز',
            actionLabelEn: 'Log Progress',
          },
        });
      }
    }
  }

  // 5. Supply Delays (Missing materials on active/started BOQ items or lagging supply vs. progress)
  for (const m of boqMetrics) {
    const item = m.boqItem;
    const isLaborOnly =
      state.projectInfo.projectMode === 'Labor Only' || item.scopeType === 'Labor Only';
    if (isLaborOnly || m.materials.length === 0) continue;

    const missingMaterials: MaterialRecipeItem[] = [];
    let anyDelivered = false;

    for (const mat of m.materials) {
      const totalReq = round2(item.contractQty * mat.qtyPerBoqUnit);
      const deliveredQty = round2(
        state.supplyDeliveries
          .filter((d) => d.materialId === mat.id)
          .reduce((s, d) => s + d.deliveredQty, 0)
      );
      if (deliveredQty === 0) {
        missingMaterials.push(mat);
      } else {
        anyDelivered = true;
        const supplyPct = totalReq > 0 ? round2((deliveredQty / totalReq) * 100) : 0;
        if (m.completionPct - supplyPct >= 15) {
          alerts.push({
            id: `supply-lag-${mat.id}`,
            category: 'supply_delay',
            severity: 'warning',
            refCode: item.itemCode,
            titleAr: `تأخر توريد مقابل الإنجاز: ${mat.materialName}`,
            titleEn: `Supply Lagging Behind Progress: ${mat.materialName}`,
            detailAr: `التوريد المسجل ${supplyPct}% فقط بينما وصل إنجاز البند إلى ${m.completionPct}%`,
            detailEn: `Only ${supplyPct}% supplied while site work progress reached ${m.completionPct}%`,
            metricBadgeAr: `عجز ${round2(m.completionPct - supplyPct)}%`,
            metricBadgeEn: `-${round2(m.completionPct - supplyPct)}% Lag`,
            actionTarget: {
              tab: 'supply',
              intent: 'record_supply',
              boqItemId: item.id,
              materialId: mat.id,
              actionLabelAr: 'تسجيل توريد',
              actionLabelEn: 'Record Delivery',
            },
          });
        }
      }
    }

    if (missingMaterials.length > 0 && m.completionPct > 0) {
      const namesList = missingMaterials.map((x) => x.materialName).join('، ');
      alerts.push({
        id: `supply-missing-active-${item.id}`,
        category: 'supply_delay',
        severity: 'critical',
        refCode: item.itemCode,
        titleAr: `تأخر توريد مواد لبند قيد التنفيذ: ${item.descriptionAr}`,
        titleEn: `Missing Material Deliveries on Active Item: ${item.descriptionEn}`,
        detailAr: `وصل الإنجاز إلى ${m.completionPct}% بدون تسجيل توريد لـ: ${namesList}`,
        detailEn: `Item is ${m.completionPct}% executed with 0 deliveries logged for: ${namesList}`,
        metricBadgeAr: `${missingMaterials.length} مواد ناقصة`,
        metricBadgeEn: `${missingMaterials.length} Missing`,
        actionTarget: {
          tab: 'supply',
          intent: 'record_supply',
          boqItemId: item.id,
          materialId: missingMaterials[0].id,
          actionLabelAr: 'تسجيل توريد',
          actionLabelEn: 'Record Delivery',
        },
      });
    } else if (!anyDelivered && m.completionPct === 0 && daysSinceProjectStart >= 5) {
      alerts.push({
        id: `supply-none-${item.id}`,
        category: 'supply_delay',
        severity: 'warning',
        refCode: item.itemCode,
        titleAr: `تأخر بدء توريد مواد البند: ${item.descriptionAr}`,
        titleEn: `No Material Deliveries Started: ${item.descriptionEn}`,
        detailAr: `مر ${daysSinceProjectStart} يوماً على بدء المشروع دون تسجيل أي توريد لمواد البند (${m.materials.length} مواد)`,
        detailEn: `${daysSinceProjectStart} days since project start with zero deliveries across ${m.materials.length} recipe materials`,
        metricBadgeAr: `تأخر ${daysSinceProjectStart} يوم`,
        metricBadgeEn: `${daysSinceProjectStart}d Delay`,
        actionTarget: {
          tab: 'supply',
          intent: 'record_supply',
          boqItemId: item.id,
          materialId: m.materials[0].id,
          actionLabelAr: 'تسجيل توريد',
          actionLabelEn: 'Record Delivery',
        },
      });
    }
  }

  // 6A. Payment & Certificate Delays — Supplier Invoices
  for (const sm of supplyMetrics) {
    if (sm.remainingBalanceInclVat <= 1) continue;
    const daysAged = diffDaysSafe(sm.delivery.date, todayIso);
    if (daysAged >= 3) {
      alerts.push({
        id: `sup-pay-delay-${sm.delivery.id}`,
        category: 'payment_delay',
        severity: daysAged >= 10 || sm.paidAmountInclVat === 0 ? 'critical' : 'warning',
        refCode: sm.boqItem?.itemCode || sm.delivery.date,
        titleAr: `تأخر سداد فاتورة مورد: ${sm.delivery.supplierName}`,
        titleEn: `Overdue Supplier Invoice: ${sm.delivery.supplierName}`,
        detailAr: `توريد ${sm.material?.materialName ?? ''} بتاريخ ${sm.delivery.date} — المتبقي ${formatCurrency(sm.remainingBalanceInclVat, currency)}`,
        detailEn: `Delivery (${sm.material?.materialName ?? ''}) on ${sm.delivery.date} — ${formatCurrency(sm.remainingBalanceInclVat, currency)} due`,
        metricBadgeAr: `منذ ${daysAged} يوم`,
        metricBadgeEn: `${daysAged}d Due`,
        actionTarget: {
          tab: 'supply',
          intent: 'pay_supplier',
          deliveryId: sm.delivery.id,
          actionLabelAr: 'سداد الفاتورة',
          actionLabelEn: 'Pay Invoice',
        },
      });
    }
  }

  // 6B. Payment & Certificate Delays — Subcontractor Earned Certificates
  const contractorMap = new Map<
    string,
    { earnedIncl: number; paidIncl: number; lastDate: string }
  >();
  for (const pm of state.progressMeasurements) {
    const name = pm.subcontractorName.trim();
    if (!name) continue;
    const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
    const rate = boq ? getSubcontractorRateForItem(boq, name) : 0;
    const earned = round2(
      pm.newlyExecutedQty * rate * (1 + getPartnerVatRate(state, 'subcontractor', name))
    );
    const cur = contractorMap.get(name) || { earnedIncl: 0, paidIncl: 0, lastDate: pm.date };
    cur.earnedIncl = round2(cur.earnedIncl + earned);
    if (pm.date > cur.lastDate) cur.lastDate = pm.date;
    contractorMap.set(name, cur);
  }
  for (const pay of state.subcontractorPayments ?? []) {
    const name = pay.subcontractorName.trim();
    if (!name) continue;
    const cur = contractorMap.get(name) || { earnedIncl: 0, paidIncl: 0, lastDate: pay.date };
    cur.paidIncl = round2(cur.paidIncl + pay.amountInclVat);
    contractorMap.set(name, cur);
  }

  for (const [contractorName, ledger] of contractorMap.entries()) {
    const balanceDue = round2(ledger.earnedIncl - ledger.paidIncl);
    if (balanceDue <= 1) continue;
    const daysPending = diffDaysSafe(ledger.lastDate, todayIso);
    if (daysPending >= 2) {
      alerts.push({
        id: `sub-cert-delay-${contractorName}`,
        category: 'payment_delay',
        severity: daysPending >= 5 || ledger.paidIncl === 0 ? 'critical' : 'warning',
        refCode: ledger.lastDate,
        titleAr: `مستخلص / مستحقات متأخرة للمقاول: ${contractorName}`,
        titleEn: `Pending Contractor Certificate: ${contractorName}`,
        detailAr: `أعمال منجزة بقيمة ${formatCurrency(ledger.earnedIncl, currency)} — الرصيد المتبقي للصرف ${formatCurrency(balanceDue, currency)}`,
        detailEn: `Executed ${formatCurrency(ledger.earnedIncl, currency)} — net balance due ${formatCurrency(balanceDue, currency)}`,
        metricBadgeAr: `${formatCurrency(balanceDue, currency)}`,
        metricBadgeEn: `${formatCurrency(balanceDue, currency)}`,
        actionTarget: {
          tab: 'accounts',
          intent: 'pay_contractor',
          partnerType: 'subcontractors',
          partnerName: contractorName,
          actionLabelAr: 'صرف مستخلص / سداد',
          actionLabelEn: 'Pay Certificate',
        },
      });
    }
  }

  // 7. Petty Cash Policy, Depletion & Settlement Delays
  if (pettySummary.isOverPhaseLimit) {
    alerts.push({
      id: 'petty-phase-cap',
      category: 'petty_cash',
      severity: 'critical',
      refCode: 'POLICY',
      titleAr: 'تجاوز السقف المالي المسموح لعهد المرحلة',
      titleEn: 'Phase Petty Cash Cap Exceeded',
      detailAr: `إجمالي العهد النشطة والمرحلة (${formatCurrency(pettySummary.totalExposureAgainstPhase, currency)}) يتجاوز الحد الأقصى (${formatCurrency(pettySummary.maxPhaseInclVat, currency)})`,
      detailEn: `Total exposure (${formatCurrency(pettySummary.totalExposureAgainstPhase, currency)}) exceeds phase limit (${formatCurrency(pettySummary.maxPhaseInclVat, currency)})`,
      metricBadgeAr: 'تجاوز السقف',
      metricBadgeEn: 'Over Cap',
      actionTarget: {
        tab: 'pettyCash',
        intent: 'petty_cash_manage',
        actionLabelAr: 'مراجعة العهد',
        actionLabelEn: 'Review Petty Cash',
      },
    });
  }

  for (const cust of state.pettyCashCustodies) {
    const spent = round2(
      state.pettyCashExpenses
        .filter((e) => e.custodyId === cust.id)
        .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
    );
    const remaining = round2(Math.max(0, cust.issuedAmountInclVat - spent));

    if (cust.status === 'Active') {
      const daysOpen = diffDaysSafe(cust.date, todayIso);
      const isLow = cust.issuedAmountInclVat > 0 && remaining <= cust.issuedAmountInclVat * 0.15;
      if (isLow) {
        alerts.push({
          id: `petty-low-${cust.id}`,
          category: 'petty_cash',
          severity: 'warning',
          refCode: cust.custodyRef,
          titleAr: `قرب نفاد العهدة النشطة (${cust.custodyRef})`,
          titleEn: `Active Custody Low Balance (${cust.custodyRef})`,
          detailAr: `المتبقي لدى ${cust.supervisorName} هو ${formatCurrency(remaining, currency)} من أصل ${formatCurrency(cust.issuedAmountInclVat, currency)}`,
          detailEn: `${cust.supervisorName} has ${formatCurrency(remaining, currency)} left out of ${formatCurrency(cust.issuedAmountInclVat, currency)}`,
          metricBadgeAr: `متبقي ${formatCurrency(remaining, currency)}`,
          metricBadgeEn: `${formatCurrency(remaining, currency)} Left`,
          actionTarget: {
            tab: 'pettyCash',
            intent: 'petty_cash_manage',
            custodyId: cust.id,
            actionLabelAr: 'تصفية / إدارة العهدة',
            actionLabelEn: 'Manage Custody',
          },
        });
      }
      if (daysOpen >= 7) {
        alerts.push({
          id: `petty-stale-${cust.id}`,
          category: 'petty_cash',
          severity: 'warning',
          refCode: cust.custodyRef,
          titleAr: `تأخر تصفية العهدة النشطة (${cust.custodyRef})`,
          titleEn: `Pending Custody Settlement (${cust.custodyRef})`,
          detailAr: `مفتوحة منذ ${cust.date} لدى ${cust.supervisorName} بدون تصفية أو إغلاق`,
          detailEn: `Open since ${cust.date} under ${cust.supervisorName} awaiting settlement`,
          metricBadgeAr: `مفتوحة ${daysOpen} يوم`,
          metricBadgeEn: `${daysOpen}d Open`,
          actionTarget: {
            tab: 'pettyCash',
            intent: 'petty_cash_manage',
            custodyId: cust.id,
            actionLabelAr: 'تصفية العهدة',
            actionLabelEn: 'Settle Custody',
          },
        });
      }
    } else if (cust.status === 'Carried Forward' && cust.carriedForwardAmountInclVat > 0) {
      alerts.push({
        id: `petty-cf-${cust.id}`,
        category: 'petty_cash',
        severity: 'warning',
        refCode: cust.custodyRef,
        titleAr: `رصيد عهدة مرحّل على ذمة المشرف (${cust.custodyRef})`,
        titleEn: `Carried-Forward Custody Balance (${cust.custodyRef})`,
        detailAr: `رصيد معلق بقيمة ${formatCurrency(cust.carriedForwardAmountInclVat, currency)} لدى ${cust.supervisorName}`,
        detailEn: `${formatCurrency(cust.carriedForwardAmountInclVat, currency)} pending clearance with ${cust.supervisorName}`,
        metricBadgeAr: `${formatCurrency(cust.carriedForwardAmountInclVat, currency)}`,
        metricBadgeEn: `${formatCurrency(cust.carriedForwardAmountInclVat, currency)}`,
        actionTarget: {
          tab: 'pettyCash',
          intent: 'petty_cash_manage',
          custodyId: cust.id,
          actionLabelAr: 'مراجعة العهدة',
          actionLabelEn: 'Review Custody',
        },
      });
    }
  }

  const severityOrder: Record<ProjectAlert['severity'], number> = {
    critical: 0,
    warning: 1,
  };
  return alerts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
}
