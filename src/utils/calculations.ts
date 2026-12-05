import { todayLocal } from './date';
import { findPartnerProfile } from './partners';
import {
  BoqItem,
  BudgetBucketStatus,
  BudgetPolicy,
  ComputedBoqMetrics,
  ComputedEquipmentRentalMetrics,
  ComputedSupplyMetrics,
  ContractTerms,
  MaterialRecipeItem,
  MaterialVarianceAlert,
  PartnerRole,
  PaymentStatus,
  PettyCashCustody,
  PettyCashExpense,
  ProjectAlert,
  ProjectBudgetControlSummary,
  ProjectState,
  RiskLevel,
} from '../types';

export const VAT_RATE_DEFAULT = 0.15;

/** The cost ceiling (100% − target profit) is split into four budgets: materials, labor, equipment, petty cash. */
export const DEFAULT_BUDGET_POLICY: BudgetPolicy = {
  minProfitPct: 25,
  maxTotalCostPct: 75,
  materialsCapPct: 35,
  laborCapPct: 30,
  equipmentCapPct: 5,
  pettyCashCapPct: 5,
  otherCapPct: 0,
};

export const DEFAULT_CONTRACT_TERMS: ContractTerms = {
  clientRetentionPct: 0,
  advanceReceivedInclVat: 0,
  advanceRecoveryPct: 0,
  subcontractorRetentionPct: 0,
  retentionReleased: false,
};

export function getContractTerms(state: ProjectState): ContractTerms {
  const t = state.projectInfo.contractTerms;
  const pct = (v: unknown) => Math.max(0, Math.min(100, Number(v) || 0));
  return {
    clientRetentionPct: pct(t?.clientRetentionPct),
    advanceReceivedInclVat: Math.max(0, Number(t?.advanceReceivedInclVat) || 0),
    advanceReceivedDate: t?.advanceReceivedDate || undefined,
    advanceRecoveryPct: pct(t?.advanceRecoveryPct),
    subcontractorRetentionPct: pct(t?.subcontractorRetentionPct),
    retentionReleased: Boolean(t?.retentionReleased),
  };
}

/** Share of subcontractor earnings payable now (1 − retention, or 1 once retention is released). */
export function getSubcontractorPayableFactor(state: ProjectState): number {
  const t = getContractTerms(state);
  return t.retentionReleased ? 1 : 1 - t.subcontractorRetentionPct / 100;
}

export function getEffectiveBudgetPolicy(state: ProjectState): BudgetPolicy {
  const p = state.projectInfo.budgetPolicy;
  if (!p) {
    if (state.projectInfo.projectMode === 'Labor Only') {
      return {
        minProfitPct: 25,
        maxTotalCostPct: 75,
        materialsCapPct: 0,
        laborCapPct: 60,
        equipmentCapPct: 10,
        pettyCashCapPct: 5,
        overheadCapPct: 0,
        otherCapPct: 0,
      };
    }
    return { ...DEFAULT_BUDGET_POLICY, overheadCapPct: 0 };
  }
  const minProfitPct = Math.max(0, Math.min(95, Number(p.minProfitPct) || 0));
  const maxTotalCostPct = round2(100 - minProfitPct);
  return {
    minProfitPct,
    maxTotalCostPct,
    materialsCapPct: Math.max(0, Number(p.materialsCapPct) || 0),
    laborCapPct: Math.max(0, Number(p.laborCapPct) || 0),
    equipmentCapPct: Math.max(0, Number(p.equipmentCapPct) || 0),
    // There is no separate "other expenses" budget: an old one is kept as petty cash
    pettyCashCapPct: Math.max(0, Number(p.pettyCashCapPct) || 0) + Math.max(0, Number(p.otherCapPct) || 0),
    overheadCapPct: Math.max(0, Number(p.overheadCapPct) || 0),
    otherCapPct: 0,
    approvedAt: p.approvedAt || undefined,
  };
}

/** The owner has approved how the cost ceiling is split. */
export function isBudgetApproved(state: ProjectState): boolean {
  return Boolean(state.projectInfo.budgetPolicy?.approvedAt);
}

/**
 * Share of the owner's rate available for materials + labor on each item.
 * Approved budget: materials % + labor % (anything left unallocated stays protected).
 * Not approved yet: everything under the ceiling except the equipment, petty-cash, and overhead budgets.
 */
export function getDirectCostPct(state: ProjectState): number {
  const p = getEffectiveBudgetPolicy(state);
  const room = Math.max(0, 100 - p.minProfitPct - p.equipmentCapPct - p.pettyCashCapPct - (p.overheadCapPct ?? 0));
  if (!p.approvedAt) return round2(room);
  return round2(Math.max(0, Math.min(room, p.materialsCapPct + p.laborCapPct)));
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Prices are agreed and entered VAT-inclusive; unit prices are stored net (inclusive ÷ (1 + VAT)) at full
 * precision. A line's total incl. VAT is exact (qty × inclusive unit price) and the net and VAT are taken
 * out of it, so net + VAT always equals the agreed inclusive total.
 */
export function lineAmounts(qty: number, unitExclVat: number, vatRate: number): { excl: number; vat: number; incl: number } {
  const incl = round2(qty * unitExclVat * (1 + vatRate));
  return splitInclusive(incl, vatRate);
}

/** Net and VAT contained in an inclusive amount. */
export function splitInclusive(incl: number, vatRate: number): { excl: number; vat: number; incl: number } {
  const total = round2(incl);
  const excl = vatRate > 0 ? round2(total / (1 + vatRate)) : total;
  return { excl, vat: round2(total - excl), incl: total };
}

/** Inclusive unit price shown to the user for a stored net price (no floating noise). */
export function inclUnitPrice(unitExclVat: number, vatRate: number): number {
  return Math.round(unitExclVat * (1 + vatRate) * 10000) / 10000;
}

/** Net unit price stored for an inclusive price the user typed. */
export function exclFromIncl(unitInclVat: number, vatRate: number): number {
  return Math.round((unitInclVat / (1 + vatRate)) * 1e10) / 1e10;
}

/** Inclusive unit price for display: 2 decimals, or up to 4 when the price needs them. */
export function formatUnitPrice(unitExclVat: number, vatRate: number): string {
  const v = inclUnitPrice(unitExclVat, vatRate);
  return formatNumber(v, Math.abs(v - round2(v)) > 0.00005 ? 4 : 2);
}

/**
 * VAT rate on a partner's amounts. Company policy: everything paid to
 * subcontractors (individuals included), suppliers and equipment lessors is
 * VAT-inclusive at the project rate, and its VAT counts as input VAT.
 */
export function getPartnerVatRate(
  state: ProjectState,
  _role: PartnerRole,
  _name: string
): number {
  return state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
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

export function expenseInclVat(
  e: Pick<PettyCashExpense, 'amountExclVat' | 'vatMode' | 'amountInclVat'>,
  vatRate: number
): number {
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
  const v = getPartnerVatRate(state, 'subcontractor', pm.subcontractorName);
  const a = lineAmounts(pm.newlyExecutedQty, rate, v);
  return { excl: a.excl, incl: a.incl, vatRate: v };
}

/**
 * Client-billable qty of each measurement. Cumulative executed qty per BOQ item is capped at the
 * contract qty (chronologically); any excess needs a contract-qty increase (variation) before billing.
 */
export function getBillableQtyMap(state: ProjectState): Map<string, number> {
  const contractQty = new Map(state.boqItems.map((b) => [b.id, b.contractQty]));
  const used = new Map<string, number>();
  const out = new Map<string, number>();
  const sorted = [...state.progressMeasurements].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
  );
  for (const pm of sorted) {
    const cap = contractQty.get(pm.boqItemId) ?? 0;
    const prior = used.get(pm.boqItemId) ?? 0;
    const qty = Math.max(0, Math.min(pm.newlyExecutedQty, cap - prior));
    used.set(pm.boqItemId, prior + qty);
    out.set(pm.id, qty);
  }
  return out;
}

/**
 * Risk of an item judged by its margin against the project's target profit:
 * safe = meets the target, medium = at least half the target, high = still profitable, loss = negative.
 */
export function getRiskLevel(costRatioPct: number, targetProfitPct = DEFAULT_BUDGET_POLICY.minProfitPct): RiskLevel {
  const margin = 100 - costRatioPct;
  if (margin >= targetProfitPct - 0.05) return 'safe';
  if (margin >= targetProfitPct / 2) return 'medium';
  if (margin >= 0) return 'high';
  return 'loss';
}

/**
 * Next free item code: one above the highest number already used, two digits at least
 * (ARK-09 → ARK-10), never repeating a code still in the table.
 */
export function nextBoqItemCode(items: Pick<BoqItem, 'itemCode'>[], prefix = 'ARK'): string {
  let max = 0;
  for (const b of items) {
    const m = /(\d+)\s*$/.exec(b.itemCode || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  const used = new Set(items.map((b) => (b.itemCode || '').trim()));
  let n = max + 1;
  let code = `${prefix}-${String(n).padStart(2, '0')}`;
  while (used.has(code)) {
    n += 1;
    code = `${prefix}-${String(n).padStart(2, '0')}`;
  }
  return code;
}

/** Material cost of one unit of the item (0 for labor-only scope). */
export function getMaterialUnitCost(state: ProjectState, item: Pick<BoqItem, 'scopeType'> & { id?: string }): number {
  if (state.projectInfo.projectMode === 'Labor Only' || item.scopeType === 'Labor Only' || !item.id) return 0;
  return state.materialRecipes
    .filter((m) => m.boqItemId === item.id)
    .reduce((s, m) => s + m.qtyPerBoqUnit * m.approvedUnitPriceExclVat, 0);
}

/**
 * Share of every owner riyal set aside for costs that are not priced in the BOQ
 * (equipment rental, petty cash, other) — the project's own budget limits.
 * Capped so that profit + allowances never exceed 100%.
 */
export function getIndirectAllowancePct(state: ProjectState): number {
  const p = getEffectiveBudgetPolicy(state);
  const sum = p.equipmentCapPct + p.pettyCashCapPct + (p.overheadCapPct ?? 0);
  return round2(Math.max(0, Math.min(100 - p.minProfitPct, sum)));
}

export interface LaborCeilingBreakdown {
  sellRate: number;
  profitPct: number;
  allowancePct: number;
  /** Materials + labor share of the owner's rate */
  directPct: number;
  materialUnitCost: number;
  ceiling: number;
  /** Supply & Install item whose materials are not entered yet: the ceiling does not deduct them. */
  awaitingMaterials: boolean;
}

/**
 * Highest contractor rate that still leaves the project's target profit on this item after the
 * allowances for equipment, petty cash and other expenses:
 * owner rate × (1 − target profit − allowances) − material cost per unit.
 */
export function getLaborCeilingBreakdown(
  state: ProjectState,
  item: Pick<BoqItem, 'scopeType' | 'sellRateExclVat'> & { id?: string }
): LaborCeilingBreakdown {
  const profitPct = getEffectiveBudgetPolicy(state).minProfitPct;
  const allowancePct = getIndirectAllowancePct(state);
  const directPct = getDirectCostPct(state);
  const materialUnitCost = getMaterialUnitCost(state, item);
  const needsMaterials = state.projectInfo.projectMode !== 'Labor Only' && item.scopeType !== 'Labor Only';
  const awaitingMaterials =
    needsMaterials && (!item.id || !state.materialRecipes.some((m) => m.boqItemId === item.id));
  const raw = item.sellRateExclVat * (directPct / 100) - materialUnitCost;
  // The contractor is offered a round inclusive price (e.g. 86.25), stored net
  const vat = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  return {
    sellRate: item.sellRateExclVat,
    profitPct,
    allowancePct,
    directPct,
    materialUnitCost,
    ceiling: exclFromIncl(round2(Math.max(0, raw) * (1 + vat)), vat),
    awaitingMaterials,
  };
}

export function getLaborCeilingRate(
  state: ProjectState,
  item: Pick<BoqItem, 'scopeType' | 'sellRateExclVat'> & { id?: string }
): number {
  return getLaborCeilingBreakdown(state, item).ceiling;
}

/** Auto-priced Supply & Install item whose materials are still missing — its contractor rate is provisional. */
export function isLaborRateAwaitingMaterials(state: ProjectState, item: BoqItem): boolean {
  return isLaborRateAuto(state, item) && getLaborCeilingBreakdown(state, item).awaitingMaterials;
}

/**
 * The rate still follows the ceiling: auto mode (nobody typed a price), no split, no work logged.
 * Choosing a contractor alone does not freeze it — materials are usually added after the item
 * and its contractor, and the rate must keep leaving room for them.
 */
export function isLaborRateAuto(state: ProjectState, item: BoqItem): boolean {
  return (
    item.laborRateMode === 'auto' &&
    !(item.laborSplits && item.laborSplits.length > 0) &&
    !state.progressMeasurements.some((p) => p.boqItemId === item.id)
  );
}

/** Re-prices every auto item after any change (owner rate, materials, target profit). */
export function syncAutoLaborRates<T extends ProjectState>(state: T): T {
  let changed = false;
  const boqItems = state.boqItems.map((b) => {
    if (!isLaborRateAuto(state, b)) return b;
    const rate = getLaborCeilingRate(state, b);
    if (Math.abs(rate - b.laborUnitRate) < 0.005) return b;
    changed = true;
    return { ...b, laborUnitRate: rate };
  });
  return changed ? { ...state, boqItems } : state;
}

export function getEffectiveLaborUnitRate(item: BoqItem): number {
  return item.contractQty > 0
    ? getTotalLaborCost(item) / item.contractQty
    : item.laborUnitRate;
}

/** Full labor cost of the item: split shares + any unallocated qty at the base rate. */
export function getTotalLaborCost(item: BoqItem): number {
  if (!item.laborSplits || item.laborSplits.length === 0) {
    return item.contractQty * item.laborUnitRate;
  }
  const allocatedQty = item.laborSplits.reduce((s, sp) => s + sp.allocatedQty, 0);
  const splitCost = item.laborSplits.reduce((s, sp) => s + sp.allocatedQty * sp.laborUnitRate, 0);
  const unallocatedQty = Math.max(0, item.contractQty - allocatedQty);
  return splitCost + unallocatedQty * item.laborUnitRate;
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

  const rawMaterialUnitCost = isLaborOnly
    ? 0
    : materials.reduce(
        (sum, mat) => sum + mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat,
        0
      );
  const materialUnitCost = round2(rawMaterialUnitCost);
  const laborTotal = getTotalLaborCost(item);
  const rawDirectUnitCost =
    rawMaterialUnitCost + (item.contractQty > 0 ? laborTotal / item.contractQty : item.laborUnitRate);
  const totalDirectUnitCost = round2(rawDirectUnitCost);

  const costRatioPct =
    item.sellRateExclVat > 0
      ? round2((rawDirectUnitCost / item.sellRateExclVat) * 100)
      : rawDirectUnitCost > 0
      ? 999.9
      : 0;

  const riskLevel = getRiskLevel(costRatioPct, getEffectiveBudgetPolicy(state).minProfitPct);

  const sell = lineAmounts(item.contractQty, item.sellRateExclVat, vatRate);
  const totalSellExclVat = sell.excl;
  const totalSellInclVat = sell.incl;

  // Each cost line is an inclusive amount carrying its partner's VAT; the net is taken out of it.
  const costLines: Array<{ excl: number; incl: number }> = [];
  if (!isLaborOnly) {
    for (const mat of materials) {
      const supplier = (mat.assignedSupplierName || item.primarySupplierName || '').trim();
      const v = supplier ? getPartnerVatRate(state, 'supplier', supplier) : vatRate;
      costLines.push(lineAmounts(item.contractQty * mat.qtyPerBoqUnit, mat.approvedUnitPriceExclVat, v));
    }
  }
  const laborVat = (name: string) =>
    name.trim() ? getPartnerVatRate(state, 'subcontractor', name.trim()) : vatRate;
  if (item.laborSplits && item.laborSplits.length > 0) {
    const allocated = item.laborSplits.reduce((s, sp) => s + sp.allocatedQty, 0);
    for (const sp of item.laborSplits) {
      costLines.push(lineAmounts(sp.allocatedQty, sp.laborUnitRate, laborVat(sp.subcontractorName)));
    }
    costLines.push(
      lineAmounts(Math.max(0, item.contractQty - allocated), item.laborUnitRate, laborVat(item.laborSubcontractorName || ''))
    );
  } else {
    costLines.push(lineAmounts(item.contractQty, item.laborUnitRate, laborVat(item.laborSubcontractorName || '')));
  }
  const totalDirectCostExclVat = round2(costLines.reduce((s, l) => s + l.excl, 0));
  const totalDirectCostInclVat = round2(costLines.reduce((s, l) => s + l.incl, 0));

  // Profit is always measured before VAT (VAT is a pass-through to the tax authority).
  const expectedProfitExclVat = round2(totalSellExclVat - totalDirectCostExclVat);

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

  const payables = itemMeasurements.map((p) => getMeasurementPayable(state, p));
  const subcontractorPayableExclVat = round2(payables.reduce((sum, a) => sum + a.excl, 0));
  const subcontractorPayableInclVat = round2(payables.reduce((sum, a) => sum + a.incl, 0));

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

    const amounts = lineAmounts(
      delivery.deliveredQty,
      delivery.actualUnitPriceExclVat,
      getPartnerVatRate(state, 'supplier', delivery.supplierName)
    );
    const totalExclVat = amounts.excl;
    const vatAmount = amounts.vat;
    const totalInclVat = amounts.incl;

    const paidAmountInclVat = round2(
      delivery.payments.reduce((sum, p) => sum + p.amountInclVat, 0)
    );

    const remainingBalanceInclVat = round2(
      Math.max(0, totalInclVat - paidAmountInclVat)
    );
    const overpaidInclVat = round2(Math.max(0, paidAmountInclVat - totalInclVat));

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
      overpaidInclVat,
      paymentStatus,
    };
  });
}

/**
 * Computes accrued equipment rental days & costs automatically up to returnDate
 * (or todayLocal() while equipment is still on site). Monthly rates auto-divide by 30.
 */
export function computeEquipmentRentalMetrics(
  state: ProjectState,
  referenceDate?: string
): ComputedEquipmentRentalMetrics[] {
  const todayIso = referenceDate || todayLocal();

  return (state.equipmentRentals ?? []).map((rental) => {
    const boqItem = rental.boqItemId
      ? state.boqItems.find((b) => b.id === rental.boqItemId)
      : undefined;
    const isActive = !rental.returnDate?.trim();
    const effectiveEndDate = isActive ? todayIso : rental.returnDate!.trim();

    // Inclusive day count: minimum 1 day once rented
    const startMs = Date.parse(rental.startDate);
    const endMs = Date.parse(effectiveEndDate);
    const activeDays =
      Number.isNaN(startMs) || Number.isNaN(endMs)
        ? 1
        : Math.max(1, Math.floor((endMs - startMs) / 86400000) + 1);

    const dailyRateExclVat =
      rental.rateType === 'monthly'
        ? round2(rental.rateExclVat / 30)
        : round2(rental.rateExclVat);

    const vatRate = getPartnerVatRate(state, 'supplier', rental.lessorName);
    const amounts = lineAmounts(
      rental.rateType === 'monthly' ? activeDays / 30 : activeDays,
      rental.rateExclVat,
      vatRate
    );
    const totalExclVat = amounts.excl;
    const vatAmount = amounts.vat;
    const totalInclVat = amounts.incl;

    const paidAmountInclVat = round2(
      (rental.payments ?? []).reduce((sum, p) => sum + p.amountInclVat, 0)
    );
    const remainingBalanceInclVat = round2(Math.max(0, totalInclVat - paidAmountInclVat));
    const overpaidInclVat = round2(Math.max(0, paidAmountInclVat - totalInclVat));

    let paymentStatus: PaymentStatus = 'Unpaid';
    if (paidAmountInclVat >= totalInclVat - 0.05 && totalInclVat > 0) {
      paymentStatus = 'Paid in Full';
    } else if (paidAmountInclVat > 0) {
      paymentStatus = 'Partially Paid';
    }

    return {
      rental,
      boqItem,
      isActive,
      effectiveEndDate,
      activeDays,
      dailyRateExclVat,
      totalExclVat,
      vatAmount,
      totalInclVat,
      paidAmountInclVat,
      remainingBalanceInclVat,
      overpaidInclVat,
      paymentStatus,
    };
  });
}

/**
 * Evaluates actual & committed project costs against the user's percentage-based BudgetPolicy.
 */
export function computeBudgetControlSummary(
  state: ProjectState,
  referenceDate?: string
): ProjectBudgetControlSummary {
  const policy = getEffectiveBudgetPolicy(state);
  const boqMetrics = computeAllBoqMetrics(state);
  const supplyMetrics = computeSupplyMetrics(state);
  const rentalMetrics = computeEquipmentRentalMetrics(state, referenceDate);

  const contractValueExclVat = round2(
    boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0)
  );
  const minProfitAmountExclVat = round2(contractValueExclVat * (policy.minProfitPct / 100));
  const maxCostAmountExclVat = round2(contractValueExclVat * (policy.maxTotalCostPct / 100));

  // Two separate figures per bucket (all Excl. VAT):
  //   actual   = cost really incurred so far (supplies received, work executed, rent accrued, receipts spent)
  //   estimate = expected cost at completion (BOQ budget for materials/labor, policy cap for the rest)
  // Forecast at completion (EAC) per bucket = max(estimate, actual).
  const plannedMaterials = round2(
    boqMetrics.reduce(
      (s, m) =>
        s +
        (state.projectInfo.projectMode === 'Labor Only' || m.boqItem.scopeType === 'Labor Only'
          ? 0
          : m.materials.reduce((x, mat) => x + mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat, 0) *
            m.boqItem.contractQty),
      0
    )
  );
  const materialsActual = round2(supplyMetrics.reduce((s, sm) => s + sm.totalExclVat, 0));

  const plannedLabor = round2(boqMetrics.reduce((s, m) => s + getTotalLaborCost(m.boqItem), 0));
  const laborActual = round2(boqMetrics.reduce((s, m) => s + m.subcontractorPayableExclVat, 0));

  const equipmentActual = round2(rentalMetrics.reduce((s, rm) => s + rm.totalExclVat, 0));

  // Every site custody expense is charged to the petty-cash budget; direct admin/overhead expenses go to overhead
  const pettyCashActual = round2(state.pettyCashExpenses.reduce((s, e) => s + e.amountExclVat, 0));
  const overheadActual = round2((state.directExpenses ?? []).reduce((s, e) => s + e.amountExclVat, 0));

  const actualTotalCostExclVat = round2(
    materialsActual + laborActual + equipmentActual + pettyCashActual + overheadActual
  );
  const actualCostPct =
    contractValueExclVat > 0
      ? round2((actualTotalCostExclVat / contractValueExclVat) * 100)
      : 0;

  const isProjectClosed = state.projectInfo.projectStatus === 'completed';

  const makeBucket = (
    key: BudgetBucketStatus['key'],
    capPct: number,
    actualAmountExclVat: number,
    estimateExclVat: number,
    capAmountOverride?: number,
    /** Allowance buckets: usage is what was spent, not the reserve */
    spendBased = false
  ): BudgetBucketStatus & { forecastExclVat: number } => {
    const capAmountExclVat = round2(capAmountOverride ?? contractValueExclVat * (capPct / 100));
    const forecastExclVat = isProjectClosed
      ? actualAmountExclVat
      : round2(Math.max(estimateExclVat, actualAmountExclVat));
    const reservedRemainingExclVat = round2(Math.max(0, forecastExclVat - actualAmountExclVat));
    const overrunAmountExclVat = round2(Math.max(0, forecastExclVat - capAmountExclVat));
    const actualPctOfContract =
      contractValueExclVat > 0
        ? round2((actualAmountExclVat / contractValueExclVat) * 100)
        : 0;
    const usedExclVat = spendBased ? actualAmountExclVat : forecastExclVat;
    const utilizationPct =
      capAmountExclVat > 0
        ? round2((usedExclVat / capAmountExclVat) * 100)
        : usedExclVat > 0
        ? 999
        : 0;
    const isExceeded = contractValueExclVat > 0 && forecastExclVat > capAmountExclVat + 0.01;
    const isWarning = !isExceeded && utilizationPct >= 85 && usedExclVat > 0;
    return {
      key,
      capPct,
      capAmountExclVat,
      actualAmountExclVat,
      reservedRemainingExclVat,
      overrunAmountExclVat,
      actualPctOfContract,
      utilizationPct,
      isExceeded,
      isWarning,
      forecastExclVat,
    };
  };

  const pctOfContract = (amount: number) =>
    contractValueExclVat > 0 ? round2((amount / contractValueExclVat) * 100) : 0;
  const pctOfContractAmount = (pct: number) => round2(contractValueExclVat * (pct / 100));
  // Materials and labor: the approved budget is the limit; before approval, what was priced.
  const approved = Boolean(policy.approvedAt);
  const materialsCap = approved ? pctOfContractAmount(policy.materialsCapPct) : plannedMaterials;
  const laborCap = approved ? pctOfContractAmount(policy.laborCapPct) : plannedLabor;
  const materialsBucket = makeBucket('materials', approved ? policy.materialsCapPct : pctOfContract(plannedMaterials), materialsActual, plannedMaterials, materialsCap);
  const laborBucket = makeBucket('labor', approved ? policy.laborCapPct : pctOfContract(plannedLabor), laborActual, plannedLabor, laborCap);
  // One category above its plan is not an overrun while materials + labor stay within their joint
  // budget (an automatic contractor rate takes up what cheaper materials leave free, and vice versa).
  const directOver =
    materialsBucket.forecastExclVat + laborBucket.forecastExclVat > materialsCap + laborCap + 0.01;
  for (const b of [materialsBucket, laborBucket]) {
    if (approved && b.isExceeded && !directOver) {
      b.isExceeded = false;
      b.isAbovePlan = true;
      b.overrunAmountExclVat = 0;
    }
  }
  const overheadCapPct = policy.overheadCapPct ?? 0;
  const rawBuckets = [
    materialsBucket,
    laborBucket,
    // Costs outside the BOQ: their allowance is reserved from the start (the automatic contractor
    // rate leaves room for it), so spending within it does not move the forecast — only an overrun
    // does. Whatever is left unspent is released into profit when the project closes.
    makeBucket('equipment', policy.equipmentCapPct, equipmentActual, pctOfContractAmount(policy.equipmentCapPct), undefined, true),
    makeBucket('pettyCash', policy.pettyCashCapPct, pettyCashActual, pctOfContractAmount(policy.pettyCashCapPct), undefined, true),
  ];
  if (overheadCapPct > 0 || (state.directExpenses ?? []).length > 0) {
    rawBuckets.push(
      makeBucket('overhead', overheadCapPct, overheadActual, pctOfContractAmount(overheadCapPct), undefined, true)
    );
  }
  const buckets: BudgetBucketStatus[] = rawBuckets.map(({ forecastExclVat: _f, ...b }) => b);

  const totalOverrunsExclVat = round2(buckets.reduce((s, b) => s + b.overrunAmountExclVat, 0));

  const forecastTotalCostExclVat = round2(rawBuckets.reduce((s, b) => s + b.forecastExclVat, 0));

  const reservedUnspentCostExclVat = isProjectClosed
    ? 0
    : round2(Math.max(0, forecastTotalCostExclVat - actualTotalCostExclVat));

  const releasedSurplusExclVat = isProjectClosed
    ? round2(Math.max(0, maxCostAmountExclVat - actualTotalCostExclVat))
    : 0;

  const forecastCostPct =
    contractValueExclVat > 0
      ? round2((forecastTotalCostExclVat / contractValueExclVat) * 100)
      : 0;

  const projectedProfitExclVat = round2(contractValueExclVat - forecastTotalCostExclVat);
  const projectedProfitPct =
    contractValueExclVat > 0
      ? round2((projectedProfitExclVat / contractValueExclVat) * 100)
      : 0;

  return {
    policy,
    isProjectClosed,
    contractValueExclVat,
    minProfitAmountExclVat,
    maxCostAmountExclVat,
    actualTotalCostExclVat,
    actualCostPct,
    reservedUnspentCostExclVat,
    totalOverrunsExclVat,
    forecastTotalCostExclVat,
    forecastCostPct,
    releasedSurplusExclVat,
    projectedProfitExclVat,
    projectedProfitPct,
    isProfitBelowTarget:
      contractValueExclVat > 0 && projectedProfitPct < policy.minProfitPct - 0.05,
    isTotalCostExceeded:
      contractValueExclVat > 0 && forecastCostPct > policy.maxTotalCostPct + 0.05,
    buckets,
  };
}

export interface MaterialPosition {
  material: MaterialRecipeItem;
  boqItem: BoqItem;
  supplierName: string;
  deliveries: number;
  deliveredQty: number;
  requiredQty: number;
  deliveredPct: number;
  itemProgressPct: number;
  invoicedExclVat: number;
  invoicedInclVat: number;
  paidInclVat: number;
  remainingInclVat: number;
  overpaidInclVat: number;
  /** Approved budget of this material: required qty × approved unit price (Excl. VAT) */
  budgetExclVat: number;
  budgetUsedPct: number;
  isAheadOfProgress: boolean;
  isOverQty: boolean;
  isOverBudget: boolean;
}

/** Everything about one material in one place: supply, money, and its share of the budget. */
export function computeMaterialPositions(state: ProjectState): MaterialPosition[] {
  const boqMetrics = new Map(computeAllBoqMetrics(state).map((m) => [m.boqItem.id, m]));
  const supplies = computeSupplyMetrics(state);
  const out: MaterialPosition[] = [];
  for (const material of state.materialRecipes) {
    const bm = boqMetrics.get(material.boqItemId);
    if (!bm) continue;
    const boqItem = bm.boqItem;
    if (state.projectInfo.projectMode === 'Labor Only' || boqItem.scopeType === 'Labor Only') continue;
    const rows = supplies.filter((sm) => sm.delivery.materialId === material.id);
    const deliveredQty = round2(rows.reduce((s, r) => s + r.delivery.deliveredQty, 0));
    const requiredQty = round2(boqItem.contractQty * material.qtyPerBoqUnit);
    const deliveredPct = requiredQty > 0 ? round2((deliveredQty / requiredQty) * 100) : 0;
    const invoicedExclVat = round2(rows.reduce((s, r) => s + r.totalExclVat, 0));
    const budgetExclVat = lineAmounts(requiredQty, material.approvedUnitPriceExclVat, getPartnerVatRate(state, 'supplier', material.assignedSupplierName || '')).excl;
    const budgetUsedPct = budgetExclVat > 0 ? round2((invoicedExclVat / budgetExclVat) * 100) : 0;
    out.push({
      material,
      boqItem,
      supplierName: (material.assignedSupplierName || boqItem.primarySupplierName || '').trim(),
      deliveries: rows.length,
      deliveredQty,
      requiredQty,
      deliveredPct,
      itemProgressPct: bm.completionPct,
      invoicedExclVat,
      invoicedInclVat: round2(rows.reduce((s, r) => s + r.totalInclVat, 0)),
      paidInclVat: round2(rows.reduce((s, r) => s + r.paidAmountInclVat, 0)),
      remainingInclVat: round2(rows.reduce((s, r) => s + r.remainingBalanceInclVat, 0)),
      overpaidInclVat: round2(rows.reduce((s, r) => s + r.overpaidInclVat, 0)),
      budgetExclVat,
      budgetUsedPct,
      isAheadOfProgress: deliveredQty > 0 && deliveredPct > bm.completionPct + 5,
      isOverQty: requiredQty > 0 && deliveredQty > requiredQty + 0.001,
      isOverBudget: budgetExclVat > 0 && invoicedExclVat > budgetExclVat + 0.01,
    });
  }
  return out;
}

export interface ItemProgressPosition {
  boqItem: BoqItem;
  measurements: number;
  executedQty: number;
  completionPct: number;
  contractors: string[];
  lastDate: string;
  /** Value billable to the client (capped at the contract qty), Excl. VAT */
  billableExclVat: number;
  billableInclVat: number;
  /** Contractor dues earned on this item */
  earnedExclVat: number;
  earnedInclVat: number;
  /** Planned labor cost of the item and how much of it the executed work has used */
  laborBudgetExclVat: number;
  laborUsedPct: number;
  isOverContract: boolean;
}

/** Everything about one BOQ item's execution: quantities, value to the client, and contractor dues. */
export function computeItemProgressPositions(state: ProjectState): ItemProgressPosition[] {
  return computeAllBoqMetrics(state).map((m) => {
    const rows = state.progressMeasurements.filter((p) => p.boqItemId === m.boqItem.id);
    const laborBudgetExclVat = round2(getTotalLaborCost(m.boqItem));
    const billable = lineAmounts(
      Math.min(m.cumulativeExecutedQty, m.boqItem.contractQty),
      m.boqItem.sellRateExclVat,
      state.projectInfo.vatRate ?? VAT_RATE_DEFAULT
    );
    return {
      boqItem: m.boqItem,
      measurements: rows.length,
      executedQty: m.cumulativeExecutedQty,
      completionPct: m.completionPct,
      contractors: Array.from(new Set(rows.map((p) => p.subcontractorName.trim()).filter(Boolean))),
      lastDate: rows.map((p) => p.date).sort().pop() ?? '',
      billableExclVat: billable.excl,
      billableInclVat: billable.incl,
      earnedExclVat: m.subcontractorPayableExclVat,
      earnedInclVat: m.subcontractorPayableInclVat,
      laborBudgetExclVat,
      laborUsedPct: laborBudgetExclVat > 0 ? round2((m.subcontractorPayableExclVat / laborBudgetExclVat) * 100) : 0,
      isOverContract: m.cumulativeExecutedQty > m.boqItem.contractQty + 0.001,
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

/**
 * Live position of one custody. balance > 0: cash still held by the supervisor;
 * balance < 0: supervisor spent from own pocket (company owes them).
 */
export function getCustodyPosition(
  state: ProjectState,
  custody: PettyCashCustody
): { spent: number; balance: number; cashHeld: number; owedToSupervisor: number } {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const spent = round2(
    state.pettyCashExpenses
      .filter((e) => e.custodyId === custody.id)
      .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
  );
  if (custody.status === 'Settled') return { spent, balance: 0, cashHeld: 0, owedToSupervisor: 0 };
  const balance = round2(custody.issuedAmountInclVat - spent);
  return { spent, balance, cashHeld: Math.max(0, balance), owedToSupervisor: Math.max(0, -balance) };
}

export function computeMaxPhasePettyCash(state: ProjectState): {
  exclVat: number;
  inclVat: number;
  capPct: number;
  source: 'policy_pct' | 'unit_allowance';
} {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const policy = getEffectiveBudgetPolicy(state);
  const totalContractSellExcl = round2(
    state.boqItems.reduce((sum, item) => sum + item.contractQty * item.sellRateExclVat, 0)
  );
  const exclVat = round2(totalContractSellExcl * (policy.pettyCashCapPct / 100));
  const inclVat = round2(exclVat * (1 + vatRate));
  return { exclVat, inclVat, capPct: policy.pettyCashCapPct, source: 'policy_pct' };
}

export function computePettyCashSummary(state: ProjectState) {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const maxPhase = computeMaxPhasePettyCash(state);
  const boqMetrics = computeAllBoqMetrics(state);
  const executedSellExclVat = round2(
    boqMetrics.reduce(
      (sum, m) => sum + Math.min(m.cumulativeExecutedQty, m.boqItem.contractQty) * m.boqItem.sellRateExclVat,
      0
    )
  );
  const earnedAllowanceExclVat = round2(executedSellExclVat * (maxPhase.capPct / 100));
  const earnedAllowanceInclVat = round2(earnedAllowanceExclVat * (1 + vatRate));

  // Handover custodies move existing cash between supervisors; counting them again inflates cash issued.
  const totalIssuedInclVat = round2(
    state.pettyCashCustodies
      .filter((c) => !c.isHandover && !c.id.startsWith('cust-xfer-'))
      .reduce((sum, c) => sum + c.issuedAmountInclVat, 0)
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

  const positions = state.pettyCashCustodies.map((c) => ({ c, pos: getCustodyPosition(state, c) }));
  const totalCarriedForwardInclVat = round2(
    positions.filter(({ c }) => c.status === 'Carried Forward').reduce((s, { pos }) => s + pos.cashHeld, 0)
  );
  const activeCustodyIssued = round2(
    positions.filter(({ c }) => c.status === 'Active').reduce((s, { c }) => s + c.issuedAmountInclVat, 0)
  );
  const activeCustodySpent = round2(
    positions.filter(({ c }) => c.status === 'Active').reduce((s, { pos }) => s + pos.spent, 0)
  );
  const activeCustodyRemaining = round2(
    positions.filter(({ c }) => c.status === 'Active').reduce((s, { pos }) => s + pos.cashHeld, 0)
  );
  /** Out-of-pocket spending by supervisors not yet reimbursed */
  const totalOwedToSupervisorsInclVat = round2(positions.reduce((s, { pos }) => s + pos.owedToSupervisor, 0));
  const totalReturnedInclVat = round2(
    state.pettyCashCustodies.reduce((s, c) => s + (c.returnedAmountInclVat ?? 0), 0)
  );

  const totalExposureAgainstPhase = round2(
    activeCustodyIssued + totalCarriedForwardInclVat
  );

  const isOverPhaseLimit = totalExposureAgainstPhase > maxPhase.inclVat;

  return {
    maxPhaseExclVat: maxPhase.exclVat,
    maxPhaseInclVat: maxPhase.inclVat,
    capPct: maxPhase.capPct,
    capSource: maxPhase.source,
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
    totalOwedToSupervisorsInclVat,
    totalReturnedInclVat,
    totalExposureAgainstPhase,
    isOverPhaseLimit,
  };
}

/** Totals for direct administrative / overhead expenses (paid straight from project cash). */
export function computeDirectExpensesSummary(state: ProjectState) {
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const list = state.directExpenses ?? [];
  let totalExclVat = 0;
  let totalVat = 0;
  let totalInclVat = 0;
  for (const e of list) {
    const a = getExpenseAmounts(e, vatRate);
    totalExclVat += a.excl;
    totalVat += a.vat;
    totalInclVat += a.incl;
  }
  return {
    count: list.length,
    totalExclVat: round2(totalExclVat),
    totalVat: round2(totalVat),
    totalInclVat: round2(totalInclVat),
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
  const isClosed = state.projectInfo.projectStatus === 'completed';

  // 1. Materials: real over-supply (beyond what the whole contract needs) is critical;
  //    materials simply delivered ahead of progress are a warning, not "waste".
  if (!isClosed) for (const v of variances) {
    if (!v.isOverConsumed) continue;
    const beyondNeed = round2(v.cumulativeDeliveredQty - v.totalRequiredContractQty);
    const overNeed = v.totalRequiredContractQty > 0 && beyondNeed > v.totalRequiredContractQty * 0.05;
    if (overNeed) {
      alerts.push({
        id: `waste-${v.materialId}`,
        category: 'waste',
        severity: 'critical',
        refCode: v.itemCode,
        titleAr: `توريد يتجاوز احتياج البند: ${v.materialName}`,
        titleEn: `Supplied beyond the item's need: ${v.materialName}`,
        detailAr: `المورد ${v.cumulativeDeliveredQty} ${v.unit} والاحتياج الكامل للعقد ${v.totalRequiredContractQty} ${v.unit} (زيادة ${beyondNeed} ${v.unit})`,
        detailEn: `Delivered ${v.cumulativeDeliveredQty} ${v.unit} vs. full contract need ${v.totalRequiredContractQty} ${v.unit} (excess ${beyondNeed} ${v.unit})`,
        metricBadgeAr: `+${round2((beyondNeed / v.totalRequiredContractQty) * 100)}% زيادة`,
        metricBadgeEn: `+${round2((beyondNeed / v.totalRequiredContractQty) * 100)}% over need`,
        actionTarget: {
          tab: 'supply',
          intent: 'inspect_supply',
          boqItemId: v.boqItemId,
          actionLabelAr: 'مراجعة التوريدات',
          actionLabelEn: 'Review Supply',
        },
      });
    } else {
      alerts.push({
        id: `waste-${v.materialId}`,
        category: 'waste',
        severity: 'warning',
        refCode: v.itemCode,
        titleAr: `مواد في الموقع تسبق الإنجاز: ${v.materialName}`,
        titleEn: `Materials on site ahead of progress: ${v.materialName}`,
        detailAr: `نسبة التوريد ${v.materialSupplyPct}% مقابل إنجاز ${v.itemWorkProgressPct}% — كمية لم تُستخدم بعد ${v.excessQty} ${v.unit}. تأكد من تخزينها وحمايتها.`,
        detailEn: `Supplied ${v.materialSupplyPct}% vs. ${v.itemWorkProgressPct}% progress — ${v.excessQty} ${v.unit} not used yet. Make sure it is stored safely.`,
        metricBadgeAr: `${v.excessQty} ${v.unit} غير مستخدمة`,
        metricBadgeEn: `${v.excessQty} ${v.unit} unused`,
        actionTarget: {
          tab: 'supply',
          intent: 'inspect_supply',
          boqItemId: v.boqItemId,
          actionLabelAr: 'مراجعة التوريدات',
          actionLabelEn: 'Review Supply',
        },
      });
    }
  }

  // 2. Material Approved Price Overruns (active projects only; closed projects are historical)
  // One alert per material and supplier, however many deliveries came in above the approved price
  const priceGroups = new Map<string, { sm: ComputedSupplyMetrics; count: number; maxPrice: number; extraExcl: number }>();
  if (!isClosed) for (const sm of supplyMetrics) {
    const mat = sm.material;
    if (!mat || mat.approvedUnitPriceExclVat <= 0) continue;
    if (sm.delivery.actualUnitPriceExclVat <= mat.approvedUnitPriceExclVat + 0.01) continue;
    const key = `${mat.id}|${sm.delivery.supplierName}`;
    const g = priceGroups.get(key) ?? { sm, count: 0, maxPrice: 0, extraExcl: 0 };
    g.count += 1;
    g.maxPrice = Math.max(g.maxPrice, sm.delivery.actualUnitPriceExclVat);
    g.extraExcl += sm.delivery.deliveredQty * (sm.delivery.actualUnitPriceExclVat - mat.approvedUnitPriceExclVat);
    priceGroups.set(key, g);
  }
  const vatOf = (sm: ComputedSupplyMetrics) => getPartnerVatRate(state, 'supplier', sm.delivery.supplierName);
  if (!isClosed) for (const [key, g] of priceGroups) {
    const { sm } = g;
    const mat = sm.material!;
    const diffPct = round2(((g.maxPrice - mat.approvedUnitPriceExclVat) / mat.approvedUnitPriceExclVat) * 100);
    const times = g.count > 1;
    alerts.push({
      id: `price-${key}`,
      category: 'boq_risk',
      severity: diffPct >= 10 ? 'critical' : 'warning',
      refCode: sm.boqItem?.itemCode || sm.delivery.date,
      titleAr: `تجاوز سعر الشراء المعتمد: ${mat.materialName}${times ? ` (${g.count} توريدات)` : ''}`,
      titleEn: `Approved Price Overrun: ${mat.materialName}${times ? ` (${g.count} deliveries)` : ''}`,
      detailAr: `المورد ${sm.delivery.supplierName} بسعر ${times ? 'يصل إلى ' : ''}${formatUnitPrice(g.maxPrice, vatOf(sm))} مقابل المعتمد ${formatUnitPrice(mat.approvedUnitPriceExclVat, vatOf(sm))} شامل الضريبة — تكلفة إضافية ${formatCurrency(round2(g.extraExcl * (1 + vatOf(sm))), currency)}`,
      detailEn: `${sm.delivery.supplierName} billed ${times ? 'up to ' : ''}${formatUnitPrice(g.maxPrice, vatOf(sm))} vs. approved ${formatUnitPrice(mat.approvedUnitPriceExclVat, vatOf(sm))} incl. VAT — ${formatCurrency(round2(g.extraExcl * (1 + vatOf(sm))), currency)} extra`,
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

  // 3. BOQ Cost Risk, Loss, Unassigned Partners & Split Mismatches (active projects only)
  if (!isClosed) for (const m of boqMetrics) {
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
            : `هامش منخفض: ${item.descriptionAr}`,
        titleEn:
          m.riskLevel === 'loss'
            ? `Loss-Making BOQ Item: ${item.descriptionEn}`
            : `Low margin: ${item.descriptionEn}`,
        detailAr: `التكلفة ${m.costRatioPct}% من سعر المالك — هامش البند ${round2(100 - m.costRatioPct)}% (${formatCurrency(m.expectedProfitExclVat, currency)}) مقابل المستهدف ${getEffectiveBudgetPolicy(state).minProfitPct}%`,
        detailEn: `Cost is ${m.costRatioPct}% of the owner's rate — item margin ${round2(100 - m.costRatioPct)}% (${formatCurrency(m.expectedProfitExclVat, currency)}) vs ${getEffectiveBudgetPolicy(state).minProfitPct}% target`,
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

  // 4. Progress Delays (Not started or stalled incomplete items — active projects only)
  const daysSinceProjectStart = diffDaysSafe(state.projectInfo.startDate, todayIso);
  if (!isClosed) for (const m of boqMetrics) {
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
  if (!isClosed) for (const m of boqMetrics) {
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
              actionLabelAr: 'متابعة التوريد',
              actionLabelEn: 'Follow up supply',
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
          actionLabelAr: 'متابعة التوريد',
          actionLabelEn: 'Follow up supply',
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
          actionLabelAr: 'متابعة التوريد',
          actionLabelEn: 'Follow up supply',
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

  const payableFactor = getSubcontractorPayableFactor(state);
  for (const [contractorName, ledger] of contractorMap.entries()) {
    const balanceDue = round2(ledger.earnedIncl * payableFactor - ledger.paidIncl);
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
    const pos = getCustodyPosition(state, cust);
    const remaining = pos.cashHeld;
    if (pos.owedToSupervisor > 0.01) {
      alerts.push({
        id: `petty-owed-${cust.id}`,
        category: 'petty_cash',
        severity: 'warning',
        refCode: cust.custodyRef,
        titleAr: `مصروف يتجاوز العهدة (${cust.custodyRef})`,
        titleEn: `Spending above custody (${cust.custodyRef})`,
        detailAr: `صرف ${cust.supervisorName} من حسابه ${formatCurrency(pos.owedToSupervisor, currency)} — مستحق له عند التصفية.`,
        detailEn: `${cust.supervisorName} paid ${formatCurrency(pos.owedToSupervisor, currency)} out of pocket — owed at settlement.`,
        metricBadgeAr: `له ${formatCurrency(pos.owedToSupervisor, currency)}`,
        metricBadgeEn: `Owed ${formatCurrency(pos.owedToSupervisor, currency)}`,
        actionTarget: {
          tab: 'pettyCash',
          intent: 'petty_cash_manage',
          custodyId: cust.id,
          actionLabelAr: 'تصفية العهدة',
          actionLabelEn: 'Settle Custody',
        },
      });
    }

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
    } else if (cust.status === 'Carried Forward' && remaining > 0.01) {
      alerts.push({
        id: `petty-cf-${cust.id}`,
        category: 'petty_cash',
        severity: 'warning',
        refCode: cust.custodyRef,
        titleAr: `رصيد عهدة مرحّل على ذمة المشرف (${cust.custodyRef})`,
        titleEn: `Carried-Forward Custody Balance (${cust.custodyRef})`,
        detailAr: `رصيد معلق بقيمة ${formatCurrency(remaining, currency)} لدى ${cust.supervisorName}`,
        detailEn: `${formatCurrency(remaining, currency)} pending clearance with ${cust.supervisorName}`,
        metricBadgeAr: `${formatCurrency(remaining, currency)}`,
        metricBadgeEn: `${formatCurrency(remaining, currency)}`,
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

  // 8. Equipment Rental Overdue Payments & Long-Running Active Rentals
  const rentalMetrics = computeEquipmentRentalMetrics(state, todayIso);
  for (const rm of rentalMetrics) {
    if (rm.remainingBalanceInclVat > 1) {
      const daysAged = diffDaysSafe(rm.rental.startDate, todayIso);
      if (daysAged >= 7 || !rm.isActive) {
        alerts.push({
          id: `eq-pay-${rm.rental.id}`,
          category: 'payment_delay',
          severity: rm.paidAmountInclVat === 0 && daysAged >= 14 ? 'critical' : 'warning',
          refCode: rm.boqItem?.itemCode || 'EQ',
          titleAr: `مستحق تأجير معدة: ${rm.rental.equipmentName}`,
          titleEn: `Equipment Rental Payable: ${rm.rental.equipmentName}`,
          detailAr: `المؤجّر ${rm.rental.lessorName} (${rm.activeDays} يوم) — المتبقي ${formatCurrency(rm.remainingBalanceInclVat, currency)}`,
          detailEn: `Lessor ${rm.rental.lessorName} (${rm.activeDays}d) — ${formatCurrency(rm.remainingBalanceInclVat, currency)} due`,
          metricBadgeAr: `${rm.activeDays} يوم`,
          metricBadgeEn: `${rm.activeDays}d`,
          actionTarget: {
            tab: 'supply',
            intent: 'inspect_supply',
            actionLabelAr: 'مراجعة المعدات',
            actionLabelEn: 'Review Equipment',
          },
        });
      }
    }
  }

  // 9. Project Budget Policy Guardrails (Percentage Caps & Min Profit — active projects only)
  const budget = computeBudgetControlSummary(state, todayIso);
  if (!isClosed && budget.contractValueExclVat > 0) {
    if (budget.isTotalCostExceeded || budget.isProfitBelowTarget) {
      alerts.push({
        id: 'budget-profit-breach',
        category: 'budget',
        severity: 'critical',
        refCode: 'BUDGET',
        titleAr: `تجاوز سقف التكاليف المستهدف (صافي الهامش التقديري ${budget.projectedProfitPct}%)`,
        titleEn: `Target Cost Ceiling Exceeded (Estimated net profit ${budget.projectedProfitPct}%)`,
        detailAr: `إجمالي التكاليف التقديرية ${budget.forecastCostPct}% (${formatCurrency(budget.forecastTotalCostExclVat, currency)}) مقابل السقف ${round2(budget.policy.maxTotalCostPct)}% — الهامش المستهدف ${round2(budget.policy.minProfitPct)}%.`,
        detailEn: `Forecast total cost is ${budget.forecastCostPct}% (${formatCurrency(budget.forecastTotalCostExclVat, currency)}) vs. ceiling ${round2(budget.policy.maxTotalCostPct)}% — target margin is ${round2(budget.policy.minProfitPct)}%.`,
        metricBadgeAr: `${budget.forecastCostPct}% / ${round2(budget.policy.maxTotalCostPct)}%`,
        metricBadgeEn: `${budget.forecastCostPct}% / ${round2(budget.policy.maxTotalCostPct)}%`,
        actionTarget: {
          tab: 'boq',
          intent: 'inspect_boq',
          actionLabelAr: 'مراجعة الميزانية',
          actionLabelEn: 'Review Budget',
        },
      });
    }

    const bucketNames: Record<BudgetBucketStatus['key'], { ar: string; en: string; tab: 'boq' | 'supply' | 'pettyCash' }> = {
      materials: { ar: 'المواد', en: 'Materials', tab: 'supply' },
      labor: { ar: 'المصنعية', en: 'Labor', tab: 'boq' },
      equipment: { ar: 'تأجير المعدات', en: 'Equipment Rentals', tab: 'supply' },
      pettyCash: { ar: 'العهد التشغيلية', en: 'Petty Cash', tab: 'pettyCash' },
      overhead: { ar: 'المصاريف الإدارية والرواتب', en: 'Admin & Overhead', tab: 'pettyCash' },
      other: { ar: 'المصاريف الأخرى', en: 'Other Expenses', tab: 'pettyCash' },
    };

    for (const b of budget.buckets) {
      if (!b.isExceeded) continue;
      const meta = bucketNames[b.key];
      alerts.push({
        id: `budget-bucket-${b.key}`,
        category: 'budget',
        severity: 'warning',
        refCode: `${b.capPct}%`,
        titleAr: `تجاوز نسبة ميزانية ${meta.ar} (${b.actualPctOfContract}% مقابل ${b.capPct}%)`,
        titleEn: `${meta.en} Budget Cap Exceeded (${b.actualPctOfContract}% vs. ${b.capPct}%)`,
        detailAr: `القيمة الفعلية/المخططة ${formatCurrency(b.actualAmountExclVat, currency)} تجاوزت الحد المعتمد ${formatCurrency(b.capAmountExclVat, currency)}.`,
        detailEn: `Actual/planned ${formatCurrency(b.actualAmountExclVat, currency)} exceeded target cap ${formatCurrency(b.capAmountExclVat, currency)}.`,
        metricBadgeAr: `+${round2(b.actualPctOfContract - b.capPct)}%`,
        metricBadgeEn: `+${round2(b.actualPctOfContract - b.capPct)}%`,
        actionTarget: {
          tab: meta.tab,
          intent: meta.tab === 'pettyCash' ? 'petty_cash_manage' : meta.tab === 'supply' ? 'inspect_supply' : 'inspect_boq',
          actionLabelAr: `مراجعة ${meta.ar}`,
          actionLabelEn: `Review ${meta.en}`,
        },
      });
    }
  }

  // 10. Executed qty above contract qty (not billable until the contract qty is raised)
  if (!isClosed) for (const m of boqMetrics) {
    const excess = round2(m.cumulativeExecutedQty - m.boqItem.contractQty);
    if (excess <= 0.001) continue;
    alerts.push({
      id: `over-contract-${m.boqItem.id}`,
      category: 'boq_risk',
      severity: 'critical',
      refCode: m.boqItem.itemCode,
      titleAr: `منفذ يتجاوز كمية العقد: ${m.boqItem.descriptionAr}`,
      titleEn: `Executed above contract qty: ${m.boqItem.descriptionEn}`,
      detailAr: `${formatNumber(excess)} ${m.boqItem.unit} غير قابلة للمطالبة (${formatCurrency(lineAmounts(excess, m.boqItem.sellRateExclVat, state.projectInfo.vatRate ?? VAT_RATE_DEFAULT).incl, currency)}). عدّل كمية العقد بعد اعتماد أمر التغيير.`,
      detailEn: `${formatNumber(excess)} ${m.boqItem.unit} not billable (${formatCurrency(lineAmounts(excess, m.boqItem.sellRateExclVat, state.projectInfo.vatRate ?? VAT_RATE_DEFAULT).incl, currency)}). Raise the contract qty once the variation is approved.`,
      metricBadgeAr: `+${formatNumber(excess)} ${m.boqItem.unit}`,
      metricBadgeEn: `+${formatNumber(excess)} ${m.boqItem.unit}`,
      actionTarget: {
        tab: 'boq',
        intent: 'edit_boq',
        boqItemId: m.boqItem.id,
        actionLabelAr: 'تعديل البند',
        actionLabelEn: 'Edit Item',
      },
    });
  }

  // 11. Overpaid supplier / lessor invoices (credit owed back to us)
  const creditBySupplier = new Map<string, number>();
  for (const sm of supplyMetrics) {
    if (sm.overpaidInclVat <= 0.01) continue;
    const n = sm.delivery.supplierName.trim();
    creditBySupplier.set(n, round2((creditBySupplier.get(n) ?? 0) + sm.overpaidInclVat));
  }
  for (const rm of computeEquipmentRentalMetrics(state, todayIso)) {
    if (rm.overpaidInclVat <= 0.01) continue;
    const n = rm.rental.lessorName.trim();
    creditBySupplier.set(n, round2((creditBySupplier.get(n) ?? 0) + rm.overpaidInclVat));
  }
  for (const [name, credit] of creditBySupplier) {
    alerts.push({
      id: `supplier-credit-${name}`,
      category: 'payment_delay',
      severity: 'warning',
      refCode: name,
      titleAr: `دفعات زائدة للمورد: ${name}`,
      titleEn: `Overpaid supplier: ${name}`,
      detailAr: `المدفوع يتجاوز قيمة الفواتير بمبلغ ${formatCurrency(credit, currency)} — يُسترد أو يُخصم من فاتورة قادمة.`,
      detailEn: `Payments exceed invoices by ${formatCurrency(credit, currency)} — recover or offset against the next invoice.`,
      metricBadgeAr: `لنا ${formatCurrency(credit, currency)}`,
      metricBadgeEn: `Credit ${formatCurrency(credit, currency)}`,
      actionTarget: {
        tab: 'accounts',
        intent: 'pay_supplier',
        partnerType: 'suppliers',
        partnerName: name,
        actionLabelAr: 'كشف المورد',
        actionLabelEn: 'Supplier Ledger',
      },
    });
  }

  const severityOrder: Record<ProjectAlert['severity'], number> = {
    critical: 0,
    warning: 1,
  };
  return alerts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
}
