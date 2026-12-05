import { Language, ProjectState } from '../types';
import { todayLocal } from './date';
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
  lineAmounts,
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

  const phaseAcc = new Map<string, { grossExclVat: number; grossInclVat: number; firstDate: string }>();
  let totalGrossExclVat = 0;
  let totalGrossInclVatSum = 0;
  const billable = getBillableQtyMap(state);

  for (const pm of state.progressMeasurements) {
    const boq = boqById.get(pm.boqItemId);
    if (!boq) continue;
    const val = lineAmounts(billable.get(pm.id) ?? 0, boq.sellRateExclVat, vatRate);
    if (val.incl <= 0) continue;
    totalGrossExclVat = round2(totalGrossExclVat + val.excl);
    totalGrossInclVatSum = round2(totalGrossInclVatSum + val.incl);
    const phase = pm.phaseName.trim() || '—';
    const cur = phaseAcc.get(phase);
    if (!cur) {
      phaseAcc.set(phase, { grossExclVat: val.excl, grossInclVat: val.incl, firstDate: pm.date });
    } else {
      cur.grossExclVat = round2(cur.grossExclVat + val.excl);
      cur.grossInclVat = round2(cur.grossInclVat + val.incl);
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
      grossInclVat: info.grossInclVat,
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

  const totalGrossInclVat = totalGrossInclVatSum;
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

  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const directExpensesOut = round2(
    (state.directExpenses ?? []).reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
  );
  const vatRemitted = round2(
    (state.vatRemittances ?? []).reduce((s, r) => s + r.amount, 0)
  );

  const cashInInclVat = round2(client.totalCollectedInclVat + terms.advanceReceivedInclVat);
  const cashOutInclVat = round2(
    supplierPaid + contractorPaid + pettyIssued - pettyReturned + pettyReimbursed + directExpensesOut + vatRemitted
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

  // Direct administrative / overhead expenses paid straight from project cash
  for (const e of state.directExpenses ?? []) {
    const a = getExpenseAmounts(e, vatRate);
    paidIncl += a.incl;
    paidExcl += a.excl;
  }
  const vatRemittedInclVat = round2((state.vatRemittances ?? []).reduce((s, r) => s + r.amount, 0));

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
    vatDueInclVat: round2(receivedInclVat - receivedExclVat - (paidInclVat - paidExclVat) - vatRemittedInclVat),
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

/**
 * Cash flow month by month (actual money, incl. VAT):
 *   in  = owner receipts + the advance (on its date) + petty cash returned to the treasury
 *   out = supplier, lessor and subcontractor payments + petty cash handed to supervisors
 *         + reimbursements to supervisors at settlement
 * The running balance shows when the company was financing the project from its own money.
 */
export interface CashFlowMonth {
  /** YYYY-MM */
  month: string;
  inflowInclVat: number;
  outflowInclVat: number;
  netInclVat: number;
  /** Running balance at month end */
  closingInclVat: number;
  /** Lowest end-of-day balance within the month (a month-end figure can hide a dip) */
  lowInclVat: number;
}

export interface ProjectCashFlow {
  months: CashFlowMonth[];
  totalInInclVat: number;
  totalOutInclVat: number;
  /** Lowest running balance (day by day) and its date; null when it never went below zero */
  lowest: { amountInclVat: number; date: string } | null;
  /** Days on which the running balance was negative */
  negativeDays: number;
  /** End-of-day running balance on every day with a movement */
  daily: Array<{ date: string; balanceInclVat: number }>;
}

export function computeProjectCashFlow(state: ProjectState, today = todayLocal()): ProjectCashFlow {
  const terms = getContractTerms(state);
  const events: Array<{ date: string; amount: number }> = [];
  const add = (date: string | undefined, amount: number) => {
    if (date && Math.abs(amount) > 0.004) events.push({ date, amount });
  };
  if (terms.advanceReceivedInclVat > 0) add(terms.advanceReceivedDate || state.projectInfo.startDate, terms.advanceReceivedInclVat);
  for (const r of state.clientReceipts ?? []) add(r.date, r.amountInclVat);
  for (const d of state.supplyDeliveries) for (const p of d.payments ?? []) add(p.date, -p.amountInclVat);
  for (const r of state.equipmentRentals ?? []) for (const p of r.payments ?? []) add(p.date, -p.amountInclVat);
  for (const p of state.subcontractorPayments ?? []) add(p.date, -p.amountInclVat);
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  for (const c of state.pettyCashCustodies) {
    if (!c.isHandover && !c.id.startsWith('cust-xfer-')) add(c.date, -c.issuedAmountInclVat);
    const settled = c.settlementDate || c.date;
    add(settled, c.returnedAmountInclVat ?? 0);
    add(settled, -(c.reimbursedAmountInclVat ?? 0));
  }
  for (const e of state.directExpenses ?? []) add(e.date, -expenseInclVat(e, vatRate));
  for (const r of state.vatRemittances ?? []) add(r.date, -r.amount);
  events.sort((a, b) => a.date.localeCompare(b.date));

  const byMonth = new Map<string, { in: number; out: number }>();
  let first = (state.projectInfo.startDate || today).slice(0, 7);
  let last = first;
  for (const e of events) {
    const m = e.date.slice(0, 7);
    if (m < first) first = m;
    if (m > last) last = m;
    const b = byMonth.get(m) ?? { in: 0, out: 0 };
    if (e.amount > 0) b.in += e.amount;
    else b.out -= e.amount;
    byMonth.set(m, b);
  }
  if (state.projectInfo.projectStatus !== 'completed' && today.slice(0, 7) > last) last = today.slice(0, 7);

  // Day by day: the true low point, which a month-end balance can hide
  const daily: ProjectCashFlow['daily'] = [];
  {
    let bal = 0;
    for (let i = 0; i < events.length; i++) {
      bal += events[i].amount;
      const endOfDay = i === events.length - 1 || events[i + 1].date !== events[i].date;
      if (endOfDay) daily.push({ date: events[i].date, balanceInclVat: round2(bal) });
    }
  }

  const months: CashFlowMonth[] = [];
  let [y, mo] = first.split('-').map(Number);
  let running = 0;
  for (let guard = 0; guard < 240; guard++) {
    const key = `${y}-${String(mo).padStart(2, '0')}`;
    const b = byMonth.get(key) ?? { in: 0, out: 0 };
    const opening = running;
    running += b.in - b.out;
    const inMonth = daily.filter((d) => d.date.slice(0, 7) === key).map((d) => d.balanceInclVat);
    months.push({
      month: key,
      inflowInclVat: round2(b.in),
      outflowInclVat: round2(b.out),
      netInclVat: round2(b.in - b.out),
      closingInclVat: round2(running),
      lowInclVat: round2(Math.min(opening, ...inMonth, running)),
    });
    if (key >= last) break;
    mo += 1;
    if (mo > 12) { mo = 1; y += 1; }
  }

  let lowest: ProjectCashFlow['lowest'] = null;
  let negativeDays = 0;
  for (let i = 0; i < daily.length; i++) {
    const { date, balanceInclVat: bal } = daily[i];
    if (bal >= -0.005) continue;
    if (!lowest || bal < lowest.amountInclVat) lowest = { amountInclVat: bal, date };
    const next = i + 1 < daily.length ? daily[i + 1].date : today;
    negativeDays += Math.max(1, Math.round((Date.parse(next) - Date.parse(date)) / 86400000));
  }

  return {
    months,
    totalInInclVat: round2(events.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0)),
    totalOutInclVat: round2(-events.filter((e) => e.amount < 0).reduce((s, e) => s + e.amount, 0)),
    lowest,
    negativeDays,
    daily,
  };
}

/**
 * VAT on the project's own operations, by tax period (quarter), on the invoice basis used for the
 * VAT return: output tax when a certificate is issued (and on the advance when it is received, less
 * what certificates recover of it); input tax when a supplier invoice, rental day, subcontractor
 * certificate or expense receipt arises.
 */
export interface VatPeriod {
  /** YYYY-Qn */
  period: string;
  outputVat: number;
  inputVat: number;
  netVat: number;
}

export interface ProjectVatSummary {
  periods: VatPeriod[];
  outputVat: number;
  inputVat: number;
  netVat: number;
  /** Output tax by source */
  outputOnCertificates: number;
  outputOnAdvance: number;
  outputAdvanceRecovered: number;
  /** Input tax by source */
  inputOnSupplies: number;
  inputOnRentals: number;
  inputOnSubcontractors: number;
  inputOnExpenses: number;
  /** VAT remitted to ZATCA per quarter (positive = paid, negative = refunded) */
  remittedByPeriod: Record<string, number>;
  /** Total VAT remitted to ZATCA */
  totalRemittedVat: number;
  /** Remaining VAT payable to ZATCA (netVat - totalRemittedVat) */
  netRemainingVat: number;
}

export function computeProjectVatSummary(state: ProjectState, today = todayLocal()): ProjectVatSummary {
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const quarter = (iso: string) => `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;
  const book = new Map<string, { out: number; inp: number }>();
  const addOut = (date: string, v: number) => {
    const q = quarter(date);
    const b = book.get(q) ?? { out: 0, inp: 0 };
    b.out += v;
    book.set(q, b);
  };
  const addIn = (date: string, v: number) => {
    const q = quarter(date);
    const b = book.get(q) ?? { out: 0, inp: 0 };
    b.inp += v;
    book.set(q, b);
  };

  // Output: certificates (billable work), dated by the last measurement of each certificate
  const billable = getBillableQtyMap(state);
  const phaseDate = new Map<string, string>();
  for (const pm of state.progressMeasurements) {
    const prev = phaseDate.get(pm.phaseName);
    if (!prev || pm.date > prev) phaseDate.set(pm.phaseName, pm.date);
  }
  let outputOnCertificates = 0;
  for (const pm of state.progressMeasurements) {
    const item = state.boqItems.find((b) => b.id === pm.boqItemId);
    if (!item) continue;
    const v = lineAmounts(billable.get(pm.id) ?? 0, item.sellRateExclVat, vatRate).vat;
    outputOnCertificates += v;
    addOut(phaseDate.get(pm.phaseName) ?? pm.date, v);
  }
  // The advance is taxed when received; certificates then recover it (and its tax)
  const terms = getContractTerms(state);
  const outputOnAdvance = (terms.advanceReceivedInclVat * vatRate) / (1 + vatRate);
  if (outputOnAdvance > 0) addOut(terms.advanceReceivedDate || state.projectInfo.startDate || today, outputOnAdvance);
  let outputAdvanceRecovered = 0;
  for (const ph of computeClientCollectionsSummary(state).phases) {
    if (ph.advanceRecoveryInclVat <= 0) continue;
    const v = (ph.advanceRecoveryInclVat * vatRate) / (1 + vatRate);
    outputAdvanceRecovered += v;
    addOut(phaseDate.get(ph.phaseName) ?? ph.firstDate, -v);
  }

  // Input: supplier invoices on delivery
  let inputOnSupplies = 0;
  for (const sm of computeSupplyMetrics(state)) {
    inputOnSupplies += sm.vatAmount;
    addIn(sm.delivery.date, sm.vatAmount);
  }
  // Input: rent day by day (each quarter carries its own days)
  let inputOnRentals = 0;
  for (const rm of computeEquipmentRentalMetrics(state, today)) {
    if (rm.vatAmount <= 0 || rm.activeDays <= 0) continue;
    const start = Date.parse(`${rm.rental.startDate}T00:00:00Z`);
    const perDay = rm.vatAmount / rm.activeDays;
    for (let i = 0; i < rm.activeDays; i++) addIn(new Date(start + i * 86400000).toISOString().slice(0, 10), perDay);
    inputOnRentals += rm.vatAmount;
  }
  // Input: subcontractor certificates (registered subcontractors only)
  let inputOnSubcontractors = 0;
  for (const pm of state.progressMeasurements) {
    const pay = getMeasurementPayable(state, pm);
    const tax = pay.incl - pay.excl;
    if (tax <= 0) continue;
    inputOnSubcontractors += tax;
    addIn(pm.date, tax);
  }
  // Input: site expense receipts & direct administrative bills with VAT
  let inputOnExpenses = 0;
  for (const e of [...state.pettyCashExpenses, ...(state.directExpenses ?? [])]) {
    const tax = getExpenseAmounts(e, vatRate).vat;
    if (tax <= 0) continue;
    inputOnExpenses += tax;
    addIn(e.date, tax);
  }

  const remittedByPeriod: Record<string, number> = {};
  let totalRemittedVat = 0;
  for (const r of state.vatRemittances ?? []) {
    const amt = round2(r.amount);
    remittedByPeriod[r.period] = round2((remittedByPeriod[r.period] ?? 0) + amt);
    totalRemittedVat += amt;
  }
  totalRemittedVat = round2(totalRemittedVat);

  const periods = [...book.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, b]) => ({ period, outputVat: round2(b.out), inputVat: round2(b.inp), netVat: round2(b.out - b.inp) }));
  const outputVat = round2(outputOnCertificates + outputOnAdvance - outputAdvanceRecovered);
  const inputVat = round2(inputOnSupplies + inputOnRentals + inputOnSubcontractors + inputOnExpenses);
  const netVat = round2(outputVat - inputVat);
  return {
    periods,
    outputVat,
    inputVat,
    netVat,
    outputOnCertificates: round2(outputOnCertificates),
    outputOnAdvance: round2(outputOnAdvance),
    outputAdvanceRecovered: round2(outputAdvanceRecovered),
    inputOnSupplies: round2(inputOnSupplies),
    inputOnRentals: round2(inputOnRentals),
    inputOnSubcontractors: round2(inputOnSubcontractors),
    inputOnExpenses: round2(inputOnExpenses),
    remittedByPeriod,
    totalRemittedVat,
    netRemainingVat: round2(netVat - totalRemittedVat),
  };
}
