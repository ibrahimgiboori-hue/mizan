import { Language, ProjectState } from '../types';
import {
  computeBudgetControlSummary,
  computeEquipmentRentalMetrics,
  computeSupplyMetrics,
  expenseInclVat,
  getExpenseAmounts,
  getPartnerVatRate,
  getBillableQtyMap,
  getContractTerms,
  getMeasurementPayable,
  getSubcontractorPayableFactor,
  round2,
} from './calculations';

const EPS = 0.01;

/**
 * Converts an integer installment sequence (1, 2, 3...) into natural Arabic/English phrasing.
 */
export function formatInstallmentLabel(installmentNumber: number, lang: Language): string {
  const n = Math.max(1, Math.floor(installmentNumber));
  if (lang === 'ar') {
    const ordinals: Record<number, string> = {
      1: 'الدفعة الأولى',
      2: 'الدفعة الثانية',
      3: 'الدفعة الثالثة',
      4: 'الدفعة الرابعة',
      5: 'الدفعة الخامسة',
      6: 'الدفعة السادسة',
      7: 'الدفعة السابعة',
      8: 'الدفعة الثامنة',
      9: 'الدفعة التاسعة',
      10: 'الدفعة العاشرة',
    };
    return ordinals[n] ?? `الدفعة رقم ${n}`;
  }
  const mod100 = n % 100;
  const mod10 = n % 10;
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? 'th'
      : mod10 === 1
      ? 'st'
      : mod10 === 2
      ? 'nd'
      : mod10 === 3
      ? 'rd'
      : 'th';
  return `${n}${suffix} Installment`;
}

export const RETENTION_PHASE = 'المحتجزات';

export interface ClientPhaseFinancialStatus {
  phaseName: string;
  firstDate: string;
  grossExclVat: number;
  grossInclVat: number;
  /** Withheld by the client from this certificate */
  retentionInclVat: number;
  /** Advance payment recovered from this certificate */
  advanceRecoveryInclVat: number;
  /** gross − retention − advance recovery: what the client actually owes for this phase */
  netInclVat: number;
  collectedInclVat: number;
  remainingInclVat: number;
  remainingExclVat: number;
  paymentsCount: number;
  nextInstallmentNumber: number;
  isPartialFollowUp: boolean;
  isSettled: boolean;
}

export interface ClientCollectionsSummary {
  phases: ClientPhaseFinancialStatus[];
  eligiblePhases: ClientPhaseFinancialStatus[];
  totalGrossExclVat: number;
  totalGrossInclVat: number;
  totalRetentionInclVat: number;
  totalAdvanceRecoveredInclVat: number;
  /** Advance received and not yet recovered from certificates */
  advanceOutstandingInclVat: number;
  totalNetInclVat: number;
  totalCollectedInclVat: number;
  totalRemainingInclVat: number;
  totalRemainingExclVat: number;
  totalReceiptsCount: number;
  nextCumulativeInstallmentNumber: number;
}

/**
 * Computes exact client-claim phase eligibility based on two conditions:
 * 1) Progress was recorded under the phase (gross value > 0)
 * 2) Net uncollected balance remains > 0 after deducting prior client receipts (phase-tagged first, then general FIFO)
 */
export function computeClientCollectionsSummary(state: ProjectState): ClientCollectionsSummary {
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const boqById = new Map(state.boqItems.map((b) => [b.id, b]));

  const phaseAcc = new Map<string, { grossExclVat: number; firstDate: string }>();
  let totalGrossExclVat = 0;
  const billable = getBillableQtyMap(state);

  for (const pm of state.progressMeasurements) {
    const boq = boqById.get(pm.boqItemId);
    if (!boq) continue;
    const valExcl = round2((billable.get(pm.id) ?? 0) * boq.sellRateExclVat);
    if (valExcl <= 0) continue;
    totalGrossExclVat = round2(totalGrossExclVat + valExcl);
    const phase = pm.phaseName.trim() || '—';
    const cur = phaseAcc.get(phase);
    if (!cur) {
      phaseAcc.set(phase, { grossExclVat: valExcl, firstDate: pm.date });
    } else {
      cur.grossExclVat = round2(cur.grossExclVat + valExcl);
      if (pm.date < cur.firstDate) cur.firstDate = pm.date;
    }
  }

  const terms = getContractTerms(state);
  let advanceLeft = terms.advanceReceivedInclVat;
  const orderedPhases = Array.from(phaseAcc.entries())
    .map(([phaseName, info]) => ({
      phaseName,
      firstDate: info.firstDate,
      grossExclVat: info.grossExclVat,
      grossInclVat: round2(info.grossExclVat * (1 + vatRate)),
      retentionInclVat: 0,
      advanceRecoveryInclVat: 0,
      netInclVat: 0,
      collectedInclVat: 0,
      paymentsCount: 0,
    }))
    .sort((a, b) => a.firstDate.localeCompare(b.firstDate) || a.phaseName.localeCompare(b.phaseName));
  for (const p of orderedPhases) {
    p.retentionInclVat = round2((p.grossInclVat * terms.clientRetentionPct) / 100);
    p.advanceRecoveryInclVat = round2(
      Math.min(advanceLeft, (p.grossInclVat * terms.advanceRecoveryPct) / 100)
    );
    advanceLeft = round2(advanceLeft - p.advanceRecoveryInclVat);
    p.netInclVat = round2(p.grossInclVat - p.retentionInclVat - p.advanceRecoveryInclVat);
  }
  const totalRetentionInclVat = round2(orderedPhases.reduce((s, p) => s + p.retentionInclVat, 0));
  const totalAdvanceRecoveredInclVat = round2(
    orderedPhases.reduce((s, p) => s + p.advanceRecoveryInclVat, 0)
  );
  // Once released, retention becomes its own collectable line.
  if (terms.retentionReleased && totalRetentionInclVat > EPS) {
    orderedPhases.push({
      phaseName: RETENTION_PHASE,
      firstDate: '9999-12-31',
      grossExclVat: 0,
      grossInclVat: totalRetentionInclVat,
      retentionInclVat: 0,
      advanceRecoveryInclVat: 0,
      netInclVat: totalRetentionInclVat,
      collectedInclVat: 0,
      paymentsCount: 0,
    });
  }

  const phaseByName = new Map(orderedPhases.map((p) => [p.phaseName, p]));
  const receipts = [...(state.clientReceipts ?? [])].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
  );

  // Pass 1: receipts explicitly linked to a phase
  const generalReceipts: typeof receipts = [];
  for (const r of receipts) {
    const pName = r.phaseName?.trim() || '';
    const target = pName ? phaseByName.get(pName) : undefined;
    if (target) {
      target.collectedInclVat = round2(target.collectedInclVat + r.amountInclVat);
      target.paymentsCount += 1;
    } else {
      generalReceipts.push(r);
    }
  }

  // Pass 2: general/cumulative receipts allocated FIFO across phases with open balance
  for (const r of generalReceipts) {
    let left = round2(r.amountInclVat);
    for (const p of orderedPhases) {
      if (left <= EPS) break;
      const open = round2(Math.max(0, p.netInclVat - p.collectedInclVat));
      if (open <= EPS) continue;
      const applied = round2(Math.min(left, open));
      p.collectedInclVat = round2(p.collectedInclVat + applied);
      p.paymentsCount += 1;
      left = round2(left - applied);
    }
  }

  const phases: ClientPhaseFinancialStatus[] = orderedPhases.map((p) => {
    const remainingInclVat = round2(Math.max(0, p.netInclVat - p.collectedInclVat));
    const remainingExclVat = round2(remainingInclVat / (1 + vatRate));
    const isSettled = remainingInclVat <= EPS;
    return {
      phaseName: p.phaseName,
      firstDate: p.firstDate,
      grossExclVat: p.grossExclVat,
      grossInclVat: p.grossInclVat,
      retentionInclVat: p.retentionInclVat,
      advanceRecoveryInclVat: p.advanceRecoveryInclVat,
      netInclVat: p.netInclVat,
      collectedInclVat: p.collectedInclVat,
      remainingInclVat,
      remainingExclVat,
      paymentsCount: p.paymentsCount,
      nextInstallmentNumber: p.paymentsCount + 1,
      isPartialFollowUp: p.paymentsCount > 0 && !isSettled,
      isSettled,
    };
  });

  const totalGrossInclVat = round2(totalGrossExclVat * (1 + vatRate));
  const totalNetInclVat = round2(
    totalGrossInclVat -
      totalAdvanceRecoveredInclVat -
      (terms.retentionReleased ? 0 : totalRetentionInclVat)
  );
  const totalCollectedInclVat = round2(receipts.reduce((s, r) => s + r.amountInclVat, 0));
  const totalRemainingInclVat = round2(Math.max(0, totalNetInclVat - totalCollectedInclVat));
  const totalRemainingExclVat = round2(totalRemainingInclVat / (1 + vatRate));

  return {
    phases,
    eligiblePhases: phases.filter((p) => !p.isSettled),
    totalGrossExclVat,
    totalGrossInclVat,
    totalRetentionInclVat,
    totalAdvanceRecoveredInclVat,
    advanceOutstandingInclVat: round2(Math.max(0, terms.advanceReceivedInclVat - totalAdvanceRecoveredInclVat)),
    totalNetInclVat,
    totalCollectedInclVat,
    totalRemainingInclVat,
    totalRemainingExclVat,
    totalReceiptsCount: receipts.length,
    nextCumulativeInstallmentNumber: receipts.length + 1,
  };
}

export interface ContractorPhaseFinancialStatus {
  phaseName: string;
  firstDate: string;
  earnedExclVat: number;
  earnedInclVat: number;
  /** Withheld from this phase until retention is released */
  retentionInclVat: number;
  paidInclVat: number;
  remainingInclVat: number;
  paymentsCount: number;
  nextInstallmentNumber: number;
  isPartialFollowUp: boolean;
  isSettled: boolean;
  /** Allocated payment entries contributing to this phase (for accurate ledger display) */
  allocatedPayments: Array<{
    paymentId: string;
    date: string;
    amountInclVat: number;
    boqItemId?: string;
    note: string;
    isExactTag: boolean;
  }>;
}

export interface ContractorSettlementSummary {
  contractorName: string;
  phases: ContractorPhaseFinancialStatus[];
  eligiblePhases: ContractorPhaseFinancialStatus[];
  totalEarnedExclVat: number;
  totalEarnedInclVat: number;
  /** Retention currently withheld (0 once released) */
  totalRetentionInclVat: number;
  totalPaidInclVat: number;
  netBalanceInclVat: number;
  totalPaymentsCount: number;
  nextOverallInstallmentNumber: number;
}

/**
 * Computes per-phase settlement & automatic installment sequence for a subcontractor.
 * Allocation order:
 *   Pass 1: payments explicitly tagged with `phaseName`
 *   Pass 2: payments tagged with `boqItemId` (allocated FIFO across phases where contractor executed that BOQ item)
 *   Pass 3: general unallocated payments (allocated FIFO chronologically across remaining open phases)
 */
export function computeContractorSettlementSummary(
  state: ProjectState,
  contractorName: string
): ContractorSettlementSummary {
  const name = contractorName.trim();
  const measurements = [...state.progressMeasurements]
    .filter((pm) => pm.subcontractorName.trim() === name)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  interface PhaseWork {
    phaseName: string;
    firstDate: string;
    earnedExclVat: number;
    earnedInclVat: number;
    paidInclVat: number;
    paymentsCount: number;
    boqEarnedMap: Map<string, number>;
    boqPaidMap: Map<string, number>;
    allocatedPayments: ContractorPhaseFinancialStatus['allocatedPayments'];
  }

  const payableFactor = getSubcontractorPayableFactor(state);
  const payableOf = (earned: number) => round2(earned * payableFactor);
  const phaseMap = new Map<string, PhaseWork>();
  let totalEarnedExclVat = 0;
  let totalEarnedInclVat = 0;

  for (const pm of measurements) {
    const payable = getMeasurementPayable(state, pm);
    if (payable.incl <= 0) continue;
    totalEarnedExclVat = round2(totalEarnedExclVat + payable.excl);
    totalEarnedInclVat = round2(totalEarnedInclVat + payable.incl);
    const phase = pm.phaseName.trim() || '—';
    let cur = phaseMap.get(phase);
    if (!cur) {
      cur = {
        phaseName: phase,
        firstDate: pm.date,
        earnedExclVat: 0,
        earnedInclVat: 0,
        paidInclVat: 0,
        paymentsCount: 0,
        boqEarnedMap: new Map(),
        boqPaidMap: new Map(),
        allocatedPayments: [],
      };
      phaseMap.set(phase, cur);
    }
    cur.earnedExclVat = round2(cur.earnedExclVat + payable.excl);
    cur.earnedInclVat = round2(cur.earnedInclVat + payable.incl);
    cur.boqEarnedMap.set(
      pm.boqItemId,
      round2((cur.boqEarnedMap.get(pm.boqItemId) ?? 0) + payable.incl)
    );
    if (pm.date < cur.firstDate) cur.firstDate = pm.date;
  }

  const orderedPhases = Array.from(phaseMap.values()).sort(
    (a, b) => a.firstDate.localeCompare(b.firstDate) || a.phaseName.localeCompare(b.phaseName)
  );
  const byName = new Map(orderedPhases.map((p) => [p.phaseName, p]));

  const payments = [...(state.subcontractorPayments ?? [])]
    .filter((p) => p.subcontractorName.trim() === name)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const pass2BoqPayments: typeof payments = [];
  const pass3GeneralPayments: Array<{
    payment: (typeof payments)[number];
    remainingAmt: number;
  }> = [];

  // Pass 1: explicit phaseName payments
  for (const p of payments) {
    const tag = p.phaseName?.trim() || '';
    const target = tag ? byName.get(tag) : undefined;
    if (target) {
      target.paidInclVat = round2(target.paidInclVat + p.amountInclVat);
      target.paymentsCount += 1;
      if (p.boqItemId) {
        target.boqPaidMap.set(
          p.boqItemId,
          round2((target.boqPaidMap.get(p.boqItemId) ?? 0) + p.amountInclVat)
        );
      }
      target.allocatedPayments.push({
        paymentId: p.id,
        date: p.date,
        amountInclVat: p.amountInclVat,
        boqItemId: p.boqItemId,
        note: p.note,
        isExactTag: true,
      });
    } else if (p.boqItemId) {
      pass2BoqPayments.push(p);
    } else {
      pass3GeneralPayments.push({ payment: p, remainingAmt: p.amountInclVat });
    }
  }

  // Pass 2: BOQ-tagged payments distributed FIFO across phases containing that BOQ item
  for (const p of pass2BoqPayments) {
    let left = round2(p.amountInclVat);
    const boqId = p.boqItemId!;
    for (const ph of orderedPhases) {
      if (left <= EPS) break;
      const boqEarned = ph.boqEarnedMap.get(boqId) ?? 0;
      const boqPaid = ph.boqPaidMap.get(boqId) ?? 0;
      const boqOpen = round2(Math.max(0, payableOf(boqEarned) - boqPaid));
      const phaseOpen = round2(Math.max(0, payableOf(ph.earnedInclVat) - ph.paidInclVat));
      const cap = Math.min(boqOpen, phaseOpen);
      if (cap <= EPS) continue;
      const applied = round2(Math.min(left, cap));
      ph.paidInclVat = round2(ph.paidInclVat + applied);
      ph.boqPaidMap.set(boqId, round2(boqPaid + applied));
      ph.paymentsCount += 1;
      ph.allocatedPayments.push({
        paymentId: p.id,
        date: p.date,
        amountInclVat: applied,
        boqItemId: p.boqItemId,
        note: p.note,
        isExactTag: false,
      });
      left = round2(left - applied);
    }
    if (left > EPS) {
      pass3GeneralPayments.push({ payment: p, remainingAmt: left });
    }
  }

  // Pass 3: general / leftover payments distributed FIFO chronologically across remaining open phases
  for (const entry of pass3GeneralPayments) {
    let left = round2(entry.remainingAmt);
    for (const ph of orderedPhases) {
      if (left <= EPS) break;
      const open = round2(Math.max(0, payableOf(ph.earnedInclVat) - ph.paidInclVat));
      if (open <= EPS) continue;
      const applied = round2(Math.min(left, open));
      ph.paidInclVat = round2(ph.paidInclVat + applied);
      ph.paymentsCount += 1;
      ph.allocatedPayments.push({
        paymentId: entry.payment.id,
        date: entry.payment.date,
        amountInclVat: applied,
        boqItemId: entry.payment.boqItemId,
        note: entry.payment.note,
        isExactTag: false,
      });
      left = round2(left - applied);
    }
  }

  const phases: ContractorPhaseFinancialStatus[] = orderedPhases.map((ph) => {
    const remainingInclVat = round2(Math.max(0, payableOf(ph.earnedInclVat) - ph.paidInclVat));
    const isSettled = remainingInclVat <= EPS;
    return {
      phaseName: ph.phaseName,
      firstDate: ph.firstDate,
      earnedExclVat: ph.earnedExclVat,
      earnedInclVat: ph.earnedInclVat,
      retentionInclVat: round2(ph.earnedInclVat - payableOf(ph.earnedInclVat)),
      paidInclVat: ph.paidInclVat,
      remainingInclVat,
      paymentsCount: ph.paymentsCount,
      nextInstallmentNumber: ph.paymentsCount + 1,
      isPartialFollowUp: ph.paymentsCount > 0 && !isSettled,
      isSettled,
      allocatedPayments: ph.allocatedPayments,
    };
  });

  const totalPaidInclVat = round2(payments.reduce((s, p) => s + p.amountInclVat, 0));
  const totalRetentionInclVat = round2(totalEarnedInclVat - payableOf(totalEarnedInclVat));
  const netBalanceInclVat = round2(totalEarnedInclVat - totalRetentionInclVat - totalPaidInclVat);

  return {
    contractorName: name,
    phases,
    eligiblePhases: phases.filter((p) => !p.isSettled),
    totalEarnedExclVat,
    totalEarnedInclVat,
    totalRetentionInclVat,
    totalPaidInclVat,
    netBalanceInclVat,
    totalPaymentsCount: payments.length,
    nextOverallInstallmentNumber: payments.length + 1,
  };
}

/**
 * Counts distinct prior payment disbursements made to a supplier / equipment lessor
 * (grouping lump-sum payments sharing a `groupRef` as one payment event).
 */
export function countSupplierPayments(state: ProjectState, supplierName: string): number {
  const name = supplierName.trim();
  const supplies = computeSupplyMetrics(state).filter(
    (sm) => sm.delivery.supplierName.trim() === name
  );
  const rentals = computeEquipmentRentalMetrics(state).filter(
    (rm) => rm.rental.lessorName.trim() === name
  );
  const seenGroups = new Set<string>();
  let count = 0;

  for (const sm of supplies) {
    for (const p of sm.delivery.payments) {
      if (p.groupRef) {
        if (!seenGroups.has(p.groupRef)) {
          seenGroups.add(p.groupRef);
          count += 1;
        }
      } else {
        count += 1;
      }
    }
  }
  for (const rm of rentals) {
    for (const p of rm.rental.payments) {
      if (p.groupRef) {
        if (!seenGroups.has(p.groupRef)) {
          seenGroups.add(p.groupRef);
          count += 1;
        }
      } else {
        count += 1;
      }
    }
  }
  return count;
}

export interface ProjectCashPosition {
  /** Client receipts + advance received */
  cashInInclVat: number;
  /** Supplier/lessor payments + contractor payments + net petty cash out */
  cashOutInclVat: number;
  netCashInclVat: number;
  /** Still owed by the client (excl. withheld retention) */
  receivableInclVat: number;
  /** Retention held by the client */
  retentionHeldByClientInclVat: number;
  /** Still owed to suppliers, lessors, contractors and supervisors */
  payableInclVat: number;
}

/** Cash actually in and out of the project, plus what remains to collect and to pay. */
export function computeProjectCashPosition(state: ProjectState): ProjectCashPosition {
  const terms = getContractTerms(state);
  const client = computeClientCollectionsSummary(state);
  const supplies = computeSupplyMetrics(state);
  const rentals = computeEquipmentRentalMetrics(state);

  const supplierPaid = round2(
    supplies.reduce((s, m) => s + m.paidAmountInclVat, 0) +
      rentals.reduce((s, m) => s + m.paidAmountInclVat, 0)
  );
  const contractorPaid = round2(
    (state.subcontractorPayments ?? []).reduce((s, p) => s + p.amountInclVat, 0)
  );
  const pettyIssued = round2(
    state.pettyCashCustodies
      .filter((c) => !c.isHandover && !c.id.startsWith('cust-xfer-'))
      .reduce((s, c) => s + c.issuedAmountInclVat, 0)
  );
  const pettyReturned = round2(
    state.pettyCashCustodies.reduce((s, c) => s + (c.returnedAmountInclVat ?? 0), 0)
  );
  const pettyReimbursed = round2(
    state.pettyCashCustodies.reduce((s, c) => s + (c.reimbursedAmountInclVat ?? 0), 0)
  );

  const cashInInclVat = round2(client.totalCollectedInclVat + terms.advanceReceivedInclVat);
  const cashOutInclVat = round2(
    supplierPaid + contractorPaid + pettyIssued - pettyReturned + pettyReimbursed
  );

  const supplierDue = round2(
    supplies.reduce((s, m) => s + m.remainingBalanceInclVat, 0) +
      rentals.reduce((s, m) => s + m.remainingBalanceInclVat, 0)
  );
  const contractorNames = new Set(
    state.progressMeasurements.map((p) => p.subcontractorName.trim()).filter(Boolean)
  );
  let contractorDue = 0;
  for (const n of contractorNames) {
    contractorDue += Math.max(0, computeContractorSettlementSummary(state, n).netBalanceInclVat);
  }
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  let owedToSupervisors = 0;
  for (const c of state.pettyCashCustodies) {
    if (c.status === 'Settled') continue;
    const spent = state.pettyCashExpenses
      .filter((e) => e.custodyId === c.id)
      .reduce((s, e) => s + expenseInclVat(e, vatRate), 0);
    owedToSupervisors += Math.max(0, spent - c.issuedAmountInclVat);
  }

  return {
    cashInInclVat,
    cashOutInclVat,
    netCashInclVat: round2(cashInInclVat - cashOutInclVat),
    receivableInclVat: client.totalRemainingInclVat,
    retentionHeldByClientInclVat: terms.retentionReleased ? 0 : client.totalRetentionInclVat,
    payableInclVat: round2(supplierDue + contractorDue + owedToSupervisors),
  };
}

/**
 * Where the owner's money went — everything before VAT.
 *
 * Every riyal from the owner carries the project's expected margin: with a 30% expected profit,
 * 30% of each receipt is profit and 70% pays for costs. Profit only becomes available once the
 * costs already paid and the dues owed right now are covered; if more was paid than received,
 * the difference came out of the owner's (company's) own pocket.
 */
export interface ProjectCashAllocation {
  contractExclVat: number;
  /** Expected profit share of every receipt (0–1) */
  marginRate: number;
  /** Expected total cost of the project and how much of it is recorded so far */
  costBudgetExclVat: number;
  costRecordedExclVat: number;
  receivedInclVat: number;
  receivedExclVat: number;
  paidInclVat: number;
  paidExclVat: number;
  /** Owed right now to suppliers, lessors, contractors and supervisors */
  duesExclVat: number;
  /** received − paid */
  netCashExclVat: number;
  /** Paid above what the owner has paid so far */
  selfFundedExclVat: number;
  /** Profit share of the receipts */
  profitShareExclVat: number;
  /** Profit that can be taken now without leaving costs or dues uncovered */
  profitAvailableExclVat: number;
  /** Project money to keep for dues and coming costs */
  keepForCostsExclVat: number;
  /** Dues that the project money in hand cannot pay */
  duesUncoveredExclVat: number;
  /** Output VAT on receipts − input VAT on payments (negative = refundable) */
  vatDueInclVat: number;
  /** Owner's advance not yet recovered from certificates: owed back in work, not profit */
  advanceOutstandingExclVat: number;
  /** Certified work not yet collected (excl. retention) */
  receivableExclVat: number;
  /** Retention held by the owner until final handover */
  retentionReceivableExclVat: number;
  /** Retention we hold for subcontractors */
  retentionPayableExclVat: number;
}

export function computeProjectCashAllocation(
  state: ProjectState,
  extraReceiptInclVat = 0
): ProjectCashAllocation {
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const terms = getContractTerms(state);
  const client = computeClientCollectionsSummary(state);
  const budget = computeBudgetControlSummary(state);
  const supplies = computeSupplyMetrics(state);
  const rentals = computeEquipmentRentalMetrics(state);
  const exclShare = (m: { totalExclVat: number; totalInclVat: number }) =>
    m.totalInclVat > 0 ? m.totalExclVat / m.totalInclVat : 1;

  // In: owner receipts + advance
  const receivedInclVat = round2(client.totalCollectedInclVat + terms.advanceReceivedInclVat + Math.max(0, extraReceiptInclVat));
  const receivedExclVat = round2(receivedInclVat / (1 + vatRate));

  // Out: suppliers and lessors (VAT share taken from each invoice)
  let paidIncl = 0;
  let paidExcl = 0;
  let duesExcl = 0;
  for (const m of [...supplies, ...rentals]) {
    paidIncl += m.paidAmountInclVat;
    paidExcl += m.paidAmountInclVat * exclShare(m);
    duesExcl += m.remainingBalanceInclVat * exclShare(m);
  }
  // Contractors (individuals and non-registered companies charge no VAT)
  for (const p of state.subcontractorPayments ?? []) {
    const v = getPartnerVatRate(state, 'subcontractor', p.subcontractorName);
    paidIncl += p.amountInclVat;
    paidExcl += p.amountInclVat / (1 + v);
  }
  const contractorNames = new Set(state.progressMeasurements.map((p) => p.subcontractorName.trim()).filter(Boolean));
  for (const n of contractorNames) {
    const due = Math.max(0, computeContractorSettlementSummary(state, n).netBalanceInclVat);
    duesExcl += due / (1 + getPartnerVatRate(state, 'subcontractor', n));
  }
  // Petty cash: money handed to supervisors is out; VAT is known only for receipts already spent
  const pettyOut =
    state.pettyCashCustodies
      .filter((c) => !c.isHandover && !c.id.startsWith('cust-xfer-'))
      .reduce((s, c) => s + c.issuedAmountInclVat, 0) -
    state.pettyCashCustodies.reduce((s, c) => s + (c.returnedAmountInclVat ?? 0), 0) +
    state.pettyCashCustodies.reduce((s, c) => s + (c.reimbursedAmountInclVat ?? 0), 0);
  const pettyVat = state.pettyCashExpenses.reduce((s, e) => s + getExpenseAmounts(e, vatRate).vat, 0);
  paidIncl += pettyOut;
  paidExcl += pettyOut - pettyVat;
  for (const c of state.pettyCashCustodies) {
    if (c.status === 'Settled') continue;
    const exps = state.pettyCashExpenses.filter((e) => e.custodyId === c.id);
    const spentIncl = exps.reduce((s, e) => s + expenseInclVat(e, vatRate), 0);
    const spentExcl = exps.reduce((s, e) => s + e.amountExclVat, 0);
    const owed = Math.max(0, spentIncl - c.issuedAmountInclVat);
    if (owed > 0) duesExcl += spentIncl > 0 ? (owed * spentExcl) / spentIncl : owed;
  }

  const paidExclVat = round2(paidExcl);
  const paidInclVat = round2(paidIncl);
  const duesExclVat = round2(duesExcl);
  const contract = budget.contractValueExclVat;
  const marginRate = contract > 0 ? Math.max(0, Math.min(1, budget.projectedProfitExclVat / contract)) : 0;

  // An advance is owed back in work until certificates recover it: it carries no profit
  const advanceOutstandingExclVat = round2(client.advanceOutstandingInclVat / (1 + vatRate));
  const earnedReceiptsExclVat = Math.max(0, receivedExclVat - advanceOutstandingExclVat);
  const netCashExclVat = round2(receivedExclVat - paidExclVat);
  const selfFundedExclVat = round2(Math.max(0, -netCashExclVat));
  const profitShareExclVat = round2(earnedReceiptsExclVat * marginRate);
  const profitAvailableExclVat = round2(
    Math.max(0, Math.min(netCashExclVat - duesExclVat - advanceOutstandingExclVat, profitShareExclVat))
  );
  const keepForCostsExclVat = round2(Math.max(0, netCashExclVat - profitAvailableExclVat));
  const duesUncoveredExclVat = round2(Math.max(0, duesExclVat - Math.max(0, netCashExclVat)));

  return {
    contractExclVat: contract,
    marginRate,
    costBudgetExclVat: budget.forecastTotalCostExclVat,
    costRecordedExclVat: budget.actualTotalCostExclVat,
    receivedInclVat,
    receivedExclVat,
    paidInclVat,
    paidExclVat,
    duesExclVat,
    netCashExclVat,
    selfFundedExclVat,
    profitShareExclVat,
    profitAvailableExclVat,
    keepForCostsExclVat,
    duesUncoveredExclVat,
    vatDueInclVat: round2(receivedInclVat - receivedExclVat - (paidInclVat - paidExclVat)),
    advanceOutstandingExclVat,
    receivableExclVat: round2(client.totalRemainingExclVat),
    retentionReceivableExclVat: terms.retentionReleased ? 0 : round2(client.totalRetentionInclVat / (1 + vatRate)),
    retentionPayableExclVat: round2(
      [...contractorNames].reduce(
        (s, n) =>
          s + computeContractorSettlementSummary(state, n).totalRetentionInclVat / (1 + getPartnerVatRate(state, 'subcontractor', n)),
        0
      )
    ),
  };
}

/** How one owner payment splits: VAT, back to the owner's pocket, costs and dues, profit. */
export function splitOwnerReceipt(state: ProjectState, amountInclVat: number) {
  const before = computeProjectCashAllocation(state);
  const after = computeProjectCashAllocation(state, amountInclVat);
  const excl = round2(after.receivedExclVat - before.receivedExclVat);
  const vat = round2(Math.max(0, amountInclVat) - excl);
  const repaysPocket = round2(Math.max(0, before.selfFundedExclVat - after.selfFundedExclVat));
  const profit = round2(Math.max(0, after.profitAvailableExclVat - before.profitAvailableExclVat));
  const costs = round2(Math.max(0, excl - repaysPocket - profit));
  return { vat, repaysPocket, costs, profit, before, after };
}
