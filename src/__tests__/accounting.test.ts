import { describe, expect, it } from 'vitest';
import type { ProjectState } from '../types';
import {
  computeBoqItemMetrics,
  computeBudgetControlSummary,
  computeEquipmentRentalMetrics,
  computePettyCashSummary,
  computeProjectAlerts,
  computeSupplyMetrics,
  getCustodyPosition,
  getEffectiveLaborUnitRate,
  getLaborCeilingRate,
  getLaborCeilingBreakdown,
  getIndirectAllowancePct,
  getDirectCostPct,
  isLaborRateAwaitingMaterials,
  nextBoqItemCode,
  syncAutoLaborRates,
} from '../utils/calculations';
import {
  computeClientCollectionsSummary,
  computeContractorSettlementSummary,
  computeProjectCashAllocation,
  computeProjectCashFlow,
  computeProjectCashPosition,
  computeProjectVatSummary,
  splitOwnerReceipt,
} from '../utils/settlementLedger';
import { normalizeWorkspace } from '../utils/storage';

const project = (): ProjectState => ({
  projectInfo: {
    quotationRef: 'Q', projectNameAr: '', projectNameEn: '', clientName: '', location: '',
    projectMode: 'Supply & Install', currency: 'SAR', vatRate: 0.15, siteSupervisor: '', startDate: '2026-01-01',
  },
  boqItems: [{
    id: 'b1', itemCode: '1', descriptionAr: '', descriptionEn: '', scopeType: 'Supply & Install', unit: 'm2',
    contractQty: 1000, sellRateExclVat: 100, laborSubcontractorName: 'A', laborUnitRate: 20,
    primarySupplierName: 'S', pettyCashUnitAllowance: 0,
  }],
  materialRecipes: [{ id: 'm1', boqItemId: 'b1', materialName: 'x', unit: 'kg', qtyPerBoqUnit: 1, approvedUnitPriceExclVat: 30 }],
  supplyDeliveries: [], progressMeasurements: [], pettyCashCustodies: [], pettyCashExpenses: [],
  subcontractorPayments: [], clientReceipts: [], partners: [],
});

describe('budget & profit', () => {
  it('reports zero actual cost before any transaction', () => {
    expect(computeBudgetControlSummary(project()).actualTotalCostExclVat).toBe(0);
  });

  it('projected profit = contract − BOQ cost − allowances', () => {
    const s = project();
    s.materialRecipes[0].approvedUnitPriceExclVat = 10;
    // contract 100,000; materials 10,000; labor 20,000; allowances 10% (equipment 5, petty cash 5) = 10,000
    expect(computeBudgetControlSummary(s).projectedProfitExclVat).toBe(60000);
  });

  it('an equipment rental within its allowance does not lower projected profit', () => {
    const s = project();
    s.materialRecipes[0].approvedUnitPriceExclVat = 10;
    // 600 rent against a 5,000 allowance: already reserved
    s.equipmentRentals = [{ id: 'r', equipmentName: 'رافعة', lessorName: 'L', startDate: '2026-01-01', returnDate: '2026-01-03', rateType: 'daily', rateExclVat: 200, payments: [], notes: '' }];
    const b = computeBudgetControlSummary(s, '2026-01-10');
    expect(b.actualTotalCostExclVat).toBe(600);
    expect(b.projectedProfitExclVat).toBe(60000);
    const eq = b.buckets.find((x) => x.key === 'equipment')!;
    expect(eq.utilizationPct).toBe(12); // 600 of 5,000 spent
    expect(eq.reservedRemainingExclVat).toBe(4400);
    // Only the part above the allowance lowers it
    s.equipmentRentals[0].rateExclVat = 2000; // 6,000 → 1,000 over
    expect(computeBudgetControlSummary(s, '2026-01-10').projectedProfitExclVat).toBe(59000);
  });

  it('closing releases the unspent allowances into profit', () => {
    const s = project();
    s.materialRecipes[0].approvedUnitPriceExclVat = 10;
    s.projectInfo.projectStatus = 'completed';
    expect(computeBudgetControlSummary(s).projectedProfitExclVat).toBe(100000);
  });

  it('actual overspend above estimate lowers projected profit', () => {
    const s = project();
    s.supplyDeliveries = [{
      id: 'd', date: '2026-01-02', boqItemId: 'b1', materialId: 'm1', deliveredQty: 1000,
      actualUnitPriceExclVat: 40, supplierName: 'S', isAlternativeSupplier: false,
      paymentMethod: 'Single Payment', payments: [], notes: '',
    }];
    const sum = computeBudgetControlSummary(s);
    expect(sum.actualTotalCostExclVat).toBe(40000);
    expect(sum.forecastTotalCostExclVat).toBe(40000 + 20000 + 10000);
  });

  it('closed project profit = contract - actual cost', () => {
    const s = project();
    s.projectInfo.projectStatus = 'completed';
    s.progressMeasurements = [{ id: 'p', date: '2026-01-03', boqItemId: 'b1', phaseName: 'P1', subcontractorName: 'A', newlyExecutedQty: 1000, notes: '' }];
    expect(computeBudgetControlSummary(s).projectedProfitExclVat).toBe(100000 - 20000);
  });
});

describe('BOQ cost', () => {
  it('unallocated split qty is costed at the base labor rate', () => {
    const s = project();
    s.boqItems[0].laborSplits = [{ id: 'l', subcontractorName: 'A', allocatedQty: 500, laborUnitRate: 20 }];
    expect(getEffectiveLaborUnitRate(s.boqItems[0])).toBe(20);
  });

  it('item total does not drift from rounding the unit cost first', () => {
    const s = project();
    s.boqItems[0].contractQty = 3;
    s.boqItems[0].laborUnitRate = 0;
    s.materialRecipes[0].approvedUnitPriceExclVat = 1 / 3 * 100; // 33.333...
    expect(computeBoqItemMetrics(s.boqItems[0], s).totalDirectCostExclVat).toBe(100);
  });
});

describe('equipment', () => {
  it('30 days on a monthly rate equals exactly one month', () => {
    const s = project();
    s.equipmentRentals = [{ id: 'r', equipmentName: 'c', lessorName: 'L', startDate: '2026-01-01', returnDate: '2026-01-30', rateType: 'monthly', rateExclVat: 10000, payments: [], notes: '' }];
    expect(computeEquipmentRentalMetrics(s)[0].totalExclVat).toBe(10000);
  });
});

describe('petty cash', () => {
  it('handover between supervisors is not counted as new cash issued', () => {
    const s = project();
    s.pettyCashCustodies = [
      { id: 'c1', custodyRef: 'C1', date: '2026-01-01', supervisorName: 'X', issuedAmountInclVat: 5000, status: 'Settled', settledAmountInclVat: 2000, carriedForwardAmountInclVat: 0, notes: '' },
      { id: 'c2', custodyRef: 'C2', date: '2026-01-10', supervisorName: 'Y', issuedAmountInclVat: 3000, status: 'Active', settledAmountInclVat: 0, carriedForwardAmountInclVat: 0, notes: '', isHandover: true },
    ];
    expect(computePettyCashSummary(s).totalIssuedInclVat).toBe(5000);
  });
});

describe('client collections', () => {
  it('work without a phase name is still a collectable phase', () => {
    const s = project();
    s.progressMeasurements = [{ id: 'p', date: '2026-01-03', boqItemId: 'b1', phaseName: '', subcontractorName: 'A', newlyExecutedQty: 100, notes: '' }];
    s.clientReceipts = [{ id: 'r', date: '2026-01-04', amountInclVat: 11500, note: '' }];
    const c = computeClientCollectionsSummary(s);
    expect(c.phases.reduce((a, p) => a + p.grossExclVat, 0)).toBe(c.totalGrossExclVat);
    expect(c.eligiblePhases).toHaveLength(0);
  });
});


const withWork = (qty: number, phase = 'P1'): ProjectState => {
  const s = project();
  s.progressMeasurements = [{ id: 'p1', date: '2026-01-03', boqItemId: 'b1', phaseName: phase, subcontractorName: 'A', newlyExecutedQty: qty, notes: '' }];
  return s;
};

describe('round 2: overpayment, billing cap, VAT cost, custody, retention, cash', () => {
  it('overpaid supplier invoice is kept as credit', () => {
    const s = project();
    s.supplyDeliveries = [{
      id: 'd', date: '2026-01-02', boqItemId: 'b1', materialId: 'm1', deliveredQty: 10,
      actualUnitPriceExclVat: 30, supplierName: 'S', isAlternativeSupplier: false,
      paymentMethod: 'Single Payment', payments: [{ id: 'p', date: '2026-01-02', amountInclVat: 1000, note: '' }], notes: '',
    }];
    const m = computeSupplyMetrics(s)[0];
    expect(m.remainingBalanceInclVat).toBe(0);
    expect(m.overpaidInclVat).toBe(655);
    expect(computeProjectAlerts(s, '2026-01-05').some((a) => a.id === 'supplier-credit-S')).toBe(true);
  });

  it('client is billed only up to the contract qty', () => {
    const c = computeClientCollectionsSummary(withWork(1300));
    expect(c.totalGrossExclVat).toBe(100000);
    expect(computeProjectAlerts(withWork(1300), '2026-01-05').some((a) => a.id === 'over-contract-b1')).toBe(true);
  });

  it('an individual subcontractor is paid VAT-inclusive like a company', () => {
    const s = project();
    s.partners = [{ id: 'x', role: 'subcontractor', entityType: 'individual', name: 'A', vatRegistered: false }];
    // materials 30,000 × 1.15 + labor 20,000 × 1.15
    expect(computeBoqItemMetrics(s.boqItems[0], s).totalDirectCostInclVat).toBe(57500);
  });

  it('custody overspend is owed to the supervisor', () => {
    const s = project();
    s.pettyCashCustodies = [{ id: 'c1', custodyRef: 'C1', date: '2026-01-01', supervisorName: 'X', issuedAmountInclVat: 1000, status: 'Active', settledAmountInclVat: 0, carriedForwardAmountInclVat: 0, notes: '' }];
    s.pettyCashExpenses = [{ id: 'e', custodyId: 'c1', date: '2026-01-02', description: '', category: 'x', receiptRef: '', amountExclVat: 1200, notes: '', vatMode: 'none' }];
    const pos = getCustodyPosition(s, s.pettyCashCustodies[0]);
    expect(pos.cashHeld).toBe(0);
    expect(pos.owedToSupervisor).toBe(200);
  });

  it('carried-forward balance is live, not a stale snapshot', () => {
    const s = project();
    s.pettyCashCustodies = [{ id: 'c1', custodyRef: 'C1', date: '2026-01-01', supervisorName: 'X', issuedAmountInclVat: 1000, status: 'Carried Forward', settledAmountInclVat: 0, carriedForwardAmountInclVat: 1000, notes: '' }];
    s.pettyCashExpenses = [{ id: 'e', custodyId: 'c1', date: '2026-01-02', description: '', category: 'x', receiptRef: '', amountExclVat: 300, notes: '', vatMode: 'none' }];
    expect(computePettyCashSummary(s).totalCarriedForwardInclVat).toBe(700);
  });

  it('client retention and advance recovery reduce what the client owes', () => {
    const s = withWork(100); // 10,000 excl → 11,500 incl
    s.projectInfo.contractTerms = { clientRetentionPct: 10, advanceReceivedInclVat: 5000, advanceRecoveryPct: 20, subcontractorRetentionPct: 0, retentionReleased: false };
    const c = computeClientCollectionsSummary(s);
    expect(c.phases[0].retentionInclVat).toBe(1150);
    expect(c.phases[0].advanceRecoveryInclVat).toBe(2300);
    expect(c.totalRemainingInclVat).toBe(11500 - 1150 - 2300);
    expect(c.advanceOutstandingInclVat).toBe(2700);
  });

  it('released retention becomes collectable', () => {
    const s = withWork(100);
    s.projectInfo.contractTerms = { clientRetentionPct: 10, advanceReceivedInclVat: 0, advanceRecoveryPct: 0, subcontractorRetentionPct: 0, retentionReleased: true };
    expect(computeClientCollectionsSummary(s).totalRemainingInclVat).toBe(11500);
  });

  it('subcontractor retention is withheld from the payable balance', () => {
    const s = withWork(100); // 100 × 20 = 2,000 × 1.15 = 2,300
    s.projectInfo.contractTerms = { clientRetentionPct: 0, advanceReceivedInclVat: 0, advanceRecoveryPct: 0, subcontractorRetentionPct: 10, retentionReleased: false };
    const c = computeContractorSettlementSummary(s, 'A');
    expect(c.totalRetentionInclVat).toBe(230);
    expect(c.netBalanceInclVat).toBe(2070);
  });

  it('cash position nets money in and out', () => {
    const s = withWork(100);
    s.clientReceipts = [{ id: 'r', date: '2026-01-05', amountInclVat: 5000, note: '' }];
    s.subcontractorPayments = [{ id: 'sp', date: '2026-01-05', subcontractorName: 'A', amountInclVat: 1000, note: '' }];
    const cash = computeProjectCashPosition(s);
    expect(cash.netCashInclVat).toBe(4000);
    expect(cash.receivableInclVat).toBe(6500);
    expect(cash.payableInclVat).toBe(1300);
  });
});

describe('budget limits follow what was priced', () => {
  // Owner pays 100 per unit, the contractor is paid 70: a 30% margin item, labor only
  const laborItem = (): ProjectState => {
    const s = project();
    s.boqItems = [{ ...s.boqItems[0], scopeType: 'Labor Only', contractQty: 3000, sellRateExclVat: 100, laborUnitRate: 70 }];
    s.materialRecipes = [];
    return s;
  };

  it('a profitable labor item is not flagged as over its labor budget', () => {
    const s = laborItem();
    s.projectInfo.budgetPolicy = { minProfitPct: 25, maxTotalCostPct: 75, materialsCapPct: 0, laborCapPct: 0, equipmentCapPct: 0, pettyCashCapPct: 0, otherCapPct: 0 };
    const b = computeBudgetControlSummary(s);
    const labor = b.buckets.find((x) => x.key === 'labor')!;
    expect(labor.capAmountExclVat).toBe(210000);
    expect(labor.isExceeded).toBe(false);
    expect(b.projectedProfitExclVat).toBe(90000);
    expect(b.isProfitBelowTarget).toBe(false);
    expect(computeBoqItemMetrics(s.boqItems[0], s).riskLevel).toBe('safe');
    expect(computeProjectAlerts(s, '2026-01-02').some((a) => a.category === 'budget' || a.category === 'boq_risk' && a.severity === 'critical')).toBe(false);
  });

  it('a 30% item does not cover a 25% target once 10% allowances are reserved', () => {
    const s = laborItem();
    const b = computeBudgetControlSummary(s);
    expect(b.buckets.find((x) => x.key === 'labor')!.isExceeded).toBe(false);
    expect(b.projectedProfitExclVat).toBe(60000); // 300,000 − 210,000 − 30,000
    expect(b.isProfitBelowTarget).toBe(true);
  });

  it('labor is over budget only when paying more than priced', () => {
    const s = laborItem();
    s.progressMeasurements = [{ id: 'p', date: '2026-01-03', boqItemId: 'b1', phaseName: 'P', subcontractorName: 'A', newlyExecutedQty: 3000, notes: '' }];
    s.boqItems[0].laborSplits = [{ id: 'l', subcontractorName: 'A', allocatedQty: 3000, laborUnitRate: 80 }];
    const labor = computeBudgetControlSummary(s).buckets.find((x) => x.key === 'labor')!;
    // the split rate is now the priced rate too, so still within what was priced
    expect(labor.isExceeded).toBe(false);
  });

  it('an item below the target margin is a warning, not a loss', () => {
    const s = laborItem();
    s.boqItems[0].laborUnitRate = 85; // 15% margin, target 25%
    expect(computeBoqItemMetrics(s.boqItems[0], s).riskLevel).toBe('medium');
    s.boqItems[0].laborUnitRate = 105;
    expect(computeBoqItemMetrics(s.boqItems[0], s).riskLevel).toBe('loss');
  });
});

describe('auto contractor rate (labor ceiling)', () => {
  // Owner pays 100; target profit 25% + allowances 15% (equipment 5, petty 5, other 5)
  // → the contractor may get at most 60 minus materials
  const pricing = (): ProjectState => {
    const s = project();
    s.boqItems = [{ ...s.boqItems[0], laborSubcontractorName: '', laborUnitRate: 0, laborRateMode: 'auto' }];
    s.materialRecipes = [];
    s.projectInfo.budgetPolicy = { minProfitPct: 25, maxTotalCostPct: 75, materialsCapPct: 0, laborCapPct: 0, equipmentCapPct: 5, pettyCashCapPct: 5, otherCapPct: 5 };
    return s;
  };

  it('follows owner rate × (1 − target − allowances) − materials', () => {
    const s = syncAutoLaborRates(pricing());
    expect(s.boqItems[0].laborUnitRate).toBe(60);
    s.materialRecipes = [{ id: 'm', boqItemId: 'b1', materialName: 'x', unit: 'kg', qtyPerBoqUnit: 2, approvedUnitPriceExclVat: 10 }];
    expect(syncAutoLaborRates(s).boqItems[0].laborUnitRate).toBe(40);
    s.projectInfo.budgetPolicy!.minProfitPct = 30;
    expect(getLaborCeilingRate(s, s.boqItems[0])).toBe(35);
  });

  it('follows the allowances set in the project budget', () => {
    const s = pricing();
    s.projectInfo.budgetPolicy!.equipmentCapPct = 0;
    expect(getIndirectAllowancePct(s)).toBe(10);
    expect(syncAutoLaborRates(s).boqItems[0].laborUnitRate).toBe(65);
    s.projectInfo.budgetPolicy!.pettyCashCapPct = 90; // never more than what is left after profit
    expect(getIndirectAllowancePct(s)).toBe(75);
    expect(getLaborCeilingRate(s, s.boqItems[0])).toBe(0);
  });

  it('keeps the target profit while spending stays within the allowances', () => {
    const s = syncAutoLaborRates(pricing());
    const m = computeBoqItemMetrics(s.boqItems[0], s);
    expect(m.expectedProfitExclVat).toBe(40000); // 1000 × 100 × (25% + 15%)
    expect(computeBudgetControlSummary(s).projectedProfitPct).toBe(25);
    const expense = (amountExclVat: number) => ({
      id: 'e', custodyId: 'c', date: '2026-01-01', category: 'نقل', description: '', receiptRef: '', notes: '', amountExclVat,
    });
    s.pettyCashExpenses = [expense(5000)]; // the whole petty-cash allowance
    expect(computeBudgetControlSummary(s).projectedProfitPct).toBe(25);
    s.pettyCashExpenses = [expense(15000)]; // 5,000 above the 10,000 petty-cash budget (old "other" 5% folded in)
    expect(computeBudgetControlSummary(s).projectedProfitPct).toBe(20);
  });

  it('marks a Supply & Install rate provisional until its materials are entered', () => {
    const s = syncAutoLaborRates(pricing());
    expect(getLaborCeilingBreakdown(s, s.boqItems[0]).awaitingMaterials).toBe(true);
    expect(isLaborRateAwaitingMaterials(s, s.boqItems[0])).toBe(true);
    s.materialRecipes = [{ id: 'm', boqItemId: 'b1', materialName: 'x', unit: 'kg', qtyPerBoqUnit: 2, approvedUnitPriceExclVat: 10 }];
    expect(isLaborRateAwaitingMaterials(s, s.boqItems[0])).toBe(false);
    const labor = pricing();
    labor.boqItems[0].scopeType = 'Labor Only';
    expect(isLaborRateAwaitingMaterials(labor, labor.boqItems[0])).toBe(false);
  });

  it('keeps following after a contractor is picked (materials come later)', () => {
    const assigned = syncAutoLaborRates({ ...pricing() });
    assigned.boqItems[0].laborSubcontractorName = 'A';
    expect(syncAutoLaborRates(assigned).boqItems[0].laborUnitRate).toBe(60);
    assigned.materialRecipes = [{ id: 'm', boqItemId: 'b1', materialName: 'x', unit: 'kg', qtyPerBoqUnit: 2, approvedUnitPriceExclVat: 10 }];
    expect(syncAutoLaborRates(assigned).boqItems[0].laborUnitRate).toBe(40);
  });

  it('re-prices saved auto items when the workspace loads', () => {
    const s = pricing();
    s.boqItems[0].laborUnitRate = 75; // priced by the old rule
    const ws = normalizeWorkspace({
      version: 2,
      projects: [{ id: 'p', state: s, snapshots: [], auditLogs: [], updatedAt: '' }],
      activeId: 'p',
      partners: [],
    });
    expect(ws.projects[0].state.boqItems[0].laborUnitRate).toBe(60);
  });

  it('stops following once a price is agreed or work logged', () => {
    const agreed = pricing();
    agreed.boqItems[0].laborRateMode = 'agreed';
    agreed.boqItems[0].laborUnitRate = 70;
    expect(syncAutoLaborRates(agreed).boqItems[0].laborUnitRate).toBe(70);

    const started = pricing();
    started.boqItems[0].laborUnitRate = 70;
    started.progressMeasurements = [{ id: 'p', date: '2026-01-03', boqItemId: 'b1', phaseName: 'P', subcontractorName: 'X', newlyExecutedQty: 1, notes: '' }];
    expect(syncAutoLaborRates(started).boqItems[0].laborUnitRate).toBe(70);
  });

  it('existing items without a mode keep their price', () => {
    const s = project(); // laborRateMode undefined
    expect(syncAutoLaborRates(s)).toBe(s);
  });
});

describe("owner's money: costs, profit or own pocket", () => {
  // Contract 100,000 · materials 30,000 · labor 40,000 · expected profit 30,000 (30%), no allowances
  const cashProject = (): ProjectState => {
    const s = project();
    s.boqItems[0].laborUnitRate = 40;
    s.projectInfo.budgetPolicy = { minProfitPct: 30, maxTotalCostPct: 70, materialsCapPct: 0, laborCapPct: 0, equipmentCapPct: 0, pettyCashCapPct: 0, otherCapPct: 0 };
    return s;
  };

  it('a payment before any owner money comes from your own pocket', () => {
    const s = cashProject();
    s.subcontractorPayments = [{ id: 'p', date: '2026-01-05', subcontractorName: 'A', amountInclVat: 23000, note: '' }];
    const c = computeProjectCashAllocation(s);
    expect(c.marginRate).toBe(0.3);
    expect(c.paidExclVat).toBe(20000);
    expect(c.selfFundedExclVat).toBe(20000);
    expect(c.profitAvailableExclVat).toBe(0);
  });

  it('an owner payment first pays you back, then splits between costs and profit', () => {
    const s = cashProject();
    s.subcontractorPayments = [{ id: 'p', date: '2026-01-05', subcontractorName: 'A', amountInclVat: 23000, note: '' }];
    const sp = splitOwnerReceipt(s, 57500); // 50,000 + VAT
    expect(sp.vat).toBe(7500);
    expect(sp.repaysPocket).toBe(20000);
    expect(sp.profit).toBe(15000); // 30% of 50,000
    expect(sp.costs).toBe(15000);
    expect(sp.after.keepForCostsExclVat).toBe(15000);
    expect(sp.after.vatDueInclVat).toBe(7500 - 3000);
  });

  it('profit waits until the dues owed now are covered', () => {
    const s = cashProject();
    s.clientReceipts = [{ id: 'r', date: '2026-01-10', amountInclVat: 23000, note: '' }]; // 20,000
    s.progressMeasurements = [{ id: 'm', date: '2026-01-06', boqItemId: 'b1', phaseName: 'P1', subcontractorName: 'A', newlyExecutedQty: 400, notes: '' }];
    // Contractor earned 16,000 (+VAT) and nothing is paid: 20,000 in hand, 16,000 owed
    const c = computeProjectCashAllocation(s);
    expect(c.duesExclVat).toBe(16000);
    expect(c.profitAvailableExclVat).toBe(4000); // not the full 6,000 profit share
    expect(c.keepForCostsExclVat).toBe(16000);
    expect(c.duesUncoveredExclVat).toBe(0);
  });

  it('an advance payment is not profit until certificates recover it', () => {
    const s = cashProject();
    s.projectInfo.contractTerms = { clientRetentionPct: 0, advanceReceivedInclVat: 11500, advanceRecoveryPct: 10, subcontractorRetentionPct: 0, retentionReleased: false };
    const c = computeProjectCashAllocation(s);
    expect(c.receivedExclVat).toBe(10000);
    expect(c.advanceOutstandingExclVat).toBe(10000);
    expect(c.profitAvailableExclVat).toBe(0);
    expect(c.keepForCostsExclVat).toBe(10000);
  });

  it('shows retentions and certified work not yet collected', () => {
    const s = cashProject();
    s.projectInfo.contractTerms = { clientRetentionPct: 5, advanceReceivedInclVat: 0, advanceRecoveryPct: 0, subcontractorRetentionPct: 5, retentionReleased: false };
    s.progressMeasurements = [{ id: 'm', date: '2026-01-06', boqItemId: 'b1', phaseName: 'P1', subcontractorName: 'A', newlyExecutedQty: 100, notes: '' }];
    const c = computeProjectCashAllocation(s);
    expect(c.retentionReceivableExclVat).toBe(500); // 5% of 10,000
    expect(c.receivableExclVat).toBe(9500);
    expect(c.retentionPayableExclVat).toBe(200); // 5% of 4,000
  });

  it('at the end the whole expected profit is available', () => {
    const s = cashProject();
    s.clientReceipts = [{ id: 'r', date: '2026-02-01', amountInclVat: 115000, note: '' }];
    s.subcontractorPayments = [{ id: 'p', date: '2026-01-05', subcontractorName: 'A', amountInclVat: 46000, note: '' }];
    s.supplyDeliveries = [{
      id: 'd', date: '2026-01-02', boqItemId: 'b1', materialId: 'm1', deliveredQty: 1000,
      actualUnitPriceExclVat: 30, supplierName: 'S', isAlternativeSupplier: false,
      paymentMethod: 'Single Payment', payments: [{ id: 'x', date: '2026-01-03', amountInclVat: 34500, note: '' }], notes: '',
    }];
    s.progressMeasurements = [{ id: 'm', date: '2026-01-06', boqItemId: 'b1', phaseName: 'P1', subcontractorName: 'A', newlyExecutedQty: 1000, notes: '' }];
    const c = computeProjectCashAllocation(s);
    expect(c.netCashExclVat).toBe(30000);
    expect(c.profitAvailableExclVat).toBe(30000);
    expect(c.costRecordedExclVat).toBe(70000);
    expect(c.costBudgetExclVat).toBe(70000);
  });
});

describe('item codes', () => {
  const items = (...codes: string[]) => codes.map((itemCode) => ({ itemCode }));
  it('counts past nine without an extra zero', () => {
    const nine = items('ARK-01', 'ARK-02', 'ARK-03', 'ARK-04', 'ARK-05', 'ARK-06', 'ARK-07', 'ARK-08', 'ARK-09');
    expect(nextBoqItemCode(nine)).toBe('ARK-10');
  });
  it('never repeats a code after an item is deleted', () => {
    expect(nextBoqItemCode(items('ARK-01', 'ARK-03'))).toBe('ARK-04');
  });
  it('uses the company code', () => {
    expect(nextBoqItemCode([], 'MKN')).toBe('MKN-01');
  });
});

describe('monthly cash flow', () => {
  const flowProject = (): ProjectState => {
    const s = project();
    s.projectInfo.contractTerms = { clientRetentionPct: 0, advanceReceivedInclVat: 10000, advanceReceivedDate: '2026-01-10', advanceRecoveryPct: 10, subcontractorRetentionPct: 0, retentionReleased: false };
    s.subcontractorPayments = [
      { id: 'p1', date: '2026-01-20', subcontractorName: 'A', amountInclVat: 4000, note: '' },
      { id: 'p2', date: '2026-02-05', subcontractorName: 'A', amountInclVat: 15000, note: '' },
    ];
    s.clientReceipts = [{ id: 'r1', date: '2026-02-25', amountInclVat: 20000, note: '' }];
    s.pettyCashCustodies = [{
      id: 'c1', custodyRef: 'PC-1', supervisorName: 'S', date: '2026-01-15', issuedAmountInclVat: 2000, status: 'Settled',
      returnedAmountInclVat: 500, settlementDate: '2026-02-28',
    } as ProjectState['pettyCashCustodies'][number]];
    return s;
  };

  it('adds up each month and carries the balance forward', () => {
    const f = computeProjectCashFlow(flowProject(), '2026-03-15');
    expect(f.months.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(f.months[0]).toMatchObject({ inflowInclVat: 10000, outflowInclVat: 6000, closingInclVat: 4000 });
    expect(f.months[1]).toMatchObject({ inflowInclVat: 20500, outflowInclVat: 15000, closingInclVat: 9500 });
    expect(f.months[2]).toMatchObject({ inflowInclVat: 0, outflowInclVat: 0, closingInclVat: 9500 });
  });

  it('finds a dip inside a month that the month-end balance hides', () => {
    const f = computeProjectCashFlow(flowProject(), '2026-03-15');
    expect(f.lowest).toEqual({ amountInclVat: -11000, date: '2026-02-05' });
    expect(f.months[1].lowInclVat).toBe(-11000);
    expect(f.negativeDays).toBe(20); // 5 Feb → 25 Feb
  });

  it('places the advance on the project start date when it has none', () => {
    const s = flowProject();
    s.projectInfo.contractTerms!.advanceReceivedDate = undefined;
    expect(computeProjectCashFlow(s, '2026-03-15').daily[0]).toEqual({ date: '2026-01-01', balanceInclVat: 10000 });
  });
});

describe('approved budget: the cost ceiling split into four budgets', () => {
  // Contract 100,000 · target 30% → ceiling 70,000 = materials 30 + labor 25 + equipment 5 + petty 5 + 5 unallocated
  const budgeted = (): ProjectState => {
    const s = project();
    s.boqItems = [{ ...s.boqItems[0], laborRateMode: 'auto', laborUnitRate: 0 }];
    s.projectInfo.budgetPolicy = { minProfitPct: 30, maxTotalCostPct: 70, materialsCapPct: 30, laborCapPct: 25, equipmentCapPct: 5, pettyCashCapPct: 5, otherCapPct: 0, approvedAt: '2026-01-02' };
    return s;
  };

  it('prices contractors from the materials + labor share, keeping the unallocated part', () => {
    const s = syncAutoLaborRates(budgeted());
    expect(getDirectCostPct(s)).toBe(55);
    expect(s.boqItems[0].laborUnitRate).toBe(25); // 100 × 55% − 30 materials
  });

  it('cheaper materials are not reported as a labor overrun', () => {
    const s = budgeted();
    s.materialRecipes[0].approvedUnitPriceExclVat = 20; // 10 under the materials plan
    const synced = syncAutoLaborRates(s);
    expect(synced.boqItems[0].laborUnitRate).toBe(35); // takes up the 10
    const b = computeBudgetControlSummary(synced);
    const labor = b.buckets.find((x) => x.key === 'labor')!;
    expect(labor.isExceeded).toBe(false);
    expect(labor.isAbovePlan).toBe(true);
    expect(b.projectedProfitExclVat).toBe(35000); // 30% target + 5% unallocated
  });

  it('a supplier price above the materials budget shows as an overrun once labor is agreed', () => {
    const s = budgeted();
    s.boqItems[0] = { ...s.boqItems[0], laborRateMode: 'agreed', laborUnitRate: 25 };
    s.materialRecipes[0].approvedUnitPriceExclVat = 40; // 10 over
    const b = computeBudgetControlSummary(s);
    expect(b.buckets.find((x) => x.key === 'materials')!.isExceeded).toBe(true);
    expect(b.projectedProfitExclVat).toBe(25000);
  });

  it('an old "other expenses" budget is kept as petty cash', () => {
    const s = project();
    s.projectInfo.budgetPolicy = { minProfitPct: 25, maxTotalCostPct: 75, materialsCapPct: 0, laborCapPct: 0, equipmentCapPct: 5, pettyCashCapPct: 5, otherCapPct: 5 };
    expect(computeBudgetControlSummary(s).buckets.map((b) => b.key)).toEqual(['materials', 'labor', 'equipment', 'pettyCash']);
    expect(getIndirectAllowancePct(s)).toBe(15);
  });
});

describe('VAT summary (invoice basis)', () => {
  const taxed = (): ProjectState => {
    const s = project();
    s.projectInfo.contractTerms = { clientRetentionPct: 0, advanceReceivedInclVat: 11500, advanceReceivedDate: '2026-01-05', advanceRecoveryPct: 10, subcontractorRetentionPct: 0, retentionReleased: false };
    s.supplyDeliveries = [{
      id: 'd', date: '2026-01-20', boqItemId: 'b1', materialId: 'm1', deliveredQty: 1000,
      actualUnitPriceExclVat: 30, supplierName: 'S', isAlternativeSupplier: false,
      paymentMethod: 'Single Payment', payments: [], notes: '',
    }];
    s.progressMeasurements = [{ id: 'p', date: '2026-02-10', boqItemId: 'b1', phaseName: 'P1', subcontractorName: 'A', newlyExecutedQty: 500, notes: '' }];
    s.pettyCashExpenses = [{ id: 'e', custodyId: 'c', date: '2026-04-05', category: 'وقود', description: '', receiptRef: '', notes: '', amountExclVat: 100, vatMode: 'incl', amountInclVat: 115 }];
    return s;
  };

  it('output on certificates and the advance, input on purchases, subcontractors and receipts', () => {
    const v = computeProjectVatSummary(taxed(), '2026-06-30');
    expect(v.outputOnCertificates).toBe(7500);
    expect(v.outputOnAdvance).toBe(1500);
    expect(v.outputAdvanceRecovered).toBe(750);
    expect(v.outputVat).toBe(8250);
    expect(v.inputOnSupplies).toBe(4500);
    expect(v.inputOnSubcontractors).toBe(1500);
    expect(v.inputOnExpenses).toBe(15);
    expect(v.netVat).toBe(2235);
    expect(v.periods).toEqual([
      { period: '2026-Q1', outputVat: 8250, inputVat: 6000, netVat: 2250 },
      { period: '2026-Q2', outputVat: 0, inputVat: 15, netVat: -15 },
    ]);
  });

  it('an individual subcontractor carries input VAT like a company', () => {
    const company = computeProjectVatSummary(taxed(), '2026-06-30').inputOnSubcontractors;
    const s = taxed();
    s.partners = [{ id: 'x', role: 'subcontractor', entityType: 'individual', name: 'A', vatRegistered: false }];
    expect(company).toBeGreaterThan(0);
    expect(computeProjectVatSummary(s, '2026-06-30').inputOnSubcontractors).toBe(company);
  });
});
