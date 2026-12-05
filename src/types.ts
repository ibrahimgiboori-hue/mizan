export type Language = 'ar' | 'en';

export type ScopeType = 'Supply & Install' | 'Labor Only';

export type ProjectMode = 'Supply & Install' | 'Labor Only' | 'Mixed';

export type RiskLevel = 'safe' | 'medium' | 'high' | 'loss';

export type PaymentStatus = 'Unpaid' | 'Partially Paid' | 'Paid in Full';

export type PaymentMethod = 'Single Payment' | 'Installments';

export type CustodyStatus = 'Active' | 'Settled' | 'Carried Forward';

export type ActiveTab =
  | 'overview'
  | 'boq'
  | 'supply'
  | 'progress'
  | 'pettyCash'
  | 'accounts'
  | 'reports'
  | 'audit';

export type AuditCategory =
  | 'project'
  | 'boq'
  | 'supply'
  | 'equipment'
  | 'payment'
  | 'progress'
  | 'petty_cash'
  | 'snapshot'
  | 'excel';

export interface AuditLogEntry {
  id: string;
  timestamp: string; // ISO string
  category: AuditCategory;
  summaryAr: string;
  summaryEn: string;
  entityRef?: string;
  serialNo?: string;
  amountFormatted?: string;
}

export interface CompanyProfile {
  tradeNameAr: string;
  tradeNameEn: string;
  /** Short 2–6 character prefix used on project serial numbers, e.g. ARK */
  companyCode: string;
  crNumber: string;
  vatNumber?: string;
  nationalAddress: string;
  generalManager: string;
  bankName: string;
  beneficiaryName: string;
  accountNumber?: string;
  iban: string;
  /** Company logo as a data URL (shown in the sidebar). */
  logoDataUrl?: string;
  /** Blank safe area of the pre-printed letterhead, in mm (top and bottom of every page). */
  letterheadTopMm?: number;
  letterheadBottomMm?: number;
}

export interface SnapshotSummary {
  quotationRef: string;
  totalSellInclVat: number;
  totalDirectCostInclVat: number;
  /** Stored value is the profit BEFORE VAT (key name kept for saved-snapshot compatibility). */
  expectedProfitInclVat: number;
  boqCount: number;
  supplyCount: number;
  activeCustodyRemaining: number;
}

export interface ProjectSnapshot {
  id: string;
  name: string;
  note: string;
  createdAt: string;
  projectState: ProjectState;
  summary: SnapshotSummary;
}

export interface BudgetPolicy {
  /** Minimum target net profit percentage of contract value (e.g., 25) */
  minProfitPct: number;
  /** Maximum total cost ceiling percentage of contract value (e.g., 75) */
  maxTotalCostPct: number;
  /** Target materials budget percentage of contract value (e.g., 35) */
  materialsCapPct: number;
  /** Target labor/subcontractors percentage of contract value (e.g., 25) */
  laborCapPct: number;
  /** Target equipment rentals percentage of contract value (e.g., 5) */
  equipmentCapPct: number;
  /** Operational petty cash custody ceiling percentage of contract value (e.g., 5) */
  pettyCashCapPct: number;
  /** Direct administrative & overhead ceiling percentage (engineers & office salaries, rent, utilities, gov fees) */
  overheadCapPct?: number;
  /** Legacy: folded into petty cash (no separate "other expenses" budget) */
  otherCapPct: number;
  /**
   * Date the owner approved this distribution of the cost ceiling. Until then the budget is a
   * default: materials and labor follow what is priced, and contractors/materials cannot be added
   * to a new project.
   */
  approvedAt?: string;
}

export interface ContractTerms {
  /** % withheld by the client from every certificate until handover */
  clientRetentionPct: number;
  /** Advance payment actually received from the client (Incl. VAT) */
  advanceReceivedInclVat: number;
  /** When the advance was received (cash flow); missing = project start date */
  advanceReceivedDate?: string;
  /** % of each certificate deducted to recover the advance */
  advanceRecoveryPct: number;
  /** % we withhold from subcontractor dues until their work is accepted */
  subcontractorRetentionPct: number;
  /** Retentions become due (client owes us / we owe subcontractors) */
  retentionReleased: boolean;
}

export interface ProjectInfo {
  quotationRef: string;
  projectNameAr: string;
  projectNameEn: string;
  clientName: string;
  location: string;
  projectMode: ProjectMode;
  currency: string;
  vatRate: number; // 0.15
  siteSupervisor: string;
  startDate: string;
  companyNameAr?: string;
  companyNameEn?: string;
  budgetPolicy?: BudgetPolicy;
  /** 'active' keeps unspent cost budgets reserved; 'completed' releases unspent cost savings into final realized profit */
  projectStatus?: 'active' | 'completed';
  contractTerms?: ContractTerms;
}

export interface MaterialRecipeItem {
  id: string;
  boqItemId: string;
  materialName: string;
  unit: string;
  qtyPerBoqUnit: number;
  approvedUnitPriceExclVat: number;
  assignedSupplierName?: string;
}

export interface LaborSplit {
  id: string;
  subcontractorName: string;
  allocatedQty: number;
  laborUnitRate: number;
}

export interface BoqItem {
  id: string;
  itemCode: string;
  descriptionAr: string;
  descriptionEn: string;
  scopeType: ScopeType;
  unit: string;
  contractQty: number;
  currentPhaseQty?: number;
  sellRateExclVat: number;
  laborSubcontractorName: string;
  laborUnitRate: number;
  laborSplits?: LaborSplit[];
  /**
   * 'auto': the contractor rate follows the ceiling (owner rate × (1 − target profit − allowances) − materials)
   * until a price is agreed, a contractor is assigned, or work is logged. Missing = agreed.
   */
  laborRateMode?: 'auto' | 'agreed';
  primarySupplierName: string;
  pettyCashUnitAllowance: number;
}

export interface PaymentInstallment {
  id: string;
  serialNo?: string;
  date: string;
  amountInclVat: number;
  note: string;
  /** Shared reference when one lump-sum supplier payment was spread over several invoices */
  groupRef?: string;
}

export interface SupplyDelivery {
  id: string;
  serialNo?: string;
  date: string;
  boqItemId: string;
  materialId: string;
  deliveredQty: number;
  actualUnitPriceExclVat: number;
  supplierName: string;
  isAlternativeSupplier: boolean;
  paymentMethod: PaymentMethod;
  payments: PaymentInstallment[];
  notes: string;
  /** Supply order this receipt was recorded against */
  orderId?: string;
  orderLineId?: string;
  /** Damaged quantity rejected at receipt (not charged; the supplier replaces it) */
  rejectedQty?: number;
}

/** One material line on a request for quotation or a supply order */
export interface ProcurementLine {
  id: string;
  boqItemId: string;
  materialId: string;
  qty: number;
  specs: string;
  /** Excl. VAT; optional on a request, required on the order */
  unitPriceExclVat?: number;
}

export interface ProcurementRevision {
  revision: number;
  date: string;
  lines: ProcurementLine[];
}

export interface ProcurementOrder {
  orderNo: string;
  date: string;
  supplierName: string;
  lines: ProcurementLine[];
  terms: string;
  /** Closed before full delivery (the rest is no longer expected) */
  closedDate?: string;
  closeNote?: string;
}

/**
 * Request for quotation → supply order. The request keeps its number through every negotiation
 * round (only the date and revision change); it is awarded to one supplier as a supply order.
 */
export interface ProcurementRequest {
  id: string;
  requestNo: string;
  date: string;
  revision: number;
  lines: ProcurementLine[];
  /** Print unit prices on the request */
  withPrices: boolean;
  notes: string;
  /** Earlier revisions, newest first */
  history: ProcurementRevision[];
  /** Copies printed for potential suppliers */
  sentTo: Array<{ supplierName: string; date: string; revision: number }>;
  order?: ProcurementOrder;
  cancelledDate?: string;
}

export type RentalRateType = 'daily' | 'monthly';

export interface EquipmentRental {
  id: string;
  serialNo?: string;
  equipmentName: string;
  lessorName: string;
  boqItemId?: string;
  startDate: string;
  /** Empty / undefined means equipment is still on site accruing daily rent */
  returnDate?: string;
  rateType: RentalRateType;
  /** Excl. VAT rate per day (if daily) or per month (divided by 30 for daily accrual) */
  rateExclVat: number;
  payments: PaymentInstallment[];
  notes: string;
}

export type SupervisorStatus = 'active' | 'on_leave' | 'preliminary_cleared' | 'cleared';

export interface SiteSupervisor {
  id: string;
  name: string;
  roleTitle?: string;
  mobile?: string;
  status: SupervisorStatus;
  joinedDate: string;
  clearanceDate?: string;
  finalClearanceDate?: string;
  clearanceStage?: 'preliminary' | 'final';
  /** Remaining cash still owed by the supervisor to the company (preliminary clearance only) */
  outstandingDebtInclVat?: number;
  /** Cash physically returned to treasury upon final clearance */
  returnedAmountInclVat?: number;
  /** Cash physically handed over to a replacement supervisor upon final clearance */
  transferredAmountInclVat?: number;
  transferredToSupervisor?: string;
  notes?: string;
}

export interface SupervisorClearancePayload {
  supervisor: SiteSupervisor;
  clearanceType: 'preliminary' | 'final_return' | 'final_transfer';
  transferToSupervisorName?: string;
  clearanceDate: string;
  notes?: string;
}

export interface ProgressMeasurement {
  id: string;
  serialNo?: string;
  date: string;
  boqItemId: string;
  phaseName: string;
  subcontractorName: string;
  newlyExecutedQty: number;
  notes: string;
}

export interface PettyCashCustody {
  id: string;
  serialNo?: string;
  custodyRef: string;
  date: string;
  supervisorName: string;
  issuedAmountInclVat: number;
  status: CustodyStatus;
  settledAmountInclVat: number;
  carriedForwardAmountInclVat: number;
  settlementDate?: string;
  notes: string;
  /** Balance handed over from another supervisor's custody — not new cash out of treasury */
  isHandover?: boolean;
  /** Unspent cash returned to treasury when the custody was settled */
  returnedAmountInclVat?: number;
  /** Paid back to the supervisor when spending exceeded the custody */
  reimbursedAmountInclVat?: number;
}

export interface PettyCashExpense {
  id: string;
  serialNo?: string;
  custodyId: string;
  date: string;
  description: string;
  category: string;
  receiptRef: string;
  amountExclVat: number;
  notes: string;
  /** How VAT applies to this receipt. Missing = legacy record (VAT added on top). */
  vatMode?: ExpenseVatMode;
  /** Exact receipt total when entered as VAT-inclusive (avoids rounding drift). */
  amountInclVat?: number;
}

export type ExpenseVatMode = 'excl' | 'incl' | 'none';

/** Direct / administrative project expense paid straight from project cash (no supervisor custody required). */
export interface DirectExpense {
  id: string;
  serialNo?: string;
  date: string;
  description: string;
  category: string;
  payee?: string;
  receiptRef: string;
  amountExclVat: number;
  vatMode?: ExpenseVatMode;
  amountInclVat?: number;
  notes: string;
}

/** Quarterly VAT remittance paid to (or refunded by) ZATCA. */
export interface VatRemittance {
  id: string;
  serialNo?: string;
  /** Quarter key matching VatPeriod.period, e.g. '2026-Q1' */
  period: string;
  date: string;
  /** Positive = paid to ZATCA, negative = refund received from ZATCA */
  amount: number;
  reference?: string;
  note?: string;
}

export type VariationOrderStatus = 'draft' | 'approved' | 'rejected';

/** Formal change order adjusting contract scope / quantity and value. */
export interface VariationOrder {
  id: string;
  voNo: string;
  date: string;
  title: string;
  status: VariationOrderStatus;
  boqItemId?: string;
  deltaQty?: number;
  amountExclVat: number;
  appliedToBoq?: boolean;
  notes?: string;
}

export type PartnerRole = 'subcontractor' | 'supplier';

export type PartnerEntityType = 'individual' | 'company';

export interface PartnerProfile {
  id: string;
  role: PartnerRole;
  entityType: PartnerEntityType;
  name: string;
  // Individual fields (optional)
  nationalId?: string;
  mobile?: string;
  // Company / Establishment fields (optional)
  crNumber?: string;
  contactPersonName?: string;
  contactPersonPhone?: string;
  /** VAT registered? Missing = company yes / individual no. */
  vatRegistered?: boolean;
}

export interface SubcontractorPayment {
  id: string;
  serialNo?: string;
  date: string;
  subcontractorName: string;
  boqItemId?: string;
  /** Optional phase name this payment applies to (enables exact per-phase settlement & installment numbering) */
  phaseName?: string;
  amountInclVat: number;
  note: string;
}

export interface ClientReceipt {
  id: string;
  serialNo?: string;
  date: string;
  /** Optional phase name this collection settles; empty/undefined = general/cumulative collection */
  phaseName?: string;
  amountInclVat: number;
  note: string;
}

export interface ProjectState {
  projectInfo: ProjectInfo;
  boqItems: BoqItem[];
  materialRecipes: MaterialRecipeItem[];
  supplyDeliveries: SupplyDelivery[];
  procurementRequests?: ProcurementRequest[];
  equipmentRentals?: EquipmentRental[];
  progressMeasurements: ProgressMeasurement[];
  pettyCashCustodies: PettyCashCustody[];
  pettyCashExpenses: PettyCashExpense[];
  /** Direct administrative / overhead expenses (salaries, office rent, utilities, gov fees) paid without a custody */
  directExpenses?: DirectExpense[];
  /** Quarterly VAT remittances settled with ZATCA */
  vatRemittances?: VatRemittance[];
  /** Contract variation orders (change orders) */
  variationOrders?: VariationOrder[];
  supervisors?: SiteSupervisor[];
  subcontractorPayments?: SubcontractorPayment[];
  clientReceipts?: ClientReceipt[];
  /** Partners explicitly linked to this project (keeps new projects clean while sharing the company directory) */
  projectPartnerNames?: {
    subcontractors: string[];
    suppliers: string[];
  };
  partners?: PartnerProfile[];
  /** Workspace-level company commercial & banking identity injected at runtime */
  companyProfile?: CompanyProfile;
}

export interface WorkspaceData {
  version: 2;
  projects: WorkspaceProject[];
  activeId: string;
  /** Company-wide partner directory shared by all projects */
  partners: PartnerProfile[];
  /** Company commercial identity & payment/bank details shared across all projects */
  companyProfile?: CompanyProfile;
  lastBackupAt?: string;
}

export interface WorkspaceProject {
  id: string;
  state: ProjectState;
  snapshots: ProjectSnapshot[];
  auditLogs: AuditLogEntry[];
  generatedReports?: ReportDocumentData[];
  updatedAt: string;
  /** Blank starter project; the first project the user creates replaces it */
  isPlaceholder?: boolean;
}

export interface ComputedBoqMetrics {
  boqItem: BoqItem;
  materials: MaterialRecipeItem[];
  materialUnitCost: number;
  totalDirectUnitCost: number;
  costRatioPct: number;
  riskLevel: RiskLevel;
  totalSellExclVat: number;
  totalSellInclVat: number;
  totalDirectCostExclVat: number;
  totalDirectCostInclVat: number;
  expectedProfitExclVat: number;
  cumulativeExecutedQty: number;
  remainingQty: number;
  completionPct: number;
  subcontractorPayableExclVat: number;
  subcontractorPayableInclVat: number;
}

export interface MaterialVarianceAlert {
  boqItemId: string;
  itemCode: string;
  itemDescriptionAr: string;
  itemDescriptionEn: string;
  materialId: string;
  materialName: string;
  unit: string;
  totalRequiredContractQty: number;
  cumulativeDeliveredQty: number;
  materialSupplyPct: number;
  itemWorkProgressPct: number;
  variancePct: number;
  expectedQtyAtProgress: number;
  excessQty: number;
  isOverConsumed: boolean;
}

export interface ComputedSupplyMetrics {
  delivery: SupplyDelivery;
  boqItem?: BoqItem;
  material?: MaterialRecipeItem;
  totalExclVat: number;
  vatAmount: number;
  totalInclVat: number;
  paidAmountInclVat: number;
  remainingBalanceInclVat: number;
  /** Paid above the invoice value (credit owed back by the supplier) */
  overpaidInclVat: number;
  paymentStatus: PaymentStatus;
}

export interface ComputedEquipmentRentalMetrics {
  rental: EquipmentRental;
  boqItem?: BoqItem;
  isActive: boolean;
  effectiveEndDate: string;
  activeDays: number;
  dailyRateExclVat: number;
  totalExclVat: number;
  vatAmount: number;
  totalInclVat: number;
  paidAmountInclVat: number;
  remainingBalanceInclVat: number;
  /** Paid above the invoice value (credit owed back by the supplier) */
  overpaidInclVat: number;
  paymentStatus: PaymentStatus;
}

export interface BudgetBucketStatus {
  key: 'materials' | 'labor' | 'equipment' | 'pettyCash' | 'overhead' | 'other';
  capPct: number;
  capAmountExclVat: number;
  actualAmountExclVat: number;
  /** Unspent budget still reserved for this bucket while project is active (0 when closed) */
  reservedRemainingExclVat: number;
  /** Excess spend above this bucket's cap (immediately reduces projected margin) */
  overrunAmountExclVat: number;
  actualPctOfContract: number;
  utilizationPct: number;
  isExceeded: boolean;
  isWarning: boolean;
  /** Priced above its planned budget but offset within the direct-cost budget (materials + labor) */
  isAbovePlan?: boolean;
}

export interface ProjectBudgetControlSummary {
  policy: BudgetPolicy;
  isProjectClosed: boolean;
  contractValueExclVat: number;
  minProfitAmountExclVat: number;
  maxCostAmountExclVat: number;
  /** Costs actually recorded/committed in BOQ, supplies, rentals, and petty cash so far */
  actualTotalCostExclVat: number;
  actualCostPct: number;
  /** Unspent budgeted cost amounts still reserved for costs while project is active (0 when closed) */
  reservedUnspentCostExclVat: number;
  /** Sum of bucket overruns above their allocated budgets */
  totalOverrunsExclVat: number;
  /** Total expected cost at completion: actual + reserved while active; actual only when closed */
  forecastTotalCostExclVat: number;
  forecastCostPct: number;
  /** Unspent cost savings released into realized profit when project is closed (0 while active) */
  releasedSurplusExclVat: number;
  /** Projected margin while active (contract - forecastCost) or final realized profit when closed (contract - actualCost) */
  projectedProfitExclVat: number;
  projectedProfitPct: number;
  isProfitBelowTarget: boolean;
  isTotalCostExceeded: boolean;
  buckets: BudgetBucketStatus[];
}

export interface ReportFilter {
  specificDate: string;
  dateFrom: string;
  dateTo: string;
  boqItemId: string;
  supplierName: string;
  subcontractorName: string;
  phaseName?: string;
  materialId?: string;
  supervisorName?: string;
  expenseCategory?: string;
  expenseScope?: 'all' | 'custody' | 'direct';
  paymentStatus?: 'all' | 'paid' | 'unpaid' | 'partial';
  scopeType?: 'all' | 'Supply & Install' | 'Labor Only';
  onlyAnomalies?: boolean;
  detailLevel?: 'summary' | 'detailed';
}

export type ProjectAlertSeverity = 'critical' | 'warning';

export type ProjectAlertCategory =
  | 'waste'
  | 'progress_delay'
  | 'supply_delay'
  | 'payment_delay'
  | 'boq_risk'
  | 'petty_cash'
  | 'budget';

export type AlertActionIntent =
  | 'assign_boq'
  | 'edit_boq'
  | 'inspect_boq'
  | 'log_progress'
  | 'record_supply'
  | 'inspect_supply'
  | 'pay_supplier'
  | 'pay_contractor'
  | 'petty_cash_manage'
  | 'add_boq'
  | 'add_material'
  | 'manage_supervisors'
  | 'issue_custody'
  | 'open_budget'
  /** Supply requests and orders list */
  | 'open_orders'
  | 'new_request'
  /** Just open the screen, without starting an entry form. */
  | 'open_tab';

export interface AlertActionTarget {
  tab: ActiveTab;
  intent: AlertActionIntent;
  actionLabelAr: string;
  actionLabelEn: string;
  boqItemId?: string;
  materialId?: string;
  deliveryId?: string;
  custodyId?: string;
  partnerType?: 'subcontractors' | 'suppliers';
  partnerName?: string;
}

export interface ProjectAlert {
  id: string;
  category: ProjectAlertCategory;
  severity: ProjectAlertSeverity;
  refCode: string;
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  metricBadgeAr?: string;
  metricBadgeEn?: string;
  actionTarget?: AlertActionTarget;
}

export type FinancialDirection = 'receivable' | 'payable' | 'internal';

export type GeneratedReportKind =
  | 'client_claim'
  | 'contractor_recovery_claim'
  | 'supplier_recovery_claim'
  | 'contractor_statement'
  | 'supplier_statement'
  | 'executive_summary'
  | 'boq_profitability'
  | 'materials_plan'
  | 'supply_ledger'
  | 'supply_variance'
  | 'progress_report'
  | 'petty_cash_report'
  | 'supervisor_clearance'
  | 'custody_settlement'
  | 'procurement_request'
  | 'supply_order'
  | 'accounts_summary';

export interface ReportTableColumn {
  key: string;
  label: string;
  align?: 'start' | 'end' | 'center';
  format?: 'text' | 'currency' | 'number' | 'percent';
}

export interface ReportDocumentTable {
  title?: string;
  columns: ReportTableColumn[];
  rows: Array<Record<string, string | number>>;
  totalsRow?: Record<string, string | number>;
}

export interface ReportDocumentKpi {
  label: string;
  value: string;
  subValue?: string;
  /** Compact single-line breakdown rows rendered cleanly below the primary figure (e.g. VAT & Excl. VAT) */
  lines?: Array<{ label: string; value: string }>;
  tone?: 'default' | 'teal' | 'emerald' | 'amber' | 'red';
}

export interface ReportDocumentCompanyDetails {
  tradeName?: string;
  crNumber?: string;
  vatNumber?: string;
  nationalAddress?: string;
  generalManager?: string;
}

export interface ReportDocumentBankDetails {
  bankName?: string;
  beneficiaryName?: string;
  accountNumber?: string;
  iban?: string;
  paymentTerms?: string;
  transferRef?: string;
}

export interface ReportDocumentData {
  id: string;
  refNumber: string;
  kind: GeneratedReportKind;
  category: 'letter' | 'report';
  financialDirection?: FinancialDirection;
  sourceTab: ActiveTab;
  createdAt: string;
  issueDate: string;
  /** True when dynamically computed from live project state (auto-synced in Reports) */
  isLiveSynced?: boolean;
  /** When true, omits company masthead and leaves top clearance for pre-printed company stationery */
  letterheadMode?: boolean;
  lang: Language;
  title: string;
  subtitle: string;
  currency: string;
  projectName: string;
  quotationRef: string;
  senderName: string;
  companyDetails?: ReportDocumentCompanyDetails;
  paymentBankDetails?: ReportDocumentBankDetails;
  recipientName?: string;
  recipientMeta?: string;
  claimMode?: 'phase' | 'cumulative';
  claimNumber?: string;
  phaseLabel?: string;
  letterSalutation?: string;
  letterIntro?: string;
  letterClosing?: string;
  kpis: ReportDocumentKpi[];
  tables: ReportDocumentTable[];
  grandTotalValue?: number;
  grandTotalLabel?: string;
  amountInWords?: string;
  notes?: string;
  signatures: Array<{ role: string; name?: string }>;
}

export type ModuleReportKind =
  | 'executive_summary'
  | 'boq_profitability'
  | 'materials_plan'
  | 'supply_ledger'
  | 'supply_variance'
  | 'progress_report'
  | 'petty_cash_report'
  | 'accounts_summary';

export type DocumentStudioRequest =
  | { kind: 'client_claim'; presetPhase?: string; sourceTab: ActiveTab }
  | { kind: 'contractor_recovery_claim'; presetParty?: string; sourceTab: ActiveTab }
  | { kind: 'supplier_recovery_claim'; presetParty?: string; sourceTab: ActiveTab }
  | { kind: 'contractor_statement'; presetParty?: string; presetPhase?: string; sourceTab: ActiveTab }
  | { kind: 'supplier_statement'; presetParty?: string; sourceTab: ActiveTab }
  | { kind: 'module_report'; reportKind: ModuleReportKind; sourceTab: ActiveTab }
  | { kind: 'preview'; document: ReportDocumentData };


