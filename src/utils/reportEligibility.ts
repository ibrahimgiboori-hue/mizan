import { ProjectState } from '../types';
import {
  computeAllBoqMetrics,
  computeDirectExpensesSummary,
  computeEquipmentRentalMetrics,
  computeMaterialVariances,
  computePettyCashSummary,
  computeSupplyMetrics,
  getMeasurementPayable,
  getPartnerVatRate,
  round2,
} from './calculations';
import { buildSuggestedSupplierWasteItems, ModuleReportKind } from './documentBuilder';
import { getProjectPartnerNames } from './partners';
import {
  ClientPhaseFinancialStatus,
  computeClientCollectionsSummary,
  computeContractorSettlementSummary,
  ContractorPhaseFinancialStatus,
  countSupplierPayments,
} from './settlementLedger';

export interface EligiblePartyOption {
  name: string;
  amount: number;
  wasteAmount?: number;
  overpaidAmount?: number;
  paymentsCount?: number;
  nextInstallmentNumber?: number;
  eligiblePhases?: ContractorPhaseFinancialStatus[];
}

export type EligiblePhaseOption = ClientPhaseFinancialStatus;

export interface ReportEligibilitySummary {
  clientClaim: {
    available: boolean;
    totalExclVat: number;
    totalInclVat: number;
    totalGrossInclVat: number;
    totalCollectedInclVat: number;
    totalReceiptsCount: number;
    nextCumulativeInstallmentNumber: number;
    eligiblePhases: EligiblePhaseOption[];
  };
  contractorRecoveryClaim: {
    available: boolean;
    totalAmount: number;
    eligibleParties: EligiblePartyOption[];
  };
  supplierRecoveryClaim: {
    available: boolean;
    totalAmount: number;
    eligibleParties: EligiblePartyOption[];
  };
  contractorStatement: {
    available: boolean;
    totalDue: number;
    eligibleParties: EligiblePartyOption[];
  };
  supplierStatement: {
    available: boolean;
    totalDue: number;
    eligibleParties: EligiblePartyOption[];
  };
  moduleReports: Record<ModuleReportKind, { available: boolean; amount: number }>;
  activeSuppliersWithActivity: string[];
  activeContractorsWithActivity: string[];
}

const EPS = 0.01;

/**
 * Two-stage automatic financial filter across all report & letter types:
 * 1. Verifies whether the report category has non-zero remaining/open financial value.
 * 2. Filters entity & phase dropdowns to ONLY parties/phases carrying an open non-zero
 *    balance (hiding fully paid/collected phases and zero-value parties automatically).
 */
export function computeReportEligibility(state: ProjectState): ReportEligibilitySummary {
  const boqMetrics = computeAllBoqMetrics(state);
  const supplies = computeSupplyMetrics(state);
  const rentals = computeEquipmentRentalMetrics(state);
  const variances = computeMaterialVariances(state);
  const pettySummary = computePettyCashSummary(state);
  const directSummary = computeDirectExpensesSummary(state);
  const boqById = new Map(state.boqItems.map((b) => [b.id, b]));

  // -------------------------------------------------------------------------
  // 1. Client Progress Claim (مطالبة مستخلص للمالك — تحصيل لنا)
  //    Stage 1: Progress logged AND remaining uncollected balance > 0
  //    Stage 2: Only unsettled phases (remainingInclVat > 0.01) appear
  // -------------------------------------------------------------------------
  const clientSummary = computeClientCollectionsSummary(state);

  // -------------------------------------------------------------------------
  // 2. Contractors: Payable Statement (علينا) vs. Recovery Claim (لنا)
  //    Includes per-phase settlement & automatic installment numbering
  // -------------------------------------------------------------------------
  const allContractors = getProjectPartnerNames(state, 'subcontractor');
  const contractorStatementParties: EligiblePartyOption[] = [];
  const contractorRecoveryParties: EligiblePartyOption[] = [];
  const activeContractorsWithActivity: string[] = [];

  for (const name of allContractors) {
    const settlement = computeContractorSettlementSummary(state, name);
    const {
      totalEarnedInclVat: earnedIncl,
      totalPaidInclVat: paidIncl,
      netBalanceInclVat: netBalance,
      totalPaymentsCount,
      nextOverallInstallmentNumber,
      eligiblePhases,
    } = settlement;

    if (earnedIncl > EPS || paidIncl > EPS) {
      activeContractorsWithActivity.push(name);
    }

    if (netBalance > EPS) {
      contractorStatementParties.push({
        name,
        amount: netBalance,
        paymentsCount: totalPaymentsCount,
        nextInstallmentNumber: nextOverallInstallmentNumber,
        eligiblePhases,
      });
    } else if (netBalance < -EPS) {
      const overpaid = round2(Math.abs(netBalance));
      contractorRecoveryParties.push({
        name,
        amount: overpaid,
        overpaidAmount: overpaid,
      });
    }
  }

  contractorStatementParties.sort((a, b) => b.amount - a.amount);
  contractorRecoveryParties.sort((a, b) => b.amount - a.amount);

  // -------------------------------------------------------------------------
  // 3. Suppliers / Lessors: Payable Statement (علينا) vs. Waste/Overpay Claim (لنا)
  // -------------------------------------------------------------------------
  const allSuppliers = getProjectPartnerNames(state, 'supplier');
  const supplierStatementParties: EligiblePartyOption[] = [];
  const supplierRecoveryParties: EligiblePartyOption[] = [];
  const activeSuppliersWithActivity: string[] = [];

  for (const name of allSuppliers) {
    const supDeliveries = supplies.filter((sm) => sm.delivery.supplierName.trim() === name);
    const supRentals = rentals.filter((rm) => rm.rental.lessorName.trim() === name);

    const totalBilledIncl = round2(
      supDeliveries.reduce((s, d) => s + d.totalInclVat, 0) +
        supRentals.reduce((s, r) => s + r.totalInclVat, 0)
    );
    const totalPaidIncl = round2(
      supDeliveries.reduce((s, d) => s + d.paidAmountInclVat, 0) +
        supRentals.reduce((s, r) => s + r.paidAmountInclVat, 0)
    );
    const netBalance = round2(totalBilledIncl - totalPaidIncl);

    if (totalBilledIncl > EPS || totalPaidIncl > EPS) {
      activeSuppliersWithActivity.push(name);
    }

    if (netBalance > EPS) {
      const payCount = countSupplierPayments(state, name);
      supplierStatementParties.push({
        name,
        amount: netBalance,
        paymentsCount: payCount,
        nextInstallmentNumber: payCount + 1,
      });
    }

    // Supplier recovery eligibility: detected material waste OR overpaid balance
    const wasteItems = buildSuggestedSupplierWasteItems(state, name);
    const partnerVat = getPartnerVatRate(state, 'supplier', name);
    const wasteExcl = round2(wasteItems.reduce((s, it) => s + it.qty * it.unitPrice, 0));
    const wasteIncl = round2(wasteExcl * (1 + partnerVat));
    const overpaid = netBalance < -EPS ? round2(Math.abs(netBalance)) : 0;
    const claimableTotal = round2(wasteIncl + overpaid);

    if (claimableTotal > EPS) {
      supplierRecoveryParties.push({
        name,
        amount: claimableTotal,
        wasteAmount: wasteIncl,
        overpaidAmount: overpaid,
      });
    }
  }

  supplierStatementParties.sort((a, b) => b.amount - a.amount);
  supplierRecoveryParties.sort((a, b) => b.amount - a.amount);

  // -------------------------------------------------------------------------
  // 4. Module Reports Non-Zero Eligibility
  // -------------------------------------------------------------------------
  const totalContractSellIncl = round2(boqMetrics.reduce((s, m) => s + m.totalSellInclVat, 0));
  const totalMaterialsPlanEst = round2(
    state.materialRecipes.reduce((s, r) => {
      const b = boqById.get(r.boqItemId);
      if (!b || b.scopeType === 'Labor Only') return s;
      return s + b.contractQty * r.qtyPerBoqUnit * r.approvedUnitPriceExclVat;
    }, 0)
  );
  const totalSupplyAndRentalsIncl = round2(
    supplies.reduce((s, sm) => s + sm.totalInclVat, 0) +
      rentals.reduce((s, rm) => s + rm.totalInclVat, 0)
  );
  const varianceDeliveredCount = variances.filter((v) => v.cumulativeDeliveredQty > 0).length;
  const totalProgressPayableIncl = round2(
    state.progressMeasurements.reduce((s, p) => s + getMeasurementPayable(state, p).incl, 0)
  );
  const pettyCashVolume = round2(
    Math.max(pettySummary.totalIssuedInclVat, pettySummary.totalSpentInclVat) +
      directSummary.totalInclVat
  );
  const totalContractorDue = round2(contractorStatementParties.reduce((s, p) => s + p.amount, 0));
  const totalSupplierDue = round2(supplierStatementParties.reduce((s, p) => s + p.amount, 0));
  const totalAccountsDue = round2(totalContractorDue + totalSupplierDue);

  const moduleReports: Record<ModuleReportKind, { available: boolean; amount: number }> = {
    executive_summary: {
      available: totalContractSellIncl > EPS,
      amount: totalContractSellIncl,
    },
    boq_profitability: {
      available: totalContractSellIncl > EPS,
      amount: totalContractSellIncl,
    },
    materials_plan: {
      available: state.projectInfo.projectMode !== 'Labor Only' && totalMaterialsPlanEst > EPS,
      amount: totalMaterialsPlanEst,
    },
    supply_ledger: {
      available: totalSupplyAndRentalsIncl > EPS,
      amount: totalSupplyAndRentalsIncl,
    },
    supply_variance: {
      available: varianceDeliveredCount > 0 && totalSupplyAndRentalsIncl > EPS,
      amount: totalSupplyAndRentalsIncl,
    },
    progress_report: {
      available: totalProgressPayableIncl > EPS || clientSummary.totalGrossExclVat > EPS,
      amount:
        totalProgressPayableIncl > EPS
          ? totalProgressPayableIncl
          : clientSummary.totalGrossInclVat,
    },
    petty_cash_report: {
      available: pettyCashVolume > EPS,
      amount: pettyCashVolume,
    },
    accounts_summary: {
      available:
        totalAccountsDue > EPS ||
        clientSummary.totalRemainingInclVat > EPS ||
        activeSuppliersWithActivity.length > 0 ||
        activeContractorsWithActivity.length > 0 ||
        clientSummary.totalGrossInclVat > EPS ||
        clientSummary.totalCollectedInclVat > EPS,
      amount: round2(
        totalAccountsDue + clientSummary.totalRemainingInclVat > EPS
          ? totalAccountsDue + clientSummary.totalRemainingInclVat
          : clientSummary.totalGrossInclVat + totalSupplyAndRentalsIncl + totalProgressPayableIncl
      ),
    },
  };

  return {
    clientClaim: {
      available: clientSummary.totalRemainingInclVat > EPS,
      totalExclVat: clientSummary.totalRemainingExclVat,
      totalInclVat: clientSummary.totalRemainingInclVat,
      totalGrossInclVat: clientSummary.totalGrossInclVat,
      totalCollectedInclVat: clientSummary.totalCollectedInclVat,
      totalReceiptsCount: clientSummary.totalReceiptsCount,
      nextCumulativeInstallmentNumber: clientSummary.nextCumulativeInstallmentNumber,
      eligiblePhases: clientSummary.eligiblePhases,
    },
    contractorRecoveryClaim: {
      available: contractorRecoveryParties.length > 0,
      totalAmount: round2(contractorRecoveryParties.reduce((s, p) => s + p.amount, 0)),
      eligibleParties: contractorRecoveryParties,
    },
    supplierRecoveryClaim: {
      available: supplierRecoveryParties.length > 0,
      totalAmount: round2(supplierRecoveryParties.reduce((s, p) => s + p.amount, 0)),
      eligibleParties: supplierRecoveryParties,
    },
    contractorStatement: {
      available: contractorStatementParties.length > 0,
      totalDue: totalContractorDue,
      eligibleParties: contractorStatementParties,
    },
    supplierStatement: {
      available: supplierStatementParties.length > 0,
      totalDue: totalSupplierDue,
      eligibleParties: supplierStatementParties,
    },
    moduleReports,
    activeSuppliersWithActivity,
    activeContractorsWithActivity,
  };
}
