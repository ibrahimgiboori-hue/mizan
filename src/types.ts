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
  amountFormatted?: string;
}

export interface SnapshotSummary {
  quotationRef: string;
  totalSellInclVat: number;
  totalDirectCostInclVat: number;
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
  primarySupplierName: string;
  pettyCashUnitAllowance: number;
}

export interface PaymentInstallment {
  id: string;
  date: string;
  amountInclVat: number;
  note: string;
  /** Shared reference when one lump-sum supplier payment was spread over several invoices */
  groupRef?: string;
}

export interface SupplyDelivery {
  id: string;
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
}

export interface ProgressMeasurement {
  id: string;
  date: string;
  boqItemId: string;
  phaseName: string;
  subcontractorName: string;
  newlyExecutedQty: number;
  notes: string;
}

export interface PettyCashCustody {
  id: string;
  custodyRef: string;
  date: string;
  supervisorName: string;
  issuedAmountInclVat: number;
  status: CustodyStatus;
  settledAmountInclVat: number;
  carriedForwardAmountInclVat: number;
  settlementDate?: string;
  notes: string;
}

export interface PettyCashExpense {
  id: string;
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
  date: string;
  subcontractorName: string;
  boqItemId?: string;
  amountInclVat: number;
  note: string;
}

export interface ProjectState {
  projectInfo: ProjectInfo;
  boqItems: BoqItem[];
  materialRecipes: MaterialRecipeItem[];
  supplyDeliveries: SupplyDelivery[];
  progressMeasurements: ProgressMeasurement[];
  pettyCashCustodies: PettyCashCustody[];
  pettyCashExpenses: PettyCashExpense[];
  subcontractorPayments?: SubcontractorPayment[];
  partners?: PartnerProfile[];
}

export interface WorkspaceData {
  version: 2;
  projects: WorkspaceProject[];
  activeId: string;
  /** Company-wide partner directory shared by all projects */
  partners: PartnerProfile[];
  lastBackupAt?: string;
}

export interface WorkspaceProject {
  id: string;
  state: ProjectState;
  snapshots: ProjectSnapshot[];
  auditLogs: AuditLogEntry[];
  updatedAt: string;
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
  expectedProfitInclVat: number;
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
  paymentStatus: PaymentStatus;
}

export interface ReportFilter {
  specificDate: string;
  dateFrom: string;
  dateTo: string;
  boqItemId: string;
  supplierName: string;
  subcontractorName: string;
}

export type ProjectAlertSeverity = 'critical' | 'warning';

export type ProjectAlertCategory =
  | 'waste'
  | 'progress_delay'
  | 'supply_delay'
  | 'payment_delay'
  | 'boq_risk'
  | 'petty_cash';

export type AlertActionIntent =
  | 'assign_boq'
  | 'edit_boq'
  | 'inspect_boq'
  | 'log_progress'
  | 'record_supply'
  | 'inspect_supply'
  | 'pay_supplier'
  | 'pay_contractor'
  | 'petty_cash_manage';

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

