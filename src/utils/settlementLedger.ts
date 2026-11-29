import { Language, ProjectState } from '../types';
import {
  computeEquipmentRentalMetrics,
  computeSupplyMetrics,
  getMeasurementPayable,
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

export interface ClientPhaseFinancialStatus {
  phaseName: string;
  firstDate: string;
  grossExclVat: number;
  grossInclVat: number;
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

  for (const pm of state.progressMeasurements) {
    const boq = boqById.get(pm.boqItemId);
    if (!boq) continue;
    const valExcl = round2(pm.newlyExecutedQty * boq.sellRateExclVat);
    if (valExcl <= 0) continue;
    totalGrossExclVat = round2(totalGrossExclVat + valExcl);
    const phase = pm.phaseName.trim();
    if (!phase) continue;
    const cur = phaseAcc.get(phase);
    if (!cur) {
      phaseAcc.set(phase, { grossExclVat: valExcl, firstDate: pm.date });
    } else {
      cur.grossExclVat = round2(cur.grossExclVat + valExcl);
      if (pm.date < cur.firstDate) cur.firstDate = pm.date;
    }
  }

  const orderedPhases = Array.from(phaseAcc.entries())
    .map(([phaseName, info]) => ({
      phaseName,
      firstDate: info.firstDate,
      grossExclVat: info.grossExclVat,
      grossInclVat: round2(info.grossExclVat * (1 + vatRate)),
      collectedInclVat: 0,
      paymentsCount: 0,
    }))
    .sort((a, b) => a.firstDate.localeCompare(b.firstDate) || a.phaseName.localeCompare(b.phaseName));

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
      const open = round2(Math.max(0, p.grossInclVat - p.collectedInclVat));
      if (open <= EPS) continue;
      const applied = round2(Math.min(left, open));
      p.collectedInclVat = round2(p.collectedInclVat + applied);
      p.paymentsCount += 1;
      left = round2(left - applied);
    }
  }

  const phases: ClientPhaseFinancialStatus[] = orderedPhases.map((p) => {
    const remainingInclVat = round2(Math.max(0, p.grossInclVat - p.collectedInclVat));
    const remainingExclVat = round2(remainingInclVat / (1 + vatRate));
    const isSettled = remainingInclVat <= EPS;
    return {
      phaseName: p.phaseName,
      firstDate: p.firstDate,
      grossExclVat: p.grossExclVat,
      grossInclVat: p.grossInclVat,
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
  const totalCollectedInclVat = round2(receipts.reduce((s, r) => s + r.amountInclVat, 0));
  const totalRemainingInclVat = round2(Math.max(0, totalGrossInclVat - totalCollectedInclVat));
  const totalRemainingExclVat = round2(totalRemainingInclVat / (1 + vatRate));

  return {
    phases,
    eligiblePhases: phases.filter((p) => !p.isSettled),
    totalGrossExclVat,
    totalGrossInclVat,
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
      const boqOpen = round2(Math.max(0, boqEarned - boqPaid));
      const phaseOpen = round2(Math.max(0, ph.earnedInclVat - ph.paidInclVat));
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
      const open = round2(Math.max(0, ph.earnedInclVat - ph.paidInclVat));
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
    const remainingInclVat = round2(Math.max(0, ph.earnedInclVat - ph.paidInclVat));
    const isSettled = remainingInclVat <= EPS;
    return {
      phaseName: ph.phaseName,
      firstDate: ph.firstDate,
      earnedExclVat: ph.earnedExclVat,
      earnedInclVat: ph.earnedInclVat,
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
  const netBalanceInclVat = round2(totalEarnedInclVat - totalPaidInclVat);

  return {
    contractorName: name,
    phases,
    eligiblePhases: phases.filter((p) => !p.isSettled),
    totalEarnedExclVat,
    totalEarnedInclVat,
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
